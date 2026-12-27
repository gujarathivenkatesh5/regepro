import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { can, type PermissionSet } from "@/lib/people-rules";
import { countryLocale } from "@/lib/world-locale";

/** Team names (for assignment), branches and CRM settings of a business. */
export function useCrmRefs(businessId: string) {
  return useQuery({
    queryKey: ["crm-refs", businessId],
    queryFn: async () => {
      const [team, branches, settings, biz] = await Promise.all([
        supabase.rpc("crm_team", { _business_id: businessId }),
        supabase.from("branches").select("id, name").eq("business_id", businessId).eq("is_active", true).order("position"),
        supabase.from("crm_settings").select("*").eq("business_id", businessId).maybeSingle(),
        supabase.from("businesses").select("country, timezone").eq("id", businessId).maybeSingle(),
      ]);
      if (team.error) throw team.error;
      if (branches.error) throw branches.error;
      if (settings.error) throw settings.error;
      if (biz.error) throw biz.error;
      const loc = countryLocale(biz.data?.country);
      return {
        team: team.data ?? [],
        branches: branches.data ?? [],
        currency: settings.data?.currency?.trim() || loc.currency,
        autoAssign: settings.data?.auto_assign ?? false,
        country: biz.data?.country ?? "",
        timezone: biz.data?.timezone?.trim() || loc.timezone,
      };
    },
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

export function teamName(team: { id: string; full_name: string }[], id: string | null | undefined): string {
  return (id && team.find((t) => t.id === id)?.full_name) || "Unassigned";
}

/** datetime-local value ("2026-11-23T14:30") for a Date, in the browser's time zone. */
export function toLocalInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
