import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { SectionCard } from "@/components/manage/shared";
import {
  adminSaveIndustryDefault,
  getAdminIndustryDefaults,
} from "@/lib/industry-capabilities.functions";
import {
  CAPABILITY_DEFS,
  defaultCapabilityEnabled,
  type CapabilityKey,
} from "@/lib/industry-capabilities";

const ADMIN_TYPES = [
  { key: "food_beverage", label: "Food & Beverage (Restaurants, Cafes, Cloud Kitchens)" },
  { key: "photography_videography", label: "Photography & Videography" },
  { key: "events_entertainment", label: "Events & Entertainment" },
  { key: "travel_tourism", label: "Hotels, Resorts & Travel" },
  { key: "retail_ecommerce", label: "Retail & Ecommerce" },
  { key: "jewelry_accessories", label: "Jewelry & Accessories" },
  { key: "beauty_personal_care", label: "Salons, Spas & Beauty" },
  { key: "healthcare_wellness", label: "Clinics & Healthcare" },
];

export function IndustryCapabilitiesAdminPanel() {
  const qc = useQueryClient();
  const [selectedType, setSelectedType] = useState("photography_videography");
  const loadFn = useServerFn(getAdminIndustryDefaults);
  const saveFn = useServerFn(adminSaveIndustryDefault);

  const q = useQuery({
    queryKey: ["admin-industry-defaults"],
    queryFn: () => loadFn(),
  });

  const dbMap = new Map<string, boolean>();
  for (const r of q.data?.rows ?? []) {
    dbMap.set(`${r.business_type}:${r.capability_key}`, Boolean(r.enabled_by_default));
  }

  return (
    <SectionCard
      title="Industry Capability Defaults Matrix"
      description="Control which capabilities (KOT, BOT, Tables, Equipment, Studio, etc.) each industry receives by default. Stored in Postgres (industry_capability_defaults)."
    >
      <div className="mb-3 flex flex-wrap gap-2">
        <Label htmlFor="admin-industry-type" className="sr-only">
          Industry type
        </Label>
        <select
          id="admin-industry-type"
          aria-label="Industry type"
          className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-card px-3 text-sm sm:w-auto"
          value={selectedType}
          onChange={(e) => setSelectedType(e.target.value)}
        >
          {ADMIN_TYPES.map((t) => (
            <option key={t.key} value={t.key}>
              {t.label}
            </option>
          ))}
        </select>
      </div>
      {q.error && (
        <div
          role="alert"
          className="alert-clear-error mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-xs"
        >
          <span>{q.error instanceof Error ? q.error.message : "Could not load industry defaults."}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>
            Retry
          </Button>
        </div>
      )}
      <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {CAPABILITY_DEFS.map((cap) => {
          const val =
            dbMap.get(`${selectedType}:${cap.key}`) ??
            defaultCapabilityEnabled(selectedType, cap.key);
          return (
            <div
              key={cap.key}
              className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-border bg-card p-3 text-xs"
            >
              <div className="min-w-0 flex-1">
                <p className="break-words font-semibold">{cap.label}</p>
                <p className="text-[11px] text-muted-foreground">{cap.group}</p>
              </div>
              <Switch
                className="shrink-0"
                checked={val}
                onCheckedChange={(checked) =>
                  void saveFn({
                    data: {
                      businessType: selectedType,
                      capabilityKey: cap.key as CapabilityKey,
                      enabledByDefault: checked,
                    },
                  })
                    .then(() => {
                      toast.success(
                        `${selectedType}: ${cap.label} default set to ${checked ? "ON" : "OFF"}`,
                      );
                      return qc.invalidateQueries({ queryKey: ["admin-industry-defaults"] });
                    })
                    .catch((e) =>
                      toast.error(e instanceof Error ? e.message : "Could not save default"),
                    )
                }
              />
            </div>
          );
        })}
      </div>
    </SectionCard>
  );
}
