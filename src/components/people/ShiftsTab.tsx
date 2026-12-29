import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, LocateFixed, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SectionCard, SimpleSelect } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { can, COMMON_TIMEZONES, WEEKDAYS, type PermissionSet } from "@/lib/people-rules";
import { cn } from "@/lib/utils";
import { nameOf, usePeopleRefs } from "./usePeopleRefs";
import { invalidateBusinessConfig } from "@/lib/config-sync";

type Shift = Tables<"shifts">;
const WHOLE = "__whole__";
const blank = { name: "", branch_id: WHOLE, start_time: "09:00", end_time: "18:00", grace_minutes: "10", weekdays: [1, 2, 3, 4, 5, 6] };

export function ShiftsTab({ businessId, perms, timezone, myBranchId = null }: { businessId: string; perms: PermissionSet; timezone: string; myBranchId?: string | null }) {
  const qc = useQueryClient();
  const { data, isLoading, error, refetch } = usePeopleRefs(businessId);
  const [form, setForm] = useState<typeof blank | null>(null);
  const [editing, setEditing] = useState<Shift | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["people-refs", businessId] });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
  };
  const manage = can(perms, "shifts.manage");

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!form?.name.trim()) { toast.error("Enter the shift name"); return; }
    if (form.weekdays.length === 0) { toast.error("Pick at least one day"); return; }
    const values = {
      name: form.name.trim(), branch_id: form.branch_id === WHOLE ? null : form.branch_id, start_time: form.start_time, end_time: form.end_time,
      grace_minutes: Math.min(180, Math.max(0, Number(form.grace_minutes) || 0)), weekdays: [...form.weekdays].sort(),
    };
    setBusy(true);
    const res = editing ? await supabase.from("shifts").update(values).eq("id", editing.id) : await supabase.from("shifts").insert({ ...values, business_id: businessId });
    setBusy(false);
    if (res.error) { toast.error(res.error.message); return; }
    toast.success("Shift saved");
    setForm(null);
    refresh();
  }

  async function toggle(s: Shift) {
    const { error } = await supabase.from("shifts").update({ is_active: !s.is_active }).eq("id", s.id);
    if (error) toast.error(error.message); else refresh();
  }
  async function remove(s: Shift) {
    if (!confirm(`Delete the shift "${s.name}"?`)) return;
    const { error } = await supabase.from("shifts").delete().eq("id", s.id);
    if (error) toast.error(error.message); else refresh();
  }
  async function changeTz(tz: string) {
    const { error } = await supabase.from("businesses").update({ timezone: tz }).eq("id", businessId);
    if (error) toast.error(error.message); else { toast.success("Time zone saved"); void invalidateBusinessConfig(qc, businessId, ["settings"]); }
  }

  if (error) {
    return (
      <div role="alert" className="glass flex flex-wrap items-center justify-between gap-2 rounded-2xl p-4 text-sm text-destructive">
        <span>Couldn&apos;t load shifts: {error instanceof Error ? error.message : "Unknown error"}</span>
        <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
      </div>
    );
  }
  if (isLoading || !data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const branchOptions = [{ value: WHOLE, label: "All branches" }, ...data.branches.filter((b) => perms.all || !myBranchId || b.id === myBranchId).map((b) => ({ value: b.id, label: b.name }))];

  return (
    <div className="space-y-6">
      {perms.all && (
        <SectionCard title="Time zone" description="Attendance days, late marks and the “today” view use this time zone.">
          <SimpleSelect id="tz" value={timezone} onChange={changeTz} className="max-w-xs"
            options={[...new Set([timezone, ...COMMON_TIMEZONES])].map((t) => ({ value: t, label: t }))} />
        </SectionCard>
      )}
      <SectionCard
        title="Shifts"
        description="A check-in after start time plus grace minutes is marked late (for review only)."
        actions={manage && <Button variant="hero" size="sm" onClick={() => { setEditing(null); setForm({ ...blank, branch_id: !perms.all && myBranchId ? myBranchId : WHOLE }); }}><Plus /> New shift</Button>}
      >
        {data.shifts.length === 0 ? <p className="text-sm text-muted-foreground">No shifts yet.</p> : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {data.shifts.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <div>
                  <p className="font-medium">{s.name} · {s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)}</p>
                  <p className="text-xs text-muted-foreground">{nameOf(data.branches, s.branch_id, "All branches")} · {s.weekdays.map((d) => WEEKDAYS[d]).join(", ")} · {s.grace_minutes} min grace</p>
                </div>
                {manage && <div className="flex items-center gap-1">
                  <Switch checked={s.is_active} onCheckedChange={() => toggle(s)} aria-label={`${s.name} active`} />
                  <Button size="icon" variant="ghost" aria-label={`Edit ${s.name}`} onClick={() => { setEditing(s); setForm({ name: s.name, branch_id: s.branch_id ?? WHOLE, start_time: s.start_time.slice(0, 5), end_time: s.end_time.slice(0, 5), grace_minutes: String(s.grace_minutes), weekdays: s.weekdays }); }}><Pencil /></Button>
                  <Button size="icon" variant="ghost" aria-label={`Delete ${s.name}`} onClick={() => remove(s)}><Trash2 /></Button>
                </div>}
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editing ? "Edit shift" : "New shift"}</DialogTitle><DialogDescription>Assign shifts to people on the Staff screen.</DialogDescription></DialogHeader>
          {form && (
            <form id="shift-form" onSubmit={save} className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="sh-name">Name *</Label><Input id="sh-name" maxLength={60} placeholder="e.g. Morning" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              <div className="grid gap-1.5"><Label htmlFor="sh-start">Starts</Label><Input id="sh-start" type="time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} /></div>
              <div className="grid gap-1.5"><Label htmlFor="sh-end">Ends</Label><Input id="sh-end" type="time" value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} /></div>
              <div className="grid gap-1.5"><Label htmlFor="sh-grace">Grace minutes</Label><Input id="sh-grace" type="number" min={0} max={180} value={form.grace_minutes} onChange={(e) => setForm({ ...form, grace_minutes: e.target.value })} /></div>
              <SimpleSelect id="sh-branch" label="Branch" value={form.branch_id} onChange={(v) => setForm({ ...form, branch_id: v })} options={branchOptions} />
              <div className="grid gap-1.5 sm:col-span-2">
                <Label>Days</Label>
                <div className="flex flex-wrap gap-1">
                  {WEEKDAYS.map((d, i) => (
                    <button key={d} type="button" aria-pressed={form.weekdays.includes(i)}
                      onClick={() => setForm({ ...form, weekdays: form.weekdays.includes(i) ? form.weekdays.filter((x) => x !== i) : [...form.weekdays, i] })}
                      className={cn("rounded-lg border px-3 py-1 text-sm", form.weekdays.includes(i) ? "border-primary bg-primary/15" : "border-border text-muted-foreground")}>{d}</button>
                  ))}
                </div>
              </div>
            </form>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setForm(null)}>Cancel</Button>
            <Button type="submit" form="shift-form" variant="hero" disabled={busy}>{busy && <Loader2 className="animate-spin" />} Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Reads the phone/computer location once. */
export function getPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) { reject(new Error("Location is not available on this device")); return; }
    navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  });
}

export function UseMyLocationButton({ onFix }: { onFix: (lat: number, lng: number) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button type="button" variant="glass" size="sm" disabled={busy} onClick={async () => {
      setBusy(true);
      try { const p = await getPosition(); onFix(Number(p.coords.latitude.toFixed(6)), Number(p.coords.longitude.toFixed(6))); toast.success("Location set"); }
      catch { toast.error("Couldn't read your location. Allow location access and try again."); }
      finally { setBusy(false); }
    }}>{busy ? <Loader2 className="animate-spin" /> : <LocateFixed />} Use my current location</Button>
  );
}
