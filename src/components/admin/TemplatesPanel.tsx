import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Plus, Search, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { BUSINESS_TYPES } from "@/lib/business-types";
import { defaultChecklist } from "@/lib/checklist-defaults";
import { INDUSTRY_CATEGORIES } from "@/lib/industry-directory.data";
import { findDuplicateHighlightLabels, getCategoryLibrary, HIGHLIGHT_GROUPS } from "@/lib/highlight-library";
import { CategoryIcon } from "@/components/icons/CategoryIcon";

/** Global checklist templates per category + read/audit browser for the 50-industry highlight library. */
export function TemplatesPanel() {
  const qc = useQueryClient();
  const [type, setType] = useState<string>(BUSINESS_TYPES[0]!.id);
  const [label, setLabel] = useState("");
  const [section, setSection] = useState("Experience");
  const [libraryCat, setLibraryCat] = useState<string>(INDUSTRY_CATEGORIES[0]!.id);
  const [libraryGroup, setLibraryGroup] = useState<string>("all");
  const [librarySearch, setLibrarySearch] = useState("");

  const key = ["templates", type];
  const { data = [], isLoading, error, refetch } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error } = await supabase.from("checklist_templates").select("id, section, label, enabled, position").eq("business_type", type).order("position");
      if (error) throw error;
      return data;
    },
  });
  const run = useMutation({
    mutationFn: async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
      const { error } = await fn();
      if (error) throw new Error(error.message);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
    onError: () => toast.error("Couldn't save the template"),
  });

  function add(items: Array<string | { label: string; section: string }>) {
    const existing = new Set(data.map((d) => d.label.toLowerCase()));
    const rows = items
      .map((item) => (typeof item === "string" ? { label: item.trim(), section: section.trim() || "Experience" } : { label: item.label.trim(), section: item.section.trim() || "Experience" }))
      .filter((row) => row.label && !existing.has(row.label.toLowerCase()))
      .map((row, i) => ({ business_type: type, section: row.section.slice(0, 60), label: row.label.slice(0, 100), position: (data.at(-1)?.position ?? 0) + i + 1 }));
    if (!rows.length) { toast.info("Nothing new to add"); return; }
    run.mutate(() => supabase.from("checklist_templates").insert(rows), {
      onSuccess: () => toast.success(`Added ${rows.length} template option${rows.length === 1 ? "" : "s"}`),
    });
    setLabel("");
  }

  const libraryItems = useMemo(() => getCategoryLibrary(libraryCat, null), [libraryCat]);
  const duplicates = useMemo(() => findDuplicateHighlightLabels(libraryItems), [libraryItems]);
  const filteredLibrary = useMemo(() => {
    const q = librarySearch.trim().toLowerCase();
    return libraryItems.filter(
      (item) =>
        (libraryGroup === "all" || item.section === libraryGroup) &&
        (!q || item.label.toLowerCase().includes(q) || item.section.toLowerCase().includes(q)),
    );
  }, [libraryItems, libraryGroup, librarySearch]);

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <div className="glass grid gap-4 rounded-2xl p-5">
        <div>
          <h2 className="text-lg font-semibold">Checklist templates</h2>
          <p className="text-sm text-muted-foreground">Starter options per category. Owners add them with “Add starter options”; existing business lists are never overwritten.</p>
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[220px_minmax(0,1fr)_160px_auto] sm:items-end">
          <div className="grid min-w-0 gap-1.5">
            <Label>Category</Label>
            <Select value={type} onValueChange={setType}>
              <SelectTrigger className="w-full min-w-0 [&>span]:inline-flex [&>span]:items-center [&>span]:gap-2"><SelectValue /></SelectTrigger>
              <SelectContent>{BUSINESS_TYPES.map((t) => <SelectItem key={t.id} value={t.id}><span className="inline-flex min-w-0 items-center gap-2"><CategoryIcon id={t.id} className="size-4 shrink-0 text-primary" /><span className="truncate">{t.label}</span></span></SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="grid min-w-0 gap-1.5"><Label htmlFor="tp-label">Option</Label><Input id="tp-label" maxLength={100} value={label} onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add([label])} /></div>
          <div className="grid min-w-0 gap-1.5"><Label htmlFor="tp-sec">Section</Label><Input id="tp-sec" maxLength={60} value={section} onChange={(e) => setSection(e.target.value)} /></div>
          <Button variant="hero" className="w-full sm:w-auto" onClick={() => add([label])}><Plus /> Add</Button>
        </div>
        {error ? (
          <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
            <span>{error instanceof Error ? error.message : "Templates could not be loaded."}</span>
            <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
          </div>
        ) : data.length === 0 && !isLoading && (
          <Button variant="glass" className="justify-self-start" onClick={() => add(defaultChecklist(type))}><Sparkles /> Fill with suggested options</Button>
        )}
        <ul className="grid gap-1.5">
          {data.map((t) => (
              <li key={t.id} className="flex min-w-0 items-center gap-3 rounded-xl border border-border px-3 py-2 text-sm">
                <Switch className="shrink-0" checked={t.enabled} aria-label={`Enable ${t.label}`} onCheckedChange={(v) => run.mutate(() => supabase.from("checklist_templates").update({ enabled: v }).eq("id", t.id))} />
                <span className={`min-w-0 flex-1 break-words ${t.enabled ? "" : "text-muted-foreground line-through"}`}>{t.label}</span>
                <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">{t.section}</span>
                <Button size="icon" variant="ghost" className="size-8 shrink-0" aria-label={`Delete ${t.label}`} onClick={() => run.mutate(() => supabase.from("checklist_templates").delete().eq("id", t.id))}><Trash2 /></Button>
              </li>
          ))}
        </ul>
      </div>

      <div className="glass grid gap-4 rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-semibold">Universal highlight library (50 industries)</h3>
            <p className="text-sm text-muted-foreground">Browse built-in industry highlights, check duplicates, and copy any option into the selected business-type template above.</p>
          </div>
          <Badge variant="outline">{INDUSTRY_CATEGORIES.length} industries · {libraryItems.length} highlights</Badge>
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_220px_200px]">
          <div className="grid min-w-0 gap-1.5">
            <Label>Industry</Label>
            <Select value={libraryCat} onValueChange={setLibraryCat}>
              <SelectTrigger className="w-full min-w-0"><SelectValue /></SelectTrigger>
              <SelectContent>
                {INDUSTRY_CATEGORIES.map((c) => (
                  <SelectItem key={c.id} value={c.id}>{c.number}. {c.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid min-w-0 gap-1.5">
            <Label>Attribute group</Label>
            <Select value={libraryGroup} onValueChange={setLibraryGroup}>
              <SelectTrigger className="w-full min-w-0"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All groups</SelectItem>
                {HIGHLIGHT_GROUPS.map((g) => (
                  <SelectItem key={g} value={g}>{g}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid min-w-0 gap-1.5">
            <Label htmlFor="lib-search">Filter</Label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" aria-hidden />
              <Input id="lib-search" className="pl-8" placeholder="Search highlights…" value={librarySearch} onChange={(e) => setLibrarySearch(e.target.value)} />
            </div>
          </div>
        </div>
        {duplicates.length > 0 && (
          <p role="alert" className="alert-clear-error flex items-center gap-2 rounded-lg border px-3 py-2 text-xs">
            <AlertTriangle className="size-4 shrink-0 text-destructive" aria-hidden />
            Duplicate labels found: {duplicates.join(", ")}
          </p>
        )}
        <div className="flex flex-wrap gap-1.5">
          {filteredLibrary.length === 0 ? (
            <p className="text-xs text-muted-foreground">No matching highlights in this filter.</p>
          ) : (
            filteredLibrary.map((item) => (
              <button
                key={item.id}
                type="button"
                title={`Copy "${item.label}" (${item.section}) into template`}
                onClick={() => add([{ label: item.label, section: item.section }])}
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-xs hover:border-primary/50 hover:bg-primary/5"
              >
                <Plus className="size-3 text-primary" aria-hidden />
                <span>{item.label}</span>
                <span className="text-[10px] text-muted-foreground">· {item.section}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
