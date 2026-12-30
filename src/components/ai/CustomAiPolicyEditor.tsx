// Reusable custom AI logic editor for Master Admin (platform defaults + schedule + guardrails)
// and Business Owners (per-business overrides when allowed by Master Admin).
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, Lock, RotateCcw, Save, SlidersHorizontal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  CUSTOM_SELECTION_META,
  DEFAULT_CUSTOM_AI_POLICY,
  normalizeWeights,
  QUICK_CHECK_MINUTES,
  SPEED_METRIC_META,
  type BusinessCustomPolicyPatch,
  type CustomAiPolicy,
  type CustomSelectionMode,
  type FeaturePolicyOverride,
  type SpeedMetric,
} from "@/lib/ai-custom-policy";
import {
  getBusinessCustomAiPolicy,
  getCustomAiPolicy,
  resetBusinessCustomAiPolicy,
  resetCustomAiPolicy,
  saveBusinessCustomAiPolicy,
  saveCustomAiPolicy,
} from "@/lib/ai-custom-policy.functions";
import { AI_FEATURES, type AiFeature } from "@/lib/ai-features";
import { errorMessage } from "@/lib/db";
import { emitLiveSync } from "@/lib/live-sync";

const fmtMinutes = (m: number) => (m < 60 ? `${m}m` : `${m / 60}h`);

function FeatureOverridesTable({
  overrides,
  disabled,
  onChange,
}: {
  overrides: Partial<Record<AiFeature, FeaturePolicyOverride>>;
  disabled: boolean;
  onChange: (next: Partial<Record<AiFeature, FeaturePolicyOverride>>) => void;
}) {
  const update = (feature: AiFeature, patch: Partial<FeaturePolicyOverride>) => {
    const prev = overrides[feature] ?? {};
    const merged: FeaturePolicyOverride = { ...prev, ...patch };
    const clean: FeaturePolicyOverride = {};
    if (merged.selectionMode !== undefined) clean.selectionMode = merged.selectionMode;
    if (merged.strictSingleModel !== undefined) clean.strictSingleModel = merged.strictSingleModel;
    if (merged.maxLatencyMs !== undefined) clean.maxLatencyMs = merged.maxLatencyMs;
    if (merged.minSuccessRate !== undefined) clean.minSuccessRate = merged.minSuccessRate;
    const next = { ...overrides };
    if (Object.keys(clean).length === 0) delete next[feature];
    else next[feature] = clean;
    onChange(next);
  };

  return (
    <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-border">
      <table className="w-full min-w-[740px] text-sm">
        <thead>
          <tr className="bg-muted/40 text-left text-xs text-muted-foreground">
            <th className="p-2.5 font-medium">AI Feature</th>
            <th className="p-2.5 font-medium">Selection logic</th>
            <th className="p-2.5 font-medium">Single-model lock</th>
            <th className="p-2.5 font-medium">Max latency (ms)</th>
            <th className="p-2.5 font-medium">Min success (%)</th>
          </tr>
        </thead>
        <tbody>
          {AI_FEATURES.map((f) => {
            const ov = overrides[f.id];
            return (
              <tr key={f.id} className="border-t border-border">
                <td className="p-2.5 font-medium">{f.label}</td>
                <td className="p-2.5">
                  <select
                    aria-label={`${f.label} selection mode`}
                    disabled={disabled}
                    className="h-9 w-full min-w-[150px] rounded-md border border-input bg-background px-2 text-xs"
                    value={ov?.selectionMode ?? "__inherit"}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "__inherit") {
                        const rest = { ...ov };
                        delete rest.selectionMode;
                        const next = { ...overrides };
                        if (Object.keys(rest).length === 0) delete next[f.id];
                        else next[f.id] = rest;
                        onChange(next);
                      } else {
                        update(f.id, { selectionMode: val as CustomSelectionMode });
                      }
                    }}
                  >
                    <option value="__inherit">Inherit default</option>
                    {CUSTOM_SELECTION_META.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="p-2.5">
                  <select
                    aria-label={`${f.label} single model lock`}
                    disabled={disabled}
                    className="h-9 rounded-md border border-input bg-background px-2 text-xs"
                    value={
                      ov?.strictSingleModel === undefined
                        ? "__inherit"
                        : ov.strictSingleModel
                          ? "single"
                          : "pool"
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "__inherit") {
                        const rest = { ...ov };
                        delete rest.strictSingleModel;
                        const next = { ...overrides };
                        if (Object.keys(rest).length === 0) delete next[f.id];
                        else next[f.id] = rest;
                        onChange(next);
                      } else {
                        update(f.id, { strictSingleModel: val === "single" });
                      }
                    }}
                  >
                    <option value="__inherit">Inherit</option>
                    <option value="single">Strict #1 only</option>
                    <option value="pool">Allow pool</option>
                  </select>
                </td>
                <td className="p-2.5">
                  <Input
                    type="number"
                    min={500}
                    max={120000}
                    step={250}
                    disabled={disabled}
                    placeholder="Inherit"
                    className="h-9 w-28 text-xs tabular-nums"
                    aria-label={`${f.label} max latency ms`}
                    value={ov?.maxLatencyMs ?? ""}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      if (!raw) {
                        const rest = { ...ov };
                        delete rest.maxLatencyMs;
                        const next = { ...overrides };
                        if (Object.keys(rest).length === 0) delete next[f.id];
                        else next[f.id] = rest;
                        onChange(next);
                      } else {
                        const n = Math.round(Number(raw));
                        if (Number.isFinite(n)) update(f.id, { maxLatencyMs: Math.min(120000, Math.max(500, n)) });
                      }
                    }}
                  />
                </td>
                <td className="p-2.5">
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    disabled={disabled}
                    placeholder="Inherit"
                    className="h-9 w-24 text-xs tabular-nums"
                    aria-label={`${f.label} min success rate`}
                    value={ov?.minSuccessRate ?? ""}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      if (!raw) {
                        const rest = { ...ov };
                        delete rest.minSuccessRate;
                        const next = { ...overrides };
                        if (Object.keys(rest).length === 0) delete next[f.id];
                        else next[f.id] = rest;
                        onChange(next);
                      } else {
                        const n = Math.round(Number(raw));
                        if (Number.isFinite(n)) update(f.id, { minSuccessRate: Math.min(100, Math.max(0, n)) });
                      }
                    }}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function AdminCustomAiPolicyEditor() {
  const qc = useQueryClient();
  const load = useServerFn(getCustomAiPolicy);
  const save = useServerFn(saveCustomAiPolicy);
  const reset = useServerFn(resetCustomAiPolicy);
  const q = useQuery({ queryKey: ["ai-custom-policy-platform"], queryFn: () => load() });
  const [draft, setDraft] = useState<CustomAiPolicy>(DEFAULT_CUSTOM_AI_POLICY);

  useEffect(() => {
    if (q.data?.policy) setDraft(q.data.policy);
  }, [q.data?.policy]);

  const saveM = useMutation({
    mutationFn: () => save({ data: draft }),
    onSuccess: () => {
      toast.success("Custom platform AI policy saved");
      emitLiveSync({ domains: ["ai"] });
      void qc.invalidateQueries({ queryKey: ["ai-custom-policy-platform"] });
      void qc.invalidateQueries({ queryKey: ["ai-model-speed"] });
      void qc.invalidateQueries({ queryKey: ["ai-setup"] });
      void qc.invalidateQueries({ queryKey: ["ai-overview"] });
      void qc.invalidateQueries({ queryKey: ["ai-access-mgmt"] });
      void qc.invalidateQueries({ queryKey: ["my-ai-custom-policy"] });
      void qc.invalidateQueries({ queryKey: ["my-ai-speed"] });
      void qc.invalidateQueries({ queryKey: ["my-ai"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const resetM = useMutation({
    mutationFn: () => reset(),
    onSuccess: (r) => {
      setDraft(r.policy);
      toast.success("Reset to recommended fastest defaults");
      emitLiveSync({ domains: ["ai"] });
      void qc.invalidateQueries({ queryKey: ["ai-custom-policy-platform"] });
      void qc.invalidateQueries({ queryKey: ["ai-model-speed"] });
      void qc.invalidateQueries({ queryKey: ["ai-setup"] });
      void qc.invalidateQueries({ queryKey: ["ai-overview"] });
      void qc.invalidateQueries({ queryKey: ["ai-access-mgmt"] });
      void qc.invalidateQueries({ queryKey: ["my-ai-custom-policy"] });
      void qc.invalidateQueries({ queryKey: ["my-ai-speed"] });
      void qc.invalidateQueries({ queryKey: ["my-ai"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (q.isLoading) return <Loader2 className="animate-spin text-muted-foreground" />;
  if (q.error) return <p className="text-sm text-destructive">{errorMessage(q.error)}</p>;

  const norm = normalizeWeights(draft.weights);
  const busy = saveM.isPending || resetM.isPending;

  return (
    <section className="grid min-w-0 grid-cols-1 gap-5 overflow-hidden rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 font-semibold">
            <SlidersHorizontal className="size-4 text-primary" aria-hidden />
            Custom AI model-choosing logic (Platform &amp; All Users)
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Customize exact check frequency (1–1440 min), selection algorithm, weights, latency cap, pool size, timeouts, and per-feature overrides.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => resetM.mutate()}>
            <RotateCcw className="size-3.5" aria-hidden /> Reset defaults
          </Button>
          <Button type="button" size="sm" variant="hero" disabled={busy} onClick={() => saveM.mutate()}>
            {saveM.isPending ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Save className="size-3.5" aria-hidden />}
            Save custom logic
          </Button>
        </div>
      </div>

      {/* Primary algorithm & lock */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="grid gap-1.5">
          <Label htmlFor="cap-mode">Selection mode</Label>
          <Select value={draft.selectionMode} onValueChange={(v) => setDraft({ ...draft, selectionMode: v as CustomSelectionMode })}>
            <SelectTrigger id="cap-mode"><SelectValue /></SelectTrigger>
            <SelectContent>
              {CUSTOM_SELECTION_META.map((m) => (
                <SelectItem key={m.id} value={m.id}>{m.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            {CUSTOM_SELECTION_META.find((m) => m.id === draft.selectionMode)?.hint}
          </p>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="cap-metric">Speed metric</Label>
          <Select value={draft.speedMetric} onValueChange={(v) => setDraft({ ...draft, speedMetric: v as SpeedMetric })}>
            <SelectTrigger id="cap-metric"><SelectValue /></SelectTrigger>
            <SelectContent>
              {SPEED_METRIC_META.map((m) => (
                <SelectItem key={m.id} value={m.id}>{m.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            {SPEED_METRIC_META.find((m) => m.id === draft.speedMetric)?.hint}
          </p>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="cap-order">Default Hybrid order</Label>
          <Select value={draft.fallbackOrder} onValueChange={(v) => setDraft({ ...draft, fallbackOrder: v as "own_first" | "managed_first" })}>
            <SelectTrigger id="cap-order"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="own_first">Business own key first</SelectItem>
              <SelectItem value="managed_first">Admin-managed key first</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Custom check frequency */}
      <div className="grid gap-3 rounded-xl border border-border bg-muted/25 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-medium">Custom check schedule (VPS worker checks every 1 min)</p>
            <p className="text-xs text-muted-foreground">Enter any interval from 1 minute to 1440 minutes (24 hours).</p>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Switch
              checked={draft.checkEnabled}
              onCheckedChange={(v) => setDraft({ ...draft, checkEnabled: v })}
              aria-label="Enable automatic speed checks"
            />
            <span>Auto-check on</span>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="number"
            min={1}
            max={1440}
            className="h-9 w-28 tabular-nums"
            aria-label="Check interval in minutes"
            value={draft.checkIntervalMinutes}
            onChange={(e) => {
              const n = Math.round(Number(e.target.value));
              if (Number.isFinite(n)) setDraft({ ...draft, checkIntervalMinutes: Math.min(1440, Math.max(1, n)) });
            }}
          />
          <span className="text-xs text-muted-foreground">minutes</span>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_CHECK_MINUTES.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setDraft({ ...draft, checkIntervalMinutes: m })}
                className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${draft.checkIntervalMinutes === m ? "border-primary bg-primary/15 font-medium text-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}
              >
                {fmtMinutes(m)}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="grid gap-1 text-xs">
            Models per run (1–1000)
            <Input
              type="number"
              min={1}
              max={1000}
              className="h-9 tabular-nums"
              value={draft.checkLimitPerRun}
              onChange={(e) => setDraft({ ...draft, checkLimitPerRun: Math.min(1000, Math.max(1, Math.round(Number(e.target.value) || 1))) })}
            />
          </label>
          <label className="grid gap-1 text-xs">
            Parallel workers (1–25)
            <Input
              type="number"
              min={1}
              max={25}
              className="h-9 tabular-nums"
              value={draft.checkConcurrency}
              onChange={(e) => setDraft({ ...draft, checkConcurrency: Math.min(25, Math.max(1, Math.round(Number(e.target.value) || 1))) })}
            />
          </label>
          <label className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs">
            <span>Re-check recovered models</span>
            <Switch checked={draft.checkIncludeRecovered} onCheckedChange={(v) => setDraft({ ...draft, checkIncludeRecovered: v })} />
          </label>
          <label className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs">
            <span>Benchmark untested models</span>
            <Switch checked={draft.checkIncludeUntested} onCheckedChange={(v) => setDraft({ ...draft, checkIncludeUntested: v })} />
          </label>
        </div>
      </div>

      {/* Guardrails & thresholds */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="grid gap-1 text-xs">
          Min success rate (%)
          <Input
            type="number"
            min={0}
            max={100}
            className="h-9 tabular-nums"
            value={draft.minSuccessRate}
            onChange={(e) => setDraft({ ...draft, minSuccessRate: Math.min(100, Math.max(0, Math.round(Number(e.target.value) || 0))) })}
          />
        </label>
        <label className="grid gap-1 text-xs">
          Max latency cap (ms, optional)
          <Input
            type="number"
            min={500}
            max={120000}
            step={250}
            placeholder="No cap"
            className="h-9 tabular-nums"
            value={draft.maxLatencyMs ?? ""}
            onChange={(e) => {
              const raw = e.target.value.trim();
              setDraft({ ...draft, maxLatencyMs: raw ? Math.min(120000, Math.max(500, Math.round(Number(raw) || 500))) : null });
            }}
          />
        </label>
        <label className="grid gap-1 text-xs">
          Request timeout (ms, optional)
          <Input
            type="number"
            min={2000}
            max={180000}
            step={1000}
            placeholder="Provider default"
            className="h-9 tabular-nums"
            value={draft.requestTimeoutMs ?? ""}
            onChange={(e) => {
              const raw = e.target.value.trim();
              setDraft({ ...draft, requestTimeoutMs: raw ? Math.min(180000, Math.max(2000, Math.round(Number(raw) || 2000))) : null });
            }}
          />
        </label>
        <label className="grid gap-1 text-xs">
          Pool size (when unlocked, 1–50)
          <Input
            type="number"
            min={1}
            max={50}
            disabled={draft.strictSingleModel}
            className="h-9 tabular-nums"
            value={draft.strictSingleModel ? 1 : draft.maxPoolSize}
            onChange={(e) => setDraft({ ...draft, maxPoolSize: Math.min(50, Math.max(1, Math.round(Number(e.target.value) || 1))) })}
          />
        </label>
      </div>

      {/* Switches */}
      <div className="grid gap-2.5 sm:grid-cols-3">
        <label className="flex items-center justify-between gap-2 rounded-xl border border-border p-3 text-sm">
          <span>Strict single winning model only</span>
          <Switch checked={draft.strictSingleModel} onCheckedChange={(v) => setDraft({ ...draft, strictSingleModel: v })} />
        </label>
        <label className="flex items-center justify-between gap-2 rounded-xl border border-border p-3 text-sm">
          <span>Allow built-in fallback (pool mode)</span>
          <Switch
            checked={draft.allowBuiltinFallback}
            disabled={draft.strictSingleModel}
            onCheckedChange={(v) => setDraft({ ...draft, allowBuiltinFallback: v })}
          />
        </label>
        <label className="flex items-center justify-between gap-2 rounded-xl border border-border p-3 text-sm">
          <span>Allow businesses to customize</span>
          <Switch
            checked={draft.allowBusinessCustomPolicy}
            onCheckedChange={(v) => setDraft({ ...draft, allowBusinessCustomPolicy: v })}
          />
        </label>
      </div>

      {/* Custom weights */}
      <div className="grid gap-3 rounded-xl border border-border bg-muted/20 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium">Custom scoring weights (used in Custom weights mode)</p>
          <span className="text-xs tabular-nums text-muted-foreground">
            Normalized: {Math.round(norm.speed * 100)}% speed · {Math.round(norm.reliability * 100)}% reliability · {Math.round(norm.cost * 100)}% cost
          </span>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {(["speed", "reliability", "cost"] as const).map((k) => (
            <label key={k} className="grid gap-1 text-xs capitalize">
              {k} weight ({draft.weights[k]})
              <Input
                type="number"
                min={0}
                max={100}
                className="h-9 tabular-nums"
                value={draft.weights[k]}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    weights: {
                      ...draft.weights,
                      [k]: Math.min(100, Math.max(0, Math.round(Number(e.target.value) || 0))),
                    },
                  })
                }
              />
            </label>
          ))}
        </div>
      </div>

      {/* Per-feature overrides */}
      <div className="grid gap-2">
        <p className="text-sm font-medium">Per-feature custom overrides</p>
        <p className="text-xs text-muted-foreground">
          Tailor individual features (e.g. Fastest single model for customer reviews, Lowest cost for CRM drafts, Most reliable for replies).
        </p>
        <FeatureOverridesTable
          overrides={draft.featureOverrides}
          disabled={false}
          onChange={(featureOverrides) => setDraft({ ...draft, featureOverrides })}
        />
      </div>
    </section>
  );
}

export function BusinessCustomAiPolicyEditor({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const load = useServerFn(getBusinessCustomAiPolicy);
  const save = useServerFn(saveBusinessCustomAiPolicy);
  const reset = useServerFn(resetBusinessCustomAiPolicy);
  const q = useQuery({
    queryKey: ["my-ai-custom-policy", businessId],
    queryFn: () => load({ data: { businessId } }),
  });

  const [patch, setPatch] = useState<BusinessCustomPolicyPatch>({ useCustom: false });

  useEffect(() => {
    if (!q.data) return;
    setPatch(
      q.data.business ?? {
        useCustom: false,
        selectionMode: q.data.platform.selectionMode,
        strictSingleModel: q.data.platform.strictSingleModel,
        maxPoolSize: q.data.platform.maxPoolSize,
        minSuccessRate: q.data.platform.minSuccessRate,
        maxLatencyMs: q.data.platform.maxLatencyMs,
        requestTimeoutMs: q.data.platform.requestTimeoutMs,
        speedMetric: q.data.platform.speedMetric,
        weights: q.data.platform.weights,
        fallbackOrder: q.data.platform.fallbackOrder,
        allowBuiltinFallback: q.data.platform.allowBuiltinFallback,
        featureOverrides: {},
      },
    );
  }, [q.data]);

  const saveM = useMutation({
    mutationFn: () => save({ data: { businessId, patch } }),
    onSuccess: () => {
      toast.success("Business AI routing logic saved");
      emitLiveSync({ domains: ["ai"], businessId });
      void qc.invalidateQueries({ queryKey: ["my-ai-custom-policy", businessId] });
      void qc.invalidateQueries({ queryKey: ["my-ai-speed", businessId] });
      void qc.invalidateQueries({ queryKey: ["my-ai", businessId] });
      void qc.invalidateQueries({ queryKey: ["my-ai-overview", businessId] });
      void qc.invalidateQueries({ queryKey: ["ai-model-speed"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const resetM = useMutation({
    mutationFn: () => reset({ data: { businessId } }),
    onSuccess: () => {
      toast.success("Reset to platform defaults");
      emitLiveSync({ domains: ["ai"], businessId });
      void qc.invalidateQueries({ queryKey: ["my-ai-custom-policy", businessId] });
      void qc.invalidateQueries({ queryKey: ["my-ai-speed", businessId] });
      void qc.invalidateQueries({ queryKey: ["my-ai", businessId] });
      void qc.invalidateQueries({ queryKey: ["my-ai-overview", businessId] });
      void qc.invalidateQueries({ queryKey: ["ai-model-speed"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (q.isLoading) return <Loader2 className="animate-spin text-muted-foreground" />;
  if (q.error || !q.data) return <p className="text-sm text-destructive">{errorMessage(q.error)}</p>;

  const locked = !q.data.canCustomize;
  const disabled = locked || !patch.useCustom;
  const busy = saveM.isPending || resetM.isPending;
  const activeSelectionMode = patch.selectionMode ?? q.data.platform.selectionMode;
  const activeStrictSingle = patch.strictSingleModel ?? q.data.platform.strictSingleModel;
  const activeWeights = patch.weights ?? q.data.platform.weights;
  const normWeights = normalizeWeights(activeWeights);

  return (
    <section className="mt-4 grid min-w-0 grid-cols-1 gap-4 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="flex items-center gap-1.5 text-sm font-semibold">
              <SlidersHorizontal className="size-4 text-primary" aria-hidden />
              Custom AI logic for this business
            </h4>
            {locked ? (
              <Badge variant="outline" className="gap-1">
                <Lock className="size-3" aria-hidden /> Locked by Master Admin
              </Badge>
            ) : patch.useCustom ? (
              <Badge variant="success">Custom override active</Badge>
            ) : (
              <Badge variant="outline">Inheriting platform defaults</Badge>
            )}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {locked
              ? "Master Admin currently enforces platform-wide AI selection rules for all businesses."
              : "Override selection mode, single-model lock, pool size, timeouts, weights, fallback behavior, and per-feature rules for this business only."}
          </p>
        </div>
        {!locked && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-xs font-medium">
              <Switch
                checked={Boolean(patch.useCustom)}
                onCheckedChange={(useCustom) => setPatch({ ...patch, useCustom })}
                aria-label="Use custom AI logic for this business"
              />
              Custom rules
            </label>
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => resetM.mutate()}>
              <RotateCcw className="size-3.5" aria-hidden /> Reset
            </Button>
            <Button type="button" size="sm" variant="hero" disabled={busy} onClick={() => saveM.mutate()}>
              Save
            </Button>
          </div>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="grid gap-1 text-xs">
          <Label htmlFor="bcap-mode">Selection mode</Label>
          <Select
            disabled={disabled}
            value={activeSelectionMode}
            onValueChange={(v) => setPatch({ ...patch, selectionMode: v as CustomSelectionMode })}
          >
            <SelectTrigger id="bcap-mode"><SelectValue /></SelectTrigger>
            <SelectContent>
              {CUSTOM_SELECTION_META.map((m) => (
                <SelectItem key={m.id} value={m.id}>{m.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1 text-xs">
          <Label htmlFor="bcap-metric">Speed metric</Label>
          <Select
            disabled={disabled}
            value={patch.speedMetric ?? q.data.platform.speedMetric}
            onValueChange={(v) => setPatch({ ...patch, speedMetric: v as SpeedMetric })}
          >
            <SelectTrigger id="bcap-metric"><SelectValue /></SelectTrigger>
            <SelectContent>
              {SPEED_METRIC_META.map((m) => (
                <SelectItem key={m.id} value={m.id}>{m.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1 text-xs">
          <Label htmlFor="bcap-order">Hybrid fallback order</Label>
          <Select
            disabled={disabled}
            value={patch.fallbackOrder ?? q.data.platform.fallbackOrder}
            onValueChange={(v) => setPatch({ ...patch, fallbackOrder: v as "own_first" | "managed_first" })}
          >
            <SelectTrigger id="bcap-order"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="own_first">Own key first</SelectItem>
              <SelectItem value="managed_first">Admin-managed key first</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <label className="grid gap-1 text-xs">
          Max latency cap (ms)
          <Input
            type="number"
            min={500}
            max={120000}
            step={250}
            disabled={disabled}
            placeholder="No cap"
            className="h-9 tabular-nums"
            value={patch.maxLatencyMs ?? ""}
            onChange={(e) => {
              const raw = e.target.value.trim();
              setPatch({ ...patch, maxLatencyMs: raw ? Math.min(120000, Math.max(500, Math.round(Number(raw) || 500))) : null });
            }}
          />
        </label>
        <label className="grid gap-1 text-xs">
          Request timeout (ms, optional)
          <Input
            type="number"
            min={2000}
            max={180000}
            step={1000}
            disabled={disabled}
            placeholder="Platform / provider default"
            className="h-9 tabular-nums"
            value={patch.requestTimeoutMs ?? ""}
            onChange={(e) => {
              const raw = e.target.value.trim();
              setPatch({ ...patch, requestTimeoutMs: raw ? Math.min(180000, Math.max(2000, Math.round(Number(raw) || 2000))) : null });
            }}
          />
        </label>
        <label className="grid gap-1 text-xs">
          Min success rate (%)
          <Input
            type="number"
            min={0}
            max={100}
            disabled={disabled}
            className="h-9 tabular-nums"
            value={patch.minSuccessRate ?? q.data.platform.minSuccessRate}
            onChange={(e) => setPatch({ ...patch, minSuccessRate: Math.min(100, Math.max(0, Math.round(Number(e.target.value) || 0))) })}
          />
        </label>
        <label className="grid gap-1 text-xs">
          Pool size (when unlocked, 1–50)
          <Input
            type="number"
            min={1}
            max={50}
            disabled={disabled || activeStrictSingle}
            className="h-9 tabular-nums"
            value={activeStrictSingle ? 1 : (patch.maxPoolSize ?? q.data.platform.maxPoolSize)}
            onChange={(e) => setPatch({ ...patch, maxPoolSize: Math.min(50, Math.max(1, Math.round(Number(e.target.value) || 1))) })}
          />
        </label>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2">
        <label className="flex items-center justify-between gap-2 rounded-xl border border-border p-3 text-sm">
          <span>Strict single fastest model only</span>
          <Switch
            disabled={disabled}
            checked={activeStrictSingle}
            onCheckedChange={(v) => setPatch({ ...patch, strictSingleModel: v })}
          />
        </label>
        <label className="flex items-center justify-between gap-2 rounded-xl border border-border p-3 text-sm">
          <span>
            Allow built-in fallback (pool mode)
            {!q.data.platform.allowBuiltinFallback && (
              <span className="block text-xs text-muted-foreground">Disabled at platform level</span>
            )}
          </span>
          <Switch
            disabled={disabled || activeStrictSingle || !q.data.platform.allowBuiltinFallback}
            checked={
              q.data.platform.allowBuiltinFallback &&
              !activeStrictSingle &&
              (patch.allowBuiltinFallback ?? q.data.platform.allowBuiltinFallback)
            }
            onCheckedChange={(v) => setPatch({ ...patch, allowBuiltinFallback: v })}
          />
        </label>
      </div>

      {activeSelectionMode === "custom_weighted" && (
        <div className="grid gap-3 rounded-xl border border-border bg-muted/20 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium">Custom scoring weights</p>
            <span className="text-xs tabular-nums text-muted-foreground">
              Normalized: {Math.round(normWeights.speed * 100)}% speed · {Math.round(normWeights.reliability * 100)}% reliability · {Math.round(normWeights.cost * 100)}% cost
            </span>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {(["speed", "reliability", "cost"] as const).map((k) => (
              <label key={k} className="grid gap-1 text-xs capitalize">
                {k} weight ({activeWeights[k]})
                <Input
                  type="number"
                  min={0}
                  max={100}
                  disabled={disabled}
                  className="h-9 tabular-nums"
                  value={activeWeights[k]}
                  onChange={(e) =>
                    setPatch({
                      ...patch,
                      weights: {
                        ...activeWeights,
                        [k]: Math.min(100, Math.max(0, Math.round(Number(e.target.value) || 0))),
                      },
                    })
                  }
                />
              </label>
            ))}
          </div>
        </div>
      )}

      {!locked && (
        <FeatureOverridesTable
          overrides={patch.featureOverrides ?? {}}
          disabled={disabled}
          onChange={(featureOverrides) => setPatch({ ...patch, featureOverrides })}
        />
      )}
    </section>
  );
}
