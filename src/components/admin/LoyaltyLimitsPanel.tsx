import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BusinessIdInput } from "@/components/ids/BusinessIdInput";
import { supabase } from "@/integrations/supabase/client";
import { CustomerDeletePolicyPanel } from "./CustomerDeletePolicyPanel";
import { NUMERIC_LIMITS, OVERRIDE_LIMITS, overrideProblems, settingsProblems, type LoyaltyOverride, type LoyaltySettings } from "@/lib/loyalty-limits";

type OverrideRow = LoyaltyOverride & { business_id: string; name: string; bid: string | null; reason: string; active: boolean; updated_at: string };
type History = { created_at: string; action: string; business_id: string | null; details: Record<string, unknown> };
type Data = { settings: LoyaltySettings & { updated_at: string; max_referrals_per_month: number }; overrides: OverrideRow[]; history: History[]; can_manage: boolean };

const KEY = ["admin-loyalty-limits"];
const msg = (e: unknown) => (e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : "Couldn't save");
const ACTION_LABEL: Record<string, string> = {
  "loyalty_limits.platform": "Platform limits changed",
  "loyalty_limits.override": "Business override saved",
  "loyalty_limits.override_removed": "Business override removed",
};

/** Master Admin: platform loyalty limits (enforced by the database) and stricter-only business overrides. */
export function LoyaltyLimitsPanel() {
  const qc = useQueryClient();
  const { data, error, isLoading } = useQuery({
    queryKey: KEY,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_loyalty_limits");
      if (error) throw error;
      return data as unknown as Data;
    },
  });
  const [draft, setDraft] = useState<LoyaltySettings | null>(null);
  useEffect(() => { if (data) setDraft(null); }, [data]);
  const s = draft ?? data?.settings;
  const [edit, setEdit] = useState<OverrideRow | "new" | null>(null);
  const [removing, setRemoving] = useState<OverrideRow | null>(null);

  const save = useMutation({
    mutationFn: async (v: LoyaltySettings) => {
      // Send only this screen's fields so referral settings saved elsewhere are never overwritten with stale values.
      const body = { stamp_cards_enabled: v.stamp_cards_enabled, points_enabled: v.points_enabled, max_programs: v.max_programs, max_stamps_required: v.max_stamps_required, min_cooldown_minutes: v.min_cooldown_minutes, max_stamps_per_action: v.max_stamps_per_action, max_points_per_txn: v.max_points_per_txn };
      const { error } = await supabase.rpc("admin_save_loyalty_settings", { _s: body as never });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Loyalty limits saved"); setDraft(null); void qc.invalidateQueries({ queryKey: KEY }); },
    onError: (e) => toast.error(msg(e)),
  });

  if (isLoading) return <div className="glass rounded-2xl p-5 text-sm text-muted-foreground">Loading…</div>;
  if (error || !data) return <div role="alert" className="alert-clear-error glass rounded-2xl border p-5 text-sm">Loyalty limits could not be loaded. You may not have permission to see them.</div>;
  if (!s) return null;
  const can = data.can_manage;
  const problems = settingsProblems(s);

  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="glass rounded-2xl p-5">
        <h2 className="text-lg font-semibold">Loyalty defaults & limits</h2>
        <p className="mt-1 text-sm text-muted-foreground">These apply to every business and are checked by the server whenever a programme is saved, a card is joined, stamps are given or points are added. Switching a feature off never deletes cards, stamps or points — customers can still use what they already have. Points from paid invoices are capped or skipped instead of blocking the payment.</p>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex items-center justify-between gap-3 rounded-xl border border-border p-3"><span className="text-sm font-medium">Stamp cards available</span><Switch checked={s.stamp_cards_enabled} disabled={!can} onCheckedChange={(v) => setDraft({ ...s, stamp_cards_enabled: v })} /></label>
          <label className="flex items-center justify-between gap-3 rounded-xl border border-border p-3"><span className="text-sm font-medium">Points available</span><Switch checked={s.points_enabled} disabled={!can} onCheckedChange={(v) => setDraft({ ...s, points_enabled: v })} /></label>
          {NUMERIC_LIMITS.map((l) => (
            <div key={l.key} className="grid gap-1">
              <Label htmlFor={`ll-${l.key}`}>{l.label}</Label>
              <Input id={`ll-${l.key}`} type="number" min={l.min} max={l.max} disabled={!can} value={s[l.key]} onChange={(e) => setDraft({ ...s, [l.key]: Math.round(Number(e.target.value)) })} />
            </div>
          ))}
        </div>
        {problems.length ? <ul className="mt-3 list-disc pl-5 text-sm text-destructive">{problems.map((p) => <li key={p}>{p}</li>)}</ul> : null}
        {can ? <Button className="mt-4" variant="hero" disabled={save.isPending || problems.length > 0} onClick={() => save.mutate(s)}>Save limits</Button> : <p className="mt-3 text-xs text-muted-foreground">You can view these limits. Changing them needs the Growth & Revenue permission.</p>}
        <p className="mt-2 text-xs text-muted-foreground">Last changed {new Date(data.settings.updated_at).toLocaleString("en-IN")}</p>
      </div>

      <CustomerDeletePolicyPanel />

      <div className="glass rounded-2xl p-5">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
          <div className="min-w-0">
            <h3 className="font-semibold">Business overrides</h3>
            <p className="mt-1 text-sm text-muted-foreground">Make limits stricter for one business, or switch a feature off for it. An override can never give a business more than the platform limits.</p>
          </div>
          {can ? <Button variant="outline" onClick={() => setEdit("new")}><Plus /> Add</Button> : null}
        </div>
        {data.overrides.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No business overrides.</p> : (
          <div className="mt-3 min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
            <table className="w-full min-w-[720px] text-sm tabular-nums">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="p-2">Business</th><th className="p-2">Changes</th><th className="p-2">Reason</th><th className="p-2">Ends</th><th className="p-2" /></tr></thead>
              <tbody>
                {data.overrides.map((o) => (
                  <tr key={o.business_id} className="border-t border-border">
                    <td className="p-2"><p className="font-medium">{o.name || "Unnamed"}</p><p className="font-mono text-xs text-muted-foreground">{o.bid ?? "—"}</p>{!o.active ? <Badge variant="outline" className="mt-1">Ended</Badge> : null}</td>
                    <td className="p-2 text-xs">{summary(o)}</td>
                    <td className="p-2 text-xs text-muted-foreground">{o.reason}</td>
                    <td className="p-2 text-xs">{o.expires_at ? new Date(o.expires_at).toLocaleDateString("en-IN") : "No end date"}</td>
                    <td className="p-2 text-right">{can ? <div className="flex justify-end gap-1"><Button size="sm" variant="ghost" aria-label={`Edit override for ${o.name}`} onClick={() => setEdit(o)}><Pencil /></Button><Button size="sm" variant="ghost" aria-label={`Remove override for ${o.name}`} onClick={() => setRemoving(o)}><Trash2 /></Button></div> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="glass rounded-2xl p-5">
        <h3 className="font-semibold">Change history</h3>
        {data.history.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No changes yet.</p> : (
          <ul className="mt-2 grid gap-1 text-sm">
            {data.history.map((h, i) => <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-t border-border py-1"><span className="min-w-0 truncate">{ACTION_LABEL[h.action] ?? h.action}{typeof h.details["reason"] === "string" ? ` — ${h.details["reason"] as string}` : ""}</span><span className="shrink-0 text-xs text-muted-foreground">{new Date(h.created_at).toLocaleString("en-IN")}</span></li>)}
          </ul>
        )}
      </div>

      {edit ? <OverrideDialog settings={data.settings} initial={edit === "new" ? null : edit} onClose={() => setEdit(null)} /> : null}
      {removing ? <RemoveDialog row={removing} onClose={() => setRemoving(null)} /> : null}
    </div>
  );
}

function summary(o: OverrideRow): string {
  const parts: string[] = [];
  if (o.stamp_cards_enabled === false) parts.push("Stamp cards off");
  if (o.points_enabled === false) parts.push("Points off");
  if (o.referrals_enabled === false) parts.push("Share with a friend off");
  if (o.max_referrals_per_month != null) parts.push(`Friends per customer / 30 days: ${o.max_referrals_per_month}`);
  for (const l of OVERRIDE_LIMITS) { const v = o[l.key]; if (v !== null) parts.push(`${l.label}: ${v.toLocaleString("en-IN")}`); }
  return parts.join(" · ") || "No changes";
}

const EMPTY: LoyaltyOverride = { stamp_cards_enabled: null, points_enabled: null, max_programs: null, max_stamps_required: null, max_stamps_per_action: null, max_points_per_txn: null, referrals_enabled: null, max_referrals_per_month: null, expires_at: null };

function OverrideDialog({ settings, initial, onClose }: { settings: LoyaltySettings & { max_referrals_per_month: number }; initial: OverrideRow | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [businessId, setBusinessId] = useState(initial?.business_id ?? "");
  const [o, setO] = useState<LoyaltyOverride>(initial ? { ...EMPTY, ...initial } : EMPTY);
  const [reason, setReason] = useState("");
  const [ends, setEnds] = useState(initial?.expires_at ? initial.expires_at.slice(0, 10) : "");
  const expires = ends ? new Date(`${ends}T23:59:59`).toISOString() : null;
  const problems = [...(businessId ? [] : ["Pick a business."]), ...overrideProblems({ ...o, expires_at: expires }, settings, reason, new Date(), settings.max_referrals_per_month)];
  const save = useMutation({
    mutationFn: async () => {
      const body = { stamp_cards_enabled: o.stamp_cards_enabled, points_enabled: o.points_enabled, max_programs: o.max_programs, max_stamps_required: o.max_stamps_required, max_stamps_per_action: o.max_stamps_per_action, max_points_per_txn: o.max_points_per_txn, referrals_enabled: o.referrals_enabled ?? null, max_referrals_per_month: o.max_referrals_per_month ?? null };
      const { error } = await supabase.rpc("admin_save_loyalty_override", { _business_id: businessId, _o: body as never, _reason: reason.trim(), ...(expires ? { _expires_at: expires } : {}) });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Override saved"); void qc.invalidateQueries({ queryKey: KEY }); onClose(); },
    onError: (e) => toast.error(msg(e)),
  });
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>{initial ? `Override for ${initial.name}` : "New business override"}</DialogTitle><DialogDescription>Leave a limit empty to use the platform limit.</DialogDescription></DialogHeader>
        <div className="grid gap-3">
          {initial ? null : <div className="grid gap-1"><Label htmlFor="lo-biz">Business ID</Label><BusinessIdInput id="lo-biz" value={businessId} onResolve={setBusinessId} /></div>}
          <label className="flex items-center justify-between gap-3"><span className="text-sm">Switch stamp cards off</span><Switch checked={o.stamp_cards_enabled === false} onCheckedChange={(v) => setO({ ...o, stamp_cards_enabled: v ? false : null })} /></label>
          <label className="flex items-center justify-between gap-3"><span className="text-sm">Switch points off</span><Switch checked={o.points_enabled === false} onCheckedChange={(v) => setO({ ...o, points_enabled: v ? false : null })} /></label>
          <label className="flex items-center justify-between gap-3"><span className="text-sm">Switch Share with a friend off</span><Switch checked={o.referrals_enabled === false} onCheckedChange={(v) => setO({ ...o, referrals_enabled: v ? false : null })} /></label>
          <div className="grid gap-1">
            <Label htmlFor="lo-refmonth">Friends per customer in 30 days <span className="text-xs text-muted-foreground">(platform: {settings.max_referrals_per_month})</span></Label>
            <Input id="lo-refmonth" type="number" value={o.max_referrals_per_month ?? ""} onChange={(e) => setO({ ...o, max_referrals_per_month: e.target.value === "" ? null : Math.round(Number(e.target.value)) })} />
          </div>
          {OVERRIDE_LIMITS.map((l) => (
            <div key={l.key} className="grid gap-1">
              <Label htmlFor={`lo-${l.key}`}>{l.label} <span className="text-xs text-muted-foreground">(platform: {settings[l.key].toLocaleString("en-IN")})</span></Label>
              <Input id={`lo-${l.key}`} type="number" value={o[l.key] ?? ""} onChange={(e) => setO({ ...o, [l.key]: e.target.value === "" ? null : Math.round(Number(e.target.value)) })} />
            </div>
          ))}
          <div className="grid gap-1"><Label htmlFor="lo-ends">End date (optional)</Label><Input id="lo-ends" type="date" value={ends} onChange={(e) => setEnds(e.target.value)} /></div>
          <div className="grid gap-1"><Label htmlFor="lo-reason">Reason</Label><Textarea id="lo-reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} /></div>
          {problems.length ? <ul className="list-disc pl-5 text-sm text-destructive">{problems.map((p) => <li key={p}>{p}</li>)}</ul> : null}
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button variant="hero" disabled={save.isPending || problems.length > 0} onClick={() => save.mutate()}>Save override</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RemoveDialog({ row, onClose }: { row: OverrideRow; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const remove = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("admin_remove_loyalty_override", { _business_id: row.business_id, _reason: reason.trim() });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Override removed"); void qc.invalidateQueries({ queryKey: KEY }); onClose(); },
    onError: (e) => toast.error(msg(e)),
  });
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Remove override for {row.name}?</DialogTitle><DialogDescription>The business goes back to the platform limits. Its loyalty records are not changed.</DialogDescription></DialogHeader>
        <div className="grid gap-1"><Label htmlFor="lr-reason">Reason</Label><Textarea id="lr-reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} /></div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button variant="destructive" disabled={remove.isPending || reason.trim().length < 5} onClick={() => remove.mutate()}>Remove</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
