import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isMasterAdmin } from "./admin-perms.server";
import { readAllPages } from "./complete-read";

export const assignedSmartQrHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const master = await isMasterAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const reader = master ? supabaseAdmin : context.supabase;
    const code = await reader.from("smart_codes").select("id,business_id").eq("id", data.id).maybeSingle();
    if (code.error || !code.data?.business_id) throw new Error("Assigned QR code unavailable.");
    if (!master) {
      const allowed = await context.supabase.rpc("can_manage_business", { _business_id: code.data.business_id });
      if (allowed.error || !allowed.data) throw new Error("QR management permission required.");
    }
    return readAllPages((from, to) => supabaseAdmin.from("smart_code_history").select("action,created_at,details").eq("code_id", data.id).order("created_at", { ascending: false }).order("id").range(from, to));
  });