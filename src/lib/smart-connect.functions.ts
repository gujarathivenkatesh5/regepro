import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createPublicClient } from "./public-client.server";
import { destinationFor, liveState, normaliseSmartCode, type ResolveState, type SmartStatus } from "./smart-connect";

const BOT_UA_RE = /bot|crawler|spider|preview|facebookexternalhit|whatsapp|slackbot|twitterbot|linkedinbot|discordbot|telegrambot|applebot|curl\/|wget\//i;

/** Public: resolves a printed QR / NFC smart link and records the visit (via the resolve_smart_code definer function). */
export const resolveSmartLink = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => z.object({ code: z.string().max(20), via: z.enum(["qr", "nfc"]) }).parse(input))
  .handler(async ({ data }): Promise<{ state: ResolveState; to: string | null }> => {
    const code = normaliseSmartCode(data.code);
    if (!code) return { state: "not_found", to: null };
    let isBot = false;
    try {
      const { getRequestHeader } = await import("@tanstack/react-start/server");
      const ua = getRequestHeader("user-agent") ?? "";
      isBot = BOT_UA_RE.test(ua);
    } catch {
      isBot = false;
    }
    if (isBot) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: sc, error: scErr } = await supabaseAdmin
        .from("smart_codes")
        .select(
          "destination_kind, business_id, landing_slug, custom_url, status, deleted_at, removed_at, removed_mode, retired_at, activate_at, expires_at, staff_id",
        )
        .eq("code", code)
        .maybeSingle();
      if (scErr) {
        console.error("smart_codes bot lookup failed", scErr.message);
        throw new Error("Could not open this code right now");
      }
      if (!sc || sc.deleted_at || sc.removed_mode === "deleted") return { state: "not_found", to: null };
      if (sc.retired_at) return { state: "retired", to: null };
      if (sc.removed_at) return { state: "disabled", to: null };
      const state = liveState(sc.status as SmartStatus, sc.activate_at, sc.expires_at);
      if (state !== "active") return { state, to: null };
      let staffCode: string | null = null;
      if (sc.destination_kind === "appreciation" && sc.staff_id) {
        const { data: staff, error: staffErr } = await supabaseAdmin
          .from("staff_members")
          .select("appreciation_code")
          .eq("id", sc.staff_id)
          .is("deleted_at", null)
          .maybeSingle();
        if (staffErr) {
          console.error("smart_codes staff lookup failed", staffErr.message);
          throw new Error("Could not open this code right now");
        }
        staffCode = staff?.appreciation_code ?? null;
      }
      const to = destinationFor(code, {
        destination_kind: sc.destination_kind,
        business_id: sc.business_id,
        landing_slug: sc.landing_slug,
        custom_url: sc.custom_url,
        staff_code: staffCode,
      });
      return { state: to ? "active" : "inactive", to };
    }
    const sb = createPublicClient();
    const { data: rows, error } = await sb.rpc("resolve_smart_code", { _code: code, _via: data.via });
    if (error) {
      console.error("resolve_smart_code failed", error.message);
      throw new Error("Could not open this code right now");
    }
    const r = rows?.[0];
    if (!r) return { state: "not_found", to: null };
    const state = r.state as ResolveState;
    if (state !== "active") return { state, to: null };
    const to = destinationFor(code, r);
    return { state: to ? "active" : "inactive", to };
  });
