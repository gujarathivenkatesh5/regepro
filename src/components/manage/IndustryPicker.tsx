// Business classification: main category → sub-category → specific type (or the owner's own sub-type),
// plus business models and operating structures. Picking a category also sets the base business type,
// which decides suggested roles, departments, services and the menu.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Loader2, RefreshCw, Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { applyCategorySettings, BUSINESS_MODELS, OPERATING_STRUCTURES, searchDirectory, type CategorySetting } from "@/lib/industry-directory";
import { CategoryIcon } from "@/components/icons/CategoryIcon";
import { ItemIcon } from "@/components/icons/ItemIcon";
import { directoryKey } from "@/lib/item-icons";

export type Classification = { industry_category: string | null; industry_subcategory: string | null; industry_item: string | null; custom_subcategory: string; business_models: string[]; operating_structures: string[] };
const sel = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm";

export function useCategorySettings() {
  return useQuery({ queryKey: ["industry-category-settings"], staleTime: 300_000, queryFn: async () => {
    const { data, error } = await supabase.rpc("industry_category_settings_list");
    if (error) throw error; return (data ?? []) as CategorySetting[];
  } });
}

function Chips({ label, options, value, onChange }: { label: string; options: readonly string[]; value: string[]; onChange: (v: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const shown = open ? options : options.filter((o) => value.includes(o)).concat(options.filter((o) => !value.includes(o)).slice(0, 8));
  return <fieldset className="grid gap-1.5">
    <legend className="mb-1 text-sm font-medium">{label} <span className="font-normal text-muted-foreground">(pick any)</span></legend>
    <div className="flex flex-wrap gap-1.5">{shown.map((o) => {
      const on = value.includes(o);
      return <button key={o} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== o) : [...value, o])}
        className={`rounded-full border px-2.5 py-1 text-xs ${on ? "border-primary bg-primary/15 text-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}>{o}</button>;
    })}
      <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setOpen((v) => !v)}>{open ? "Show fewer" : `Show all ${options.length}`}</Button>
    </div>
  </fieldset>;
}

export function IndustryPicker({ value, onChange, onBaseType }: { value: Classification; onChange: (patch: Partial<Classification>) => void; onBaseType: (type: string, customName?: string) => void }) {
  const settings = useCategorySettings();
  const allCategories = useMemo(() => applyCategorySettings(settings.data ?? [], { includeHidden: true }), [settings.data]);
  const categories = useMemo(() => {
    const active = allCategories.filter((c) => c.enabled);
    if (value.industry_category && !active.some((c) => c.id === value.industry_category)) {
      const saved = allCategories.find((c) => c.id === value.industry_category);
      if (saved) return [saved, ...active];
    }
    return active;
  }, [allCategories, value.industry_category]);
  const [q, setQ] = useState("");
  const hits = useMemo(() => searchDirectory(q, categories, 12), [q, categories]);
  const cat = categories.find((c) => c.id === value.industry_category) ?? null;
  const sub = cat?.subcategories.find((s) => s.id === value.industry_subcategory) ?? null;
  const popular = useMemo(() => categories.filter((c) => c.enabled).slice(0, 6), [categories]);

  function pickCategory(id: string) {
    const c = categories.find((x) => x.id === id);
    onChange({ industry_category: id || null, industry_subcategory: null, industry_item: null });
    if (c) onBaseType(c.baseType, c.baseType === "custom" ? c.label : undefined);
  }
  function pickHit(h: (typeof hits)[number]) {
    const c = categories.find((x) => x.id === h.categoryId);
    onChange({ industry_category: h.categoryId, industry_subcategory: h.subId ?? null, industry_item: h.item ?? null });
    if (c) onBaseType(c.baseType, c.baseType === "custom" ? (h.item ?? h.subLabel ?? c.label) : undefined);
    setQ("");
  }

  return <div className="grid gap-4">
    {settings.isLoading && (
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" /> Loading business categories…
      </div>
    )}
    {settings.isError && (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
        <span className="flex items-center gap-1.5"><AlertTriangle className="size-3.5" /> Could not load latest admin category order. Showing default list.</span>
        <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => void settings.refetch()}>
          <RefreshCw className="size-3" /> Retry
        </Button>
      </div>
    )}
    <div className="relative">
      <Label htmlFor="industry-search">Find your business type</Label>
      <Search className="pointer-events-none absolute left-2.5 top-[2.15rem] size-4 text-muted-foreground" />
      <Input id="industry-search" className="mt-1.5 pl-8" placeholder="e.g. used car dealer, bakery, dental clinic" value={q} onChange={(e) => setQ(e.target.value)} />
      {hits.length > 0 && <ul className="absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-md border border-border bg-popover p-1 shadow-lg">
        {hits.map((h, i) => <li key={i}><button type="button" className="w-full rounded px-2 py-1.5 text-left text-sm hover:bg-accent" onClick={() => pickHit(h)}><span className="flex items-center gap-2"><HitIcon h={h} /><span className="min-w-0">{h.label}</span></span></button></li>)}
      </ul>}
      {q.trim().length >= 2 && hits.length === 0 && <p className="mt-1 text-xs text-muted-foreground">No match — pick "Other & Custom Business Types" and type your own.</p>}
    </div>
    {!cat && popular.length > 0 && (
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="text-muted-foreground">Popular:</span>
        {popular.map((c) => (
          <button key={c.id} type="button" onClick={() => pickCategory(c.id)} className="rounded-full border border-border px-2.5 py-0.5 text-xs hover:border-primary hover:bg-primary/10">
            <CategoryIcon id={c.id} className="mr-1 inline size-3.5 align-[-0.125em]" />{c.label}
          </button>
        ))}
      </div>
    )}
    <div className="grid gap-1.5 sm:max-w-sm"><Label htmlFor="industry-cat">Main category</Label>
      <select id="industry-cat" className={sel} value={value.industry_category ?? ""} onChange={(e) => pickCategory(e.target.value)}>
        <option value="">Choose a category</option>
        {categories.map((c) => <option key={c.id} value={c.id}>{c.label}{!c.enabled ? " (hidden)" : ""}</option>)}
      </select></div>
    {cat && (
      <fieldset className="grid gap-1.5">
        <legend className="mb-1.5 text-sm font-medium">Sub-category</legend>
        <div className="grid max-h-72 grid-cols-2 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-3 lg:grid-cols-4">
          {cat.subcategories.map((s) => {
            const on = value.industry_subcategory === s.id;
            return (
              <button key={s.id} type="button" aria-pressed={on}
                onClick={() => onChange({ industry_subcategory: on ? null : s.id, industry_item: null })}
                className={`flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${on ? "border-primary bg-primary/10 text-foreground" : "border-border hover:border-primary/60 hover:bg-accent"}`}>
                <ItemIcon name={s.label} categoryId={cat.id} keys={[directoryKey(cat.id, s.id)]} className="size-4 text-primary" />
                <span className="min-w-0 truncate">{s.label}</span>
              </button>
            );
          })}
        </div>
      </fieldset>
    )}
    {sub?.items?.length ? (
      <fieldset className="grid gap-1.5">
        <legend className="mb-1.5 text-sm font-medium">Specific type <span className="font-normal text-muted-foreground">(optional)</span></legend>
        <div className="flex flex-wrap gap-1.5">
          {sub.items.map((it) => {
            const on = value.industry_item === it;
            return (
              <button key={it} type="button" aria-pressed={on} onClick={() => onChange({ industry_item: on ? null : it })}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors ${on ? "border-primary bg-primary/10" : "border-border hover:border-primary/60 hover:bg-accent"}`}>
                <ItemIcon name={it} categoryId={cat?.id} keys={cat && sub ? [directoryKey(cat.id, sub.id, it)] : []} className="size-3.5 text-primary" />{it}
              </button>
            );
          })}
        </div>
      </fieldset>
    ) : cat ? (
      <div className="grid gap-1.5 sm:max-w-sm"><Label htmlFor="industry-custom">Your own sub-type (optional)</Label>
        <Input id="industry-custom" maxLength={80} placeholder="e.g. Kerala-style tiffin centre" value={value.custom_subcategory} onChange={(e) => onChange({ custom_subcategory: e.target.value })} /></div>
    ) : null}
    {cat && <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><Badge variant="secondary"><CategoryIcon id={cat.id} className="mr-1 size-3.5" />{cat.label}</Badge>{sub && <Badge variant="secondary"><ItemIcon name={sub.label} categoryId={cat.id} keys={[directoryKey(cat.id, sub.id)]} className="mr-1 size-3.5" />{sub.label}</Badge>}{value.industry_item && <Badge variant="secondary"><ItemIcon name={value.industry_item} categoryId={cat.id} className="mr-1 size-3.5" />{value.industry_item}</Badge>}
      <Button type="button" size="sm" variant="ghost" className="h-6 px-1.5 text-xs" onClick={() => onChange({ industry_category: null, industry_subcategory: null, industry_item: null })}><X className="size-3" /> Clear</Button></div>}
    <Chips label="Business model" options={BUSINESS_MODELS} value={value.business_models} onChange={(v) => onChange({ business_models: v })} />
    <Chips label="How you operate" options={OPERATING_STRUCTURES} value={value.operating_structures} onChange={(v) => onChange({ operating_structures: v })} />
  </div>;
}

function HitIcon({ h }: { h: { categoryId: string; subId?: string | null; item?: string | null; subLabel?: string | null } }) {
  const name = h.item ?? h.subLabel;
  if (!name) return <CategoryIcon id={h.categoryId} className="size-4 shrink-0 text-primary" />;
  return <ItemIcon name={name} categoryId={h.categoryId} keys={h.subId ? [directoryKey(h.categoryId, h.subId, h.item ?? undefined)] : []} className="size-4 text-primary" />;
}
