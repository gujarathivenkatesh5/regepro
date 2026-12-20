import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SectionCard } from "@/components/manage/shared";
import { BrandIcon, SocialBrandBadge } from "@/components/icons/BrandIcon";
import { adminSaveCustomIndustry, getAdminIconBrandManager } from "@/lib/icon-brand.functions";
import {
  INDUSTRY_GROUPS,
  INDUSTRY_ICON_DIRECTORY,
  MODULE_ICON_DIRECTORY,
  SOCIAL_BRAND_ICONS,
} from "@/lib/brand-icon-registry";

export function IconBrandManagerPanel() {
  const qc = useQueryClient();
  const loadFn = useServerFn(getAdminIconBrandManager);
  const saveIndFn = useServerFn(adminSaveCustomIndustry);

  const q = useQuery({
    queryKey: ["admin-icon-brand-mgr"],
    queryFn: () => loadFn(),
  });

  const [form, setForm] = useState({
    slug: "",
    label: "",
    groupName: "Other businesses",
    iconName: "Store",
    accentHex: "#26D9E8",
    description: "",
  });
  const [busy, setBusy] = useState(false);

  async function addCategory() {
    setBusy(true);
    try {
      await saveIndFn({
        data: {
          slug: form.slug
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9_]/g, "_"),
          label: form.label.trim(),
          groupName: form.groupName,
          iconName: form.iconName,
          accentHex: form.accentHex,
          description: form.description,
        },
      });
      toast.success("Custom industry category saved!");
      setForm({ ...form, slug: "", label: "", description: "" });
      await qc.invalidateQueries({ queryKey: ["admin-icon-brand-mgr"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save category");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Built-in Industries</p>
          <p className="text-2xl font-bold tabular-nums">{INDUSTRY_ICON_DIRECTORY.length}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Custom Categories</p>
          <p className="text-2xl font-bold tabular-nums">
            {(q.data?.customIndustries ?? []).length}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Module Icons</p>
          <p className="text-2xl font-bold tabular-nums">{MODULE_ICON_DIRECTORY.length}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Social Brands</p>
          <p className="text-2xl font-bold tabular-nums">{SOCIAL_BRAND_ICONS.length}</p>
        </div>
      </div>

      <SectionCard
        title="Add Custom Industry Category"
        description="Add new categories dynamically without code changes. Global settings never overwrite business-level branding."
      >
        <div className="grid gap-2 md:grid-cols-6">
          <div>
            <Label className="text-[11px]">Slug (a-z, _)</Label>
            <Input
              placeholder="ev_charging"
              value={form.slug}
              onChange={(e) => setForm({ ...form, slug: e.target.value })}
            />
          </div>
          <div className="md:col-span-2">
            <Label className="text-[11px]">Display name</Label>
            <Input
              placeholder="EV Charging Hub"
              value={form.label}
              onChange={(e) => setForm({ ...form, label: e.target.value })}
            />
          </div>
          <div>
            <Label className="text-[11px]">Group</Label>
            <select
              className="h-9 w-full rounded-md border border-border bg-background px-2 text-xs"
              value={form.groupName}
              onChange={(e) => setForm({ ...form, groupName: e.target.value })}
            >
              {INDUSTRY_GROUPS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label className="text-[11px]">Accent colour</Label>
            <Input
              type="color"
              className="h-9 p-1"
              value={form.accentHex}
              onChange={(e) => setForm({ ...form, accentHex: e.target.value })}
            />
          </div>
          <div className="flex items-end">
            <Button
              variant="hero"
              className="w-full"
              disabled={busy || !form.slug.trim() || !form.label.trim()}
              onClick={() => void addCategory()}
            >
              <Plus className="size-4" /> Save
            </Button>
          </div>
        </div>

        {(q.data?.customIndustries ?? []).length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2">
            {q.data!.customIndustries.map((ci) => (
              <div
                key={ci.id}
                className="flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs"
              >
                <BrandIcon
                  name={ci.icon_name}
                  label={ci.label}
                  accentFrom={ci.accent_hex}
                  accentTo={ci.accent_hex}
                  size="sm"
                />
                <div>
                  <p className="font-semibold">{ci.label}</p>
                  <p className="text-[10px] text-muted-foreground">{ci.group_name}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <SectionCard
        title="Brand App Icon Gallery"
        description="Preview all 18 social/platform app icons rendered cleanly without trademark misrepresentation."
      >
        <div className="flex flex-wrap gap-3">
          {SOCIAL_BRAND_ICONS.map((b) => (
            <div key={b.key} className="flex flex-col items-center gap-1 text-[10px]">
              <SocialBrandBadge brand={b} />
              <span className="max-w-16 truncate text-muted-foreground">{b.label}</span>
              <Badge variant="outline" className="text-[9px]">
                {b.officialIntegration ? "API" : "Link"}
              </Badge>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
