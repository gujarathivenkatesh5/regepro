import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Check, Pencil, Plus, Sparkles, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { defaultChecklist } from "@/lib/checklist-defaults";
import { resolveDynamicAspects } from "@/lib/review-page-config";
import { checklistForServices, type ServiceItem } from "@/lib/review-rules";
import { ServiceIcon } from "@/components/icons/CategoryIcon";
import { invalidateBusinessConfig } from "@/lib/config-sync";
import { SectionCard } from "./shared";

type Item = { id: string; section: string; label: string; service_id: string | null; enabled: boolean; position: number };

/** Owner's experience checklist: sections, items, on/off, order, optional link to one service, customer preview. */
export function ChecklistTab({ businessId, businessType }: { businessId: string; businessType: string }) {
  const qc = useQueryClient();
  const key = ["checklist", businessId];
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [items, services, biz] = await Promise.all([
        supabase.from("checklist_items").select("id, section, label, service_id, enabled, position").eq("business_id", businessId).order("position"),
        supabase.from("business_services").select("id, name, emoji, description, service_type, service_category, sub_services, department_id").eq("business_id", businessId).order("position"),
        supabase.from("businesses").select("industry_category, industry_subcategory, industry_item, custom_subcategory").eq("id", businessId).maybeSingle(),
      ]);
      if (items.error) throw items.error;
      if (services.error) throw services.error;
      if (biz.error) throw biz.error;
      return { items: items.data as Item[], services: (services.data ?? []) as ServiceItem[], biz: biz.data };
    },
  });
  const items = useMemo(() => data?.items ?? [], [data?.items]);
  const services = useMemo(() => data?.services ?? [], [data?.services]);
  const sections = useMemo(() => [...new Set(items.map((i) => i.section))], [items]);

  const [label, setLabel] = useState("");
  const [section, setSection] = useState("Experience");
  const [newSection, setNewSection] = useState("");
  const [serviceId, setServiceId] = useState("all");
  const [editing, setEditing] = useState<{ id: string; label: string } | null>(null);
  const [renaming, setRenaming] = useState<{ from: string; to: string } | null>(null);
  const [previewService, setPreviewService] = useState<string[]>([]);

  const refresh = () => void invalidateBusinessConfig(qc, businessId, ["checklist"]);
  const run = useMutation({
    mutationFn: async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
      const { error } = await fn();
      if (error) throw new Error(error.message);
    },
    onSuccess: refresh,
    onError: () => toast.error("Couldn't save. Please try again."),
  });

  function add() {
    if (run.isPending) return;
    const l = label.trim();
    const sec = (newSection.trim() || section || "Experience").slice(0, 60);
    if (!l) { toast.error("Write the option first"); return; }
    if (items.some((i) => i.label.toLowerCase() === l.toLowerCase() && i.section === sec)) { toast.error("That option already exists"); return; }
    run.mutate(
      () =>
        supabase.from("checklist_items").insert({
          business_id: businessId, label: l.slice(0, 100), section: sec,
          service_id: serviceId === "all" ? null : serviceId,
          position: (items.at(-1)?.position ?? 0) + 1,
        }),
      {
        onSuccess: () => {
          setLabel("");
          setNewSection("");
          setSection(sec);
        },
      },
    );
  }

  async function addStarters() {
    if (run.isPending) return;
    const { data: tpl, error: tplErr } = await supabase.from("checklist_templates").select("section, label").eq("business_type", businessType).eq("enabled", true).order("position");
    if (tplErr) { toast.error("Couldn't load starter templates. Please try again."); return; }
    const source = tpl?.length ? tpl : defaultChecklist(businessType).map((l) => ({ section: "Experience", label: l }));
    const existing = new Set(items.map((i) => i.label.toLowerCase()));
    const rows = source.filter((t) => !existing.has(t.label.toLowerCase())).map((t, i) => ({
      business_id: businessId, section: t.section, label: t.label, position: (items.at(-1)?.position ?? 0) + i + 1,
    }));
    if (!rows.length) { toast.info("All starter options are already in your list"); return; }
    run.mutate(() => supabase.from("checklist_items").insert(rows), { onSuccess: () => toast.success(`Added ${rows.length} options`) });
  }

  function move(item: Item, dir: -1 | 1) {
    if (run.isPending) return;
    const sectionItems = items.filter((i) => i.section === item.section);
    const idx = sectionItems.findIndex((i) => i.id === item.id);
    const other = sectionItems[idx + dir];
    if (!other) return;
    run.mutate(async () => {
      const a = await supabase.from("checklist_items").update({ position: other.position }).eq("id", item.id).eq("business_id", businessId);
      if (a.error) return a;
      return supabase.from("checklist_items").update({ position: item.position === other.position ? other.position + dir : item.position }).eq("id", other.id).eq("business_id", businessId);
    });
  }

  const preview = checklistForServices(items, previewService);
  const autoPreview = useMemo(
    () =>
      resolveDynamicAspects({
        businessType,
        industryCategory: data?.biz?.industry_category,
        industrySubcategory: data?.biz?.industry_subcategory,
        industryItem: data?.biz?.industry_item,
        customSubcategory: data?.biz?.custom_subcategory,
        selectedServices: services.filter((s) => previewService.includes(s.id)),
        ownerChecklist: preview,
        maxItems: 24,
      }),
    [businessType, data?.biz, services, previewService, preview],
  );

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <SectionCard
        title="Review checklist"
        description="Options customers can tick about their visit. Nothing is pre-selected for them."
        actions={<Button variant="glass" size="sm" disabled={run.isPending} onClick={() => void addStarters()}><Sparkles /> Add starter options</Button>}
      >
        <div className="grid min-w-0 grid-cols-1 gap-4">

        <div className="grid gap-3 rounded-xl border border-border p-3 sm:grid-cols-2">
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="cl-label">New option</Label>
            <Input id="cl-label" maxLength={100} placeholder="e.g. Fair pricing" value={label} onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
          </div>
          <div className="grid gap-1.5">
            <Label>Section</Label>
            <Select value={section} onValueChange={setSection}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {[...new Set(["Experience", ...sections])].map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
              </SelectContent>
            </Select>
            <Input maxLength={60} placeholder="…or type a new section" value={newSection} onChange={(e) => setNewSection(e.target.value)} aria-label="New section name" />
          </div>
          <div className="grid gap-1.5">
            <Label>Show for</Label>
            <Select value={serviceId} onValueChange={setServiceId}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All services</SelectItem>
                {services.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <Button variant="hero" className="sm:col-span-2 justify-self-start" onClick={add} disabled={run.isPending}><Plus /> Add option</Button>
        </div>

        {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
        {isError && (
          <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
            <span>Couldn't load your checklist items.</span>
            <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
          </div>
        )}
        {!isLoading && !isError && items.length === 0 && <p className="text-sm text-muted-foreground">No options yet. Add your own or press “Add starter options”.</p>}

        {sections.map((sec) => {
          const sectionItems = items.filter((i) => i.section === sec);
          return (
          <div key={sec} className="grid gap-2">
            <div className="flex items-center gap-2">
              {renaming?.from === sec ? (
                <>
                  <Input className="h-8 max-w-60" maxLength={60} value={renaming.to} onChange={(e) => setRenaming({ from: sec, to: e.target.value })} aria-label="Section name" />
                  <Button size="icon" variant="ghost" aria-label="Save section name" disabled={run.isPending} onClick={() => {
                    const to = renaming.to.trim();
                    if (to && to !== sec) {
                      run.mutate(() => supabase.from("checklist_items").update({ section: to }).eq("business_id", businessId).eq("section", sec), { onSuccess: () => setRenaming(null) });
                    } else {
                      setRenaming(null);
                    }
                  }}><Check /></Button>
                  <Button size="icon" variant="ghost" aria-label="Cancel" onClick={() => setRenaming(null)}><X /></Button>
                </>
              ) : (
                <>
                  <h3 className="text-sm font-semibold">{sec}</h3>
                  <Button size="icon" variant="ghost" className="size-7" aria-label={`Rename section ${sec}`} onClick={() => setRenaming({ from: sec, to: sec })}><Pencil className="size-3.5" /></Button>
                </>
              )}
            </div>
            <ul className="divide-y divide-border/60 rounded-xl border border-border/70 bg-surface-alt/30">
              {sectionItems.map((i, idx) => (
                <li key={i.id} className="flex flex-wrap items-center gap-3 px-3.5 py-2.5 text-sm sm:flex-nowrap">
                  <Switch checked={i.enabled} className="shrink-0" aria-label={`Show ${i.label}`} onCheckedChange={(v) => run.mutate(() => supabase.from("checklist_items").update({ enabled: v }).eq("id", i.id).eq("business_id", businessId))} />
                  {editing?.id === i.id ? (
                    <Input className="h-8 min-w-0 flex-1" maxLength={100} value={editing.label} onChange={(e) => setEditing({ id: i.id, label: e.target.value })} aria-label="Option text"
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && editing.label.trim() && !run.isPending) {
                          const next = editing.label.trim();
                          run.mutate(() => supabase.from("checklist_items").update({ label: next }).eq("id", i.id).eq("business_id", businessId), { onSuccess: () => setEditing(null) });
                        }
                      }} />
                  ) : (
                    <span className={`min-w-0 flex-1 break-words leading-snug ${i.enabled ? "" : "text-muted-foreground line-through"}`}>
                      {i.label}
                      {i.service_id && <span className="ml-2 text-xs text-muted-foreground">· {services.find((s) => s.id === i.service_id)?.name ?? "service"}</span>}
                    </span>
                  )}
                  <div className="flex shrink-0 items-center gap-0.5">
                    {editing?.id === i.id ? (
                      <Button size="icon" variant="ghost" className="size-8" aria-label="Save" disabled={run.isPending} onClick={() => {
                        const next = editing.label.trim();
                        if (next) run.mutate(() => supabase.from("checklist_items").update({ label: next }).eq("id", i.id).eq("business_id", businessId), { onSuccess: () => setEditing(null) });
                        else setEditing(null);
                      }}><Check /></Button>
                    ) : (
                      <Button size="icon" variant="ghost" className="size-8" aria-label={`Edit ${i.label}`} onClick={() => setEditing({ id: i.id, label: i.label })}><Pencil /></Button>
                    )}
                    <Button size="icon" variant="ghost" className="size-8" aria-label="Move up" disabled={run.isPending || idx === 0} onClick={() => move(i, -1)}><ArrowUp /></Button>
                    <Button size="icon" variant="ghost" className="size-8" aria-label="Move down" disabled={run.isPending || idx === sectionItems.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Button>
                    <Button size="icon" variant="ghost" className="size-8 text-destructive hover:bg-destructive/10 hover:text-destructive" aria-label={`Delete ${i.label}`} disabled={run.isPending} onClick={() => run.mutate(() => supabase.from("checklist_items").delete().eq("id", i.id).eq("business_id", businessId))}><Trash2 /></Button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
          );
        })}
        </div>
      </SectionCard>

      <aside className="glass grid content-start gap-3 rounded-2xl p-5">
        <h3 className="font-semibold">Customer preview</h3>
        <p className="text-xs text-muted-foreground">Pick services as a customer would to see which options appear.</p>
        <div className="flex flex-wrap gap-1.5">
          {services.map((s) => {
            const on = previewService.includes(s.id);
            return (
              <button key={s.id} type="button" aria-pressed={on}
                onClick={() => setPreviewService((c) => (on ? c.filter((x) => x !== s.id) : [...c, s.id]))}
                className={`rounded-full border px-2.5 py-1 text-xs ${on ? "border-primary bg-primary/15" : "border-border text-muted-foreground"}`}>
                <ServiceIcon name={s.name} className="mr-1 size-3.5" />{s.name}
              </button>
            );
          })}
        </div>
        <div className="border-t border-border pt-3">
          {preview.length === 0 && autoPreview.length === 0 ? (
            <p className="text-xs text-muted-foreground">No options shown.</p>
          ) : (
            <>
              {[...new Set(preview.map((p) => p.section))].map((sec) => (
                <div key={sec} className="mb-2">
                  <p className="mb-1 text-xs font-medium">{sec}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {preview.filter((p) => p.section === sec).map((p) => (
                      <span key={p.id} className="rounded-full border border-border bg-secondary/40 px-2.5 py-1 text-xs">{p.label}</span>
                    ))}
                  </div>
                </div>
              ))}
              {autoPreview.length > 0 && (
                <div className="mt-3 border-t border-dashed border-border/80 pt-2.5">
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Auto industry highlights ({autoPreview.length})
                  </p>
                  {[...new Set(autoPreview.map((p) => p.section))].map((sec) => (
                    <div key={sec} className="mb-2">
                      <p className="mb-1 text-[11px] font-medium text-muted-foreground">{sec}</p>
                      <div className="flex flex-wrap gap-1">
                        {autoPreview.filter((p) => p.section === sec).map((p) => (
                          <span key={p.id} className="rounded-full border border-primary/25 bg-primary/5 px-2 py-0.5 text-[11px]">{p.label}</span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
