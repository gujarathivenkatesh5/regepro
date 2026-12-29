// Narrow authenticated staff-picker server function so non-HR managers
// (projects.manage, support.manage, workflows.manage, bookings.manage)
// can resolve staff names/options even when direct staff_members RLS blocks them.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { BUSINESS_ID_RE } from "./business-id";
import { readAllPages } from "./complete-read";

export type StaffPickerRow = {
  id: string;
  full_name: string;
  retired: boolean;
};

export const listStaffPickerForBusiness = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(BUSINESS_ID_RE),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<StaffPickerRow[]> => {
    const [isStaffRes, canManageRes, isAdminRes] = await Promise.all([
      context.supabase.rpc("is_business_staff", { _business_id: data.businessId }),
      context.supabase.rpc("can_manage_business", { _business_id: data.businessId }),
      context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" }),
    ]);

    const allowed =
      (!isStaffRes.error && Boolean(isStaffRes.data)) ||
      (!canManageRes.error && Boolean(canManageRes.data)) ||
      (!isAdminRes.error && Boolean(isAdminRes.data));

    if (!allowed) {
      throw new Error("You don't have access to this business's staff list.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const rows = await readAllPages<{
      id: string;
      full_name: string;
      status: string;
      deleted_at: string | null;
      archived_at: string | null;
    }>((from, to) =>
      supabaseAdmin
        .from("staff_members")
        .select("id, full_name, status, deleted_at, archived_at")
        .eq("business_id", data.businessId)
        .order("full_name")
        .order("id")
        .range(from, to),
    );

    return rows.map((r) => ({
      id: r.id,
      full_name: r.full_name,
      retired: r.status === "revoked" || !!r.deleted_at || !!r.archived_at,
    }));
  });
