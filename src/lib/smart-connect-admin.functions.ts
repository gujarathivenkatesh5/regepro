import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { readAllPages } from "./complete-read";

/** Smart Connect permission authorizes assignment references, not broader business records. */
export const smartConnectReferences = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ businessId: z.string().min(1).max(40).nullable() }).parse(input))
  .handler(async ({ data, context }) => {
    const permission = await context.supabase.rpc("has_platform_permission", { _perm: "smart_connect.manage" });
    if (permission.error || !permission.data) throw new Error("Smart Connect access denied");
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const id = data.businessId;
    if (!id) return { businesses: await readAllPages((from, to) => db.from("businesses").select("id,name").is("deleted_at", null).order("name").order("id").range(from, to)), branches: [], staff: [], landings: [], offers: [] };
    const [branches, staff, landings, offers] = await Promise.all([
      readAllPages((from, to) => db.from("branches").select("id,name").eq("business_id", id).order("position").order("id").range(from, to)),
      readAllPages((from, to) => db.from("staff_members").select("id,full_name,display_name,appreciation_code").eq("business_id", id).order("full_name").order("id").range(from, to)),
      readAllPages((from, to) => db.from("landing_pages").select("slug,title,status").eq("business_id", id).order("title").order("id").range(from, to)),
      readAllPages((from, to) => db.from("promotion_offers").select("code,title,status").eq("business_id", id).is("deleted_at", null).order("title").order("id").range(from, to)),
    ]);
    return { businesses: [], branches, staff, landings, offers };
  });