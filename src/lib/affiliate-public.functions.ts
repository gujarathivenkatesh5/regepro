// Visitor side of the affiliate programme: counts unique visits to a "?ref=" link. No sign-in; the visitor id is a server-side hash.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createPublicClient } from "./public-client.server";
import { visitorHash } from "./visitor.server";
import { REF_CODE_RE } from "./referral-capture";

export const trackAffiliateVisit = createServerFn({ method: "POST" })
  .inputValidator((d: { code: string; path: string }) => z.object({ code: z.string().regex(REF_CODE_RE), path: z.string().max(200) }).parse(d))
  .handler(async ({ data }) => {
    const { data: ok } = await createPublicClient().rpc("track_affiliate_click", { _code: data.code, _visitor: await visitorHash(`aff:${data.code}`), _path: data.path });
    return { ok: Boolean(ok) };
  });
