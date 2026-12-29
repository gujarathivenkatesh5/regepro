import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { listAiSetup } from "@/lib/ai-admin.functions";
import { runAiPlayground, type PlaygroundResponse } from "@/lib/ai-playground.functions";
import { errorMessage } from "@/lib/db";

type ProviderOpt = { id: string; name: string };
type KeyOpt = { id: string; provider_id: string; label: string; active: boolean };
type ModelOpt = { provider_id: string; model_id: string };

export function AiPlayground({
  scope, businessId, providers: initialProviders, keys: initialKeys, models: initialModels,
}: {
  scope: "platform" | "business";
  businessId?: string | null;
  providers?: ProviderOpt[];
  keys?: KeyOpt[];
  models?: ModelOpt[];
}) {
  const loadAdmin = useServerFn(listAiSetup);
  const run = useServerFn(runAiPlayground);
  const adminSetup = useQuery({ queryKey: ["ai-playground-admin-setup"], queryFn: () => loadAdmin(), enabled: scope === "platform" && !initialProviders });

  const providers: ProviderOpt[] = initialProviders ?? (adminSetup.data?.providers ?? []).map((p) => ({ id: String(p["id"] ?? ""), name: String(p["name"] ?? "") }));
  const keys: KeyOpt[] = initialKeys ?? (adminSetup.data?.keys ?? []).map((k) => ({ id: String(k["id"] ?? ""), provider_id: String(k["provider_id"] ?? ""), label: String(k["label"] ?? ""), active: Boolean(k["active"]) }));
  const models: ModelOpt[] = initialModels ?? (adminSetup.data?.models ?? []).map((m) => ({ provider_id: String(m["provider_id"] ?? ""), model_id: String(m["model_id"] ?? "") }));

  const [providerId, setProviderId] = useState("");
  const [keyId, setKeyId] = useState("");
  const [modelId, setModelId] = useState("");
  const [systemPrompt, setSystemPrompt] = useState("");
  const [userPrompt, setUserPrompt] = useState("Reply with exactly: AI CONNECTION SUCCESSFUL");
  const [temperature, setTemperature] = useState("0.2");
  const [maxTokens, setMaxTokens] = useState("512");
  const [jsonMode, setJsonMode] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<PlaygroundResponse | null>(null);
  const [submitError, setSubmitError] = useState("");

  const activeProviderId = providerId || providers[0]?.id || "";
  const providerKeys = useMemo(() => keys.filter((k) => k.provider_id === activeProviderId), [keys, activeProviderId]);
  const activeKeyId = providerKeys.some((k) => k.id === keyId) ? keyId : providerKeys[0]?.id || "";
  const providerModels = useMemo(() => models.filter((m) => m.provider_id === activeProviderId), [models, activeProviderId]);
  const activeModelId = modelId || providerModels[0]?.model_id || "";

  async function handleRun() {
    if (!activeProviderId || !activeKeyId || !activeModelId.trim() || !userPrompt.trim()) {
      setSubmitError("Pick a provider, saved key, model, and prompt first.");
      return;
    }
    setSubmitError("");
    setRunning(true);
    try {
      const tempNum = temperature.trim() === "" ? undefined : Number(temperature);
      const maxNum = maxTokens.trim() === "" ? undefined : Number(maxTokens);
      const res = await run({
        data: {
          scope,
          ...(scope === "business" && businessId ? { businessId } : {}),
          providerId: activeProviderId,
          keyId: activeKeyId,
          modelId: activeModelId.trim(),
          ...(scope === "platform" && systemPrompt.trim() ? { systemPrompt: systemPrompt.trim().slice(0, 2000) } : {}),
          userPrompt: userPrompt.trim(),
          ...(tempNum !== undefined && Number.isFinite(tempNum) ? { temperature: tempNum } : {}),
          ...(maxNum !== undefined && Number.isFinite(maxNum) ? { maxTokens: Math.round(maxNum) } : {}),
          jsonMode,
        },
      });
      setResult(res);
    } catch (e) {
      setSubmitError(errorMessage(e));
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="glass grid gap-4 rounded-2xl p-5">
      <div>
        <h2 className="text-lg font-semibold">API Playground</h2>
        <p className="text-sm text-muted-foreground">Send a real prompt through a saved key and inspect the responding model, tokens, latency, status, and redacted request.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="grid gap-1">
          <Label htmlFor="pg-provider">Provider</Label>
          <select id="pg-provider" className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-base sm:text-sm" value={activeProviderId} onChange={(e) => { setProviderId(e.target.value); setModelId(""); }}>
            {providers.length === 0 && <option value="">No providers configured</option>}
            {providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div className="grid gap-1">
          <Label htmlFor="pg-key">Saved API key</Label>
          <select id="pg-key" className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-base sm:text-sm" value={activeKeyId} onChange={(e) => setKeyId(e.target.value)}>
            {providerKeys.length === 0 && <option value="">No saved key for this provider</option>}
            {providerKeys.map((k) => <option key={k.id} value={k.id}>{k.label}{k.active ? "" : " (paused)"}</option>)}
          </select>
        </div>
        <div className="grid gap-1">
          <Label htmlFor="pg-model">Model ID</Label>
          <Input id="pg-model" list="pg-model-list" value={activeModelId} onChange={(e) => setModelId(e.target.value)} placeholder="Select or type a model ID" />
          <datalist id="pg-model-list">{providerModels.map((m) => <option key={m.model_id} value={m.model_id} />)}</datalist>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="grid gap-1"><Label htmlFor="pg-temp">Temperature (0–2)</Label><Input id="pg-temp" type="number" step="0.1" min="0" max="2" value={temperature} onChange={(e) => setTemperature(e.target.value)} /></div>
        <div className="grid gap-1"><Label htmlFor="pg-max">Max output tokens</Label><Input id="pg-max" type="number" min="1" max="16384" value={maxTokens} onChange={(e) => setMaxTokens(e.target.value)} /></div>
        <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" checked={jsonMode} onChange={(e) => setJsonMode(e.target.checked)} /> Request JSON output</label>
      </div>
      {scope === "platform" ? (
        <div className="grid gap-1">
          <Label htmlFor="pg-sys">System prompt guidance (optional, platform admin only)</Label>
          <Textarea id="pg-sys" rows={2} maxLength={2000} value={systemPrompt} onChange={(e) => setSystemPrompt(e.target.value)} placeholder="Optional style instructions (wrapped inside platform safety guardrails)" />
          <p className="text-xs text-muted-foreground">Appended inside <code>&lt;tester_instructions&gt;</code> after fixed platform safety guardrails (max 2,000 characters).</p>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Business playground runs with the fixed platform safety system prompt.</p>
      )}
      <div className="grid gap-1">
        <Label htmlFor="pg-user">User prompt</Label>
        <Textarea id="pg-user" rows={3} value={userPrompt} onChange={(e) => setUserPrompt(e.target.value)} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" onClick={() => void handleRun()} disabled={running || !activeKeyId || !activeModelId.trim()}>
          {running ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />} Run request
        </Button>
        {submitError && <p className="text-sm text-destructive">{submitError}</p>}
      </div>
      {result && (
        <div className="grid gap-3 rounded-xl border border-border p-4 text-sm">
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>Status: <strong className={result.ok ? "text-foreground" : "text-destructive"}>{result.ok ? "OK" : `Failed (${result.errorKind ?? "error"})`}</strong></span>
            <span>HTTP: <strong>{result.httpStatus ?? "—"}</strong></span>
            <span>Responding model: <strong>{result.actualModel}</strong></span>
            <span>Latency: <strong>{result.ms} ms</strong></span>
            <span>Tokens: <strong>{result.inputTokens ?? "—"} in / {result.outputTokens ?? "—"} out</strong></span>
            <span>Est. cost: <strong>{result.estimatedCostUsd != null ? `$${result.estimatedCostUsd.toFixed(6)}` : "Not provided by provider"}</strong></span>
          </div>
          {result.error ? <p className="text-destructive">{result.error}</p> : <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-muted/40 p-3 text-xs">{result.text}</pre>}
          <details className="text-xs">
            <summary className="cursor-pointer font-medium text-muted-foreground">Redacted request & raw provider response</summary>
            <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-muted/40 p-3">{JSON.stringify({ request: result.redactedRequest, rawResponse: result.rawResponseJson ? JSON.parse(result.rawResponseJson) : null }, null, 2)}</pre>
          </details>
        </div>
      )}
    </div>
  );
}