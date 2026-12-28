// Visitor side of the affiliate programme: counts unique visits to a "?ref=" link. No sign-in; the visitor id is a server-side hash.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createPublicClient } from "./public-client.server";
import { visitorHash } from "./visitor.server";
import { REF_CODE_RE } from "./referral-capture";

export const trackAffiliateVisit = createServerFn({ method: "POST" })
  .inputValidator((d: { code: string; path: string }) => z.object({ code: z.string().regex(REF_CODE_RE), path: z.string().max(200) }).parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const vHash = await visitorHash(`aff:${data.code}`);
    const gate = await supabaseAdmin.rpc("bulk_qr_allow", {
      _visitor: vHash,
      _action: "affiliate_visit",
      _limit: 40,
      _minutes: 10,
    });
    if (gate.error || gate.data !== true) return { ok: false };
    const { data: ok, error } = await createPublicClient().rpc("track_affiliate_click", { _code: data.code, _visitor: vHash, _path: data.path });
    if (error) console.error("trackAffiliateVisit failed", error.message);
    return { ok: !error && Boolean(ok) };
  });
