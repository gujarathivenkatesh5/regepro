import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ClientOnly, Link } from "@tanstack/react-router";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Activity, AlertTriangle, ArrowDownRight, ArrowUpRight, Check, Download, Pause, Play, Printer, RefreshCw, SlidersHorizontal, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { buildBiCsv, DEFAULT_ALERT_RULES, DEFAULT_HEALTH_RULES, type AlertRules, type HealthRules } from "@/lib/admin-bi";
import { decidePendingBusiness, getMasterBiSnapshot, saveAdminBiSettings, type DatePreset } from "@/lib/admin-bi.functions";
import { LiveBusinessMap } from "@/components/admin/LiveBusinessMap";
import { usePlatformAccess, useSession } from "@/hooks/use-auth";
import { errorMessage } from "@/lib/db";
import { canOpenTab, type AdminTab } from "@/lib/platform-admin";

const inr = (paise: number) => `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;

const CHART_TICK = { fontSize: 12, fill: "var(--foreground)" } as const;
const CHART_AXIS_LINE = { stroke: "var(--border)" } as const;
const CHART_TOOLTIP_CONTENT = {
  backgroundColor: "var(--popover)",
  borderColor: "var(--border)",
  color: "var(--popover-foreground)",
  borderRadius: "var(--radius)",
} as const;
const CHART_TOOLTIP_LABEL = { color: "var(--popover-foreground)", fontWeight: 600 } as const;
const CHART_TOOLTIP_ITEM = { color: "var(--popover-foreground)" } as const;

export function MasterBiDashboard({
  onJumpTab,
  canBusinesses,
  canDeleted,
}: {
  onJumpTab?: (tab: string) => void;
  canBusinesses?: boolean;
  canDeleted?: boolean;
}) {
  const qc = useQueryClient();
  const { user } = useSession();
  const { data: access } = usePlatformAccess(user?.id);
  const fetchBi = useServerFn(getMasterBiSnapshot);
  const saveSettings = useServerFn(saveAdminBiSettings);
  const decideBiz = useServerFn(decidePendingBusiness);

  const [preset, setPreset] = useState<DatePreset>("30d");
  const [stateFilter, setStateFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [livePaused, setLivePaused] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [healthDraft, setHealthDraft] = useState<HealthRules>(DEFAULT_HEALTH_RULES);
  const [alertDraft, setAlertDraft] = useState<AlertRules>(DEFAULT_ALERT_RULES);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["master-bi", preset, stateFilter, statusFilter],
    queryFn: () => fetchBi({ data: { preset, state: stateFilter, status: statusFilter } }),
    refetchInterval: livePaused ? false : 30_000,
  });

  const decisionMut = useMutation({
    mutationFn: (args: { businessId: string; decision: "approve" | "reject"; reason?: string }) => decideBiz({ data: args }),
    onSuccess: (_, vars) => {
      toast.success(vars.decision === "approve" ? "Business approved and live" : "Business rejected");
      void qc.invalidateQueries({ queryKey: ["master-bi"] });
      void qc.invalidateQueries({ queryKey: ["admin-businesses"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const saveRulesMut = useMutation({
    mutationFn: () => saveSettings({ data: { healthRules: healthDraft, alertRules: alertDraft } }),
    onSuccess: () => {
      toast.success("Health & Alert thresholds saved");
      setRulesOpen(false);
      void qc.invalidateQueries({ queryKey: ["master-bi"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  function exportReport() {
    if (!data) return;
    const csv = buildBiCsv(
      ["Business", "ID", "Category", "City", "State", "Status", "Subscription", "Revenue (INR)", "Health Score", "Health Band"],
      data.health.rows.map((r) => [r.name, r.bid || r.id, r.category, r.city, r.state, r.status, r.subscriptionStatus, Math.round(r.revenuePaise / 100), r.score, r.band]),
    );
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `master-bi-report-${preset}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  if (isLoading) return <div className="glass rounded-2xl p-8 text-center text-sm text-muted-foreground">Loading Master Admin Intelligence…</div>;
  if (error || !data) return <div className="glass rounded-2xl p-8 text-center text-sm text-destructive">{error ? errorMessage(error) : "Could not load BI dashboard."}</div>;

  const k = data.kpis;
  const kpiCards = [
    { label: "Total Accounts", value: k.totalAccounts, tab: "accounts" },
    { label: "Business Owners", value: k.totalBusinessOwners, tab: "businesses" },
    { label: "Agencies", value: k.totalAgencies, tab: "orgs" },
    { label: "Enterprises", value: k.totalEnterprises, tab: "orgs" },
    { label: "Registered Businesses", value: k.totalBusinesses, delta: k.deltas.businesses, tab: "businesses" },
    { label: "Active Businesses", value: k.activeBusinesses, tab: "businesses" },
    { label: "Inactive / Archived", value: k.inactiveBusinesses, tab: "deleted" },
    { label: "Suspended Accounts", value: k.suspendedAccounts, tab: "accounts" },
    { label: "Pending Approvals", value: k.pendingApprovals, tab: "accounts" },
    { label: "Active Subscriptions", value: k.activeSubscriptions, tab: "plans" },
    { label: "MRR", value: inr(k.mrrPaise), tab: "finance" },
    { label: "ARR", value: inr(k.arrPaise), tab: "finance" },
    { label: "Total Revenue", value: inr(k.totalRevenuePaise), delta: k.deltas.revenue, tab: "finance" },
    { label: "Today's Revenue", value: inr(k.todayRevenuePaise), tab: "finance" },
    { label: "Pending Payments", value: k.pendingPayments, tab: "finance" },
    { label: "Failed Payments", value: k.failedPayments, tab: "finance" },
    { label: "AI Usage (30d)", value: k.totalAiUsage, tab: "ai" },
    { label: "Active Users Today", value: k.activeUsersToday, tab: "activity" },
  ];

  return (
    <div className="space-y-6">
      <div className="glass flex flex-wrap items-center gap-2 rounded-2xl p-3">
        <Select value={preset} onValueChange={(v) => setPreset(v as DatePreset)}>
          <SelectTrigger className="w-36" aria-label="Date range"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="today">Today</SelectItem>
            <SelectItem value="yesterday">Yesterday</SelectItem>
            <SelectItem value="7d">Last 7 days</SelectItem>
            <SelectItem value="30d">Last 30 days</SelectItem>
            <SelectItem value="90d">Last 90 days</SelectItem>
            <SelectItem value="this_month">This month</SelectItem>
            <SelectItem value="prev_month">Previous month</SelectItem>
            <SelectItem value="this_year">This year</SelectItem>
          </SelectContent>
        </Select>
        <Select value={stateFilter} onValueChange={setStateFilter}>
          <SelectTrigger className="w-36" aria-label="Filter by state"><SelectValue placeholder="All states" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All states</SelectItem>
            {data.states.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-36" aria-label="Filter by status"><SelectValue placeholder="All statuses" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="pending">Pending</SelectItem>
            <SelectItem value="suspended">Suspended</SelectItem>
            <SelectItem value="archived">Archived</SelectItem>
          </SelectContent>
        </Select>
        <span className="ml-auto" />
        <Button size="sm" variant="glass" onClick={() => setLivePaused((p) => !p)}>
          {livePaused ? <Play /> : <Pause />} {livePaused ? "Resume live" : "Live 30s"}
        </Button>
        <Button size="sm" variant="glass" onClick={() => void refetch()}><RefreshCw /> Refresh</Button>
        <Button size="sm" variant="glass" onClick={() => { setHealthDraft(data.health.rules); setAlertDraft(data.alertRules); setRulesOpen(true); }}>
          <SlidersHorizontal /> Rules
        </Button>
        <Button size="sm" variant="glass" onClick={exportReport}><Download /> Export CSV</Button>
        <Button size="sm" variant="glass" onClick={() => window.print()}><Printer /> Print / PDF</Button>
      </div>

      {data.alerts.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {data.alerts.map((a) => (
            <div key={a.id} className="glass flex items-start gap-2.5 rounded-xl border border-border p-3 text-xs">
              <AlertTriangle className={`mt-0.5 size-4 shrink-0 ${a.severity === "critical" ? "text-destructive" : "text-primary"}`} />
              <div>
                <p className="font-medium text-foreground">{a.title}</p>
                <p className="text-muted-foreground">{a.detail}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {kpiCards.map((c) => {
          const canJump =
            Boolean(onJumpTab) &&
            (c.tab === "businesses"
              ? (canBusinesses ?? (access ? canOpenTab(access, "businesses") : false))
              : c.tab === "deleted"
                ? (canDeleted ?? (access ? canOpenTab(access, "deleted") : false))
                : access
                  ? canOpenTab(access, c.tab as AdminTab)
                  : false);
          const content = (
            <>
              <p className="truncate text-xs text-muted-foreground">{c.label}</p>
              <p className="mt-1 text-xl font-semibold">{c.value}</p>
              {c.delta && c.delta.pct !== null && (
                <span className={`mt-1 inline-flex items-center gap-0.5 text-[11px] ${c.delta.direction === "down" ? "text-destructive" : "text-primary"}`}>
                  {c.delta.direction === "down" ? <ArrowDownRight className="size-3" /> : <ArrowUpRight className="size-3" />}
                  {c.delta.pct > 0 ? `+${c.delta.pct}%` : `${c.delta.pct}%`} vs prev
                </span>
              )}
            </>
          );
          return canJump ? (
            <button
              key={c.label}
              type="button"
              onClick={() => onJumpTab?.(c.tab)}
              className="glass rounded-xl p-3 text-left transition hover:border-primary/40"
            >
              {content}
            </button>
          ) : (
            <div key={c.label} className="glass rounded-xl p-3 text-left">
              {content}
            </div>
          );
        })}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Revenue & Financial Analytics (Collected vs Gross)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-6">
              <div className="rounded-lg bg-secondary/40 p-2"><p className="text-muted-foreground">Gross</p><p className="font-semibold">{inr(data.finance.grossPaise)}</p></div>
              <div className="rounded-lg bg-secondary/40 p-2"><p className="text-muted-foreground">Net</p><p className="font-semibold">{inr(data.finance.netPaise)}</p></div>
              <div className="rounded-lg bg-secondary/40 p-2"><p className="text-muted-foreground">Refunds</p><p className="font-semibold">{inr(data.finance.refundsPaise)}</p></div>
              <div className="rounded-lg bg-secondary/40 p-2"><p className="text-muted-foreground">Discounts</p><p className="font-semibold">{inr(data.finance.discountsPaise)}</p></div>
              <div className="rounded-lg bg-secondary/40 p-2"><p className="text-muted-foreground">Tax</p><p className="font-semibold">{inr(data.finance.taxPaise)}</p></div>
              <div className="rounded-lg bg-secondary/40 p-2"><p className="text-muted-foreground">ARPA</p><p className="font-semibold">{inr(data.finance.arpaPaise)}</p></div>
            </div>
            {data.finance.revenueSeries.length === 0 ? (
              <p className="py-10 text-center text-xs text-muted-foreground">No paid transactions in the selected period. Pending and failed payments are excluded from collected revenue.</p>
            ) : (
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.finance.revenueSeries}>
                    <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" opacity={0.6} />
                    <XAxis dataKey="date" tick={CHART_TICK} axisLine={CHART_AXIS_LINE} tickLine={CHART_AXIS_LINE} />
                    <YAxis tick={CHART_TICK} axisLine={CHART_AXIS_LINE} tickLine={CHART_AXIS_LINE} />
                    <Tooltip contentStyle={CHART_TOOLTIP_CONTENT} labelStyle={CHART_TOOLTIP_LABEL} itemStyle={CHART_TOOLTIP_ITEM} />
                    <Area type="monotone" dataKey="net" name="Net (INR)" stroke="var(--primary)" fill="var(--primary)" fillOpacity={0.2} />
                    <Area type="monotone" dataKey="gross" name="Gross (INR)" stroke="var(--chart-2)" fill="var(--chart-2)" fillOpacity={0.1} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Pending Approvals ({data.pendingBusinesses.length})</CardTitle></CardHeader>
          <CardContent className="max-h-72 space-y-2 overflow-y-auto text-xs">
            {data.pendingBusinesses.length === 0 ? (
              <p className="py-8 text-center text-muted-foreground">No pending business registrations right now.</p>
            ) : (
              data.pendingBusinesses.map((p) => (
                <div key={p.id} className="rounded-xl border border-border p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-medium">{p.name}</p>
                    <Badge variant="outline">{p.ageHours}h ago</Badge>
                  </div>
                  <p className="text-muted-foreground">{p.category} · {p.city || p.state || "Location pending"}</p>
                  <div className="mt-2 flex gap-1.5">
                    <Button size="sm" variant="hero" disabled={decisionMut.isPending} onClick={() => decisionMut.mutate({ businessId: p.id, decision: "approve" })}><Check /> Approve</Button>
                    <Button size="sm" variant="ghost" className="text-destructive" disabled={decisionMut.isPending} onClick={() => decisionMut.mutate({ businessId: p.id, decision: "reject", reason: "Rejected from Master BI Approvals" })}><X /> Reject</Button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <ClientOnly fallback={<div className="glass h-80 rounded-2xl p-6 text-center text-sm text-muted-foreground">Loading interactive business map…</div>}>
        <LiveBusinessMap pins={data.geo.pins} missingCoords={data.geo.missingCoords} byState={data.geo.byState} byCity={data.geo.byCity} />
      </ClientOnly>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-base">Business Health Monitoring</CardTitle>
            <div className="flex gap-1.5 text-xs">
              <Badge variant="default">Healthy {data.health.summary.healthy}</Badge>
              <Badge variant="secondary">Attention {data.health.summary.needsAttention}</Badge>
              <Badge variant="destructive">At Risk {data.health.summary.atRisk + data.health.summary.inactive}</Badge>
            </div>
          </CardHeader>
          <CardContent className="max-h-72 overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="text-left text-muted-foreground"><tr className="border-b"><th className="py-1.5">Business</th><th className="py-1.5">Score</th><th className="py-1.5">Band</th><th className="py-1.5">Signals</th></tr></thead>
              <tbody>
                {data.health.rows.slice(0, 12).map((h) => (
                  <tr key={h.id} className="border-b last:border-0">
                    <td className="py-2 font-medium"><Link to="/manage/$businessId" params={{ businessId: h.id }} className="text-primary hover:underline">{h.name}</Link></td>
                    <td className="py-2 font-mono">{h.score}</td>
                    <td className="py-2 capitalize">{h.band.replace("_", " ")}</td>
                    <td className="py-2 text-muted-foreground">{h.reasons.slice(0, 2).join(", ") || "All clear"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base text-card-foreground">Product & Feature Adoption</CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            {data.featureAdoption.length === 0 ? (
              <p className="py-10 text-center text-xs text-muted-foreground">No feature adoption data available yet.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.featureAdoption} layout="vertical" margin={{ left: 8, right: 16 }}>
                  <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" opacity={0.6} />
                  <XAxis type="number" allowDecimals={false} tick={CHART_TICK} axisLine={CHART_AXIS_LINE} tickLine={CHART_AXIS_LINE} />
                  <YAxis type="category" dataKey="feature" width={148} tick={CHART_TICK} axisLine={CHART_AXIS_LINE} tickLine={CHART_AXIS_LINE} />
                  <Tooltip
                    cursor={{ fill: "var(--muted)", opacity: 0.45 }}
                    contentStyle={CHART_TOOLTIP_CONTENT}
                    labelStyle={CHART_TOOLTIP_LABEL}
                    itemStyle={CHART_TOOLTIP_ITEM}
                  />
                  <Bar dataKey="count" name="Records" fill="var(--primary)" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">AI Usage & Reliability (30d · {data.ai.errorRatePct.toFixed(1)}% error rate)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {data.ai.byProvider.length === 0 ? (
              <p className="py-6 text-center text-muted-foreground">No AI requests recorded in the last 30 days.</p>
            ) : (
              data.ai.byProvider.map((p) => (
                <div key={p.provider} className="flex items-center justify-between rounded-lg bg-secondary/40 px-3 py-2">
                  <span className="font-medium capitalize">{p.provider}</span>
                  <span className="font-mono">{p.total} calls · {p.failed} failed</span>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base"><Activity className="size-4 text-primary" /> Live Activity Monitor</CardTitle>
          </CardHeader>
          <CardContent className="max-h-60 space-y-1.5 overflow-y-auto text-xs">
            {data.activity.length === 0 ? (
              <p className="py-6 text-center text-muted-foreground">No recent platform activity.</p>
            ) : (
              data.activity.slice(0, 20).map((a) => (
                <div key={a.id} className="flex items-center justify-between gap-2 border-b border-border/60 py-1.5 last:border-0">
                  <span className="font-mono text-foreground">{a.action}</span>
                  <span className="shrink-0 text-muted-foreground">{new Date(a.createdAt).toLocaleString("en-IN")}</span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={rulesOpen} onOpenChange={setRulesOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Configure Business Health & Alert Rules</DialogTitle></DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2 text-sm">
            <div><Label>Healthy min score</Label><Input type="number" value={healthDraft.healthyMin} onChange={(e) => setHealthDraft({ ...healthDraft, healthyMin: Number(e.target.value) || 0 })} /></div>
            <div><Label>Needs Attention min score</Label><Input type="number" value={healthDraft.attentionMin} onChange={(e) => setHealthDraft({ ...healthDraft, attentionMin: Number(e.target.value) || 0 })} /></div>
            <div><Label>Inactivity threshold (days)</Label><Input type="number" value={healthDraft.inactivityDays} onChange={(e) => setHealthDraft({ ...healthDraft, inactivityDays: Number(e.target.value) || 1 })} /></div>
            <div><Label>Alert: AI error rate (%)</Label><Input type="number" value={alertDraft.aiErrorRatePct} onChange={(e) => setAlertDraft({ ...alertDraft, aiErrorRatePct: Number(e.target.value) || 1 })} /></div>
            <div><Label>Alert: Failed payments ≥</Label><Input type="number" value={alertDraft.failedPaymentsThreshold} onChange={(e) => setAlertDraft({ ...alertDraft, failedPaymentsThreshold: Number(e.target.value) || 1 })} /></div>
            <div><Label>Alert: Expiring within (days)</Label><Input type="number" value={alertDraft.expiringDays} onChange={(e) => setAlertDraft({ ...alertDraft, expiringDays: Number(e.target.value) || 1 })} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRulesOpen(false)}>Cancel</Button>
            <Button variant="hero" disabled={saveRulesMut.isPending} onClick={() => saveRulesMut.mutate()}>Save rules</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}