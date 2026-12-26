import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createPublicClient } from "./public-client.server";
import { destinationFor, normaliseSmartCode, type ResolveState } from "./smart-connect";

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
      const { data: sc } = await supabaseAdmin
        .from("smart_codes")
        .select("destination_kind, business_id, landing_slug, custom_url, status")
        .eq("code", code)
        .maybeSingle();
      if (!sc) return { state: "not_found", to: null };
      if (sc.status !== "active") return { state: sc.status as ResolveState, to: null };
      const to = destinationFor(code, {
        destination_kind: sc.destination_kind as never,
        business_id: sc.business_id,
        landing_slug: sc.landing_slug,
        custom_url: sc.custom_url,
        staff_code: null,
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
