import { useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Clock, Copy, Loader2, LocateFixed, Pencil, Plus, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SectionCard, SimpleSelect } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { can, COMMON_TIMEZONES, timeToMinutes, WEEKDAYS, type PermissionSet } from "@/lib/people-rules";
import { cn } from "@/lib/utils";
import { nameOf, usePeopleRefs } from "./usePeopleRefs";
import { invalidateBusinessConfig } from "@/lib/config-sync";

type Shift = Tables<"shifts">;
type ShiftStaffRow = Pick<Tables<"staff_members">, "id" | "full_name" | "shift_id" | "status">;
const WHOLE = "__whole__";
const MON_TO_SUN = [1, 2, 3, 4, 5, 6, 0] as const;
const blank = { name: "", branch_id: WHOLE, start_time: "09:00", end_time: "18:00", grace_minutes: "10", weekdays: [1, 2, 3, 4, 5, 6] };

function shiftDuration(start: string, end: string): { label: string; overnight: boolean } {
  const s = timeToMinutes(start.slice(0, 5));
  const e = timeToMinutes(end.slice(0, 5));
  if (!Number.isFinite(s) || !Number.isFinite(e)) return { label: "—", overnight: false };
  const overnight = e < s;
  const mins = overnight ? e - s + 24 * 60 : e - s;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return { label: `${h}h ${String(m).padStart(2, "0")}m`, overnight };
}

export function ShiftsTab({ businessId, perms, timezone, myBranchId = null }: { businessId: string; perms: PermissionSet; timezone: string; myBranchId?: string | null }) {
  const qc = useQueryClient();
  const { data, isLoading, error, refetch } = usePeopleRefs(businessId);
  const staffQ = useQuery({
    queryKey: ["shifts-staff", businessId],
    queryFn: async () => {
      const { data: rows, error: err } = await supabase
        .from("staff_members")
        .select("id, full_name, shift_id, status")
        .eq("business_id", businessId)
        .is("deleted_at", null)
        .is("archived_at", null)
        .order("full_name");
      if (err) throw err;
      return (rows ?? []) as ShiftStaffRow[];
    },
  });
  const [form, setForm] = useState<typeof blank | null>(null);
  const [editing, setEditing] = useState<Shift | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["people-refs", businessId] });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
    void qc.invalidateQueries({ queryKey: ["shifts-staff", businessId] });
  };
  const manage = can(perms, "shifts.manage");

  const activeStaff = useMemo(
    () => (staffQ.data ?? []).filter((m) => m.status === "active"),
    [staffQ.data],
  );
  const staffByShift = useMemo(() => {
    const map = new Map<string, ShiftStaffRow[]>();
    for (const m of activeStaff) {
      if (!m.shift_id) continue;
      const list = map.get(m.shift_id) ?? [];
      list.push(m);
      map.set(m.shift_id, list);
    }
    return map;
  }, [activeStaff]);
  const shiftIds = useMemo(() => new Set((data?.shifts ?? []).map((s) => s.id)), [data?.shifts]);
  const unassignedActive = useMemo(
    () => activeStaff.filter((m) => !m.shift_id || !shiftIds.has(m.shift_id)),
    [activeStaff, shiftIds],
  );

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
  function openDuplicate(s: Shift) {
    setEditing(null);
    setForm({
      name: `${s.name} (Copy)`.slice(0, 60),
      branch_id: s.branch_id ?? WHOLE,
      start_time: s.start_time.slice(0, 5),
      end_time: s.end_time.slice(0, 5),
      grace_minutes: String(s.grace_minutes),
      weekdays: [...s.weekdays],
    });
  }

  if (error) {
    return (
      <div role="alert" className="glass flex flex-wrap items-center justify-between gap-2 rounded-2xl p-4 text-sm text-destructive">
        <span>Couldn&apos;t load shifts: {error instanceof Error ? error.message : "Unknown error"}</span>
        <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
      </div>
    );
  }
  if (isLoading || !data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const branchOptions = [{ value: WHOLE, label: "All branches" }, ...data.branches.filter((b) => perms.all || !myBranchId || b.id === myBranchId).map((b) => ({ value: b.id, label: b.name }))];
  const formDuration = form ? shiftDuration(form.start_time, form.end_time) : null;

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
        actions={manage && <Button type="button" variant="hero" size="sm" onClick={() => { setEditing(null); setForm({ ...blank, branch_id: !perms.all && myBranchId ? myBranchId : WHOLE }); }}><Plus /> New shift</Button>}
      >
        <div className="mb-4 space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Weekly active shift coverage</p>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-7">
            {MON_TO_SUN.map((dayIdx) => {
              const covering = data.shifts.filter((s) => s.is_active && s.weekdays.includes(dayIdx));
              const staffCount = activeStaff.filter((m) => m.shift_id && covering.some((s) => s.id === m.shift_id)).length;
              const uncovered = data.shifts.length > 0 && covering.length === 0;
              return (
                <div
                  key={dayIdx}
                  className={cn(
                    "rounded-xl border px-2.5 py-2 text-center",
                    uncovered
                      ? "border-warning/40 bg-warning-container text-warning"
                      : "border-border bg-surface-alt/50",
                  )}
                >
                  <p className="text-xs font-semibold">{WEEKDAYS[dayIdx]}</p>
                  <p className="mt-0.5 text-xs tabular-nums">
                    {covering.length} {covering.length === 1 ? "shift" : "shifts"}
                  </p>
                  {!staffQ.isError && (
                    <p className="text-[11px] text-muted-foreground tabular-nums">
                      {staffCount} staff
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {!staffQ.isError && !staffQ.isLoading && unassignedActive.length > 0 && (
          <div className="alert-clear-warning mb-4 rounded-xl border p-3.5 text-sm">
            <div className="flex flex-wrap items-center gap-2 font-medium">
              <AlertTriangle className="size-4 text-warning" aria-hidden="true" />
              <span>{unassignedActive.length} unassigned active staff</span>
              <span className="text-xs font-normal text-muted-foreground">
                Assign shifts on the Staff screen so late marks and coverage apply.
              </span>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {unassignedActive.map((m) => (
                <Badge key={m.id} variant="warning" className="font-normal">
                  {m.full_name}
                </Badge>
              ))}
            </div>
          </div>
        )}

        {data.shifts.length === 0 ? <p className="text-sm text-muted-foreground">No shifts yet.</p> : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {data.shifts.map((s) => {
              const dur = shiftDuration(s.start_time, s.end_time);
              const assigned = staffByShift.get(s.id) ?? [];
              return (
                <li key={s.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium">{s.name} · {s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)}</p>
                      <Badge variant="outline" className="gap-1 font-normal tabular-nums">
                        <Clock className="size-3" aria-hidden="true" />
                        {dur.label}
                      </Badge>
                      {dur.overnight && <Badge variant="secondary" className="font-normal">Overnight</Badge>}
                      {!s.is_active && <Badge variant="outline" className="font-normal text-muted-foreground">Paused</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {nameOf(data.branches, s.branch_id, "All branches")} · {s.weekdays.map((d) => WEEKDAYS[d]).join(", ")} · {s.grace_minutes} min grace
                    </p>
                    {!staffQ.isError && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <Badge variant="secondary" className="gap-1 font-normal tabular-nums">
                          <Users className="size-3" aria-hidden="true" />
                          {assigned.length} active staff
                        </Badge>
                        {assigned.map((m) => (
                          <Badge key={m.id} variant="outline" className="font-normal">
                            {m.full_name}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                  {manage && <div className="flex shrink-0 items-center gap-1">
                    <Switch checked={s.is_active} onCheckedChange={() => toggle(s)} aria-label={`${s.name} active`} />
                    <Button type="button" size="icon" variant="ghost" aria-label={`Duplicate ${s.name}`} title="Duplicate shift" onClick={() => openDuplicate(s)}><Copy /></Button>
                    <Button type="button" size="icon" variant="ghost" aria-label={`Edit ${s.name}`} onClick={() => { setEditing(s); setForm({ name: s.name, branch_id: s.branch_id ?? WHOLE, start_time: s.start_time.slice(0, 5), end_time: s.end_time.slice(0, 5), grace_minutes: String(s.grace_minutes), weekdays: s.weekdays }); }}><Pencil /></Button>
                    <Button type="button" size="icon" variant="ghost" aria-label={`Delete ${s.name}`} onClick={() => remove(s)}><Trash2 /></Button>
                  </div>}
                </li>
              );
            })}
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
              {formDuration && (
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground sm:col-span-2">
                  <Clock className="size-3.5" aria-hidden="true" />
                  Shift duration: <span className="font-medium text-foreground tabular-nums">{formDuration.label}</span>
                  {formDuration.overnight && " (overnight shift ending next day)"}
                </p>
              )}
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
            <Button type="button" variant="ghost" onClick={() => setForm(null)}>Cancel</Button>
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
