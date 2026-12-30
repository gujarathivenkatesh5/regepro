// Master Admin: show/hide, rename and reorder the 50 business categories. Sub-categories come from the
// directory; businesses can add their own sub-type without changing the global list.
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Loader2, RotateCcw, Save, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { SectionCard } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import { useCategorySettings } from "@/components/manage/IndustryPicker";
import { applyCategorySettings, BUSINESS_MODELS, OPERATING_STRUCTURES } from "@/lib/industry-directory";
import { getBusinessType } from "@/lib/business-types";
import { errorMessage } from "@/lib/db";
import { CategoryIcon } from "@/components/icons/CategoryIcon";

export function IndustryCategoriesPanel() {
  const qc = useQueryClient();
  const settings = useCategorySettings();
  const list = useMemo(() => applyCategorySettings(settings.data ?? [], { includeHidden: true }), [settings.data]);
  const [q, setQ] = useState("");
  const [names, setNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const shown = list.filter((c) => !q.trim() || c.label.toLowerCase().includes(q.trim().toLowerCase()) || c.subcategories.some((s) => s.label.toLowerCase().includes(q.trim().toLowerCase())));

  async function save(id: string, patch: { enabled?: boolean; label?: string | null; position?: number | null }) {
    setBusy(id);
    const cur = settings.data?.find((s) => s.category_id === id);
    const row = { category_id: id, enabled: cur?.enabled ?? true, label: cur?.label ?? null, position: cur?.position ?? null, ...patch, updated_at: new Date().toISOString() };
    const { error } = await supabase.from("industry_category_settings").upsert(row);
    setBusy(null);
    if (error) toast.error(errorMessage(error)); else { toast.success("Saved"); void qc.invalidateQueries({ queryKey: ["industry-category-settings"] }); }
  }
  async function move(index: number, dir: -1 | 1) {
    const other = list[index + dir]; const me = list[index];
    if (!other || !me) return;
    setBusy(me.id);
    // Write explicit positions for the whole list so the order is stable.
    const order = [...list]; order[index] = other; order[index + dir] = me;
    const rows = order.map((c, i) => { const cur = settings.data?.find((s) => s.category_id === c.id); return { category_id: c.id, enabled: cur?.enabled ?? true, label: cur?.label ?? null, position: i + 1, updated_at: new Date().toISOString() }; });
    const { error } = await supabase.from("industry_category_settings").upsert(rows);
    setBusy(null);
    if (error) toast.error(errorMessage(error)); else void qc.invalidateQueries({ queryKey: ["industry-category-settings"] });
  }

  return <div className="grid min-w-0 grid-cols-1 gap-4">
    <SectionCard title={`Business categories (${list.filter((c) => c.enabled).length} of ${list.length} shown)`} description="These appear in business setup. Hidden categories stay on businesses that already use them. Each category uses a base type for suggested staff roles, departments, services and menu.">
      <div className="relative mb-3 max-w-sm"><Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input aria-label="Search categories" className="pl-8" placeholder="Search categories or sub-categories" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {settings.isLoading ? <Loader2 className="animate-spin" /> : settings.error ? <p className="text-sm text-destructive">{errorMessage(settings.error)}</p> : (
        <ul className="divide-y divide-border rounded-xl border border-border">{shown.map((c) => {
          const index = list.findIndex((x) => x.id === c.id);
          const name = names[c.id] ?? c.label;
          return <li key={c.id} className="grid gap-2 p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <CategoryIcon id={c.id} className="size-5 shrink-0 text-primary" />
              <Input aria-label={`Name for ${c.defaultLabel}`} className="h-8 min-w-48 flex-1" maxLength={100} value={name} onChange={(e) => setNames({ ...names, [c.id]: e.target.value })} />
              {name.trim() && name.trim() !== c.label && <Button size="sm" variant="glass" disabled={busy === c.id} onClick={() => save(c.id, { label: name.trim() === c.defaultLabel ? null : name.trim() })}><Save /> Save name</Button>}
              {c.label !== c.defaultLabel && <Button size="sm" variant="ghost" disabled={busy === c.id} onClick={() => { setNames({ ...names, [c.id]: c.defaultLabel }); void save(c.id, { label: null }); }}><RotateCcw /> Original</Button>}
              <Button size="icon" variant="ghost" className="size-8" aria-label="Move up" disabled={!!busy || index === 0 || !!q} onClick={() => move(index, -1)}><ArrowUp className="size-4" /></Button>
              <Button size="icon" variant="ghost" className="size-8" aria-label="Move down" disabled={!!busy || index === list.length - 1 || !!q} onClick={() => move(index, 1)}><ArrowDown className="size-4" /></Button>
              <label className="flex items-center gap-2 text-xs"><Switch checked={c.enabled} disabled={busy === c.id} onCheckedChange={(v) => save(c.id, { enabled: v })} aria-label={`Show ${c.label}`} />{c.enabled ? "Shown" : "Hidden"}</label>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>{c.subcategories.length} sub-categories · based on {getBusinessType(c.baseType).label}</span>
              <Button size="sm" variant="ghost" className="min-h-6 px-1.5 text-xs" onClick={() => setOpen(open === c.id ? null : c.id)}>{open === c.id ? "Hide list" : "See sub-categories"}</Button>
            </div>
            {open === c.id && <ul className="grid gap-1 pl-7 text-xs sm:grid-cols-2">{c.subcategories.map((s) => <li key={s.id}><span className="font-medium text-foreground">{s.label}</span>{s.items?.length ? <span className="text-muted-foreground"> — {s.items.join(", ")}</span> : null}</li>)}</ul>}
          </li>;
        })}</ul>
      )}
    </SectionCard>
    <SectionCard title="Business models and operating structures" description="Every business can pick any number of these in setup.">
      <p className="text-xs font-medium">Business models ({BUSINESS_MODELS.length})</p><p className="mb-2 text-xs text-muted-foreground">{BUSINESS_MODELS.join(" · ")}</p>
      <p className="text-xs font-medium">Operating structures ({OPERATING_STRUCTURES.length})</p><p className="text-xs text-muted-foreground">{OPERATING_STRUCTURES.join(" · ")}</p>
    </SectionCard>
  </div>;
}
