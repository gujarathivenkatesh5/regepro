import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Ban, Building2, CheckCircle2, Download, History, Loader2, LogIn, RotateCcw, Search, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RecordIdBadge } from "@/components/ids/RecordIdBadge";
import { formatInr } from "@/lib/billing-rules";
import { hasPerm, type PlatformAccess } from "@/lib/platform-admin";
import {
  ACCOUNT_TYPES, ADMIN_ACCESS_MINUTES, PERSON_STATUSES, PERSON_STATUS_LABELS, accountTypeLabel, accountsToCsv, adminAccessPath, adminAccessTarget,
  type AccountRow, type PersonStatus,
} from "@/lib/account-control";
import { accountHistory, approveBusiness, assignBusinessToOrg, globalOverview, listAccounts, setAccountStatus, startAdminAccess } from "@/lib/accounts.functions";
import { listOrganizations } from "@/lib/access-control.functions";
import { supabase } from "@/integrations/supabase/client";

const PAGE = 50;
const STATUS_FILTERS = ["pending", "active", "deactivated", "suspended", "blocked", "archived", "deleted"];
const fmt = (d: string | null) => (d ? new Date(d).toLocaleString() : "—");

export function AccountsPanel({ access }: { access: PlatformAccess }) {
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [statusFor, setStatusFor] = useState<AccountRow | null>(null);
  const [accessFor, setAccessFor] = useState<AccountRow | null>(null);
  const [assignFor, setAssignFor] = useState<AccountRow | null>(null);
  const [historyFor, setHistoryFor] = useState<AccountRow | null>(null);
  const [approving, setApproving] = useState<string | null>(null);
  const qc = useQueryClient();
  const list = useServerFn(listAccounts);
  const overviewFn = useServerFn(globalOverview);
  const doApprove = useServerFn(approveBusiness);

  async function onApprove(row: AccountRow) {
    setApproving(row.ref);
    try {
      await doApprove({ data: { businessId: row.ref } });
      toast.success(`${row.name || "Business"} approved and now live.`);
      await Promise.all([qc.invalidateQueries({ queryKey: ["admin-accounts"] }), qc.invalidateQueries({ queryKey: ["admin-global-overview"] })]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't approve business");
    } finally {
      setApproving(null);
    }
  }
  const canView = hasPerm(access, "businesses.view");

  const { data, isFetching, error } = useQuery({
    queryKey: ["admin-accounts", type, status, search, page],
    queryFn: () => list({ data: { type, status, q: search, limit: PAGE, offset: page * PAGE } }),
    placeholderData: keepPreviousData,
  });
  const overview = useQuery({ queryKey: ["admin-global-overview"], enabled: canView, queryFn: async () => JSON.parse(await overviewFn()) as Record<string, unknown> });

  async function exportCsv() {
    const all: AccountRow[] = [];
    for (let off = 0; ; off += 500) {
      const r = await list({ data: { type, status, q: search, limit: 500, offset: off } });
      all.push(...r.rows);
      if (r.rows.length < 500) break;
    }
    const csv = accountsToCsv(all);
    const url = URL.createObjectURL(new Blob([csv.startsWith("\uFEFF") ? csv : `\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `accounts-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast.success(`Exported ${all.length} accounts`);
  }

  const total = data?.total ?? 0;
  return (
    <div className="grid grid-cols-1 gap-4">
      {overview.data && <GlobalOverview o={overview.data} />}
      <div className="glass rounded-2xl p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Manage All Accounts</h2>
            <p className="text-sm text-muted-foreground">Every person, agency, enterprise and business on the platform. Passwords are never shown or changed here.</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => void exportCsv()}><Download /> Export CSV</Button>
        </div>
        <form className="mt-4 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); setPage(0); setSearch(q.trim()); }}>
          <div className="relative min-w-56 flex-1">
            <Search className="absolute left-2 top-2.5 size-4 text-muted-foreground" />
            <Input className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, email, mobile or account ID" aria-label="Search accounts" />
          </div>
          <Select value={type || "all"} onValueChange={(v) => { setType(v === "all" ? "" : v); setPage(0); }}>
            <SelectTrigger className="w-full sm:w-48" aria-label="Account type"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="all">All account types</SelectItem>{ACCOUNT_TYPES.map((t) => <SelectItem key={t.id} value={t.id}>{t.label}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={status || "all"} onValueChange={(v) => { setStatus(v === "all" ? "" : v); setPage(0); }}>
            <SelectTrigger className="w-full sm:w-40" aria-label="Status"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="all">All statuses</SelectItem>{STATUS_FILTERS.map((s) => <SelectItem key={s} value={s} className="capitalize">{s}</SelectItem>)}</SelectContent>
          </Select>
          <Button type="submit" variant="hero">Search</Button>
        </form>
        {error && <p className="mt-3 text-sm text-destructive">{(error as Error).message}</p>}
        <div className="mt-4 min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
          <table className="w-full min-w-[900px] text-sm tabular-nums">
            <thead className="text-left text-xs text-muted-foreground"><tr>
              <th className="py-2 pr-2">Account</th><th className="pr-2">Type</th><th className="pr-2">Contact</th><th className="pr-2">Status</th>
              <th className="pr-2">Registered</th><th className="pr-2">Last login</th><th className="pr-2">Plan / businesses</th><th className="text-right">Actions</th>
            </tr></thead>
            <tbody>
              {(data?.rows ?? []).map((r) => {
                const target = adminAccessTarget(r);
                return (
                  <tr key={`${r.kind}-${r.ref}`} className="border-t border-border align-top">
                    <td className="py-2 pr-2"><div className="font-medium">{r.name || "—"}</div>{r.account_id ? <RecordIdBadge publicId={r.account_id} /> : <span className="text-xs text-muted-foreground">No ID yet</span>}</td>
                    <td className="pr-2"><Badge variant="secondary">{accountTypeLabel(r.account_type)}</Badge>{r.parent && <div className="mt-1 text-xs text-muted-foreground">in {r.parent}</div>}</td>
                    <td className="pr-2"><div className="break-all">{r.email || "—"}</div><div className="text-xs text-muted-foreground">{r.phone}</div></td>
                    <td className="pr-2"><Badge variant={r.status === "active" ? "outline" : "destructive"} className="capitalize">{r.status}</Badge></td>
                    <td className="pr-2 text-xs">{fmt(r.registered_at)}</td>
                    <td className="pr-2 text-xs">{r.kind === "business" ? "—" : fmt(r.last_login)}</td>
                    <td className="pr-2 text-xs">{r.plan && <div>{r.plan}</div>}{r.kind !== "business" && <div>{r.businesses} business{r.businesses === 1 ? "" : "es"}</div>}</td>
                    <td className="text-right">
                      <div className="flex flex-wrap justify-end gap-1">
                        {target && hasPerm(access, "accounts.access") && r.status !== "deleted" && <Button size="sm" variant="hero" onClick={() => setAccessFor(r)}><LogIn /> Access dashboard</Button>}
                        {r.kind === "business" && r.status === "pending" && hasPerm(access, "accounts.manage") && (
                          <Button size="sm" variant="default" disabled={approving === r.ref} onClick={() => onApprove(r)}>
                            {approving === r.ref ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Approve
                          </Button>
                        )}
                        {r.kind === "person" && hasPerm(access, "accounts.manage") && <Button size="sm" variant="outline" onClick={() => setStatusFor(r)}>{r.status === "active" ? <Ban /> : <RotateCcw />} Status</Button>}
                        {r.kind === "business" && hasPerm(access, "accounts.manage") && r.status !== "deleted" && <Button size="sm" variant="ghost" onClick={() => setAssignFor(r)}><Building2 /> Assign</Button>}
                        <Button size="sm" variant="ghost" aria-label={`History of ${r.name}`} onClick={() => setHistoryFor(r)}><History /></Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {data && data.rows.length === 0 && <tr><td colSpan={8} className="py-6 text-center text-muted-foreground">No accounts match.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
          <span>{isFetching ? <Loader2 className="inline size-4 animate-spin" /> : `${total} account${total === 1 ? "" : "s"}`}</span>
          <span className="flex gap-2">
            <Button size="sm" variant="ghost" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</Button>
            <Button size="sm" variant="ghost" disabled={(page + 1) * PAGE >= total} onClick={() => setPage((p) => p + 1)}>Next</Button>
          </span>
        </div>
      </div>
      {hasPerm(access, "activity.view") && <AdminAccessLog />}
      <StatusDialog row={statusFor} onClose={() => setStatusFor(null)} />
      <AccessDialog row={accessFor} onClose={() => setAccessFor(null)} />
      <AssignDialog row={assignFor} onClose={() => setAssignFor(null)} />
      <HistoryDialog row={historyFor} onClose={() => setHistoryFor(null)} />
    </div>
  );
}

function GlobalOverview({ o }: { o: Record<string, unknown> }) {
  const n = (k: string) => Number(o[k] ?? 0);
  const people = (o["people"] ?? {}) as Record<string, number>;
  const pstat = (o["people_status"] ?? {}) as Record<string, number>;
  const util = (o["utilization"] ?? {}) as Record<string, number>;
  const recent = (o["recent_registrations"] ?? []) as { kind: string; name: string; at: string }[];
  const admin = (o["recent_admin"] ?? []) as { action: string; created_at: string; actor: string }[];
  const top = (o["top_revenue"] ?? []) as { business_id: string; name: string; paise: number }[];
  const storage = o["storage_bytes"] == null ? "—" : `${(Number(o["storage_bytes"]) / 1048576).toFixed(1)} MB`;
  const cards: [string, string | number][] = [
    ["Total accounts (logins)", n("people_total")], ["Business owners", people["business_owner"] ?? 0], ["Agency accounts", people["agency"] ?? 0],
    ["Enterprise accounts", people["enterprise"] ?? 0], ["Businesses", n("businesses")], ["Agencies", n("agencies")], ["Enterprises", n("enterprises")],
    ["Employees", n("employees")], ["Org team members", n("org_members")], ["Active businesses", n("businesses_active")],
    ["Inactive businesses", n("businesses_inactive")], ["Suspended businesses", n("businesses_suspended")], ["Suspended organizations", n("orgs_suspended")],
    ["Blocked / suspended logins", (pstat["blocked"] ?? 0) + (pstat["suspended"] ?? 0) + (pstat["deactivated"] ?? 0)],
    ["Active subscriptions", n("subs_active")], ["Free trials", n("subs_trial")], ["Expired subscriptions", n("subs_expired")],
    ["Total revenue", formatInr(n("revenue_paise"))], ["Revenue, 30 days", formatInr(n("revenue_30d_paise"))],
    ["AI requests, 30 days", n("ai_calls_30d")], ["Storage used", storage], ["Open Admin Access sessions", n("admin_access_open")],
  ];
  const utilLabels: Record<string, string> = { review_qr_codes: "Review QR codes", smart_codes: "Smart QR / NFC", landing_pages: "Landing pages", staff_members: "Staff", customers: "Customers", review_drafts: "AI reviews", invoices: "Invoices", appointments: "Bookings", products: "Products", leads: "Leads" };
  return (
    <div className="glass rounded-2xl p-5">
      <h2 className="text-lg font-semibold">Global overview</h2>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
        {cards.map(([l, v]) => <div key={l} className="rounded-xl border border-border p-3"><div className="text-xs text-muted-foreground">{l}</div><div className="text-lg font-semibold tabular-nums">{v}</div></div>)}
      </div>
      <div className="mt-4 grid grid-cols-1 gap-4 text-sm tabular-nums md:grid-cols-2 xl:grid-cols-4 [&_li]:min-w-0 [&_li]:gap-2 [&_li>span:first-child]:min-w-0 [&_li>span:first-child]:flex-1 [&_li>span:first-child]:break-words">
        <div className="min-w-0"><h3 className="font-medium">Feature use (businesses using it)</h3><ul className="mt-1 space-y-0.5">{Object.entries(util).map(([k, v]) => <li key={k} className="flex justify-between"><span>{utilLabels[k] ?? k}</span><span className="shrink-0">{v}</span></li>)}</ul></div>
        <div className="min-w-0"><h3 className="font-medium">Revenue by account</h3><ul className="mt-1 space-y-0.5">{top.length === 0 && <li className="text-muted-foreground">No paid plans yet.</li>}{top.map((t) => <li key={t.business_id} className="flex justify-between gap-2"><span className="truncate" title={t.name}>{t.name}</span><span className="shrink-0">{formatInr(Number(t.paise))}</span></li>)}</ul></div>
        <div className="min-w-0"><h3 className="font-medium">Recent registrations</h3><ul className="mt-1 space-y-0.5">{recent.map((r, i) => <li key={i} className="flex justify-between gap-2"><span className="truncate">{r.name || "—"} <span className="text-xs text-muted-foreground">({accountTypeLabel(r.kind === "person" ? "individual" : r.kind)})</span></span><span className="shrink-0 text-xs text-muted-foreground">{new Date(r.at).toLocaleDateString()}</span></li>)}</ul></div>
        <div className="min-w-0"><h3 className="font-medium">Recent admin activity</h3><ul className="mt-1 space-y-0.5">{admin.map((a, i) => <li key={i} className="flex justify-between gap-2"><span className="truncate">{a.action}</span><span className="shrink-0 text-xs text-muted-foreground">{new Date(a.created_at).toLocaleDateString()}</span></li>)}</ul></div>
      </div>
    </div>
  );
}

function StatusDialog({ row, onClose }: { row: AccountRow | null; onClose: () => void }) {
  const [status, setStatus] = useState<PersonStatus>("suspended");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setStatus("suspended");
    setReason("");
    setBusy(false);
  }, [row?.ref]);
  const fn = useServerFn(setAccountStatus);
  const qc = useQueryClient();
  async function save() {
    if (!row) return;
    setBusy(true);
    try {
      await fn({ data: { userId: row.ref, status, reason, confirm: true } });
      toast.success(status === "active" ? "Account restored — they can sign in again" : `Account ${PERSON_STATUS_LABELS[status].toLowerCase()} — sign-in is blocked`);
      await qc.invalidateQueries({ queryKey: ["admin-accounts"] });
      onClose(); setReason("");
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog open={!!row} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Account status — {row?.name}</DialogTitle><DialogDescription>Anything except Active stops this person signing in. Their data, businesses and password stay as they are.</DialogDescription></DialogHeader>
        <div className="grid gap-3">
          <div><Label>New status</Label>
            <Select value={status} onValueChange={(v) => setStatus(v as PersonStatus)}><SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{PERSON_STATUSES.map((s) => <SelectItem key={s} value={s}>{s === "active" ? "Active (activate / restore)" : PERSON_STATUS_LABELS[s]}</SelectItem>)}</SelectContent></Select></div>
          <div><Label htmlFor="acc-reason">Reason {status !== "active" && "(required)"}</Label><Textarea id="acc-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></div>
        </div>
        <DialogFooter><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant={status === "active" ? "hero" : "destructive"} disabled={busy || (status !== "active" && reason.trim().length < 5)} onClick={() => void save()}>{busy && <Loader2 className="animate-spin" />} Confirm</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AccessDialog({ row, onClose }: { row: AccountRow | null; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [minutes, setMinutes] = useState(60);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setReason("");
    setMinutes(60);
    setBusy(false);
  }, [row?.ref]);
  const fn = useServerFn(startAdminAccess);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const target = row ? adminAccessTarget(row) : null;
  async function start() {
    if (!target) return;
    setBusy(true);
    try {
      await fn({ data: { type: target.type, id: target.id, reason, minutes, confirm: true } });
      await qc.invalidateQueries();
      toast.success("Admin Access started — every change is recorded");
      onClose(); setReason("");
      navigate({ href: adminAccessPath(target) });
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog open={!!row} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle><ShieldCheck className="mr-1 inline size-5" />Access account dashboard</DialogTitle>
          <DialogDescription>Open {row?.name}'s dashboard with full management rights. You don't need or see their password, ownership stays with them, and every change you make is logged with your name until you exit.</DialogDescription></DialogHeader>
        <div className="grid gap-3">
          <div><Label htmlFor="aa-reason">Reason (required)</Label><Textarea id="aa-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="e.g. Owner asked for help setting up review platforms" /></div>
          <div><Label>Time limit</Label>
            <Select value={String(minutes)} onValueChange={(v) => setMinutes(Number(v))}><SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{ADMIN_ACCESS_MINUTES.map((m) => <SelectItem key={m} value={String(m)}>{m < 60 ? `${m} minutes` : `${m / 60} hour${m === 60 ? "" : "s"}`}</SelectItem>)}</SelectContent></Select></div>
        </div>
        <DialogFooter><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="hero" disabled={busy || reason.trim().length < 5} onClick={() => void start()}>{busy && <Loader2 className="animate-spin" />} Confirm and open</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AssignDialog({ row, onClose }: { row: AccountRow | null; onClose: () => void }) {
  const orgsFn = useServerFn(listOrganizations);
  const fn = useServerFn(assignBusinessToOrg);
  const qc = useQueryClient();
  const [group, setGroup] = useState("");
  const [level, setLevel] = useState<"view" | "manage">("manage");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setGroup("");
    setLevel("manage");
    setBusy(false);
  }, [row?.ref]);
  const { data: orgs = [] } = useQuery({ queryKey: ["admin-orgs-all"], enabled: !!row, queryFn: () => orgsFn({ data: { kind: "" } }) });
  async function save() {
    if (!row || !group) return;
    setBusy(true);
    try {
      await fn({ data: { groupId: group, businessId: row.ref, access: level } });
      toast.success("Business added to the organization");
      await qc.invalidateQueries({ queryKey: ["admin-accounts"] });
      onClose();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog open={!!row} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Assign {row?.name} to an agency or enterprise</DialogTitle><DialogDescription>The link is active straight away and recorded in the activity log. The owner keeps ownership.</DialogDescription></DialogHeader>
        <div className="grid gap-3">
          <Select value={group} onValueChange={setGroup}><SelectTrigger aria-label="Organization"><SelectValue placeholder="Choose an organization" /></SelectTrigger>
            <SelectContent>{(orgs as { id: string; name: string; kind: string; public_id: string }[]).map((o) => <SelectItem key={o.id} value={o.id}>{o.name} · {o.kind} · {o.public_id}</SelectItem>)}</SelectContent></Select>
          <Select value={level} onValueChange={(v) => setLevel(v as "view" | "manage")}><SelectTrigger aria-label="Access level"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="manage">Can manage</SelectItem><SelectItem value="view">View only</SelectItem></SelectContent></Select>
        </div>
        <DialogFooter><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="hero" disabled={!group || busy} onClick={() => void save()}>{busy && <Loader2 className="animate-spin" />} Assign</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function HistoryDialog({ row, onClose }: { row: AccountRow | null; onClose: () => void }) {
  const fn = useServerFn(accountHistory);
  const { data, isLoading, error } = useQuery({ queryKey: ["account-history", row?.kind, row?.ref], enabled: !!row, queryFn: () => fn({ data: { kind: row!.kind, ref: row!.ref } }) });
  const items = useMemo(() => data ?? [], [data]);
  return (
    <Dialog open={!!row} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader><DialogTitle>History — {row?.name}</DialogTitle><DialogDescription>{items.length >= 100 ? "Showing latest 100 recorded events." : "Recorded events."}</DialogDescription></DialogHeader>
        <div className="max-h-[60vh] space-y-1 overflow-y-auto text-sm">
          {isLoading && <p className="text-muted-foreground">Loading…</p>}
          {error && <p className="text-destructive">{(error as Error).message}</p>}
          {!isLoading && items.length === 0 && <p className="text-muted-foreground">Nothing recorded yet.</p>}
          {items.map((h, i) => <div key={i} className="border-b border-border py-1 last:border-0"><div className="flex flex-wrap gap-2"><span className="text-xs text-muted-foreground">{new Date(h.at).toLocaleString()}</span><span className="font-medium">{h.action}</span>{h.actor && <span className="text-xs text-muted-foreground">by {h.actor}</span>}</div><div className="break-all text-xs text-muted-foreground">{h.detail}</div></div>)}
        </div>
      </DialogContent>
    </Dialog>
  );
}

type SessionRow = { id: string; admin_id: string; target_type: string; target_id: string; target_label: string; reason: string; started_at: string; expires_at: string; ended_at: string | null; end_reason: string };
type ActionRow = { session_id: string; table_name: string; operation: string; row_ref: string; created_at: string };

/** Every Admin Access session with what was changed — who, which account, when. */
function AdminAccessLog() {
  const [open, setOpen] = useState<string | null>(null);
  const qc = useQueryClient();
  const { data: sessions = [], isError: sessionsError, refetch: refetchSessions } = useQuery({
    queryKey: ["admin-access-log"],
    queryFn: async () => {
      const { data, error } = await supabase.from("admin_access_sessions").select("*").order("started_at", { ascending: false }).limit(30);
      if (error) throw error;
      return (data ?? []) as SessionRow[];
    },
  });
  const { data: actions = [], isError: actionsError } = useQuery({
    queryKey: ["admin-access-actions", open], enabled: !!open,
    queryFn: async () => {
      const { data, error } = await supabase.from("admin_access_actions").select("session_id, table_name, operation, row_ref, created_at").eq("session_id", open!).order("created_at", { ascending: false }).limit(200);
      if (error) throw error;
      return (data ?? []) as ActionRow[];
    },
  });
  const live = (s: SessionRow) => !s.ended_at && new Date(s.expires_at) > new Date();
  return (
    <div className="glass rounded-2xl p-5">
      <h2 className="text-lg font-semibold">Admin Access log</h2>
      <p className="text-sm text-muted-foreground">Each session records the admin, the account, the reason and every change made.</p>
      <div className="mt-3 space-y-2 text-sm">
        {(sessionsError || actionsError) && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            <span>Couldn&apos;t load Admin Access log data.</span>
            <Button type="button" size="sm" variant="outline" className="min-h-7 text-xs" onClick={() => void refetchSessions()}>Retry</Button>
          </div>
        )}
        {!sessionsError && sessions.length === 0 && <p className="text-muted-foreground">No Admin Access sessions yet.</p>}
        {sessions.map((s) => (
          <div key={s.id} className="rounded-xl border border-border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={live(s) ? "destructive" : "outline"}>{live(s) ? "Open" : s.ended_at ? "Ended" : "Expired"}</Badge>
              <span className="font-medium">{s.target_label || s.target_id}</span><span className="text-xs text-muted-foreground capitalize">{s.target_type}</span>
              <span className="text-xs text-muted-foreground">{new Date(s.started_at).toLocaleString()}</span>
              <span className="ml-auto flex gap-1">
                <Button size="sm" variant="ghost" onClick={() => setOpen(open === s.id ? null : s.id)}>{open === s.id ? "Hide changes" : "Show changes"}</Button>
                {live(s) && <Button size="sm" variant="outline" onClick={() => void supabase.rpc("admin_access_end", { _session_id: s.id }).then(({ error }) => { if (error) toast.error(error.message); else { toast.success("Session ended"); void qc.invalidateQueries(); } })}>End</Button>}
              </span>
            </div>
            <div className="mt-1 text-xs text-muted-foreground">Reason: {s.reason}{s.end_reason && ` · ${s.end_reason}`}</div>
            {open === s.id && (
              <ul className="mt-2 space-y-0.5 text-xs">
                {actions.length === 0 && <li className="text-muted-foreground">No changes were made.</li>}
                {actions.map((a, i) => <li key={i} className="flex gap-2"><span className="text-muted-foreground">{new Date(a.created_at).toLocaleTimeString()}</span><span className="font-medium">{a.operation}</span><span>{a.table_name.replace(/_/g, " ")}</span><span className="font-mono text-muted-foreground">{a.row_ref}</span></li>)}
              </ul>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
