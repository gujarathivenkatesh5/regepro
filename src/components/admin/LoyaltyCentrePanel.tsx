import { useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Download, Radio, RefreshCw, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { LogRetentionControl } from "./LogRetentionControl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";

type Totals = {
  businesses: number; programs: number; active_programs: number; cards: number; new_cards: number; stamps: number;
  rewards_earned: number; rewards_redeemed: number; points_earned: number; points_redeemed: number; points_enabled: number;
};
type Row = {
  id: string; bid: string | null; name: string; city: string | null; account_status: string;
  programs: number; active_programs: number; cards: number; new_cards: number; stamps: number;
  rewards_earned: number; rewards_redeemed: number; points_earned: number; points_redeemed: number;
  point_members: number; points_enabled: boolean; last_activity: string | null;
};
type Overview = { totals: Totals; rows: Row[] };

const PERIODS = [
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
  { value: "365", label: "Last 12 months" },
  { value: "0", label: "All time" },
];

const n = (v: number) => Number(v ?? 0).toLocaleString("en-IN");
const esc = (v: unknown) => { const s = String(v ?? ""); return /^[=+\-@]/.test(s) ? `"'${s.replace(/"/g, '""')}"` : `"${s.replace(/"/g, '""')}"`; };

/** Master Admin Loyalty Centre: platform-wide counts only — never customer names, phones or balances. */
export function LoyaltyCentrePanel() {
  const [live, setLive] = useState(true);
  const [days, setDays] = useState("30");
  const [q, setQ] = useState("");
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ["admin-loyalty-overview", days],
    placeholderData: keepPreviousData,
    refetchInterval: live ? 15_000 : false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_loyalty_overview", { _days: Number(days) });
      if (error) throw error;
      return data as unknown as Overview;
    },
  });
  const rows = useMemo(() => {
    const all = data?.rows ?? [];
    const s = q.trim().toLowerCase();
    return s ? all.filter((r) => `${r.name} ${r.bid ?? ""} ${r.city ?? ""}`.toLowerCase().includes(s)) : all;
  }, [data, q]);
  const t = data?.totals;
  const period = PERIODS.find((p) => p.value === days)?.label ?? "";

  const exportCsv = () => {
    const head = ["Business ID", "Business", "City", "Status", "Programmes", "Active", "Cards", "New cards", "Stamps", "Rewards earned", "Rewards used", "Points earned", "Points used", "Points members", "Points on", "Last activity"];
    const lines = rows.map((r) => [r.bid, r.name, r.city, r.account_status, r.programs, r.active_programs, r.cards, r.new_cards, r.stamps, r.rewards_earned, r.rewards_redeemed, r.points_earned, r.points_redeemed, r.point_members, r.points_enabled ? "yes" : "no", r.last_activity ?? ""].map(esc).join(","));
    const blob = new Blob([`\uFEFF${[head.map(esc).join(","), ...lines].join("\r\n")}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `loyalty-centre-${days}d.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const stats: [string, string, string?][] = t ? [
    ["Businesses using loyalty", n(t.businesses)],
    ["Stamp card programmes", n(t.programs), `${n(t.active_programs)} active`],
    ["Customer cards", n(t.cards), `${n(t.new_cards)} new in period`],
    ["Stamps given", n(t.stamps), period],
    ["Rewards earned / used", `${n(t.rewards_earned)} / ${n(t.rewards_redeemed)}`, period],
    ["Points earned / used", `${n(t.points_earned)} / ${n(t.points_redeemed)}`, `${n(t.points_enabled)} businesses with points on`],
  ] : [];

  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="glass rounded-2xl p-5">
        <div className="grid grid-cols-1 gap-3 sm:flex sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold">Loyalty Centre</h2>
            <p className="mt-1 text-sm text-muted-foreground">Stamp cards and points across every business. Only totals are shown here — customer names, phone numbers and balances stay with each business.</p>
          </div>
          <Select value={days} onValueChange={setDays}>
            <SelectTrigger className="w-full sm:w-44" aria-label="Period"><SelectValue /></SelectTrigger>
            <SelectContent>{PERIODS.map((p) => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        {error ? (
          <div role="alert" className="alert-clear-error mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
            <span>Loyalty totals could not be loaded. You may not have permission to see them.</span>
            <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
          </div>
        ) : null}
        {isLoading ? <p className="mt-4 text-sm text-muted-foreground">Loading…</p> : null}
        {t ? (
          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
            {stats.map(([label, value, hint]) => (
              <div key={label} className="rounded-xl border border-border bg-card p-3">
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
                {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
              </div>
            ))}
          </div>
        ) : null}
      </div>

      <div className="glass rounded-2xl p-5">
        <div className="grid grid-cols-1 gap-2 sm:flex sm:items-center sm:justify-between">
          <h3 className="font-semibold">By business {isFetching ? <span className="text-xs font-normal text-muted-foreground">updating…</span> : null}</h3>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button type="button" size="sm" variant={live ? "secondary" : "outline"} aria-pressed={live} onClick={() => setLive((v) => !v)}>
              <Radio className={`size-3.5 ${live ? "animate-pulse text-success" : "text-muted-foreground"}`} />
              {live ? "Live · 15s" : "Paused"}
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={isFetching} onClick={() => void refetch()}>
              <RefreshCw className={`size-3.5 ${isFetching ? "animate-spin" : ""}`} /> Refresh
            </Button>
            <div className="relative min-w-0 flex-1 sm:w-52"><Search className="absolute left-2 top-2.5 size-4 text-muted-foreground" /><Input className="pl-8" placeholder="Search business, ID or city" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search businesses" /></div>
            <Button type="button" variant="outline" onClick={exportCsv} disabled={!rows.length}><Download /> CSV</Button>
          </div>
        </div>
        {data && !rows.length ? <p className="mt-4 text-sm text-muted-foreground">No business has started a loyalty programme yet.</p> : null}
        {rows.length ? (
          <div className="mt-3 min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
            <table className="w-full min-w-[820px] text-sm tabular-nums">
              <thead className="text-left text-xs text-muted-foreground"><tr>
                <th className="p-2">Business</th><th className="p-2">Programmes</th><th className="p-2">Cards</th><th className="p-2">Stamps</th><th className="p-2">Rewards earned / used</th><th className="p-2">Points earned / used</th><th className="p-2">Last activity</th>
              </tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-border">
                    <td className="p-2"><p className="font-medium">{r.name || "Unnamed"}</p><p className="font-mono text-xs text-muted-foreground">{r.bid ?? r.id} · {r.city || "—"}</p>{r.account_status !== "active" ? <Badge variant="outline" className="mt-1">{r.account_status}</Badge> : null}</td>
                    <td className="p-2">{n(r.programs)} <span className="text-xs text-muted-foreground">({n(r.active_programs)} active)</span></td>
                    <td className="p-2">{n(r.cards)} {r.new_cards ? <span className="text-xs text-muted-foreground">+{n(r.new_cards)}</span> : null}</td>
                    <td className="p-2">{n(r.stamps)}</td>
                    <td className="p-2">{n(r.rewards_earned)} / {n(r.rewards_redeemed)}</td>
                    <td className="p-2">{r.points_enabled || r.points_earned ? `${n(r.points_earned)} / ${n(r.points_redeemed)}` : <span className="text-muted-foreground">Off</span>}</td>
                    <td className="p-2 text-xs text-muted-foreground">{r.last_activity ? new Date(r.last_activity).toLocaleDateString("en-IN") : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      <div className="glass grid gap-2 rounded-2xl p-5">
        <h3 className="text-sm font-semibold">Loyalty &amp; Wallet Log Retention / Auto-Clear</h3>
        <div className="grid gap-2">
          <LogRetentionControl logKey="loyalty_counter_scans" label="Loyalty Counter QR Scan Log" />
          <LogRetentionControl logKey="loyalty_notification_log" label="Loyalty Notification Log" />
          <LogRetentionControl logKey="loyalty_share_events" label="Loyalty Share & Join Events" />
          <LogRetentionControl logKey="wallet_integration_log" label="Wallet Pass Integration Log" />
          <LogRetentionControl logKey="geofence_events" label="Geofence Evaluation Log" />
          <LogRetentionControl logKey="loyalty_automation_executions" label="Loyalty Automation Execution Log" />
        </div>
      </div>
    </div>
  );
}
