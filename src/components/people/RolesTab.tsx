import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SectionCard, SimpleSelect } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { PERMISSIONS, ROLE_PRESETS, type RolePreset } from "@/lib/people-rules";
import { usePeopleRefs } from "./usePeopleRefs";

type Role = Tables<"business_roles">;
const LABEL = Object.fromEntries(PERMISSIONS.map((p) => [p.key, p.label])) as Record<string, string>;

export function RolesTab({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const { data, isLoading } = usePeopleRefs(businessId);
  const [form, setForm] = useState<{ name: string; description: string; scope: string; permissions: string[] } | null>(null);
  const [editing, setEditing] = useState<Role | null>(null);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ["people-refs", businessId] });

  async function addPreset(p: RolePreset) {
    setBusy(true);
    const { error } = await supabase.from("business_roles").insert({
      business_id: businessId,
      name: p.name,
      description: p.description,
      scope: p.scope,
      permissions: p.permissions,
      preset_key: p.key,
    });
    setBusy(false);
    if (error) {
      toast.error(error.message.includes("duplicate") ? `${p.name} already exists` : error.message);
      return;
    }
    toast.success(`Added ${p.name}`);
    refresh();
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!form?.name.trim()) { toast.error("Enter the role name"); return; }
    setBusy(true);
    const values = { name: form.name.trim(), description: form.description.trim(), scope: form.scope, permissions: form.permissions };
    const res = editing
      ? await supabase.from("business_roles").update(values).eq("id", editing.id)
      : await supabase.from("business_roles").insert({ ...values, business_id: businessId });
    setBusy(false);
    if (res.error) { toast.error(res.error.message.includes("duplicate") ? "A role with that name already exists" : res.error.message); return; }
    toast.success("Role saved");
    setForm(null);
    refresh();
  }

  async function remove(r: Role) {
    if (!confirm(`Delete the role "${r.name}"? People with it keep self-service access only.`)) return;
    const { error } = await supabase.from("business_roles").delete().eq("id", r.id);
    if (error) toast.error(error.message); else { toast.success("Role deleted"); refresh(); }
  }

  async function toggleActive(r: Role & { is_active?: boolean }) {
    const next = r.is_active === false;
    const { error } = await supabase.from("business_roles").update({ is_active: next }).eq("id", r.id);
    if (error) toast.error(error.message); else { toast.success(next ? "Role activated" : "Role deactivated"); refresh(); }
  }

  if (isLoading || !data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const modules = [...new Set(PERMISSIONS.map((p) => p.module))];

  return (
    <>
      <SectionCard
        title="Roles & permissions"
        description="Ready-made roles you can edit, plus your own. Every person can always see their own attendance, leave and shift. Owners and managers can do everything."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setPresetsOpen(true)}>
              <Plus /> Add role preset
            </Button>
            <Button
              variant="hero"
              size="sm"
              onClick={() => {
                setEditing(null);
                setForm({ name: "", description: "", scope: "business", permissions: [] });
              }}
            >
              <Plus /> New role
            </Button>
          </div>
        }
      >
        <ul className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2">
          {data.roles.map((r) => (
            <li key={r.id} className="min-w-0 overflow-hidden rounded-xl border border-border p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold break-words">{r.name}</p>
                  <p className="text-sm text-muted-foreground break-words">{r.description || "No description"}</p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-1">
                  {r.preset_key && <Badge variant="outline" className="whitespace-nowrap">Ready-made</Badge>}
                  {r.scope === "branch" && <Badge variant="secondary" className="whitespace-nowrap">Own branch only</Badge>}
                </div>
              </div>
              <ul className="mt-2 flex min-w-0 flex-wrap gap-1.5">
                {r.permissions.length === 0 ? <li className="text-xs text-muted-foreground">Self-service only</li> :
                  r.permissions.map((p) => <li key={p} className="max-w-full"><Badge variant="secondary" className="max-w-full whitespace-normal break-words text-left font-normal leading-snug">{LABEL[p] ?? p}</Badge></li>)}
              </ul>
              <div className="mt-3 flex flex-wrap gap-1">
                <Button size="sm" variant="ghost" onClick={() => { setEditing(r); setForm({ name: r.name, description: r.description, scope: r.scope, permissions: r.permissions }); }}><Pencil /> Edit</Button>
                <Button size="sm" variant="ghost" onClick={() => { setEditing(null); setForm({ name: `${r.name} (Copy)`, description: r.description, scope: r.scope, permissions: [...r.permissions] }); }}>Duplicate</Button>
                <Button size="sm" variant="ghost" onClick={() => toggleActive(r as Role & { is_active?: boolean })}>{(r as Role & { is_active?: boolean }).is_active === false ? "Activate" : "Deactivate"}</Button>
                <Button size="sm" variant="ghost" onClick={() => remove(r)}><Trash2 /> Delete</Button>
              </div>
            </li>
          ))}
        </ul>
      </SectionCard>

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? `Edit ${editing.name}` : "New role"}</DialogTitle>
            <DialogDescription>Tick what people with this role may do. The server checks these on every action.</DialogDescription>
          </DialogHeader>
          {form && (
            <form id="role-form" onSubmit={save} className="grid gap-3">
              <div className="grid gap-1.5"><Label htmlFor="rl-name">Role name *</Label><Input id="rl-name" maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              <div className="grid gap-1.5"><Label htmlFor="rl-desc">Description</Label><Input id="rl-desc" maxLength={200} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
              <SimpleSelect id="rl-scope" label="Applies to" value={form.scope} onChange={(v) => setForm({ ...form, scope: v })}
                options={[{ value: "business", label: "The whole business" }, { value: "branch", label: "Only the person's own branch" }]} />
              {modules.map((m) => (
                <fieldset key={m} className="grid gap-2 rounded-xl border border-border p-3">
                  <legend className="px-1 text-sm font-medium">{m}</legend>
                  {PERMISSIONS.filter((p) => p.module === m).map((p) => (
                    <label key={p.key} className="flex items-center gap-2 text-sm">
                      <Checkbox checked={form.permissions.includes(p.key)} onCheckedChange={(c) => setForm({
                        ...form, permissions: c ? [...form.permissions, p.key] : form.permissions.filter((x) => x !== p.key),
                      })} />
                      {p.label}
                    </label>
                  ))}
                </fieldset>
              ))}
            </form>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setForm(null)}>Cancel</Button>
            <Button type="submit" form="role-form" variant="hero" disabled={busy}>{busy && <Loader2 className="animate-spin" />} Save role</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={presetsOpen} onOpenChange={setPresetsOpen}>
        <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Ready-made operational role presets</DialogTitle>
            <DialogDescription>
              Add industry-ready staff dashboards (Kitchen KOT, Bar BOT, Waiter, Cashier, Delivery, Front Desk, Housekeeping, Technician, Warehouse, Shoot Coordinator) in one click.
            </DialogDescription>
          </DialogHeader>
          <ul className="grid gap-2 sm:grid-cols-2">
            {ROLE_PRESETS.map((p) => {
              const exists = data.roles.some(
                (r) => r.preset_key === p.key || r.name.toLowerCase() === p.name.toLowerCase(),
              );
              return (
                <li key={p.key} className="flex flex-col justify-between gap-2 rounded-xl border border-border p-3 text-sm">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold">{p.name}</p>
                      <Badge variant="outline" className="text-[10px]">
                        {p.scope === "branch" ? "Branch" : "All"}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{p.description}</p>
                  </div>
                  <Button
                    size="sm"
                    variant={exists ? "ghost" : "hero"}
                    disabled={exists || busy}
                    onClick={() => void addPreset(p)}
                  >
                    {exists ? "Already added" : "Add role"}
                  </Button>
                </li>
              );
            })}
          </ul>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPresetsOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
