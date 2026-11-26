import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { db } from "@/lib/db";
import { can, type Permission, type PermissionSet } from "@/lib/people-rules";

export type ModuleProps = { businessId: string; perms: PermissionSet; timezone?: string };

export const has = (perms: PermissionSet, ...ps: string[]) => perms.all || ps.some((p) => can(perms, p as Permission));

export function useCurrency(businessId: string) {
  const { data } = useQuery({
    queryKey: ["currency", businessId],
    queryFn: async () => {
      const { data } = await db.from("crm_settings").select("currency").eq("business_id", businessId).maybeSingle();
      return (data?.currency as string | undefined) ?? "INR";
    },
  });
  return data ?? "INR";
}

export function useProducts(businessId: string) {
  return useQuery({
    queryKey: ["product-options", businessId],
    queryFn: async () => {
      const { data } = await db.from("products").select("id, name, price, cost, tax_rate, hsn, unit, track_stock, stock_qty, kind").eq("business_id", businessId).eq("active", true).order("name").limit(3000);
      return (data ?? []) as { id: string; name: string; price: number; cost: number; tax_rate: number; hsn: string; unit: string; track_stock: boolean; stock_qty: number; kind: string }[];
    },
  });
}

export function useStaffOptions(businessId: string) {
  return useQuery({
    queryKey: ["staff-options", businessId],
    queryFn: async () => {
      const { data } = await db.from("staff_members").select("id, full_name, status").eq("business_id", businessId).neq("status", "revoked").is("deleted_at", null).is("archived_at", null).order("full_name");
      return (data ?? []) as { id: string; full_name: string }[];
    },
  });
}

const TONE: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  paid: "default", approved: "default", completed: "default", done: "default", received: "default", confirmed: "default", resolved: "default", delivered: "default", verified: "default", active: "default", match: "default", success: "default",
  rejected: "destructive", void: "destructive", cancelled: "destructive", failed: "destructive", no_show: "destructive", mismatch: "destructive", urgent: "destructive", overdue: "destructive",
};
export function StatusBadge({ value, label }: { value: string; label?: string | undefined }) {
  return <Badge variant={TONE[value] ?? "secondary"}>{label ?? value.replace(/_/g, " ")}</Badge>;
}

export function NeedsSetup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-border bg-secondary/20 p-5 text-sm">
      <p className="font-semibold">{title}</p>
      <div className="mt-1 text-muted-foreground">{children}</div>
    </div>
  );
}
