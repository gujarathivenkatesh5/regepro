import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { BUSINESS_TYPES } from "@/lib/business-types";
import { defaultChecklist } from "@/lib/checklist-defaults";
import { CategoryIcon } from "@/components/icons/CategoryIcon";

/** Global checklist templates per category. Owners copy them into their own list only when they choose to. */
export function TemplatesPanel() {
  const qc = useQueryClient();
  const [type, setType] = useState<string>(BUSINESS_TYPES[0]!.id);
  const [label, setLabel] = useState("");
  const [section, setSection] = useState("Experience");
  const key = ["templates", type];
  const { data = [], isLoading } = useQuery({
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

  function add(labels: string[]) {
    const existing = new Set(data.map((d) => d.label.toLowerCase()));
    const rows = labels.map((l) => l.trim()).filter((l) => l && !existing.has(l.toLowerCase()))
      .map((l, i) => ({ business_type: type, section: section.trim() || "Experience", label: l.slice(0, 100), position: (data.at(-1)?.position ?? 0) + i + 1 }));
    if (!rows.length) { toast.info("Nothing new to add"); return; }
    run.mutate(() => supabase.from("checklist_templates").insert(rows));
    setLabel("");
  }

  return (
    <div className="glass grid gap-4 rounded-2xl p-5">
      <div>
        <h2 className="text-lg font-semibold">Checklist templates</h2>
        <p className="text-sm text-muted-foreground">Starter options per category. Owners add them with “Add starter options”; existing business lists are never overwritten.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-[220px_1fr_160px_auto] sm:items-end">
        <div className="grid gap-1.5">
          <Label>Category</Label>
          <Select value={type} onValueChange={setType}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{BUSINESS_TYPES.map((t) => <SelectItem key={t.id} value={t.id}><CategoryIcon id={t.id} className="size-4 text-primary" /> {t.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5"><Label htmlFor="tp-label">Option</Label><Input id="tp-label" maxLength={100} value={label} onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add([label])} /></div>
        <div className="grid gap-1.5"><Label htmlFor="tp-sec">Section</Label><Input id="tp-sec" maxLength={60} value={section} onChange={(e) => setSection(e.target.value)} /></div>
        <Button variant="hero" onClick={() => add([label])}><Plus /> Add</Button>
      </div>
      {data.length === 0 && !isLoading && (
        <Button variant="glass" className="justify-self-start" onClick={() => add(defaultChecklist(type))}><Sparkles /> Fill with suggested options</Button>
      )}
      <ul className="grid gap-1.5">
        {data.map((t) => (
          <li key={t.id} className="flex items-center gap-3 rounded-xl border border-border px-3 py-2 text-sm">
            <Switch checked={t.enabled} aria-label={`Enable ${t.label}`} onCheckedChange={(v) => run.mutate(() => supabase.from("checklist_templates").update({ enabled: v }).eq("id", t.id))} />
            <span className={`flex-1 ${t.enabled ? "" : "text-muted-foreground line-through"}`}>{t.label}</span>
            <span className="text-xs text-muted-foreground">{t.section}</span>
            <Button size="icon" variant="ghost" className="size-8" aria-label={`Delete ${t.label}`} onClick={() => run.mutate(() => supabase.from("checklist_templates").delete().eq("id", t.id))}><Trash2 /></Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
