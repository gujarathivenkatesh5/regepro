import { useQuery } from "@tanstack/react-query";
import { useMemo, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { db } from "@/lib/db";
import { readAllPages } from "@/lib/complete-read";
import { can, type Permission, type PermissionSet } from "@/lib/people-rules";
import { usesFoodDietaryCategory } from "@/lib/feature-registry";
import { FOOD_CAPABLE_TYPES } from "@/lib/industry-capabilities";
import type { IndustryKey } from "@/lib/ops-suite-rules";
import { INDUSTRY_BLUEPRINTS } from "@/lib/universal-ops-rules";
import { countryLocale, currencySymbol, formatMoneyIntl, localeForCurrency } from "@/lib/world-locale";
import { getTaxPreset } from "@/lib/global-tax-rules";
import { listStaffPickerForBusiness } from "@/lib/staff-picker.functions";

export type ModuleProps = { businessId: string; perms: PermissionSet; timezone?: string };

export const has = (perms: PermissionSet, ...ps: string[]) => perms.all || ps.some((p) => can(perms, p as Permission));

export type BusinessLocaleInfo = {
  businessName?: string;
  currency: string;
  symbol: string;
  locale: string;
  country: string;
  countryIso: string;
  dialCode: string;
  timezone: string;
  taxLabel: string;
  taxIdLabel: string;
  format: (n: number) => string;
};

/**
 * Single source of truth for a business's currency, locale, phone dial code, timezone and tax label.
 * Prefers saved crm_settings.currency; otherwise derives automatically from businesses.country.
 */
export function useBusinessLocale(businessId: string): BusinessLocaleInfo {
  const { data } = useQuery({
    queryKey: ["business-locale", businessId],
    queryFn: async () => {
      const [crm, biz] = await Promise.all([
        db.from("crm_settings").select("currency").eq("business_id", businessId).maybeSingle(),
        db.from("businesses").select("name, country, timezone").eq("id", businessId).maybeSingle(),
      ]);
      if (crm.error) console.error("[useBusinessLocale] crm_settings read failed", crm.error.message);
      if (biz.error) console.error("[useBusinessLocale] businesses read failed", biz.error.message);
      if (crm.error && biz.error) throw new Error("Couldn't load business currency & locale.");
      const row = biz.data as { name?: string; country?: string; timezone?: string } | null;
      const businessName = String(row?.name ?? "");
      const country = String(row?.country ?? "");
      const timezone = String(row?.timezone ?? "");
      const savedCurrency = (crm.data as { currency?: string } | null)?.currency;
      const cl = countryLocale(country);
      const currency = (savedCurrency || cl.currency || "USD").toUpperCase();
      const locale = savedCurrency ? localeForCurrency(currency) : cl.locale;
      return {
        businessName,
        currency,
        locale,
        country,
        countryIso: cl.iso,
        dialCode: cl.dialCode,
        timezone: timezone || cl.timezone,
      };
    },
    staleTime: 60_000,
  });
  const currency = data?.currency ?? "USD";
  const locale = data?.locale ?? "en-US";
  const preset = getTaxPreset(data?.countryIso ?? "IN");
  return {
    businessName: data?.businessName ?? "",
    currency,
    symbol: currencySymbol(currency, locale),
    locale,
    country: data?.country ?? "",
    countryIso: data?.countryIso ?? "IN",
    dialCode: data?.dialCode ?? "1",
    timezone: data?.timezone ?? "UTC",
    taxLabel: preset.taxLabel,
    taxIdLabel: preset.taxIdLabel,
    format: (n: number) => formatMoneyIntl(n, currency, locale),
  };
}

export function useCurrency(businessId: string) {
  return useBusinessLocale(businessId).currency;
}

export function useProducts(businessId: string) {
  const query = useQuery({
    queryKey: ["product-options", businessId],
    queryFn: async () => {
      return readAllPages<{ id: string; name: string; price: number; cost: number; tax_rate: number; hsn: string; unit: string; track_stock: boolean; stock_qty: number; kind: string }>((from, to) =>
        db.from("products").select("id, name, price, cost, tax_rate, hsn, unit, track_stock, stock_qty, kind").eq("business_id", businessId).eq("active", true).order("name").order("id").range(from, to));
    },
  });
  if (query.error) throw query.error;
  return query;
}

type StaffOpt = { id: string; full_name: string; retired?: boolean };
function staffDirectoryQuery(businessId: string) {
  return {
    queryKey: ["staff-options", businessId],
    queryFn: async () => {
      try {
        const data = await readAllPages<{ id: string; full_name: string; status: string; deleted_at: string | null; archived_at: string | null }>((from, to) =>
          db.from("staff_members").select("id, full_name, status, deleted_at, archived_at").eq("business_id", businessId).order("full_name").order("id").range(from, to));
        if (data.length > 0) {
          return data
            .map((r) => ({ id: r.id, full_name: r.full_name, retired: r.status === "revoked" || !!r.deleted_at || !!r.archived_at }));
        }
      } catch {
        // Direct staff_members read may fail RLS for non-HR managers; fall back to authenticated server picker.
      }
      return await listStaffPickerForBusiness({ data: { businessId } });
    },
  };
}
/** Current staff for pickers. */
export function useStaffOptions(businessId: string) {
  const query = useQuery({ ...staffDirectoryQuery(businessId), select: (rows: StaffOpt[]) => rows.filter((r) => !r.retired) });
  if (query.error) throw query.error;
  return query;
}
/** Every staff member, removed ones included, so saved records keep showing names. */
export function useStaffNames(businessId: string) {
  const q = useQuery(staffDirectoryQuery(businessId));
  if (q.error) throw q.error;
  return (id: unknown) => q.data?.find((s) => s.id === id)?.full_name;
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
    <div className="rounded-xl border border-dashed border-border bg-surface-alt p-5 text-sm">
      <p className="font-semibold">{title}</p>
      <div className="mt-1 text-muted-foreground">{children}</div>
    </div>
  );
}

export interface BusinessCategoryMeta {
  businessType: string;
  industryCategory: string | null;
  customBusinessTypeName: string | null;
  name: string;
  isFood: boolean;
  defaultIndustryKey: IndustryKey;
  defaultBlueprintKeys: string[];
}

export function resolveIndustryKeyForBusiness(
  businessType: string | null | undefined,
  industryCategory: string | null | undefined,
): IndustryKey {
  const bt = (businessType ?? "").toLowerCase();
  const ic = (industryCategory ?? "").toLowerCase();
  if (
    ic.includes("jewel") ||
    bt === "jewelry_accessories"
  ) {
    return "jewellery";
  }
  if (ic.includes("grocery") || ic.includes("supermarket")) return "supermarket";
  if (ic === "sports_fitness_wellness" || ic.includes("gym") || ic.includes("fitness")) {
    return "gym";
  }
  if (ic.includes("hotel") || ic.includes("resort") || ic === "hospitality_tourism") {
    return "hotel";
  }
  switch (bt) {
    case "beauty_personal_care":
      return "salon";
    case "healthcare_wellness":
      return "clinic";
    case "education_coaching":
      return "education";
    case "automotive":
      return "automobile";
    case "retail_ecommerce":
    case "fashion_lifestyle":
    case "building_materials_hardware":
    case "publishing_stationery":
      return "retail";
    default:
      return "services";
  }
}

export function resolveBlueprintKeysForBusiness(
  businessType: string | null | undefined,
  industryCategory: string | null | undefined,
): string[] {
  const bt = (businessType ?? "").toLowerCase();
  const ic = (industryCategory ?? "").toLowerCase();
  const candidates: string[] = [];
  if (ic.includes("laundry") || ic.includes("dry_clean")) candidates.push("laundry");
  if (ic.includes("print") || ic.includes("sign") || bt === "media_printing_advertising") {
    candidates.push("printing");
  }
  if (ic.includes("cowork")) candidates.push("coworking");
  if (ic === "sports_fitness_wellness") candidates.push("gym");
  if (ic === "transport_logistics_delivery" || ic === "marine_shipping_aviation") {
    candidates.push("logistics");
  }
  if (ic === "construction_building_infrastructure") candidates.push("construction");
  if (ic === "hospitality_tourism") candidates.push("hotel");
  switch (bt) {
    case "photography_videography":
      candidates.push("photography");
      break;
    case "beauty_personal_care":
      candidates.push("salon");
      break;
    case "healthcare_wellness":
    case "chemical_pharma_distribution":
      candidates.push("clinic");
      break;
    case "education_coaching":
      candidates.push("education");
      break;
    case "automotive":
      candidates.push("automobile");
      break;
    case "events_entertainment":
      candidates.push("events");
      break;
    case "real_estate_construction":
      candidates.push(ic.includes("construct") ? "construction" : "real_estate");
      break;
    case "travel_tourism":
      candidates.push(ic.includes("hotel") ? "hotel" : "travel");
      break;
    case "business_professional_services":
    case "finance_banking":
    case "legal_notary_compliance":
    case "government_public_services":
    case "religious_astrological_spiritual":
      candidates.push("professional");
      break;
    case "technology_communication":
      candidates.push("agency");
      break;
    case "home_services_repairs":
      candidates.push("home_services");
      break;
    case "building_materials_hardware":
      candidates.push("construction", "retail");
      break;
    case "farming_rural_agritech":
      candidates.push("agriculture");
      break;
    case "pets_agriculture_nature":
      candidates.push("pet_vet");
      break;
    case "rentals_leasing":
      candidates.push("rental");
      break;
    case "manufacturing_industrial":
      candidates.push("manufacturing");
      break;
    case "retail_ecommerce":
    case "jewelry_accessories":
    case "fashion_lifestyle":
    case "publishing_stationery":
      candidates.push("retail");
      break;
    case "food_beverage":
      candidates.push("restaurant");
      break;
    default:
      break;
  }
  const valid = candidates.filter((k) => INDUSTRY_BLUEPRINTS.some((b) => b.key === k));
  if (valid.length > 0) return valid;
  return [
    INDUSTRY_BLUEPRINTS.find((b) => b.key === "professional")?.key ??
      INDUSTRY_BLUEPRINTS[0]?.key ??
      "professional",
  ];
}

/**
 * Shared cached metadata about the active business's category so operational panels adapt
 * titles, buttons, stations, and default workflows to match the business type.
 */
export function useBusinessCategoryMeta(businessId: string): BusinessCategoryMeta {
  const { data } = useQuery({
    queryKey: ["business-category-meta", businessId],
    enabled: Boolean(businessId),
    queryFn: async () => {
      const { data: row, error } = await db
        .from("businesses")
        .select("business_type, industry_category, custom_business_type_name, name")
        .eq("id", businessId)
        .maybeSingle();
      if (error) console.error("[useBusinessCategoryMeta]", error.message);
      return row as {
        business_type?: string | null;
        industry_category?: string | null;
        custom_business_type_name?: string | null;
        name?: string | null;
      } | null;
    },
    staleTime: 60_000,
  });
  const businessType = data?.business_type ?? "";
  const industryCategory = data?.industry_category ?? null;
  const customBusinessTypeName = data?.custom_business_type_name ?? null;
  const name = data?.name ?? "";
  const isFood =
    Boolean(businessType) &&
    (FOOD_CAPABLE_TYPES.has(businessType) ||
      usesFoodDietaryCategory({ businessType, industryCategory }));
  const defaultIndustryKey = useMemo(
    () => resolveIndustryKeyForBusiness(businessType, industryCategory),
    [businessType, industryCategory],
  );
  const defaultBlueprintKeys = useMemo(
    () => resolveBlueprintKeysForBusiness(businessType, industryCategory),
    [businessType, industryCategory],
  );
  return useMemo(
    () => ({
      businessType,
      industryCategory,
      customBusinessTypeName,
      name,
      isFood,
      defaultIndustryKey,
      defaultBlueprintKeys,
    }),
    [
      businessType,
      industryCategory,
      customBusinessTypeName,
      name,
      isFood,
      defaultIndustryKey,
      defaultBlueprintKeys,
    ],
  );
}
