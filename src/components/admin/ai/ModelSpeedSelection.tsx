// Admin: pick models manually, or lock strictly to the fastest healthy model with frequent automated checks.
// Supports three focused views for the AI Hub tabs: "all" (Fastest model & ranking), "winners" (active model per user type),
// and "schedule" (check cadence, thresholds, and live scheduler info).
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Clock, Lock, RefreshCw, Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getModelSpeed, runSpeedCheckNow, saveModelSelection } from "@/lib/ai-speed.functions";
import {
  DEFAULT_FASTEST_CHECK_MINUTES,
  HEALTH_LABEL,
  MODEL_SELECTIONS,
  SPEED_CHECK_INTERVAL_MINUTES,
  speedCheckIntervalLabel,
  type HealthStatus,
  type ModelSelection,
  type SpeedCheckIntervalMinutes,
} from "@/lib/ai-health";
import { errorMessage } from "@/lib/db";
import { emitLiveSync } from "@/lib/live-sync";

const err = (e: unknown) => errorMessage(e);
const secs = (ms: number | null) => (ms != null ? `${(ms / 1000).toFixed(2)} s` : "Not measured");
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "Never");
const HEALTH_VARIANT: Record<HealthStatus, "success" | "info" | "warning" | "destructive" | "outline"> = {
  fast: "success",
  healthy: "info",
  slow: "warning",
  not_tested: "outline",
  degraded: "destructive",
  rate_limited: "destructive",
  paused: "destructive",
  auth_failed: "destructive",
  invalid_model: "destructive",
  unavailable: "destructive",
};

export function ModelSpeedSelection({ view = "all" }: { view?: "all" | "winners" | "schedule" }) {
  const qc = useQueryClient();
  const load = useServerFn(getModelSpeed);
  const save = useServerFn(saveModelSelection);
  const check = useServerFn(runSpeedCheckNow);
  const q = useQuery({ queryKey: ["ai-model-speed"], queryFn: () => load() });

  const [selection, setSelection] = useState<ModelSelection>("fastest");
  const [intervalMinutes, setIntervalMinutes] = useState<SpeedCheckIntervalMinutes>(DEFAULT_FASTEST_CHECK_MINUTES);
  const [minRate, setMinRate] = useState(80);
  const [scopeFilter, setScopeFilter] = useState<"all" | "platform" | "business">("all");

  useEffect(() => {
    if (!q.data) return;
    setSelection(q.data.selection);
    setIntervalMinutes(
      (SPEED_CHECK_INTERVAL_MINUTES as readonly number[]).includes(q.data.intervalMinutes)
        ? (q.data.intervalMinutes as SpeedCheckIntervalMinutes)
        : DEFAULT_FASTEST_CHECK_MINUTES,
    );
    setMinRate(q.data.minSuccessRate);
  }, [q.data]);

  const saveM = useMutation({
    mutationFn: () =>
      save({
        data: {
          selection,
          intervalMinutes,
          hours: Math.max(1, Math.min(24, Math.round(intervalMinutes / 60))) as 1 | 3 | 6 | 12 | 24,
          minSuccessRate: Math.min(100, Math.max(0, Math.round(minRate))),
        },
      }),
    onSuccess: () => {
      toast.success("AI speed & model selection saved");
      emitLiveSync({ domains: ["ai"] });
      void qc.invalidateQueries({ queryKey: ["ai-model-speed"] });
      void qc.invalidateQueries({ queryKey: ["ai-custom-policy-platform"] });
      void qc.invalidateQueries({ queryKey: ["ai-setup"] });
      void qc.invalidateQueries({ queryKey: ["ai-overview"] });
      void qc.invalidateQueries({ queryKey: ["ai-access-mgmt"] });
      void qc.invalidateQueries({ queryKey: ["my-ai-speed"] });
      void qc.invalidateQueries({ queryKey: ["my-ai-custom-policy"] });
      void qc.invalidateQueries({ queryKey: ["my-ai"] });
      void qc.invalidateQueries({ queryKey: ["my-ai-overview"] });
    },
    onError: (e) => toast.error(err(e)),
  });

  const checkM = useMutation({
    mutationFn: (scope: "all" | "platform" | "business") => check({ data: { scope } }),
    onSuccess: (r) => {
      const top = r.fastestModel ? ` · Fastest: ${r.fastestModel} (${secs(r.fastestMs)})` : "";
      const rem = r.partial && r.remaining > 0 ? ` · ${r.remaining} remaining (click again)` : "";
      toast.success(`Speed checked: ${r.ok} answered, ${r.failed} failed${top}${rem}`);
      emitLiveSync({ domains: ["ai"] });
      void qc.invalidateQueries({ queryKey: ["ai-model-speed"] });
      void qc.invalidateQueries({ queryKey: ["ai-setup"] });
      void qc.invalidateQueries({ queryKey: ["ai-overview"] });
      void qc.invalidateQueries({ queryKey: ["ai-diagnostics"] });
      void qc.invalidateQueries({ queryKey: ["ai-usage-summary"] });
      void qc.invalidateQueries({ queryKey: ["ai-request-logs"] });
      void qc.invalidateQueries({ queryKey: ["ai-log-mgmt"] });
      void qc.invalidateQueries({ queryKey: ["my-ai-speed"] });
      void qc.invalidateQueries({ queryKey: ["my-ai-models"] });
      void qc.invalidateQueries({ queryKey: ["my-ai-overview"] });
      void qc.invalidateQueries({ queryKey: ["my-ai"] });
    },
    onError: (e) => toast.error(err(e)),
  });

  const filteredRows = useMemo(() => {
    const rows = q.data?.rows ?? [];
    if (scopeFilter === "all") return rows;
    return rows.filter((r) => r.scope === scopeFilter);
  }, [q.data?.rows, scopeFilter]);

  const firstEligible = useMemo(() => filteredRows.findIndex((r) => r.autoEligible), [filteredRows]);

  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading AI speed data…</p>;
  if (q.error) return <p className="text-sm text-destructive">{err(q.error)}</p>;
  const d = q.data!;
  const hint = MODEL_SELECTIONS.find((m) => m.id === selection)?.hint ?? "";

  const winnerCard = (
    <div className="grid min-w-0 gap-3 rounded-xl border border-primary/25 bg-primary/5 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <Zap className="size-4 text-primary" aria-hidden />
            Active fastest model
          </span>
          {d.strictFastestOnly ? (
            <Badge variant="success" className="gap-1">
              <Lock className="size-3" aria-hidden /> Locked single model
            </Badge>
          ) : (
            <Badge variant="outline">{MODEL_SELECTIONS.find((m) => m.id === d.selection)?.label ?? d.selection}</Badge>
          )}
        </div>
        {d.platformWinner ? (
          <p className="break-words text-sm text-foreground">
            <span className="font-mono font-semibold">{d.platformWinner.model}</span>{" "}
            <span className="text-muted-foreground">· {d.platformWinner.provider}</span>{" "}
            <span className="font-medium tabular-nums text-primary">
              ({secs(d.platformWinner.medianTtftMs ?? d.platformWinner.medianMs ?? d.platformWinner.avgMs)})
            </span>
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">No measured healthy platform model yet. Run a speed check to lock one in.</p>
        )}
        <p className="text-xs text-muted-foreground">
          Last checked: {when(d.lastCheck)} · Cadence: {speedCheckIntervalLabel(d.intervalMinutes)}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="hero" onClick={() => checkM.mutate("all")} disabled={checkM.isPending}>
          <RefreshCw className={`size-3.5 ${checkM.isPending ? "animate-spin" : ""}`} aria-hidden />
          {checkM.isPending ? "Checking…" : "Check all now"}
        </Button>
      </div>
    </div>
  );

  if (view === "winners") {
    return (
      <section className="grid min-w-0 grid-cols-1 gap-4 overflow-hidden rounded-xl border bg-card p-4">
        {winnerCard}
        <div>
          <h3 className="font-semibold">Active model by user type &amp; business</h3>
          <p className="text-sm text-muted-foreground">
            Live resolution across Master Admin, public review pages, and every business (strict tenant isolation — BYOK keys are never shared across businesses).
          </p>
        </div>
        <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="p-2">Audience / Business</th>
                <th className="p-2">Mode</th>
                <th className="p-2">Active winner model</th>
                <th className="p-2">Latency</th>
                <th className="p-2">Enforcement</th>
              </tr>
            </thead>
            <tbody>
              {d.winners.length ? (
                d.winners.map((w, idx) => (
                  <tr key={`${w.scope}-${w.businessId ?? w.audience}-${idx}`} className="border-t align-top">
                    <td className="p-2 font-medium">{w.audience}</td>
                    <td className="p-2">
                      <Badge variant={w.mode === "disabled" ? "destructive" : "outline"}>{w.mode}</Badge>
                    </td>
                    <td className="p-2">
                      {w.model ? (
                        <>
                          <span className="font-mono font-medium">{w.model}</span>
                          <span className="block text-xs text-muted-foreground">{w.provider} · {w.scope === "business" ? "Own key" : "Platform key"}</span>
                        </>
                      ) : (
                        <span className="text-muted-foreground">Not measured yet</span>
                      )}
                      {w.mode === "hybrid" && w.fallbackModel && (
                        <div className="mt-1.5 border-t border-border/60 pt-1 text-xs text-muted-foreground">
                          <span className="font-medium text-foreground">Backup:</span>{" "}
                          <span className="font-mono">{w.fallbackModel}</span>
                          <span>
                            {" "}
                            · {w.fallbackProvider} · {w.fallbackScope === "business" ? "Own key" : "Platform key"} (
                            {secs(w.fallbackLatencyMs ?? null)})
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="p-2 tabular-nums">{secs(w.latencyMs)}</td>
                    <td className="p-2 text-xs text-muted-foreground">
                      {w.lockedOnly && (
                        <Badge variant="success" className="mb-1 mr-1 gap-1">
                          <Lock className="size-3" aria-hidden /> Only this model
                        </Badge>
                      )}
                      <span className="block">{w.note}</span>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="p-3 text-muted-foreground">No active AI models measured yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    );
  }

  const controls = (
    <div className="grid gap-3 sm:grid-cols-3">
      <label className="grid gap-1 text-sm">
        How models are chosen
        <Select value={selection} onValueChange={(v) => setSelection(v as ModelSelection)}>
          <SelectTrigger aria-label="How models are chosen"><SelectValue /></SelectTrigger>
          <SelectContent>
            {MODEL_SELECTIONS.map((m) => (
              <SelectItem key={m.id} value={m.id}>{m.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </label>
      <label className="grid gap-1 text-sm">
        Check models frequently
        <Select value={String(intervalMinutes)} onValueChange={(v) => setIntervalMinutes(Number(v) as SpeedCheckIntervalMinutes)}>
          <SelectTrigger aria-label="Check models frequently"><SelectValue /></SelectTrigger>
          <SelectContent>
            {SPEED_CHECK_INTERVAL_MINUTES.map((mins) => (
              <SelectItem key={mins} value={String(mins)}>{speedCheckIntervalLabel(mins)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </label>
      <label className="grid gap-1 text-sm">
        Minimum success rate (%)
        <Input
          type="number"
          min={0}
          max={100}
          value={minRate}
          onChange={(e) => setMinRate(Number(e.target.value))}
          aria-label="Minimum success rate"
        />
      </label>
    </div>
  );

  if (view === "schedule") {
    return (
      <section className="grid min-w-0 grid-cols-1 gap-4 overflow-hidden rounded-xl border bg-card p-4">
        {winnerCard}
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-border bg-muted/30 p-3">
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Clock className="size-3.5" aria-hidden /> Worker heartbeat
            </p>
            <p className="mt-1 text-sm font-semibold">{d.workerCadence}</p>
          </div>
          <div className="rounded-xl border border-border bg-muted/30 p-3">
            <p className="text-xs text-muted-foreground">Configured check cadence</p>
            <p className="mt-1 text-sm font-semibold">{speedCheckIntervalLabel(d.intervalMinutes)}</p>
          </div>
          <div className="rounded-xl border border-border bg-muted/30 p-3">
            <p className="text-xs text-muted-foreground">Cron endpoint</p>
            <p className="mt-1 break-all font-mono text-xs font-medium">/api/public/jobs/ai-speed-check</p>
          </div>
        </div>
        {controls}
        <p className="text-xs text-muted-foreground">
          {hint} Self-hosted VPS speed checks benchmark full catalogs (up to 500 models per manual run, 12 parallel workers; up to 2,000 in background sweeps).
          Unknown provider outcomes (timeouts, dropped streams) never trigger automatic retries or duplicate billing.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => saveM.mutate()} disabled={saveM.isPending}>Save schedule &amp; policy</Button>
          <Button type="button" variant="outline" onClick={() => checkM.mutate("platform")} disabled={checkM.isPending}>Check admin models</Button>
          <Button type="button" variant="outline" onClick={() => checkM.mutate("business")} disabled={checkM.isPending}>Check business models</Button>
        </div>
      </section>
    );
  }

  return (
    <section className="grid min-w-0 grid-cols-1 gap-4 overflow-hidden rounded-xl border bg-card p-4">
      {winnerCard}
      <div>
        <h3 className="font-semibold">Model selection &amp; speed leaderboard</h3>
        <p className="text-sm text-muted-foreground">
          In <strong>Fastest tested model</strong> mode, every user, review page, owner tool, and admin screen uses ONLY the single #1 fastest healthy model in its allowed scope.
        </p>
      </div>
      {controls}
      <p className="text-xs text-muted-foreground">
        {hint} {selection !== "manual" && "Only verified models that are not paused and meet the success rate threshold qualify. Speed checks send a tiny test prompt (uses minimal provider quota)."} Last check: {when(d.lastCheck)}.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => saveM.mutate()} disabled={saveM.isPending}>Save policy</Button>
          <Button type="button" variant="outline" onClick={() => checkM.mutate("platform")} disabled={checkM.isPending}>Check admin only</Button>
        </div>
        <div className="flex flex-wrap gap-1">
          {(["all", "platform", "business"] as const).map((sc) => (
            <Button
              key={sc}
              type="button"
              size="sm"
              variant={scopeFilter === sc ? "default" : "outline"}
              onClick={() => setScopeFilter(sc)}
            >
              {sc === "all" ? "All scopes" : sc === "platform" ? "Admin / Platform" : "Business BYOK"}
            </Button>
          ))}
        </div>
      </div>
      <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
        <table className="w-full min-w-[860px] text-sm">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="p-2">#</th>
              <th className="p-2">Model</th>
              <th className="p-2">Scope</th>
              <th className="p-2">Health</th>
              <th className="p-2">First words (median)</th>
              <th className="p-2">Full reply (median)</th>
              <th className="p-2">Success</th>
              <th className="p-2">Last success / failure</th>
            </tr>
          </thead>
          <tbody>
            {filteredRows.length ? (
              filteredRows.map((r, i) => (
                <tr key={`${r.provider}-${r.model}-${r.businessId ?? "p"}-${i}`} className="border-t align-top">
                  <td className="p-2 tabular-nums">
                    {i + 1}
                    {i === firstEligible && selection !== "manual" && (
                      <Badge variant="success" className="ml-2 gap-1">
                        {selection === "fastest" && <Lock className="size-3" aria-hidden />}
                        {selection === "fastest" ? "Locked winner" : "Picked first"}
                      </Badge>
                    )}
                  </td>
                  <td className="p-2">
                    <span className="font-mono font-medium">{r.model}</span>{" "}
                    <span className="text-muted-foreground">· {r.provider}</span>
                  </td>
                  <td className="p-2">
                    {r.scope === "platform" ? "Admin / Platform" : r.businessName || "Business own key"}
                  </td>
                  <td className="p-2">
                    <Badge variant={HEALTH_VARIANT[r.health]}>{HEALTH_LABEL[r.health]}</Badge>
                    {r.pausedUntil && (
                      <span className="block text-xs text-muted-foreground">
                        until {new Date(r.pausedUntil).toLocaleTimeString()}
                      </span>
                    )}
                  </td>
                  <td className="p-2 tabular-nums">
                    {secs(r.medianTtftMs)}
                    {r.lastTtftMs != null && <span className="block text-xs text-muted-foreground">last {secs(r.lastTtftMs)}</span>}
                  </td>
                  <td className="p-2 tabular-nums">
                    {secs(r.medianMs ?? r.avgMs)}
                    {r.lastMs != null && <span className="block text-xs text-muted-foreground">last {secs(r.lastMs)}</span>}
                  </td>
                  <td className="p-2 tabular-nums">
                    {r.successRate != null ? `${r.successRate}%` : "—"}
                    <span className="block text-xs text-muted-foreground">{r.samples} recent tries</span>
                  </td>
                  <td className="p-2 text-xs">
                    {when(r.lastSuccessAt)}
                    <span className="block text-muted-foreground">
                      {r.lastFailureAt ? `${when(r.lastFailureAt)} (${r.lastFailureKind ?? "error"})` : "no failures"}
                    </span>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={8} className="p-3 text-muted-foreground">
                  No tested models match this filter yet. Test a model under Connected providers first.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        All times come from real replies (rolling last 10). &ldquo;First words&rdquo; (TTFT) is measured on streaming responses and takes priority when choosing the fastest model.
      </p>
    </section>
  );
}
