import { useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Lock, Search, Unlock, Unlink, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { applyAdjustment, CARD_EVENT_LABEL, reasonProblem, walletAdminMessage } from "@/lib/wallet-admin";

type Row = {
  id: string; business_id: string; bid: string | null; business_name: string; program_name: string; name: string; phone_masked: string | null;
  code: string; stamps: number; stamps_required: number; rewards_available: number; rewards_redeemed: number; total_stamps: number;
  in_wallet: boolean; frozen: boolean; last_stamp_at: string | null; created_at: string;
};
type SearchResult = { total: number; rows: Row[]; summary: { cards: number; frozen: number; in_wallet: number; rewards_outstanding: number } };
type Detail = {
  card: {
    id: string; business_name: string; bid: string | null; program_name: string; reward: string; stamps_required: number; program_active: boolean;
    name: string; phone: string; code: string; ref_code: string; stamps: number; total_stamps: number; rewards_available: number; rewards_redeemed: number;
    in_wallet: boolean; wallet_linked_at: string | null; frozen_at: string | null; frozen_reason: string | null; last_stamp_at: string | null; created_at: string;
  };
  events: { id: string; kind: string; amount: number; note: string | null; created_at: string; by_admin: boolean }[];
};

const STATUSES = [
  { value: "all", label: "All cards" },
  { value: "active", label: "Active" },
  { value: "frozen", label: "On hold" },
  { value: "in_wallet", label: "Saved in a wallet" },
  { value: "reward_ready", label: "Reward ready" },
];
const PAGE = 50;
const n = (v: number) => Number(v ?? 0).toLocaleString("en-IN");
const when = (v: string | null) => (v ? new Date(v).toLocaleString() : "—");
const esc = (v: unknown) => { const s = String(v ?? ""); return /^[=+\-@\t\r]/.test(s) ? `"'${s.replace(/"/g, '""')}"` : `"${s.replace(/"/g, '""')}"`; };

/** Master Admin → Customer Wallet Management: search stamp cards across businesses, view history, put on hold, correct balances, remove from a wallet. */
export function WalletManagementPanel({ canManage }: { canManage: boolean }) {
  const [q, setQ] = useState("");
  const [applied, setApplied] = useState({ q: "", business: "", status: "all" });
  const [business, setBusiness] = useState("");
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);

  const { data, isLoading, isFetching, error } = useQuery({
    queryKey: ["admin-wallets", applied, page],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_wallet_search", { _q: applied.q, _business: applied.business, _status: applied.status, _limit: PAGE, _offset: page * PAGE });
      if (error) throw error;
      return data as unknown as SearchResult;
    },
  });

  const run = (next?: Partial<typeof applied>) => { setPage(0); setApplied({ q: q.trim(), business: business.trim(), status, ...next }); };
  const s = data?.summary;
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1;

  const exportCsv = () => {
    const rows = data?.rows ?? [];
    const head = ["Business ID", "Business", "Programme", "Customer", "Mobile (masked)", "Card code", "Stamps", "Stamps needed", "Rewards ready", "Rewards used", "Total stamps", "In wallet", "On hold", "Last stamp", "Joined"];
    const lines = rows.map((r) => [r.bid, r.business_name, r.program_name, r.name, r.phone_masked, r.code, r.stamps, r.stamps_required, r.rewards_available, r.rewards_redeemed, r.total_stamps, r.in_wallet ? "yes" : "no", r.frozen ? "yes" : "no", r.last_stamp_at ?? "", r.created_at].map(esc).join(","));
    const blob = new Blob([[head.map(esc).join(","), ...lines].join("\n")], { type: "text/csv" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `customer-wallets-page-${page + 1}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };

  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="glass rounded-2xl p-5">
        <h2 className="text-lg font-semibold">Customer Wallet Management</h2>
        <p className="mt-1 text-sm text-muted-foreground">Find any customer's stamp card across businesses, see its full history and fix problems. Every card you open and every change you make is recorded in the activity log with your reason.</p>
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          {([["Customer cards", s?.cards], ["On hold", s?.frozen], ["Saved in wallets", s?.in_wallet], ["Rewards waiting", s?.rewards_outstanding]] as const).map(([label, v]) => (
            <div key={label} className="rounded-xl border border-border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="text-xl font-semibold">{v === undefined ? "…" : n(v)}</p></div>
          ))}
        </div>
      </div>

      <div className="glass rounded-2xl p-5">
        <form className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_12rem_auto]" onSubmit={(e) => { e.preventDefault(); run(); }}>
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, mobile, card code or business" aria-label="Search cards" />
          <Input value={business} onChange={(e) => setBusiness(e.target.value)} placeholder="Business ID (optional)" aria-label="Business ID" />
          <Select value={status} onValueChange={(v) => { setStatus(v); run({ status: v }); }}>
            <SelectTrigger aria-label="Card status"><SelectValue /></SelectTrigger>
            <SelectContent>{STATUSES.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
          </Select>
          <Button type="submit"><Search /> Search</Button>
        </form>

        {error ? <p className="mt-4 text-sm text-destructive">{walletAdminMessage(error)}</p> : null}
        <div className="mt-4 grid grid-cols-1 gap-2 sm:flex sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">{isLoading ? "Loading…" : `${n(data?.total ?? 0)} card${data?.total === 1 ? "" : "s"}${isFetching ? " · updating…" : ""}`}</p>
          <Button variant="glass" size="sm" onClick={exportCsv} disabled={!data?.rows.length}><Download /> Export this page (CSV)</Button>
        </div>

        <ul className="mt-3 divide-y divide-border">
          {(data?.rows ?? []).map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => setOpenId(r.id)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] gap-3 py-3 text-left hover:bg-muted/40">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{r.name} <span className="text-xs text-muted-foreground">· {r.phone_masked ?? "no mobile"} · {r.code}</span></span>
                  <span className="block truncate text-xs text-muted-foreground">{r.business_name}{r.bid ? ` (${r.bid})` : ""} · {r.program_name}</span>
                </span>
                <span className="grid justify-items-end gap-1 text-sm">
                  <span className="font-medium">{r.stamps}/{r.stamps_required}{r.rewards_available > 0 ? ` · ${r.rewards_available} ready` : ""}</span>
                  <span className="flex gap-1">{r.frozen && <Badge variant="destructive">On hold</Badge>}{r.in_wallet && <Badge variant="secondary">Wallet</Badge>}</span>
                </span>
              </button>
            </li>
          ))}
          {data && data.rows.length === 0 && <li className="py-6 text-center text-sm text-muted-foreground">No cards match.</li>}
        </ul>
        {pages > 1 && (
          <div className="mt-3 flex items-center justify-end gap-2">
            <Button variant="glass" size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</Button>
            <span className="text-sm text-muted-foreground">Page {page + 1} of {pages}</span>
            <Button variant="glass" size="sm" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
          </div>
        )}
      </div>

      <Dialog open={openId !== null} onOpenChange={(o) => { if (!o) setOpenId(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          {openId && <CardDetail id={openId} canManage={canManage} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

type Action = "freeze" | "unfreeze" | "adjust" | "unlink" | null;

function CardDetail({ id, canManage }: { id: string; canManage: boolean }) {
  const qc = useQueryClient();
  const [action, setAction] = useState<Action>(null);
  const [reason, setReason] = useState("");
  const [stampDelta, setStampDelta] = useState("0");
  const [rewardDelta, setRewardDelta] = useState("0");
  const [requestId, setRequestId] = useState("");

  const { data, isLoading, error } = useQuery({
    queryKey: ["admin-wallet-card", id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_wallet_card", { _card_id: id });
      if (error) throw error;
      return data as unknown as Detail;
    },
  });
  const c = data?.card;

  const preview = useMemo(() => {
    if (!c || action !== "adjust") return null;
    return applyAdjustment({ stamps: c.stamps, rewardsAvailable: c.rewards_available, stampsRequired: c.stamps_required }, Number(stampDelta) || 0, Number(rewardDelta) || 0);
  }, [c, action, stampDelta, rewardDelta]);

  const save = useMutation({
    mutationFn: async () => {
      const r = reasonProblem(reason);
      if (r) throw new Error(r);
      if (action === "freeze" || action === "unfreeze") {
        const { error } = await supabase.rpc("admin_wallet_freeze", { _card_id: id, _freeze: action === "freeze", _reason: reason.trim() });
        if (error) throw error;
      } else if (action === "unlink") {
        const { error } = await supabase.rpc("admin_wallet_unlink", { _card_id: id, _reason: reason.trim() });
        if (error) throw error;
      } else if (action === "adjust") {
        if (preview && !preview.ok) throw new Error(preview.problem);
        const { error } = await supabase.rpc("admin_wallet_adjust", { _card_id: id, _stamps: Number(stampDelta) || 0, _rewards: Number(rewardDelta) || 0, _reason: reason.trim(), _request_id: requestId });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      toast.success(action === "freeze" ? "Card put on hold" : action === "unfreeze" ? "Hold released" : action === "unlink" ? "Removed from the customer's wallet" : "Card corrected");
      setAction(null); setReason(""); setStampDelta("0"); setRewardDelta("0");
      void qc.invalidateQueries({ queryKey: ["admin-wallet-card", id] });
      void qc.invalidateQueries({ queryKey: ["admin-wallets"] });
    },
    onError: (e) => { const m = walletAdminMessage(e); toast.error(m.startsWith("Something") && e instanceof Error ? e.message : m); },
  });

  const start = (a: Action) => { setAction(a); setReason(""); setStampDelta("0"); setRewardDelta("0"); setRequestId(crypto.randomUUID()); };

  if (isLoading) return <p className="text-sm text-muted-foreground">Loading card…</p>;
  if (error || !c) return <p className="text-sm text-destructive">{walletAdminMessage(error)}</p>;

  return (
    <div className="grid gap-4">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2"><Wallet className="h-5 w-5" /> {c.name}</DialogTitle>
        <DialogDescription>{c.business_name}{c.bid ? ` (${c.bid})` : ""} · {c.program_name} · card {c.code}</DialogDescription>
      </DialogHeader>
      {c.frozen_at && <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">On hold since {when(c.frozen_at)}. Reason: {c.frozen_reason}</p>}
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        {([["Mobile", c.phone || "—"], ["Stamps", `${c.stamps} / ${c.stamps_required}`], ["Rewards ready", c.rewards_available], ["Rewards used", c.rewards_redeemed], ["Total stamps", c.total_stamps],
          ["Reward", c.reward], ["In a wallet", c.in_wallet ? `Yes, since ${when(c.wallet_linked_at)}` : "No"], ["Last stamp", when(c.last_stamp_at)], ["Joined", when(c.created_at)]] as const).map(([k, v]) => (
          <div key={k} className="min-w-0"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="truncate font-medium">{v}</dd></div>
        ))}
      </dl>
      {!c.program_active && <p className="text-xs text-muted-foreground">This programme is switched off by the business.</p>}

      {canManage ? (
        <div className="grid gap-3 rounded-xl border border-border p-3">
          <div className="flex flex-wrap gap-2">
            {c.frozen_at ? <Button size="sm" variant="glass" onClick={() => start("unfreeze")}><Unlock /> Release hold</Button> : <Button size="sm" variant="glass" onClick={() => start("freeze")}><Lock /> Put on hold</Button>}
            <Button size="sm" variant="glass" onClick={() => start("adjust")}>Correct stamps / rewards</Button>
            {c.in_wallet && <Button size="sm" variant="glass" onClick={() => start("unlink")}><Unlink /> Remove from wallet</Button>}
          </div>
          {action && (
            <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
              {action === "adjust" && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="grid gap-1"><Label htmlFor="wa-stamps">Stamps (+ add, − remove)</Label><Input id="wa-stamps" type="number" min={-50} max={50} value={stampDelta} onChange={(e) => setStampDelta(e.target.value)} /></div>
                  <div className="grid gap-1"><Label htmlFor="wa-rewards">Rewards (+ add, − remove)</Label><Input id="wa-rewards" type="number" min={-10} max={10} value={rewardDelta} onChange={(e) => setRewardDelta(e.target.value)} /></div>
                  {preview && <p className={`col-span-2 text-sm ${preview.ok ? "text-muted-foreground" : "text-destructive"}`}>{preview.ok ? `After this: ${preview.stamps}/${c.stamps_required} stamps, ${preview.rewardsAvailable} reward${preview.rewardsAvailable === 1 ? "" : "s"} ready${preview.rewardsFromStamps ? ` (${preview.rewardsFromStamps} from completed stamps)` : ""}.` : preview.problem}</p>}
                </div>
              )}
              {action === "freeze" && <p className="text-sm text-muted-foreground">While on hold, the business can't add stamps or use rewards and no friend bonuses are given. Nothing is deleted.</p>}
              {action === "unlink" && <p className="text-sm text-muted-foreground">The customer will no longer see this card in their wallet. The card, its stamps and history stay; they can save it again with the card link.</p>}
              <div className="grid gap-1"><Label htmlFor="wa-reason">Reason (kept in the activity log; not shown to the customer)</Label><Textarea id="wa-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} rows={2} /></div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" onClick={() => setAction(null)}>Cancel</Button>
                <Button type="submit" disabled={save.isPending || (preview !== null && !preview.ok)}>{save.isPending ? "Saving…" : "Confirm"}</Button>
              </div>
            </form>
          )}
        </div>
      ) : <p className="text-xs text-muted-foreground">Your role can view wallets only.</p>}

      <div>
        <h3 className="text-sm font-semibold">History</h3>
        <ul className="mt-2 divide-y divide-border text-sm">
          {data.events.map((e) => (
            <li key={e.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-1.5">
              <span className="min-w-0 truncate">{CARD_EVENT_LABEL[e.kind] ?? e.kind}{e.amount !== 0 && e.kind !== "enroll" ? ` · ${e.amount > 0 ? `+${e.amount}` : `−${-e.amount}`}` : ""}{e.note ? ` · ${e.note}` : ""}{e.by_admin ? " · admin" : ""}</span>
              <span className="text-xs text-muted-foreground">{when(e.created_at)}</span>
            </li>
          ))}
          {data.events.length === 0 && <li className="py-2 text-muted-foreground">No history yet.</li>}
        </ul>
      </div>
    </div>
  );
}
