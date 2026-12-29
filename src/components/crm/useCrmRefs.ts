import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getCrmRefsServer } from "@/lib/crm-leads.functions";
import { can, type PermissionSet } from "@/lib/people-rules";

/** Team names (for assignment), branches and CRM settings of a business. */
export function useCrmRefs(businessId: string) {
  const getRefsFn = useServerFn(getCrmRefsServer);
  return useQuery({
    queryKey: ["crm-refs", businessId],
    queryFn: () => getRefsFn({ data: { businessId } }),
  });
}

export type CrmAccess = { manage: boolean; seeAll: boolean; own: boolean; reports: boolean };
export function crmAccess(perms: PermissionSet): CrmAccess {
  return {
    manage: can(perms, "crm.manage"),
    seeAll: can(perms, "crm.view") || can(perms, "crm.manage"),
    own: can(perms, "crm.own"),
    reports: can(perms, "crm.reports") || can(perms, "crm.manage"),
  };
}
export function hasCrm(perms: PermissionSet): boolean {
  const a = crmAccess(perms);
  return a.manage || a.seeAll || a.own || a.reports;
}

export function canEditCrmRecord(
  acc: CrmAccess,
  myStaffId: string | null,
  assignedStaffId: string | null | undefined,
): boolean {
  return (
    acc.manage ||
    (acc.own && (!myStaffId || assignedStaffId === myStaffId)) ||
    (Boolean(myStaffId) && assignedStaffId === myStaffId)
  );
}

export function teamName(team: { id: string; full_name: string }[], id: string | null | undefined): string {
  return (id && team.find((t) => t.id === id)?.full_name) || "Unassigned";
}

/** datetime-local value ("2026-11-23T14:30") for a Date, in the browser's time zone. */
export function toLocalInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
