import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Building2, History, Loader2, Search, ShieldCheck, UserX, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SectionCard } from "@/components/manage/shared";
import { StatusBadge } from "@/components/ops/common";
import { errorMessage } from "@/lib/db";
import { ACCESS_CATEGORIES, DECISION_LABELS, ENFORCEMENT_LABELS, categoryChanges, pickModeOf, planDefault, resolvePermission, type AccessCategory, type CatalogueEntry, type OverrideMode, type PickMode } from "@/lib/access-control";
import { accessProfile, accessSearch, setAccess, setOrganizationStatus, setUserRestriction } from "@/lib/access-control.functions";
import { BusinessAiAccessPanel } from "@/components/admin/AiHubPanels";

type Target = { type: "business" | "organization"; id: string; label: string };
const MODE_LABEL: Record<PickMode, string> = { inherit: "Follow plan", enable: "Force on", disable: "Off", restrict: "Restricted (locked)" };

/** Master Admin Access Control: search any business or organization and set what it can use, with reasons and history. */
export function AccessControlPanel({ initial }: { initial?: Target | undefined }) {
  const search = useServerFn(accessSearch);
  const [q, setQ] = useState("");
  const [target, setTarget] = useState<Target | null>(initial ?? null);
  useEffect(() => { if (initial) setTarget(initial); }, [initial?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const results = useQuery({ queryKey: ["access-search", q], queryFn: () => search({ data: { q } }), enabled: q.trim().length >= 2 });
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <SectionCard title="Access Control" description="The one place to switch features, AI, integrations, organization tools and subscription options on, off or locked — for a business, an agency/enterprise, or one person. Order: suspension → platform switch → restriction → person → business setting → organization → plan.">
        <div className="relative max-w-xl"><Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
          <Input aria-label="Search" className="pl-9" placeholder="BIZ-…, AGY-…, ENT-…, business ID, name, email or phone" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        {results.isFetching && <Loader2 className="mt-3 animate-spin" />}
        {results.data && (results.data.businesses.length + results.data.organizations.length > 0 ? (
          <ul className="mt-3 grid gap-1 text-sm">
            {results.data.businesses.map((b) => <li key={b.id}><button type="button" className="flex w-full min-w-0 flex-wrap items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted" onClick={() => { setTarget({ type: "business", id: b.id, label: `${b.name} · ${b.bid}` }); setQ(""); }}><Building2 className="size-4 shrink-0 text-primary" /><span className="min-w-0 truncate font-medium">{b.name || "Unnamed"}</span><span className="font-mono text-xs text-muted-foreground">Business ID {b.bid}</span><span className="text-xs text-muted-foreground">{b.city}</span><StatusBadge value={b.account_status === "active" ? "active" : "pending"} label={b.account_status} /></button></li>)}
            {results.data.organizations.map((o) => <li key={o.id}><button type="button" className="flex w-full min-w-0 flex-wrap items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted" onClick={() => { setTarget({ type: "organization", id: o.id, label: `${o.name} · ${o.public_id}` }); setQ(""); }}><Users className="size-4 shrink-0 text-primary" /><span className="min-w-0 truncate font-medium">{o.name}</span><span className="font-mono text-xs text-muted-foreground">{o.public_id}</span><span className="text-xs capitalize text-muted-foreground">{o.kind}</span><StatusBadge value={o.status === "active" ? "active" : "inactive"} label={o.status} /></button></li>)}
          </ul>) : <p className="mt-3 text-sm text-muted-foreground">Nothing found.</p>)}
      </SectionCard>
      {target && <TargetEditor key={target.type + target.id} target={target} />}
    </div>
  );
}

function TargetEditor({ target }: { target: Target }) {
  const qc = useQueryClient();
  const profile = useServerFn(accessProfile); const save = useServerFn(setAccess); const saveUser = useServerFn(setUserRestriction); const orgStatus = useServerFn(setOrganizationStatus);
  const key = ["access-profile", target.type, target.id];
  const { data, isLoading, error, refetch } = useQuery({ queryKey: key, queryFn: () => profile({ data: { type: target.type, id: target.id } }) });
  const [reason, setReason] = useState(""); const [until, setUntil] = useState(""); const [busy, setBusy] = useState(false);
  const [person, setPerson] = useState(""); const [userKey, setUserKey] = useState(""); const [includeCustom, setIncludeCustom] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const expiresAt = until ? new Date(`${until}T23:59:59+05:30`).toISOString() : null;

  const catalogue = useMemo(() => (data?.catalogue ?? []) as CatalogueEntry[], [data?.catalogue]);
  const selectedUserKey = userKey || catalogue[0]?.key || "";
  const byCat = useMemo(() => ACCESS_CATEGORIES.map((c) => ({ ...c, items: catalogue.filter((e) => e.category === c.id) })), [catalogue]);

  if (isLoading) return <Loader2 className="animate-spin" />;
  if (error || !data) return (
    <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-4 text-sm">
      <span>{errorMessage(error)}</span>
      <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
    </div>
  );

  async function apply(keys: string[], mode: PickMode): Promise<void> {
    if (!keys.length) { toast.message("Nothing to change — every item here already has its own setting"); return; }
    if (mode !== "inherit" && reason.trim().length < 3) { toast.error("Add a short reason first"); return; }
    setBusy(true);
    try { await save({ data: { type: target.type, id: target.id, keys, mode, reason, expiresAt } }); toast.success(`${keys.length} permission${keys.length > 1 ? "s" : ""} updated`); await refresh(); }
    catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  }

  const isBiz = data.type === "business";
  const overrides = isBiz ? data.overrides.map((o) => ({ key: o.key, mode: o.mode as OverrideMode | null, enabled: o.enabled, expires_at: o.expires_at, reason: o.reason })) : [];
  const orgOwn = !isBiz ? data.policies.filter((p) => !p.set_by_org) : [];
  const orgSelf = !isBiz ? data.policies.filter((p) => p.set_by_org) : [];
  const pickFor = (k: string): PickMode => isBiz ? pickModeOf(overrides.find((o) => o.key === k)) : ((orgOwn.find((p) => p.key === k)?.mode as OverrideMode | undefined) ?? "inherit");
  const decision = (e: CatalogueEntry) => isBiz ? resolvePermission({
    key: e.key, catalogue: e, accountStatus: data.business.account_status, platformSwitches: data.platformSwitches, overrides,
    orgPolicies: data.orgPolicies.map((p) => ({ key: p.key, mode: p.mode as OverrideMode, expires_at: p.expires_at })), userRestrictions: [], planFeatures: data.plan.features,
  }) : null;

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <SectionCard title={target.label} description={isBiz ? `Plan: ${data.plan.name}. Organizations: ${data.orgs.map((o) => `${o.name} (${o.public_id})`).join(", ") || "none"}.` : `${data.organization.kind === "agency" ? "Agency" : "Enterprise"} · ${data.clients.filter((c) => c.status === "active").length} client businesses · ${data.members.length} members`}
        actions={!isBiz ? (
          <div className="flex gap-2">
            {data.organization.status !== "suspended" ? <Button size="sm" variant="ghost" className="text-destructive" onClick={() => { if (confirm("Suspend this organization? Its members lose access to client businesses until reactivated.")) void orgStatus({ data: { id: target.id, status: "suspended" } }).then(refresh).catch((e) => toast.error(errorMessage(e))); }}>Suspend</Button>
              : <Button size="sm" variant="glass" onClick={() => void orgStatus({ data: { id: target.id, status: "active" } }).then(refresh).catch((e) => toast.error(errorMessage(e)))}>Reactivate</Button>}
          </div>) : undefined}>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="ac-reason">Reason (kept in history)</Label><Input id="ac-reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Agreed in sales call, trial of CRM" /></div>
          <div className="grid gap-1.5"><Label htmlFor="ac-until">Until (optional)</Label><Input id="ac-until" type="date" value={until} onChange={(e) => setUntil(e.target.value)} /></div>
        </div>
        <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs text-muted-foreground"><Checkbox checked={includeCustom} onCheckedChange={(v) => setIncludeCustom(v === true)} />Category buttons also replace items that already have their own setting</label>
        {!isBiz && orgSelf.length > 0 && <p className="mt-2 text-xs text-muted-foreground">The organization itself has switched off: {orgSelf.map((p) => catalogue.find((c) => c.key === p.key)?.label ?? p.key).join(", ")}.</p>}
      </SectionCard>

      {byCat.filter((c) => c.items.length).map((c) => (
        <SectionCard key={c.id} title={c.label} actions={
          <div className="flex flex-wrap gap-1">{(["enable", "disable", "restrict", "inherit"] as PickMode[]).map((m) => (
            <Button key={m} size="sm" variant={m === "restrict" ? "ghost" : "glass"} disabled={busy} onClick={() => {
              const keys = m === "inherit" ? c.items.map((e) => e.key) : categoryChanges(catalogue, c.id as AccessCategory, isBiz ? overrides : orgOwn.map((p) => ({ key: p.key, mode: p.mode as OverrideMode, enabled: null, expires_at: p.expires_at })), includeCustom);
              if (confirm(`${MODE_LABEL[m]} for ${keys.length} item(s) in ${c.label}?`)) void apply(keys, m);
            }}>{m === "inherit" ? "Reset all" : `All ${MODE_LABEL[m].toLowerCase()}`}</Button>))}</div>}>
          <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[720px] text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Permission</th>{isBiz && <th>Plan default</th>}{isBiz && <th>Right now</th>}<th>Setting</th><th>How it's enforced</th></tr></thead>
            <tbody>{c.items.map((e) => {
              const d = decision(e); const pick = pickFor(e.key); const ov = overrides.find((o) => o.key === e.key);
              return (
                <tr key={e.key} className="border-t border-border align-top">
                  <td className="py-2"><p className="font-medium">{e.label}</p>{ov?.reason && <p className="text-xs text-muted-foreground">{ov.reason}{ov.expires_at ? ` · until ${new Date(ov.expires_at).toLocaleDateString("en-IN")}` : ""}</p>}</td>
                  {isBiz && <td><StatusBadge value={planDefault(e, e.key, data.plan.features) ? "active" : "inactive"} label={planDefault(e, e.key, data.plan.features) ? "On" : "Off"} /></td>}
                  {isBiz && d && <td><StatusBadge value={d.allowed ? "active" : "inactive"} label={d.allowed ? "On" : "Off"} /><p className="text-xs text-muted-foreground">{DECISION_LABELS[d.source]}</p></td>}
                  <td><select aria-label={`${e.label} setting`} disabled={busy} className="h-8 min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-xs" value={pick} onChange={(ev) => void apply([e.key], ev.target.value as PickMode)}>
                    {(Object.keys(MODE_LABEL) as PickMode[]).map((m) => <option key={m} value={m}>{m === "inherit" ? (isBiz ? "Follow plan / organization" : "No organization rule") : MODE_LABEL[m]}</option>)}</select></td>
                  <td className="text-xs text-muted-foreground">{ENFORCEMENT_LABELS[e.enforcement]}</td>
                </tr>);
            })}</tbody></table></div>
          {c.id === "ai" && isBiz && <div className="mt-4"><BusinessAiAccessPanel businessId={data.business.id} /></div>}
        </SectionCard>
      ))}

      {isBiz && (
        <SectionCard title="Restrict for one person" description="Block one permission for one person in this business without touching anyone else. The main admin is never restricted.">
          <div className="grid gap-2 sm:grid-cols-3 sm:items-end">
            <select aria-label="Person" className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-base sm:text-sm" value={person} onChange={(e) => setPerson(e.target.value)}>
              <option value="">Choose a person…</option>{data.people.map((p) => <option key={p.user_id} value={p.user_id}>{p.name} ({p.role})</option>)}</select>
            <select aria-label="Permission" className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-base sm:text-sm" value={selectedUserKey} onChange={(e) => setUserKey(e.target.value)}>{catalogue.map((e) => <option key={e.key} value={e.key}>{e.label}</option>)}</select>
            <Button variant="glass" disabled={!person || !selectedUserKey || busy} onClick={() => {
              void saveUser({ data: { businessId: data.business.id, userId: person, key: selectedUserKey, restricted: true, reason, expiresAt } }).then(() => { toast.success("Restricted"); return refresh(); }).catch((e) => toast.error(errorMessage(e)));
            }}><UserX /> Restrict</Button>
          </div>
          {data.userRules.length > 0 && <div className="mt-3 min-w-0 max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[540px] text-sm"><tbody>{data.userRules.map((r) => (
            <tr key={r.id} className="border-t border-border"><td className="py-1.5">{data.people.find((p) => p.user_id === r.user_id)?.name ?? r.user_id.slice(0, 8)}</td><td>{catalogue.find((c) => c.key === r.key)?.label ?? r.key}</td>
              <td className="text-xs text-muted-foreground">{r.reason}{r.expires_at ? ` · until ${new Date(r.expires_at).toLocaleDateString("en-IN")}` : ""}</td>
              <td className="text-right"><Button size="sm" variant="ghost" onClick={() => void saveUser({ data: { businessId: data.business.id, userId: r.user_id, key: r.key, restricted: false } }).then(refresh).catch((e) => toast.error(errorMessage(e)))}>Remove</Button></td></tr>))}</tbody></table></div>}
        </SectionCard>
      )}

      {!isBiz && (
        <SectionCard title="Client businesses & members">
          <div className="grid gap-4 lg:grid-cols-2">
            <ul className="grid gap-1 text-sm">{data.clients.map((c) => <li key={c.business_id} className="flex flex-wrap justify-between gap-2 border-t border-border py-1"><span className="min-w-0 break-words">{c.name} <span className="font-mono text-xs text-muted-foreground">{c.bid}</span></span><span className="shrink-0 text-xs text-muted-foreground">{c.access_level} · {c.status}</span></li>)}{!data.clients.length && <li className="text-muted-foreground">No client businesses yet.</li>}</ul>
            <ul className="grid gap-1 text-sm">{data.members.map((m) => <li key={m.id} className="flex flex-wrap justify-between gap-2 border-t border-border py-1"><span className="min-w-0 break-all">{m.email}</span><span className="shrink-0 text-xs capitalize text-muted-foreground">{m.role} · {m.status}</span></li>)}</ul>
          </div>
        </SectionCard>
      )}

      <SectionCard title="Change history" description="Every permission change, who made it and when.">
        {data.history.length ? <ul className="grid gap-1 text-sm">{data.history.map((h) => {
          const after = h.after as { mode?: string; enabled?: boolean } | null; const before = h.before as { mode?: string; enabled?: boolean } | null;
          const show = (v: { mode?: string; enabled?: boolean } | null) => v ? (v.mode ?? (v.enabled === undefined ? "set" : v.enabled ? "enable" : "disable")) : "none";
          return <li key={h.id} className="flex flex-wrap items-center gap-2 border-t border-border py-1"><History className="size-3.5 text-muted-foreground" /><span className="text-xs text-muted-foreground">{new Date(h.created_at).toLocaleString("en-IN")}</span><span className="font-medium">{catalogue.find((c) => h.key.endsWith(c.key))?.label ?? h.key}</span><span className="text-xs">{show(before)} → {show(after)}</span><span className="text-xs capitalize text-muted-foreground">{h.target_type}</span></li>;
        })}</ul> : <p className="flex items-center gap-2 text-sm text-muted-foreground"><ShieldCheck className="size-4" /> No changes yet.</p>}
      </SectionCard>
    </div>
  );
}
