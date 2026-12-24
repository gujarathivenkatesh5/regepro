import { BusinessIdLabel } from "@/components/ids/BusinessIdInput";
// Admin plan builder: create, edit, copy, archive and switch plans on/off. Prices and limits live in the database.
import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Archive, ArchiveRestore, Copy, Loader2, Pencil, Plus, Power, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SectionCard } from "@/components/manage/shared";
import { StatusBadge } from "@/components/ops/common";
import { errorMessage } from "@/lib/db";
import { FEATURE_KEYS, LIMIT_KEYS, newPlanId } from "@/lib/entitlements";
import { canDeletePlans, deletePlan, listPlansAdmin, savePlan, type PlanInput } from "@/lib/plans-admin.functions";
import { deleteBlockers, findDuplicateGroups, nextCopyName, normalizePlanName, usageSummary } from "@/lib/plan-rules";

type PlanRow = Awaited<ReturnType<typeof listPlansAdmin>>[number];
const blank = (): PlanInput => ({ id: newPlanId("plan"), name: "", description: "", position: 10, monthly_price: null, annual_price: null, trial_days: 0, status: "inactive", features: null,
  max_staff: null, max_branches: null, max_departments: null, max_ai_drafts_month: null, max_ai_requests_month: null, max_bookings_month: null, max_quotations_month: null, max_storage_mb: null });
const inr = (n: number | null) => (n == null ? "—" : `₹${Number(n).toLocaleString("en-IN")}`);

export function PlanEditor({ initial, isNew, customBusinessId, onClose, onSaved }: { initial: PlanInput; isNew: boolean; customBusinessId?: string | null; onClose: () => void; onSaved: () => void }) {
  const save = useServerFn(savePlan);
  const [p, setP] = useState<PlanInput>(initial);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const num = (v: string) => (v.trim() === "" ? null : Math.max(0, Number(v) || 0));
  async function submit() {
    if (sending.current) return; // a second click before the first save finishes must not create a second plan
    if (!p.name.trim()) { toast.error("Give the plan a name"); return; }
    sending.current = true; setBusy(true);
    try { await save({ data: { plan: { ...p, name: p.name.replace(/\s+/g, " ").trim() }, isNew, customBusinessId: customBusinessId ?? null } }); toast.success("Plan saved"); onSaved(); onClose(); }
    catch (e) { toast.error(errorMessage(e)); }
    sending.current = false; setBusy(false);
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
  const list = useServerFn(listPlansAdmin); const save = useServerFn(savePlan); const del = useServerFn(deletePlan); const canDel = useServerFn(canDeletePlans);
  const { data, isLoading, error } = useQuery({ queryKey: ["admin-plans"], queryFn: () => list() });
  const { data: perms } = useQuery({ queryKey: ["admin-plans-can-delete"], queryFn: () => canDel() });
  const [edit, setEdit] = useState<{ plan: PlanInput; isNew: boolean } | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [delRow, setDelRow] = useState<PlanRow | null>(null);
  const [confirmName, setConfirmName] = useState("");
  const [reason, setReason] = useState("");
  const reload = () => qc.invalidateQueries({ queryKey: ["admin-plans"] });
  const toInput = (r: PlanRow): PlanInput => ({ id: r.id, name: r.name, description: r.description ?? "", position: r.position ?? 0, monthly_price: r.monthly_price, annual_price: r.annual_price, trial_days: r.trial_days ?? 0,
    status: r.status, features: r.features, max_staff: r.max_staff, max_branches: r.max_branches, max_departments: r.max_departments, max_ai_drafts_month: r.max_ai_drafts_month,
    max_ai_requests_month: r.max_ai_requests_month, max_bookings_month: r.max_bookings_month, max_quotations_month: r.max_quotations_month, max_storage_mb: r.max_storage_mb });
  async function setStatus(r: PlanRow, status: PlanInput["status"], done: string) {
    if (pending) return;
    setPending(r.id);
    try { await save({ data: { plan: { ...toInput(r), status }, isNew: false, customBusinessId: r.custom_business_id } }); toast.success(done); await reload(); } catch (e) { toast.error(errorMessage(e)); }
    setPending(null);
  }
  // Copy opens the editor with a new ID and a free name; nothing is created until Save.
  function copy(r: PlanRow) { setEdit({ plan: { ...toInput(r), id: newPlanId(r.id), name: nextCopyName(r, data ?? []), status: "inactive" }, isNew: true }); }
  function openDelete(r: PlanRow) { setDelRow(r); setConfirmName(""); setReason(""); }
  async function confirmDelete() {
    if (!delRow || pending) return;
    setPending(delRow.id);
    try { await del({ data: { id: delRow.id, confirmName, reason } }); toast.success(`${delRow.name} was permanently deleted`); setDelRow(null); await reload(); }
    catch (e) { toast.error(errorMessage(e)); await reload(); }
    setPending(null);
  }
  if (isLoading) return <Loader2 className="animate-spin" />;
  if (error || !data) return <p className="text-sm text-destructive">{errorMessage(error)}</p>;
  const canDelete = perms?.canDelete === true;
  const live = data.filter((p) => p.status !== "archived");
  const standard = live.filter((p) => !p.is_custom);
  const custom = live.filter((p) => p.is_custom);
  const archived = data.filter((p) => p.status === "archived");
  const dupGroups = findDuplicateGroups(data);
  const actions = (r: PlanRow) => {
    const off = pending !== null;
    return (
      <td className="whitespace-nowrap text-right">
        {r.status !== "archived" && <>
          <Button size="icon" variant="ghost" aria-label={`Edit ${r.name}`} disabled={off} onClick={() => setEdit({ plan: toInput(r), isNew: false })}><Pencil /></Button>
          {!r.is_custom && <Button size="icon" variant="ghost" aria-label={`Copy ${r.name}`} disabled={off} onClick={() => copy(r)}><Copy /></Button>}
          {r.status !== "active" ? <Button size="icon" variant="ghost" aria-label={`Switch on ${r.name}`} disabled={off} onClick={() => void setStatus(r, "active", "Plan switched on")}><Power /></Button>
            : r.id !== "trial" && <Button size="icon" variant="ghost" aria-label={`Switch off ${r.name}`} disabled={off} onClick={() => void setStatus(r, "inactive", "Plan switched off")}><Power className="text-muted-foreground" /></Button>}
          {r.id !== "trial" && <Button size="icon" variant="ghost" aria-label={`Archive ${r.name}`} disabled={off} onClick={() => void setStatus(r, "archived", "Plan archived")}><Archive /></Button>}
        </>}
        {r.status === "archived" && <Button size="sm" variant="ghost" aria-label={`Restore ${r.name}`} disabled={off} onClick={() => void setStatus(r, "inactive", "Plan restored (switched off until you switch it on)")}><ArchiveRestore /> Restore</Button>}
        {canDelete && r.id !== "trial" && <Button size="icon" variant="ghost" aria-label={`Delete ${r.name}`} disabled={off} onClick={() => openDelete(r)}><Trash2 className="text-destructive" /></Button>}
      </td>
    );
  };
  const Table = ({ rows }: { rows: PlanRow[] }) => (
    <div className="overflow-x-auto"><table className="w-full min-w-[860px] text-sm">
      <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Plan</th><th>Monthly</th><th>Yearly</th><th>Trial</th><th>Staff</th><th>AI drafts</th><th>Used by</th><th>Status</th><th /></tr></thead>
      <tbody>{rows.map((r) => (
        <tr key={r.id} className="border-t border-border">
          <td className="py-1.5"><p className="font-medium">{r.name}</p><p className="font-mono text-xs text-muted-foreground">{r.id}{r.custom_business_id ? <> · Business ID <BusinessIdLabel id={r.custom_business_id} /></> : null}</p></td>
          <td>{inr(r.monthly_price)}</td><td>{inr(r.annual_price != null && Number(r.annual_price) > 0 ? Number(r.annual_price) : r.monthly_price != null && Number(r.monthly_price) > 0 ? Number(r.monthly_price) * 12 : null)}</td><td>{r.trial_days ? `${r.trial_days} d` : "—"}</td>
          <td>{r.max_staff ?? "∞"}</td><td>{r.max_ai_drafts_month ?? "∞"}</td><td className="text-xs">{usageSummary(r.usage)}</td>
          <td><StatusBadge value={r.status === "active" ? "active" : r.status === "archived" ? "failed" : "pending"} label={r.status} /></td>
          {actions(r)}
        </tr>))}</tbody>
    </table></div>
  );
  const blockers = delRow ? deleteBlockers(delRow.id, delRow.usage) : [];
  const nameOk = delRow ? normalizePlanName(confirmName) === normalizePlanName(delRow.name) : false;
  return (
    <div className="grid grid-cols-1 gap-4">
      <SectionCard title="Subscription plans" description="Prices, trials, limits and features for each plan. Checkout and limits read from here. Changing a plan never deletes a business's data or staff. Two plans of the same type and currency can't share a name."
        actions={<Button size="sm" variant="hero" onClick={() => setEdit({ plan: blank(), isNew: true })}><Plus /> New plan</Button>}>
        <Table rows={standard} />
      </SectionCard>
      {dupGroups.length > 0 && (
        <SectionCard title="Possible duplicate plans" description="Plans with the same name (copies included). Nothing is removed automatically: keep, archive or delete each one yourself. Plans with subscriptions or payments can only be archived.">
          <div className="grid gap-4">{dupGroups.map((g) => (
            <div key={g.map((r) => r.id).join()} className="overflow-x-auto"><table className="w-full min-w-[860px] text-sm">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Plan ID</th><th>Name</th><th>Billing</th><th>Price</th><th>Currency</th><th>Status</th><th>Created</th><th>Subscriptions</th><th /></tr></thead>
              <tbody>{g.map((r) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="py-1.5 font-mono text-xs">{r.id}</td><td>{r.name}</td>
                  <td className="text-xs">{[r.monthly_price != null && "Monthly", r.annual_price != null && "Yearly"].filter(Boolean).join(", ") || "—"}</td>
                  <td className="text-xs">{inr(r.monthly_price)} / {inr(r.annual_price)}</td><td>{r.currency}</td>
                  <td><StatusBadge value={r.status === "active" ? "active" : r.status === "archived" ? "failed" : "pending"} label={r.status} /></td>
                  <td className="text-xs">{new Date(r.created_at).toLocaleDateString("en-IN")}</td><td>{r.usage.businesses}</td>
                  {actions(r)}
                </tr>))}</tbody>
            </table></div>))}</div>
        </SectionCard>
      )}
      <SectionCard title="Custom plans" description="Plans made for one business. Create them from the business's page (Directory → Manage).">
        {custom.length ? <Table rows={custom} /> : <p className="text-sm text-muted-foreground">No custom plans yet.</p>}
      </SectionCard>
      <SectionCard title="Archived plans" description="Hidden from checkout and new assignments. Restore brings a plan back switched off. Delete is permanent and only possible when nothing uses the plan.">
        {archived.length ? <Table rows={archived} /> : <p className="text-sm text-muted-foreground">No archived plans.</p>}
      </SectionCard>
      {edit && <PlanEditor initial={edit.plan} isNew={edit.isNew} onClose={() => setEdit(null)} onSaved={() => void reload()} />}
      {delRow && (
        <Dialog open onOpenChange={(o) => !o && setDelRow(null)}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader><DialogTitle>Delete “{delRow.name}”?</DialogTitle></DialogHeader>
            <p className="font-mono text-xs text-muted-foreground">{delRow.id} · {usageSummary(delRow.usage)}</p>
            {blockers.length > 0 ? (
              <div className="grid gap-2 text-sm">
                <p>This plan can't be deleted because it is still linked to records that must be kept:</p>
                <ul className="list-disc pl-5">{blockers.map((b) => <li key={b}>{b}</li>)}</ul>
                <p className="text-muted-foreground">Deleting it would break subscription and payment history. Archive it instead: it disappears from checkout and new assignments, and everything linked to it stays intact.</p>
              </div>
            ) : (
              <div className="grid gap-3 text-sm">
                <p>Are you sure you want to permanently delete this subscription plan? This action cannot be undone. No business uses it and it has no payment or subscription history.</p>
                <div className="grid gap-1.5"><Label htmlFor="del-name">Type the plan name to confirm</Label><Input id="del-name" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} placeholder={delRow.name} /></div>
                <div className="grid gap-1.5"><Label htmlFor="del-reason">Reason (optional, saved in the activity log)</Label><Input id="del-reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
              </div>
            )}
            <DialogFooter>
              <Button variant="ghost" onClick={() => setDelRow(null)}>Cancel</Button>
              {blockers.length > 0
                ? delRow.status !== "archived" && <Button variant="outline" disabled={pending !== null} onClick={() => { const r = delRow; setDelRow(null); void setStatus(r, "archived", "Plan archived"); }}><Archive /> Archive instead</Button>
                : <Button variant="destructive" disabled={!nameOk || pending !== null} onClick={() => void confirmDelete()}>{pending && <Loader2 className="animate-spin" />} Delete permanently</Button>}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
