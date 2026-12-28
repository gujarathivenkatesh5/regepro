import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Building2, Layers, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmActionDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { useIsAdmin, useSession } from "@/hooks/use-auth";
import { limitState } from "@/lib/plan-limits";
import { locationTypeLabel } from "@/lib/review-locations";
import { UseMyLocationButton } from "@/components/people/ShiftsTab";
import { invalidateBusinessConfig } from "@/lib/config-sync";

type Branch = Tables<"branches">;
type Department = Tables<"departments">;

const emptyBranch = { name: "", address: "", city: "", phone: "", maps_link: "", opening_hours: "", latitude: "", longitude: "", geofence_m: "200" };
const WHOLE = "__whole__";

export function OrganisationTab({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const { user } = useSession();
  const { data: isAdmin } = useIsAdmin(user?.id);
  const key = ["organisation", businessId];
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [usage, branches, departments, plans] = await Promise.all([
        supabase.rpc("business_usage", { _business_id: businessId }),
        supabase.from("branches").select("*").eq("business_id", businessId).is("deleted_at", null).is("archived_at", null).order("position").order("created_at"),
        supabase.from("departments").select("*").eq("business_id", businessId).order("position").order("created_at"),
        supabase.from("plans").select("id, name").order("position"),
      ]);
      if (branches.error) throw branches.error;
      if (departments.error) throw departments.error;
      if (usage.error) throw usage.error;
      if (plans.error) throw plans.error;
      return { usage: usage.data?.[0] ?? null, branches: branches.data, departments: departments.data, plans: plans.data ?? [] };
    },
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ["portfolio"] });
    // A removed branch takes its own QR codes with it; re-read all dependent location/QR/review caches.
    void invalidateBusinessConfig(qc, businessId, ["locations"]);
  };

  const [branchForm, setBranchForm] = useState<typeof emptyBranch | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deptName, setDeptName] = useState("");
  const [deptHead, setDeptHead] = useState("");
  const [deptBranch, setDeptBranch] = useState(WHOLE);
  const [busy, setBusy] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{ kind: "branch"; item: Branch } | { kind: "department"; item: Department } | null>(null);

  async function saveBranch(e: FormEvent) {
    e.preventDefault();
    if (!branchForm) return;
    const t = Object.fromEntries(Object.entries(branchForm).map(([k, v]) => [k, v.trim()])) as typeof emptyBranch;
    if (!t.name) { toast.error("Enter the branch name"); return; }
    if (t.maps_link && !/^https:\/\/\S+$/i.test(t.maps_link)) { toast.error("Map link must start with https://"); return; }
    const lat = t.latitude ? Number(t.latitude) : null;
    const lng = t.longitude ? Number(t.longitude) : null;
    if ((lat === null) !== (lng === null) || (lat !== null && lng !== null && (!(lat >= -90 && lat <= 90) || !(lng >= -180 && lng <= 180)))) {
      toast.error("Enter both latitude and longitude (or neither)"); return;
    }
    const radius = Number(t.geofence_m);
    if (!(radius >= 25 && radius <= 5000)) { toast.error("Attendance radius must be between 25 and 5000 metres"); return; }
    const values = { name: t.name, address: t.address, city: t.city, phone: t.phone, maps_link: t.maps_link, opening_hours: t.opening_hours, latitude: lat, longitude: lng, geofence_m: Math.round(radius) };
    setBusy(true);
    const res = editingId
      ? await supabase.from("branches").update(values).eq("id", editingId).eq("business_id", businessId)
      : await supabase.from("branches").insert({ ...values, business_id: businessId, position: data?.branches.length ?? 0 });
    setBusy(false);
    if (res.error) { toast.error(res.error.message); return; }
    toast.success(editingId ? "Branch updated" : "Branch added");
    setBranchForm(null);
    setEditingId(null);
    refresh();
  }

  async function toggleBranch(b: Branch) {
    const { error } = await supabase.from("branches").update({ is_active: !b.is_active }).eq("id", b.id).eq("business_id", businessId);
    if (error) toast.error(error.message); else refresh();
  }

  function removeBranch(b: Branch) {
    setPendingDelete({ kind: "branch", item: b });
  }

  async function addDepartment(e: FormEvent) {
    e.preventDefault();
    if (!deptName.trim()) { toast.error("Enter the department name"); return; }
    setBusy(true);
    const { error } = await supabase.from("departments").insert({
      business_id: businessId,
      branch_id: deptBranch === WHOLE ? null : deptBranch,
      name: deptName.trim(),
      head_name: deptHead.trim(),
      position: data?.departments.length ?? 0,
    });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Department added");
    setDeptName("");
    setDeptHead("");
    refresh();
  }

  async function toggleDepartment(d: Department) {
    const { error } = await supabase.from("departments").update({ is_active: !d.is_active }).eq("id", d.id).eq("business_id", businessId);
    if (error) toast.error(error.message); else refresh();
  }

  function removeDepartment(d: Department) {
    setPendingDelete({ kind: "department", item: d });
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    setBusy(true);
    if (pendingDelete.kind === "branch") {
      const now = new Date().toISOString();
      const { error } = await supabase.from("branches").update({ is_active: false, deleted_at: now, deletion_reason: "Removed from Organisation" }).eq("id", pendingDelete.item.id).eq("business_id", businessId);
      setBusy(false);
      if (error) toast.error(error.message);
      else { toast.success("Branch moved to Archive & Recycle Center"); setPendingDelete(null); refresh(); }
    } else {
      const { error } = await supabase.from("departments").delete().eq("id", pendingDelete.item.id).eq("business_id", businessId);
      setBusy(false);
      if (error) toast.error(error.message);
      else { toast.success("Department removed"); setPendingDelete(null); refresh(); }
    }
  }

  async function changePlan(planId: string) {
    const { error } = await supabase
      .from("business_plans")
      .upsert({ business_id: businessId, plan_id: planId, updated_by: user?.id ?? null, updated_at: new Date().toISOString() });
    if (error) toast.error(error.message); else { toast.success("Plan changed"); refresh(); }
  }

  if (error) return <div role="alert" className="space-y-3"><p className="text-destructive">Branches and departments could not be loaded.</p><Button variant="outline" onClick={() => void refetch()}>Retry</Button></div>;
  if (isLoading || !data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const u = data.usage;
  const branchName = (id: string | null) => (id ? data.branches.find((b) => b.id === id)?.name ?? "Branch" : "Whole business");
  const limits = u
    ? [
        { label: "Branches", s: limitState(Number(u.branches), u.max_branches) },
        { label: "Departments", s: limitState(Number(u.departments), u.max_departments) },
        { label: "AI review drafts this month", s: limitState(Number(u.ai_drafts_month), u.max_ai_drafts_month) },
      ]
    : [];

  return (
    <div className="space-y-6">
      <section className="glass rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold">Plan: {u?.plan_name ?? "—"}</h3>
            <p className="text-sm text-muted-foreground">
              Staff accounts allowed: {u?.max_staff ?? "unlimited"}. Limits are checked by the server.
            </p>
          </div>
          {isAdmin && u && (
            <div className="grid gap-1">
              <Label className="text-xs">Change plan (admin)</Label>
              <Select value={u.plan_id} onValueChange={changePlan}>
                <SelectTrigger className="w-44" aria-label="Plan"><SelectValue /></SelectTrigger>
                <SelectContent>{data.plans.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {limits.map((l) => (
            <div key={l.label}>
              <div className="flex justify-between text-sm">
                <span>{l.label}</span>
                <span className={l.s.reached ? "font-medium text-destructive" : "text-muted-foreground"}>{l.s.label}</span>
              </div>
              <Progress value={l.s.percent} className="mt-1.5 h-2" />
            </div>
          ))}
        </div>
      </section>

      <section className="glass rounded-2xl p-5">
        <div className="flex items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 text-lg font-semibold"><Building2 className="size-5 text-primary" /> Branches</h3>
          {!branchForm && (
            <Button variant="hero" size="sm" onClick={() => { setEditingId(null); setBranchForm({ ...emptyBranch }); }}>
              <Plus /> Add branch
            </Button>
          )}
        </div>
        {branchForm && (
          <form onSubmit={saveBranch} className="mt-4 grid gap-3 rounded-xl border border-border p-4 sm:grid-cols-2">
            {([
              ["name", "Branch name *", 120],
              ["city", "City / area", 80],
              ["address", "Address", 300],
              ["phone", "Phone", 20],
              ["opening_hours", "Opening hours (e.g. Mon–Sat 9am–9pm)", 300],
              ["maps_link", "Google Maps link", 500],
            ] as const).map(([k, label, max]) => (
              <div key={k} className="grid gap-1.5">
                <Label htmlFor={`br-${k}`}>{label}</Label>
                <Input id={`br-${k}`} maxLength={max} value={branchForm[k]} onChange={(e) => setBranchForm({ ...branchForm, [k]: e.target.value })} />
              </div>
            ))}
            <div className="grid gap-2 rounded-lg border border-dashed border-border p-3 sm:col-span-2">
              <p className="text-sm font-medium">Attendance area</p>
              <p className="text-xs text-muted-foreground">Staff checking in further than the radius from this point are flagged for review.</p>
              <div className="grid gap-2 sm:grid-cols-3">
                <div className="grid gap-1.5"><Label htmlFor="br-lat">Latitude</Label><Input id="br-lat" inputMode="decimal" value={branchForm.latitude} onChange={(e) => setBranchForm({ ...branchForm, latitude: e.target.value })} /></div>
                <div className="grid gap-1.5"><Label htmlFor="br-lng">Longitude</Label><Input id="br-lng" inputMode="decimal" value={branchForm.longitude} onChange={(e) => setBranchForm({ ...branchForm, longitude: e.target.value })} /></div>
                <div className="grid gap-1.5"><Label htmlFor="br-radius">Radius (metres)</Label><Input id="br-radius" type="number" min={25} max={5000} value={branchForm.geofence_m} onChange={(e) => setBranchForm({ ...branchForm, geofence_m: e.target.value })} /></div>
              </div>
              <UseMyLocationButton onFix={(la, ln) => setBranchForm({ ...branchForm, latitude: String(la), longitude: String(ln) })} />
            </div>
            <div className="flex gap-2 sm:col-span-2">
              <Button type="submit" variant="hero" disabled={busy}>{busy && <Loader2 className="animate-spin" />} {editingId ? "Save branch" : "Add branch"}</Button>
              <Button type="button" variant="ghost" onClick={() => { setBranchForm(null); setEditingId(null); }}><X /> Cancel</Button>
            </div>
          </form>
        )}
        {data.branches.length === 0 && !branchForm ? (
          <p className="mt-3 text-sm text-muted-foreground">No branches yet. Add your first location.</p>
        ) : (
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {data.branches.map((b) => (
              <li key={b.id} className="rounded-xl border border-border p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{b.name}</p>
                    <p className="truncate text-sm text-muted-foreground">{[b.location_type === "branch" ? "" : locationTypeLabel(b.location_type, b.custom_type), b.city, b.phone].filter(Boolean).join(" · ") || "No details yet"}</p>
                    {b.opening_hours && <p className="truncate text-xs text-muted-foreground">{b.opening_hours}</p>}
                    <p className="text-xs text-muted-foreground">{b.latitude != null ? `Attendance area: ${b.geofence_m} m radius` : "Attendance area not set"}</p>
                  </div>
                  <Switch className="shrink-0" checked={b.is_active} onCheckedChange={() => toggleBranch(b)} aria-label={`${b.name} active`} />
                </div>
                <div className="mt-3 flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => {
                    setEditingId(b.id);
                    setBranchForm({ name: b.name, address: b.address, city: b.city, phone: b.phone, maps_link: b.maps_link, opening_hours: b.opening_hours, latitude: b.latitude?.toString() ?? "", longitude: b.longitude?.toString() ?? "", geofence_m: String(b.geofence_m) });
                  }}><Pencil /> Edit</Button>
                  <Button size="sm" variant="ghost" onClick={() => removeBranch(b)}><Trash2 /> Remove</Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="glass rounded-2xl p-5">
        <h3 className="flex items-center gap-2 text-lg font-semibold"><Layers className="size-5 text-primary" /> Departments</h3>
        <form onSubmit={addDepartment} className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
          <div className="grid gap-1.5">
            <Label htmlFor="dept-name">Department</Label>
            <Input id="dept-name" maxLength={80} placeholder="e.g. Operations, Sales, Support" value={deptName} onChange={(e) => setDeptName(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="dept-head">Head (optional)</Label>
            <Input id="dept-head" maxLength={120} value={deptHead} onChange={(e) => setDeptHead(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label>Where</Label>
            <Select value={deptBranch} onValueChange={setDeptBranch}>
              <SelectTrigger aria-label="Department branch"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={WHOLE}>Whole business</SelectItem>
                {data.branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" variant="hero" disabled={busy}><Plus /> Add</Button>
        </form>
        {data.departments.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">No departments yet.</p>
        ) : (
          <ul className="mt-4 divide-y divide-border rounded-xl border border-border">
            {data.departments.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="font-medium">{d.name}</p>
                  <p className="text-xs text-muted-foreground">{branchName(d.branch_id)}{d.head_name ? ` · Head: ${d.head_name}` : ""}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Switch className="shrink-0" checked={d.is_active} onCheckedChange={() => toggleDepartment(d)} aria-label={`${d.name} active`} />
                  <Button size="icon" variant="ghost" onClick={() => removeDepartment(d)} aria-label={`Remove ${d.name}`}><Trash2 /></Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <ConfirmActionDialog
        open={!!pendingDelete}
        onOpenChange={(open) => { if (!open) setPendingDelete(null); }}
        title={pendingDelete?.kind === "branch" ? "Move branch to Archive?" : "Remove department?"}
        description={
          pendingDelete?.kind === "branch"
            ? `Move branch "${pendingDelete.item.name}" to the Archive & Recycle Center? QR codes that belong only to this branch are removed with it.`
            : pendingDelete
              ? `Remove the department "${pendingDelete.item.name}"?`
              : ""
        }
        confirmLabel={pendingDelete?.kind === "branch" ? "Archive branch" : "Remove"}
        destructive
        busy={busy}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
