import { useEffect, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  Gauge,
  Loader2,
  Play,
  Radio,
  RefreshCw,
  RotateCw,
  ShieldAlert,
  Trash2,
  XCircle,
} from "lucide-react";
import { downloadCsvFile } from "@/lib/csv-tools";
import { emitLiveSync } from "@/lib/live-sync";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LogRetentionControl } from "@/components/admin/LogRetentionControl";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ExternalShortcut } from "@/components/ids/RecordIdBadge";
import { CENTER_CATEGORIES, CREDENTIAL_PROVIDERS, credentialHealth } from "@/lib/dev-shortcuts";
import { testCredential, type CredentialSummary } from "@/lib/credentials.functions";
import {
  API_ERROR_CATEGORIES,
  ERROR_CATEGORY_META,
  quotaStatus,
  type ApiErrorCategory,
} from "@/lib/api-diagnostics";
import {
  loadApiControlTower,
  resolveApiErrorLog,
  saveApiRateLimit,
  updateRetryQueueItem,
} from "@/lib/api-tower.functions";
import { clearApiErrorLogs } from "@/lib/admin-cleanup.functions";
import { HealthBadge, fmtDate, type CenterBusiness, type CenterOrg } from "./shared";

export function HealthPanel({
  credentials,
  businesses,
  orgs,
  businessId,
}: {
  credentials: CredentialSummary[];
  businesses: CenterBusiness[];
  orgs: CenterOrg[];
  businessId: string | null;
}) {
  const qc = useQueryClient();
  const loadFn = useServerFn(loadApiControlTower);
  const testFn = useServerFn(testCredential);
  const resolveErrFn = useServerFn(resolveApiErrorLog);
  const saveLimitFn = useServerFn(saveApiRateLimit);
  const retryFn = useServerFn(updateRetryQueueItem);
  const clearErrFn = useServerFn(clearApiErrorLogs);
  const [clearingErrs, setClearingErrs] = useState(false);

  const docsFor = (provider: string) =>
    CENTER_CATEGORIES.find((c) => c.provider === provider)?.docs;
  const counts = credentials.reduce<Record<string, number>>((m, c) => {
    const h = credentialHealth(c);
    m[h] = (m[h] ?? 0) + 1;
    return m;
  }, {});

  const [live, setLive] = useState(true);
  const qKey = ["api-control-tower", businessId];
  const towerQ = useQuery({
    queryKey: qKey,
    queryFn: () => loadFn({ data: businessId ? { businessId } : {} }),
    refetchInterval: live ? 8000 : false,
    retry: false,
  });

  const [testingId, setTestingId] = useState<string | null>(null);
  const [errCatFilter, setErrCatFilter] = useState<string>("all");
  const [errStatusFilter, setErrStatusFilter] = useState<string>("open");
  const [limitForm, setLimitForm] = useState({
    scope: businessId ? "business" : "global",
    provider: "*",
    daily_limit: "",
    monthly_limit: "",
    warning_threshold_pct: "80",
    timeout_ms: "15000",
    max_retries: "2",
    auto_disable_on_failure: false,
    cost_per_1k_usd: "",
  });

  useEffect(() => {
    setLimitForm((prev) => {
      if (!businessId && prev.scope === "business") return { ...prev, scope: "global" };
      if (businessId && prev.scope === "global") return { ...prev, scope: "business" };
      return prev;
    });
  }, [businessId]);

  async function runTest(c: CredentialSummary) {
    setTestingId(c.id);
    try {
      const r = await testFn({ data: { id: c.id } });
      (r.ok ? toast.success : r.tested ? toast.error : toast.info)(r.message);
      await Promise.all([
        qc.invalidateQueries({ queryKey: qKey }),
        qc.invalidateQueries({ queryKey: ["credentials"] }),
      ]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Test failed");
    } finally {
      setTestingId(null);
    }
  }

  const effectiveScope = limitForm.scope === "business" && !businessId ? "global" : limitForm.scope;

  async function submitLimit(e: FormEvent) {
    e.preventDefault();
    try {
      await saveLimitFn({
        data: {
          scope: effectiveScope as "global" | "provider" | "business",
          provider: limitForm.provider.trim() || "*",
          ...(effectiveScope === "business" && businessId ? { businessId } : {}),
          daily_limit: limitForm.daily_limit.trim() ? Number(limitForm.daily_limit) : null,
          monthly_limit: limitForm.monthly_limit.trim() ? Number(limitForm.monthly_limit) : null,
          warning_threshold_pct:
            limitForm.warning_threshold_pct.trim() !== ""
              ? Number(limitForm.warning_threshold_pct)
              : 80,
          timeout_ms: Number(limitForm.timeout_ms) || 15000,
          max_retries: limitForm.max_retries.trim() !== "" ? Number(limitForm.max_retries) : 2,
          auto_disable_on_failure: limitForm.auto_disable_on_failure,
          cost_per_1k_usd: limitForm.cost_per_1k_usd.trim()
            ? Number(limitForm.cost_per_1k_usd)
            : null,
        },
      });
      toast.success("Rate limit & retry policy saved");
      await qc.invalidateQueries({ queryKey: qKey });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save policy");
    }
  }

  const isAdmin = towerQ.data?.isAdmin ?? false;
  const openErrors = (towerQ.data?.errors ?? []).filter(
    (e) => e.resolution_status === "open",
  ).length;
  const filteredErrors = (towerQ.data?.errors ?? []).filter(
    (e) =>
      (errCatFilter === "all" || e.error_category === errCatFilter) &&
      (errStatusFilter === "all" || e.resolution_status === errStatusFilter),
  );
  const deadLetters = (towerQ.data?.retryQueue ?? []).filter(
    (r) => r.status === "dead_letter",
  ).length;
  const hookStats = towerQ.data?.webhookStats ?? { total: 0, ok: 0, failed: 0 };
  const hookRate = hookStats.total ? Math.round((hookStats.ok / hookStats.total) * 100) : null;

  return (
    <div className="space-y-4">
      {/* KPI Overview */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <Card>
          <CardContent className="p-4">
            <div className="text-2xl font-semibold">{counts["ok"] ?? 0}</div>
            <HealthBadge health="ok" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-2xl font-semibold">{counts["failed"] ?? 0}</div>
            <HealthBadge health="failed" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-2xl font-semibold">{counts["expiring"] ?? 0}</div>
            <HealthBadge health="expiring" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-2xl font-semibold text-destructive">{openErrors}</div>
            <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
              <ShieldAlert className="size-3.5" /> Open errors
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-2xl font-semibold">{deadLetters}</div>
            <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
              <AlertTriangle className="size-3.5" /> Dead-letter jobs
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-2xl font-semibold">{hookRate === null ? "—" : `${hookRate}%`}</div>
            <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
              <Activity className="size-3.5" /> Webhook health
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Live Integration Health Table */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-base">Integration health &amp; live tests</CardTitle>
          <Button
            size="sm"
            variant="outline"
            disabled={towerQ.isFetching}
            onClick={() => void towerQ.refetch()}
          >
            <RefreshCw className={`size-3.5 ${towerQ.isFetching ? "animate-spin" : ""}`} /> Refresh
          </Button>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <p className="mb-3 text-xs text-muted-foreground">
            Statuses come only from real provider tests and real API calls. Secrets are redacted
            before logging.
          </p>
          {credentials.length === 0 ? (
            <p className="text-sm text-muted-foreground">No integrations configured yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Integration</TableHead>
                  <TableHead>Tenant</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Last success</TableHead>
                  <TableHead>Token expiry</TableHead>
                  <TableHead>Usage / quota</TableHead>
                  <TableHead>Error</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {credentials.map((c) => {
                  const qs = quotaStatus(c.usage_count, c.quota_limit);
                  return (
                    <TableRow key={c.id}>
                      <TableCell>
                        <div className="font-medium">{c.label || c.provider}</div>
                        <div className="text-xs text-muted-foreground">{c.provider}</div>
                      </TableCell>
                      <TableCell className="text-sm">
                        {c.scope === "platform"
                          ? "Platform"
                          : c.scope === "agency"
                            ? (orgs.find((o) => o.group_id === c.group_id)?.name ?? "Agency")
                            : (businesses.find((b) => b.id === c.business_id)?.name ??
                              c.business_id)}
                      </TableCell>
                      <TableCell>
                        <HealthBadge health={credentialHealth(c)} />
                      </TableCell>
                      <TableCell className="text-xs">{fmtDate(c.last_success_at)}</TableCell>
                      <TableCell className="text-xs">{fmtDate(c.token_expires_at)}</TableCell>
                      <TableCell className="text-xs">
                        <span
                          className={
                            qs === "exceeded"
                              ? "font-semibold text-destructive"
                              : qs === "warning"
                                ? "font-semibold text-warning"
                                : ""
                          }
                        >
                          {c.usage_count}
                          {c.quota_limit ? ` / ${c.quota_limit}` : ""}
                        </span>
                      </TableCell>
                      <TableCell className="max-w-48 truncate text-xs text-destructive">
                        {c.last_error || ""}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={testingId === c.id || !!c.revoked_at}
                            onClick={() => void runTest(c)}
                          >
                            {testingId === c.id ? (
                              <Loader2 className="size-3.5 animate-spin" />
                            ) : (
                              <Play className="size-3.5" />
                            )}{" "}
                            Test
                          </Button>
                          <Button asChild size="sm" variant="outline">
                            <Link
                              to="/api-center"
                              search={{
                                tab: "credentials",
                                ...(businessId ? { business: businessId } : {}),
                              }}
                            >
                              Manage
                            </Link>
                          </Button>
                          {docsFor(c.provider) && (
                            <ExternalShortcut href={docsFor(c.provider)!} label="Docs" />
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Categorized Error Monitoring */}
      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-2 pb-2 sm:flex-row">
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldAlert className="size-4 text-destructive" /> Error monitoring &amp; diagnostics
          </CardTitle>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant={live ? "secondary" : "outline"}
              aria-pressed={live}
              onClick={() => setLive((v) => !v)}
            >
              <Radio className={`size-3.5 ${live ? "animate-pulse text-success" : "text-muted-foreground"}`} />
              {live ? "Live · 8s" : "Paused"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={towerQ.isFetching}
              onClick={() => void towerQ.refetch()}
            >
              <RefreshCw className={`size-3.5 ${towerQ.isFetching ? "animate-spin" : ""}`} /> Refresh
            </Button>
            <select
              aria-label="Filter by error category"
              className="h-8 rounded-md border border-input bg-background px-2 text-xs"
              value={errCatFilter}
              onChange={(e) => setErrCatFilter(e.target.value)}
            >
              <option value="all">All categories</option>
              {API_ERROR_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {ERROR_CATEGORY_META[cat].label}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by resolution status"
              className="h-8 rounded-md border border-input bg-background px-2 text-xs"
              value={errStatusFilter}
              onChange={(e) => setErrStatusFilter(e.target.value)}
            >
              <option value="open">Open</option>
              <option value="acknowledged">Acknowledged</option>
              <option value="resolved">Resolved</option>
              <option value="all">All statuses</option>
            </select>
            {filteredErrors.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  downloadCsvFile(
                    `api-error-logs-${new Date().toISOString().slice(0, 10)}.csv`,
                    ["Time", "Category", "Integration", "Provider", "HTTP", "Business", "Status", "Retries", "Error"],
                    filteredErrors.map((err) => [
                      err.created_at,
                      err.error_category,
                      err.integration_name ?? "",
                      err.provider,
                      err.http_status ?? "",
                      err.business_id ?? "",
                      err.resolution_status,
                      err.retry_count,
                      err.error_message,
                    ]),
                  )
                }
              >
                <Download className="size-3.5" /> Export CSV
              </Button>
            )}
            {isAdmin && (towerQ.data?.errors.length ?? 0) > 0 && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={clearingErrs}
                  onClick={async () => {
                    if (!window.confirm("Clear all resolved/ignored API error logs?")) return;
                    setClearingErrs(true);
                    try {
                      const r = await clearErrFn({ data: { mode: "resolved", ...(businessId ? { businessId } : {}) } });
                      toast.success(`Cleared ${r.deleted} resolved error log(s).`);
                      emitLiveSync({ domains: ["logs", "admin"] });
                      await qc.invalidateQueries({ queryKey: qKey });
                    } catch (e) {
                      toast.error(e instanceof Error ? e.message : "Could not clear logs");
                    } finally {
                      setClearingErrs(false);
                    }
                  }}
                >
                  <Trash2 className="size-3.5" /> Clear resolved
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={clearingErrs}
                  onClick={async () => {
                    if (!window.confirm("Permanently clear ALL API error logs in this view?")) return;
                    setClearingErrs(true);
                    try {
                      const r = await clearErrFn({ data: { mode: "all", ...(businessId ? { businessId } : {}) } });
                      toast.success(`Cleared ${r.deleted} API error log(s).`);
                      emitLiveSync({ domains: ["logs", "admin"] });
                      await qc.invalidateQueries({ queryKey: qKey });
                    } catch (e) {
                      toast.error(e instanceof Error ? e.message : "Could not clear logs");
                    } finally {
                      setClearingErrs(false);
                    }
                  }}
                >
                  <Trash2 className="size-3.5" /> Clear all
                </Button>
              </>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {isAdmin && (
            <div className="mb-3 grid gap-2">
              <LogRetentionControl logKey="api_error_logs" label="API Error Logs" onCleared={() => void qc.invalidateQueries({ queryKey: qKey })} />
              <LogRetentionControl logKey="api_health_checks" label="API Health Checks" onCleared={() => void qc.invalidateQueries({ queryKey: qKey })} />
              <LogRetentionControl logKey="webhook_deliveries" label="Webhook Delivery Logs" onCleared={() => void qc.invalidateQueries({ queryKey: qKey })} />
            </div>
          )}
          {towerQ.error ? (
            <p className="text-sm text-destructive">{(towerQ.error as Error).message}</p>
          ) : filteredErrors.length === 0 ? (
            <p className="text-sm text-muted-foreground">No matching API errors logged.</p>
          ) : (
            <div className="space-y-2">
              {filteredErrors.map((err) => {
                const meta = ERROR_CATEGORY_META[err.error_category as ApiErrorCategory];
                return (
                  <div
                    key={err.id}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border bg-surface-alt/40 p-3 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="destructive" className="text-[10px]">
                          {meta?.label ?? err.error_category}
                        </Badge>
                        <span className="font-semibold">
                          {err.integration_name || err.provider}
                        </span>
                        {err.http_status && <Badge variant="outline">HTTP {err.http_status}</Badge>}
                        {err.business_id && (
                          <span className="font-mono text-muted-foreground">
                            #{err.business_id}
                          </span>
                        )}
                      </div>
                      <p className="break-words text-foreground">{err.error_message}</p>
                      <p className="text-muted-foreground">
                        Recommended fix: {err.recommended_action || meta?.action}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {new Date(err.created_at).toLocaleString()} · Retries: {err.retry_count}
                      </p>
                    </div>
                    {err.resolution_status !== "resolved" && (
                      <div className="flex shrink-0 gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            void resolveErrFn({
                              data: {
                                id: err.id,
                                ...(businessId ? { businessId } : {}),
                                status: "resolved",
                              },
                            })
                              .then(() => {
                                toast.success("Marked resolved");
                                return qc.invalidateQueries({ queryKey: qKey });
                              })
                              .catch((e) => toast.error((e as Error).message))
                          }
                        >
                          <CheckCircle2 className="size-3.5" /> Resolve
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Quotas, Rate Limits & Timeout/Retry Policies */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Gauge className="size-4 text-primary" /> Rate limits, quotas &amp; retry policies
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {isAdmin && (
            <form
              onSubmit={submitLimit}
              className="grid gap-2.5 rounded-xl border border-dashed border-border p-3 text-xs sm:grid-cols-4"
            >
              <select
                aria-label="Rate limit scope"
                className="h-8 rounded-md border border-input bg-background px-2"
                value={effectiveScope}
                onChange={(e) => setLimitForm({ ...limitForm, scope: e.target.value })}
              >
                <option value="global">Global</option>
                <option value="provider">Provider</option>
                {businessId && <option value="business">This business</option>}
              </select>
              <select
                aria-label="Rate limit provider"
                className="h-8 rounded-md border border-input bg-background px-2"
                value={limitForm.provider}
                onChange={(e) => setLimitForm({ ...limitForm, provider: e.target.value })}
              >
                <option value="*">All providers (*)</option>
                {CREDENTIAL_PROVIDERS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
              <Input
                className="h-8"
                inputMode="numeric"
                placeholder="Daily limit (blank=∞)"
                value={limitForm.daily_limit}
                onChange={(e) => setLimitForm({ ...limitForm, daily_limit: e.target.value })}
              />
              <Input
                className="h-8"
                inputMode="numeric"
                placeholder="Monthly limit (blank=∞)"
                value={limitForm.monthly_limit}
                onChange={(e) => setLimitForm({ ...limitForm, monthly_limit: e.target.value })}
              />
              <Input
                className="h-8"
                inputMode="numeric"
                placeholder="Timeout ms"
                value={limitForm.timeout_ms}
                onChange={(e) => setLimitForm({ ...limitForm, timeout_ms: e.target.value })}
              />
              <Input
                className="h-8"
                inputMode="numeric"
                placeholder="Max retries"
                value={limitForm.max_retries}
                onChange={(e) => setLimitForm({ ...limitForm, max_retries: e.target.value })}
              />
              <Input
                className="h-8"
                inputMode="decimal"
                placeholder="Cost / 1k USD (optional)"
                value={limitForm.cost_per_1k_usd}
                onChange={(e) => setLimitForm({ ...limitForm, cost_per_1k_usd: e.target.value })}
              />
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-1.5">
                  <Switch
                    checked={limitForm.auto_disable_on_failure}
                    onCheckedChange={(v) =>
                      setLimitForm({ ...limitForm, auto_disable_on_failure: v })
                    }
                  />
                  Auto-disable
                </label>
                <Button type="submit" size="sm">
                  Save
                </Button>
              </div>
            </form>
          )}
          {(towerQ.data?.rateLimits ?? []).length === 0 ? (
            <p className="text-xs text-muted-foreground">No custom quota policies saved yet.</p>
          ) : (
            <div className="space-y-1.5 text-xs">
              {towerQ.data!.rateLimits.map((l) => (
                <div
                  key={l.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2"
                >
                  <span>
                    <Badge variant="outline" className="mr-1.5 capitalize">
                      {l.scope}
                    </Badge>
                    <b>{l.provider}</b>
                    {l.business_id ? ` · #${l.business_id}` : ""}
                  </span>
                  <span className="text-muted-foreground">
                    Day: {l.daily_limit ?? "∞"} · Month: {l.monthly_limit ?? "∞"} · Timeout:{" "}
                    {l.timeout_ms}ms · Retries: {l.max_retries}
                    {l.cost_per_1k_usd != null ? ` · $${l.cost_per_1k_usd}/1k` : ""}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Retry & Dead-Letter Queue + Recent Health Checks */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <RotateCw className="size-4 text-primary" /> Retry &amp; dead-letter queue
            </CardTitle>
          </CardHeader>
          <CardContent>
            {(towerQ.data?.retryQueue ?? []).length === 0 ? (
              <p className="text-xs text-muted-foreground">Queue is clear — no failed retries.</p>
            ) : (
              <div className="space-y-2 text-xs">
                {towerQ.data!.retryQueue.map((r) => (
                  <div
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-2.5"
                  >
                    <div>
                      <p className="font-semibold">
                        {r.provider} · {r.operation}
                      </p>
                      <p className="text-muted-foreground">
                        {r.status} · {r.attempt_count}/{r.max_attempts} attempts
                      </p>
                    </div>
                    {(r.status === "dead_letter" || r.status === "pending") && (
                      <div className="flex gap-1">
                        {r.is_idempotent && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              void retryFn({
                                data: {
                                  id: r.id,
                                  ...(businessId ? { businessId } : {}),
                                  action: "replay",
                                },
                              })
                                .then(() => qc.invalidateQueries({ queryKey: qKey }))
                                .catch((e) => toast.error((e as Error).message))
                            }
                          >
                            Replay
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            void retryFn({
                              data: {
                                id: r.id,
                                ...(businessId ? { businessId } : {}),
                                action: "cancel",
                              },
                            })
                              .then(() => qc.invalidateQueries({ queryKey: qKey }))
                              .catch((e) => toast.error((e as Error).message))
                          }
                        >
                          <XCircle className="size-3.5" />
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Activity className="size-4 text-primary" /> Recent real health checks
            </CardTitle>
          </CardHeader>
          <CardContent>
            {(towerQ.data?.healthChecks ?? []).length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No connection tests recorded yet. Click Test above to run a live check.
              </p>
            ) : (
              <ul className="space-y-1.5 text-xs">
                {towerQ.data!.healthChecks.slice(0, 15).map((h) => (
                  <li
                    key={h.id}
                    className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-1.5 last:border-0"
                  >
                    <span className="flex items-center gap-1.5">
                      <Badge
                        variant={h.ok ? "default" : h.tested ? "destructive" : "outline"}
                        className="text-[10px]"
                      >
                        {h.result_label}
                      </Badge>
                      <b>{h.provider}</b>
                    </span>
                    <span className="text-muted-foreground">
                      {h.latency_ms != null ? `${h.latency_ms}ms · ` : ""}
                      {new Date(h.checked_at).toLocaleString()}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
