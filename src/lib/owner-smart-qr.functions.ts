import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { readAllPages } from "./complete-read";

export const assignedSmartQrHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const code = await context.supabase.from("smart_codes").select("id,business_id").eq("id", data.id).maybeSingle();
    if (code.error || !code.data?.business_id) throw new Error("Assigned QR code unavailable.");
    const allowed = await context.supabase.rpc("can_manage_business", { _business_id: code.data.business_id });
    if (allowed.error || !allowed.data) throw new Error("QR management permission required.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return readAllPages((from, to) => supabaseAdmin.from("smart_code_history").select("action,created_at,details").eq("code_id", data.id).order("created_at", { ascending: false }).order("id").range(from, to));
  });