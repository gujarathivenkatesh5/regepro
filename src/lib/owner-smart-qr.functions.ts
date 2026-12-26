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

export type OwnerSmartScanCount = {
  code_id: string;
  qr_scans: number;
  nfc_taps: number;
  unresolved: number;
  last_scan_at: string | null;
};

export const ownerSmartQrScanCounts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().min(4).max(40) }).parse(d))
  .handler(async ({ data, context }): Promise<OwnerSmartScanCount[]> => {
    const rpc = (context.supabase as { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> }).rpc.bind(context.supabase);
    const res = await rpc("owner_smart_qr_scan_counts", { _business_id: data.businessId });
    if (res.error) throw new Error(res.error.message);
    const rows = Array.isArray(res.data) ? (res.data as Array<Record<string, unknown>>) : [];
    return rows.map((r) => ({
      code_id: String(r["code_id"] ?? ""),
      qr_scans: Number(r["qr_scans"] ?? 0),
      nfc_taps: Number(r["nfc_taps"] ?? 0),
      unresolved: Number(r["unresolved"] ?? 0),
      last_scan_at: r["last_scan_at"] ? String(r["last_scan_at"]) : null,
    }));
  });