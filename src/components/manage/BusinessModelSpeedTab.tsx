// Business-scoped fastest model status, latency leaderboard, benchmark button, and plain-language routing rules.
// Strictly isolated to one business — never exposes another tenant's keys, routes, or metrics.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, Lock, RefreshCw, Workflow, Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SectionCard } from "@/components/manage/shared";
import { BusinessCustomAiPolicyEditor } from "@/components/ai/CustomAiPolicyEditor";
import { getBusinessModelSpeed, runBusinessSpeedCheckNow } from "@/lib/ai-speed.functions";
import { HEALTH_LABEL, speedCheckIntervalLabel, type HealthStatus } from "@/lib/ai-health";
import { emitLiveSync } from "@/lib/live-sync";
import { errorMessage } from "@/lib/db";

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

export function BusinessModelSpeedTab({
  businessId,
  view = "speed",
}: {
  businessId: string;
  view?: "speed" | "routing_rules";
}) {
  const qc = useQueryClient();
  const load = useServerFn(getBusinessModelSpeed);
  const check = useServerFn(runBusinessSpeedCheckNow);
  const q = useQuery({
    queryKey: ["my-ai-speed", businessId],
    queryFn: () => load({ data: { businessId } }),
  });

  const checkM = useMutation({
    mutationFn: () => check({ data: { businessId } }),
    onSuccess: (r) => {
      const top = r.fastestModel ? ` · Fastest: ${r.fastestModel} (${secs(r.fastestMs)})` : "";
      const rem = r.partial && r.remaining > 0 ? ` · ${r.remaining} remaining (click again)` : "";
      toast.success(`Checked ${r.checked} models: ${r.ok} answered, ${r.failed} failed${top}${rem}`);
      void qc.invalidateQueries({ queryKey: ["my-ai-speed", businessId] });
      void qc.invalidateQueries({ queryKey: ["my-ai-models", businessId] });
      void qc.invalidateQueries({ queryKey: ["my-ai", businessId] });
      void qc.invalidateQueries({ queryKey: ["my-ai-overview", businessId] });
      emitLiveSync({ businessId, domains: ["ai"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (q.isLoading) return <Loader2 className="animate-spin text-muted-foreground" />;
  if (q.error || !q.data) {
    return (
      <div role="alert" className="space-y-2 rounded-xl border border-destructive/40 p-4 text-sm">
        <p className="text-destructive">{errorMessage(q.error)}</p>
        <Button size="sm" variant="outline" onClick={() => void q.refetch()}>
          Retry
        </Button>
      </div>
    );
  }

  const d = q.data;
  const winner = d.primaryWinner ?? d.activeWinner;
  const modeLabel =
    d.mode === "byok"
      ? "Own keys only (BYOK)"
      : d.mode === "platform"
        ? "Admin-Managed (platform)"
        : d.mode === "hybrid"
          ? `Hybrid (${d.hybridOrder === "managed_first" ? "platform first" : "own key first"})`
          : "AI disabled";

  const blockedBanner = d.modeBlockedReason ? (
    <div role="alert" className="mb-4 rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
      {d.modeBlockedReason}
    </div>
  ) : null;

  if (view === "routing_rules") {
    return (
      <SectionCard
        title="How this business chooses its AI model"
        description="Every AI task (customer review writer, review replies, CRM assistant, AI Studio, and automations) follows these rules."
      >
        {blockedBanner}
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-border bg-muted/30 p-3">
            <p className="text-xs text-muted-foreground">Selection policy</p>
            <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold">
              <Workflow className="size-4 text-primary" aria-hidden />
              {d.strictFastestOnly ? "Fastest single model only" : d.selection === "balanced" ? "Balanced speed/cost" : "Manual preferred models"}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-muted/30 p-3">
            <p className="text-xs text-muted-foreground">Account mode</p>
            <p className="mt-1 text-sm font-semibold">{modeLabel}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Own keys: {d.allowByok ? "Allowed" : "Off"} · Platform AI: {d.allowPlatform ? "Allowed" : "Off"}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-muted/30 p-3">
            <p className="text-xs text-muted-foreground">Automatic speed check</p>
            <p className="mt-1 text-sm font-semibold">{speedCheckIntervalLabel(d.intervalMinutes)}</p>
          </div>
        </div>
        <ol className="mt-4 grid gap-2 text-sm text-muted-foreground">
          <li className="rounded-xl border border-border p-3">
            <strong className="text-foreground">1. Active winner first:</strong>{" "}
            {d.strictFastestOnly
              ? "When a healthy measured winner exists in your allowed scope, all requests route ONLY to that single fastest model — slower backups are skipped."
              : "Requests follow the active selection order configured by Master Admin."}
          </li>
          <li className="rounded-xl border border-border p-3">
            <strong className="text-foreground">2. Tenant isolation:</strong> Your own tested API keys are benchmarked and used strictly for your business. No other business can read or use your keys.
          </li>
          <li className="rounded-xl border border-border p-3">
            <strong className="text-foreground">3. Safe failure handling:</strong> If a provider times out or drops mid-stream, the request stops immediately without retrying so you are never double-billed.
          </li>
        </ol>
        <BusinessCustomAiPolicyEditor businessId={businessId} />
      </SectionCard>
    );
  }

  return (
    <SectionCard
      title="Fastest AI model for this business"
      description={`Measured from real response times. Automatic VPS checks run ${speedCheckIntervalLabel(d.intervalMinutes).toLowerCase()}; manual sweeps test up to 500 models with 12 parallel workers.`}
      actions={
        d.canTestOwnModels ? (
          <Button size="sm" variant="hero" disabled={checkM.isPending} onClick={() => checkM.mutate()}>
            <RefreshCw className={`size-3.5 ${checkM.isPending ? "animate-spin" : ""}`} aria-hidden />
            {checkM.isPending ? "Checking…" : "Check my models now"}
          </Button>
        ) : undefined
      }
    >
      {blockedBanner}
      <div className="grid gap-3 rounded-xl border border-primary/25 bg-primary/5 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
            <Zap className="size-4 text-primary" aria-hidden />
            Active model in use
          </span>
          {d.strictFastestOnly && winner && (
            <Badge variant="success" className="gap-1">
              <Lock className="size-3" aria-hidden /> Fastest model only
            </Badge>
          )}
          <Badge variant="outline">{modeLabel}</Badge>
          <Badge variant="outline">
            {d.policySource === "feature" ? "Feature rule" : d.policySource === "business" ? "Custom rule" : "Platform rule"}
          </Badge>
        </div>
        {winner ? (
          <p className="break-words text-sm">
            <span className="font-mono font-semibold">{winner.model}</span>{" "}
            <span className="text-muted-foreground">
              · {winner.provider} ({winner.scope === "business" ? "Own key" : "Platform key"})
            </span>{" "}
            <span className="font-medium tabular-nums text-primary">
              ({secs(winner.medianTtftMs ?? winner.medianMs ?? winner.avgMs)})
            </span>
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            {d.modeBlockedReason
              ? "Model routing is currently paused because this AI mode is switched off."
              : "No measured healthy model is active yet. Add and test a key under Keys & routing or ask the administrator to run a speed check."}
          </p>
        )}
        {d.winners.length > 0 && (
          <div className="grid gap-2 sm:grid-cols-2">
            {d.winners.map((tier) => (
              <div
                key={`${tier.role}-${tier.scope}`}
                className="rounded-lg border border-border/80 bg-card/80 p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-semibold text-foreground">{tier.label}</span>
                  <Badge variant={tier.role === "primary" ? "success" : "secondary"}>
                    {tier.scope === "business" ? "Own key" : "Platform key"}
                  </Badge>
                </div>
                {tier.winner ? (
                  <p className="mt-1 break-words text-sm text-foreground">
                    <span className="font-mono font-medium">{tier.winner.model}</span>{" "}
                    <span className="text-muted-foreground">· {tier.winner.provider}</span>{" "}
                    <span className="tabular-nums text-primary">
                      ({secs(tier.winner.medianTtftMs ?? tier.winner.medianMs ?? tier.winner.avgMs)})
                    </span>
                  </p>
                ) : (
                  <p className="mt-1 text-muted-foreground">Not measured yet</p>
                )}
                <p className="mt-1 text-muted-foreground">{tier.note}</p>
              </div>
            ))}
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          Last platform check: {when(d.lastCheck)} · Min success rate: {d.minSuccessRate}%
        </p>
      </div>

      <div className="mt-4 min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
        <p className="mb-2 text-sm font-medium">Your tested models (ranked fastest first)</p>
        <table className="w-full min-w-[700px] text-sm">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="p-2">#</th>
              <th className="p-2">Model</th>
              <th className="p-2">Health</th>
              <th className="p-2">First words</th>
              <th className="p-2">Full reply</th>
              <th className="p-2">Success</th>
            </tr>
          </thead>
          <tbody>
            {d.rows.length ? (
              d.rows.map((r, i) => (
                <tr key={`${r.provider}-${r.model}-${i}`} className="border-t align-top">
                  <td className="p-2 tabular-nums">
                    {i + 1}
                    {d.ownWinner && r.model === d.ownWinner.model && r.provider === d.ownWinner.provider && (
                      <Badge variant="success" className="ml-2">Fastest own</Badge>
                    )}
                  </td>
                  <td className="p-2">
                    <span className="font-mono font-medium">{r.model}</span>
                    <span className="block text-xs text-muted-foreground">{r.provider}</span>
                  </td>
                  <td className="p-2">
                    <Badge variant={HEALTH_VARIANT[r.health]}>{HEALTH_LABEL[r.health]}</Badge>
                  </td>
                  <td className="p-2 tabular-nums">{secs(r.medianTtftMs)}</td>
                  <td className="p-2 tabular-nums">{secs(r.medianMs ?? r.avgMs)}</td>
                  <td className="p-2 tabular-nums">
                    {r.successRate != null ? `${r.successRate}%` : "—"}
                    <span className="block text-xs text-muted-foreground">{r.samples} tries</span>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={6} className="p-3 text-muted-foreground">
                  {d.mode === "platform" && !d.allowByok
                    ? "This business uses Admin-Managed (platform) AI; your administrator monitors model speeds automatically."
                    : d.allowByok && d.allowPlatform
                      ? "No own models benchmarked yet. Test a model in Model library or click Check my models now — platform-managed fallback models are tracked separately above."
                      : d.allowByok
                        ? "No own models benchmarked yet. Test a model in Model library or click Check my models now for a full-catalog speed sweep."
                        : "Own-key model benchmarking is disabled for this business."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
}
