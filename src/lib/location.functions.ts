import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { LocationSearchResult } from "./business-location";

/** Signed-in location lookup shared by every owner/staff form. Rate-limited per user; searches are never stored. */
export const findLocation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("search"), query: z.string().trim().min(3).max(500) }),
    z.object({ mode: z.literal("reverse"), latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }),
  ]).parse(input))
  .handler(async ({ data, context }): Promise<LocationSearchResult> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const visitor = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`location:${context.userId}`)))).map((v) => v.toString(16).padStart(2, "0")).join("");
    const allowed = await supabaseAdmin.rpc("bulk_qr_allow", { _visitor: visitor, _action: "owner-location", _limit: 60, _minutes: 1 });
    if (allowed.error) return { locations: [], status: "unavailable" };
    if (!allowed.data) return { locations: [], status: "limited" };
    const { geocode } = await import("./geocode.server");
    return geocode(data);
  });
