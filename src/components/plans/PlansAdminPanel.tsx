import { BusinessIdLabel } from "@/components/ids/BusinessIdInput";
// Admin plan builder: create, edit, copy, archive and switch plans on/off. Prices and limits live in the database.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Archive, Copy, Loader2, Pencil, Plus, Power } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SectionCard } from "@/components/manage/shared";
import { StatusBadge } from "@/components/ops/common";
import { errorMessage } from "@/lib/db";
import { FEATURE_KEYS, LIMIT_KEYS, newPlanId } from "@/lib/entitlements";
import { duplicatePlan, listPlansAdmin, savePlan, type PlanInput } from "@/lib/plans-admin.functions";

type PlanRow = Awaited<ReturnType<typeof listPlansAdmin>>[number];
const blank = (): PlanInput => ({ id: newPlanId("plan"), name: "", description: "", position: 10, monthly_price: null, annual_price: null, trial_days: 0, status: "inactive", features: null,
  max_staff: null, max_branches: null, max_departments: null, max_ai_drafts_month: null, max_ai_requests_month: null, max_bookings_month: null, max_quotations_month: null, max_storage_mb: null });
const inr = (n: number | null) => (n == null ? "—" : `₹${Number(n).toLocaleString("en-IN")}`);

export function PlanEditor({ initial, isNew, customBusinessId, onClose, onSaved }: { initial: PlanInput; isNew: boolean; customBusinessId?: string | null; onClose: () => void; onSaved: () => void }) {
  const save = useServerFn(savePlan);
  const [p, setP] = useState<PlanInput>(initial);
  const [busy, setBusy] = useState(false);
  const num = (v: string) => (v.trim() === "" ? null : Math.max(0, Number(v) || 0));
  async function submit() {
    if (!p.name.trim()) { toast.error("Give the plan a name"); return; }
    setBusy(true);
    try { await save({ data: { plan: p, isNew, customBusinessId: customBusinessId ?? null } }); toast.success("Plan saved"); onSaved(); onClose(); }
    catch (e) { toast.error(errorMessage(e)); }
    setBusy(false);
  }
  const allFeatures = p.features === null;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader><DialogTitle>{isNew ? (customBusinessId ? "New custom plan" : "New plan") : `Edit ${p.name}`}</DialogTitle></DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="pl-name">Name</Label><Input id="pl-name" maxLength={80} value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /></div>
            <div className="grid gap-1.5"><Label htmlFor="pl-status">Status</Label>
              <select id="pl-status" className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={p.status} onChange={(e) => setP({ ...p, status: e.target.value as PlanInput["status"] })}>
                <option value="active">Active (can be sold)</option><option value="inactive">Off (hidden)</option><option value="archived">Archived</option></select></div>
          </div>
          <div className="grid gap-1.5"><Label htmlFor="pl-desc">Description</Label><Textarea id="pl-desc" rows={2} maxLength={500} value={p.description} onChange={(e) => setP({ ...p, description: e.target.value })} /></div>
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="grid gap-1.5"><Label htmlFor="pl-m">Monthly price (₹)</Label><Input id="pl-m" inputMode="decimal" value={p.monthly_price ?? ""} onChange={(e) => setP({ ...p, monthly_price: num(e.target.value) })} /></div>
            <div className="grid gap-1.5"><Label htmlFor="pl-y">Yearly price (₹)</Label><Input id="pl-y" inputMode="decimal" placeholder="12 × monthly" value={p.annual_price ?? ""} onChange={(e) => setP({ ...p, annual_price: num(e.target.value) })} /></div>
            <div className="grid gap-1.5"><Label htmlFor="pl-t">Free trial (days)</Label><Input id="pl-t" inputMode="numeric" value={p.trial_days} onChange={(e) => setP({ ...p, trial_days: Math.min(365, Math.max(0, Number(e.target.value) || 0)) })} /></div>
            <div className="grid gap-1.5"><Label htmlFor="pl-pos">Order</Label><Input id="pl-pos" inputMode="numeric" value={p.position} onChange={(e) => setP({ ...p, position: Math.max(0, Number(e.target.value) || 0) })} /></div>
          </div>
          <div>
            <p className="mb-1 text-sm font-medium">Limits <span className="font-normal text-muted-foreground">(leave empty for unlimited)</span></p>
            <div className="grid gap-2 sm:grid-cols-4">{LIMIT_KEYS.map((l) => (
              <div key={l.key} className="grid gap-1"><Label htmlFor={`pl-${l.key}`} className="text-xs">{l.label}</Label>
                <Input id={`pl-${l.key}`} inputMode="numeric" placeholder="Unlimited" value={p[l.column] ?? ""} onChange={(e) => setP({ ...p, [l.column]: num(e.target.value) })} /></div>))}</div>
          </div>
          <div>
            <label className="mb-1 flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={allFeatures} onChange={(e) => setP({ ...p, features: e.target.checked ? null : FEATURE_KEYS.map((f) => f.key) })} /> Includes every feature</label>
            {!allFeatures && <div className="grid gap-1 sm:grid-cols-3">{FEATURE_KEYS.map((f) => (
              <label key={f.key} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={p.features?.includes(f.key) ?? false}
                onChange={(e) => setP({ ...p, features: e.target.checked ? [...(p.features ?? []), f.key] : (p.features ?? []).filter((x) => x !== f.key) })} />{f.label}</label>))}</div>}
          </div>
        </div>
        <DialogFooter><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="hero" disabled={busy} onClick={() => void submit()}>{busy && <Loader2 className="animate-spin" />} Save plan</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PlansAdminPanel() {
  const qc = useQueryClient();
  const list = useServerFn(listPlansAdmin); const save = useServerFn(savePlan); const dup = useServerFn(duplicatePlan);
  const { data, isLoading, error } = useQuery({ queryKey: ["admin-plans"], queryFn: () => list() });
  const [edit, setEdit] = useState<{ plan: PlanInput; isNew: boolean } | null>(null);
  const reload = () => qc.invalidateQueries({ queryKey: ["admin-plans"] });
  const toInput = (r: PlanRow): PlanInput => ({ id: r.id, name: r.name, description: r.description ?? "", position: r.position ?? 0, monthly_price: r.monthly_price, annual_price: r.annual_price, trial_days: r.trial_days ?? 0,
    status: r.status, features: r.features, max_staff: r.max_staff, max_branches: r.max_branches, max_departments: r.max_departments, max_ai_drafts_month: r.max_ai_drafts_month,
    max_ai_requests_month: r.max_ai_requests_month, max_bookings_month: r.max_bookings_month, max_quotations_month: r.max_quotations_month, max_storage_mb: r.max_storage_mb });
  async function setStatus(r: PlanRow, status: PlanInput["status"]) {
    try { await save({ data: { plan: { ...toInput(r), status }, isNew: false, customBusinessId: null } }); toast.success("Saved"); void reload(); } catch (e) { toast.error(errorMessage(e)); }
  }
  async function copy(r: PlanRow) { try { await dup({ data: { id: r.id, customBusinessId: null } }); toast.success("Copied as an inactive plan"); void reload(); } catch (e) { toast.error(errorMessage(e)); } }
  if (isLoading) return <Loader2 className="animate-spin" />;
  if (error || !data) return <p className="text-sm text-destructive">{errorMessage(error)}</p>;
  const standard = data.filter((p) => !p.is_custom);
  const custom = data.filter((p) => p.is_custom);
  const Table = ({ rows }: { rows: PlanRow[] }) => (
    <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-sm">
      <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Plan</th><th>Monthly</th><th>Yearly</th><th>Trial</th><th>Staff</th><th>AI drafts</th><th>Businesses</th><th>Status</th><th /></tr></thead>
      <tbody>{rows.map((r) => (
        <tr key={r.id} className="border-t border-border">
          <td className="py-1.5"><p className="font-medium">{r.name}</p><p className="font-mono text-xs text-muted-foreground">{r.id}{r.custom_business_id ? <> · Business ID <BusinessIdLabel id={r.custom_business_id} /></> : null}</p></td>
          <td>{inr(r.monthly_price)}</td><td>{inr(r.annual_price ?? (r.monthly_price == null ? null : r.monthly_price * 12))}</td><td>{r.trial_days ? `${r.trial_days} d` : "—"}</td>
          <td>{r.max_staff ?? "∞"}</td><td>{r.max_ai_drafts_month ?? "∞"}</td><td>{r.businesses}</td>
          <td><StatusBadge value={r.status === "active" ? "active" : r.status === "archived" ? "failed" : "pending"} label={r.status} /></td>
          <td className="whitespace-nowrap text-right">
            <Button size="icon" variant="ghost" aria-label={`Edit ${r.name}`} onClick={() => setEdit({ plan: toInput(r), isNew: false })}><Pencil /></Button>
            <Button size="icon" variant="ghost" aria-label={`Copy ${r.name}`} onClick={() => void copy(r)}><Copy /></Button>
            {r.status !== "active" ? <Button size="icon" variant="ghost" aria-label={`Switch on ${r.name}`} onClick={() => void setStatus(r, "active")}><Power /></Button>
              : r.id !== "trial" && <Button size="icon" variant="ghost" aria-label={`Switch off ${r.name}`} onClick={() => void setStatus(r, "inactive")}><Power className="text-muted-foreground" /></Button>}
            {r.status !== "archived" && r.id !== "trial" && <Button size="icon" variant="ghost" aria-label={`Archive ${r.name}`} onClick={() => void setStatus(r, "archived")}><Archive /></Button>}
          </td>
        </tr>))}</tbody>
    </table></div>
  );
  return (
    <div className="grid grid-cols-1 gap-4">
      <SectionCard title="Subscription plans" description="Prices, trials, limits and features for each plan. Checkout and limits read from here. Changing a plan never deletes a business's data or staff."
        actions={<Button size="sm" variant="hero" onClick={() => setEdit({ plan: blank(), isNew: true })}><Plus /> New plan</Button>}>
        <Table rows={standard} />
      </SectionCard>
      <SectionCard title="Custom plans" description="Plans made for one business. Create them from the business's page (Directory → Manage).">
        {custom.length ? <Table rows={custom} /> : <p className="text-sm text-muted-foreground">No custom plans yet.</p>}
      </SectionCard>
      {edit && <PlanEditor initial={edit.plan} isNew={edit.isNew} onClose={() => setEdit(null)} onSaved={() => void reload()} />}
    </div>
  );
}
