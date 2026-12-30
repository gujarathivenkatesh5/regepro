import { effectiveStoredMode, modeBlockMessage } from "@/lib/ai-access-modes";
// Business AI hub: same sections as the admin hub (Overview, Providers, Models, Keys & settings, Usage & logs), scoped to this business.
// Platform-wide controls (catalogue, platform keys, other businesses) stay admin-only.
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Activity,
  AlertTriangle,
  Building2,
  CheckCircle2,
  Download,
  KeyRound,
  LayoutDashboard,
  Library,
  Loader2,
  Radio,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  Workflow,
  XCircle,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SectionCard } from "@/components/manage/shared";
import { StatusBadge } from "@/components/ops/common";
import { useIsAdmin, useSession } from "@/hooks/use-auth";
import { downloadCsvFile } from "@/lib/csv-tools";
import { emitLiveSync } from "@/lib/live-sync";
import { forceDeleteBusinessLogs } from "@/lib/business-logs.functions";
import { AiOverviewView, ModelTestTable } from "@/components/ai/AiOverview";
import { ModelRunControl } from "@/components/ai/ModelRunControl";
import { AiPlayground } from "@/components/ai/AiPlayground";
import { BusinessAiKeysCard } from "@/components/manage/BusinessAiKeysCard";
import { BusinessModelSpeedTab } from "@/components/manage/BusinessModelSpeedTab";
import { BlockedNotice } from "@/components/access/RequestAccessDialog";
import { AI_FEATURES, FALLBACK_REASON_LABELS, type FallbackReason } from "@/lib/ai-features";
import { addMyAiModel, discoverMyModels, myAiLogs, myAiModels, myAiOverview, myBusinessAi, testMyAiKey, testMyModel } from "@/lib/ai-owner.functions";
import { errorMessage } from "@/lib/db";
import { isTextGenerationModelType } from "@/lib/ai-hub-rules";
import { isTestableTextModel } from "@/lib/ai-model-runs";

const featureLabel = (id: string | null) => AI_FEATURES.find((f) => f.id === id)?.label ?? id ?? "—";
const sourceLabel = (s: string | null, fb: boolean | null) => (s === "byok" ? "Your key" : s === "platform" ? (fb ? "Platform backup" : "Platform key") : s === "builtin" ? (fb ? "Built-in backup" : "Built-in AI") : s ?? "—");
type AnalyticsFilters = { from: string; to: string; provider: string; model: string; feature: string; status: "all" | "success" | "failed" };

function AnalyticsFilterBar({ filters, onChange }: { filters: AnalyticsFilters; onChange: (updates: Partial<AnalyticsFilters>) => void }) {
  return <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
    <div className="grid gap-1"><Label htmlFor="business-ai-from">From</Label><Input id="business-ai-from" type="date" value={filters.from} onChange={(e) => onChange({ from: e.target.value })} /></div>
    <div className="grid gap-1"><Label htmlFor="business-ai-to">To</Label><Input id="business-ai-to" type="date" value={filters.to} onChange={(e) => onChange({ to: e.target.value })} /></div>
    <div className="grid gap-1"><Label htmlFor="business-ai-provider">Provider</Label><Input id="business-ai-provider" placeholder="All providers" value={filters.provider} onChange={(e) => onChange({ provider: e.target.value })} /></div>
    <div className="grid gap-1"><Label htmlFor="business-ai-model">Model</Label><Input id="business-ai-model" placeholder="All models" value={filters.model} onChange={(e) => onChange({ model: e.target.value })} /></div>
    <div className="grid min-w-0 gap-1"><Label htmlFor="business-ai-feature">Feature</Label><select id="business-ai-feature" className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-sm" value={filters.feature} onChange={(e) => onChange({ feature: e.target.value })}><option value="">All features</option>{AI_FEATURES.map((feature) => <option key={feature.id} value={feature.id}>{feature.label}</option>)}</select></div>
    <div className="grid min-w-0 gap-1"><Label htmlFor="business-ai-status">Outcome</Label><select id="business-ai-status" className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-sm" value={filters.status} onChange={(e) => onChange({ status: e.target.value as AnalyticsFilters["status"] })}><option value="all">All outcomes</option><option value="success">Successful</option><option value="failed">Failed</option></select></div>
  </div>;
}

const AI_TOOL_LINKS = [
  { group: "Workspace", tab: "ai_chat", label: "AI Chat", hint: "Saved conversations with your business assistants." },
  { group: "Workspace", tab: "ai_studio", label: "AI Studio", hint: "Assistants and quick writing tools." },
  { group: "Content", tab: "content", label: "Content studio", hint: "Posts, captions, offers and descriptions." },
  { group: "Reputation", tab: "responses", label: "Review reply studio", hint: "Draft replies to reviews; you approve each one." },
  { group: "Reputation", tab: "ai", label: "AI review settings", hint: "How the customer review writer behaves." },
  { group: "Automation", tab: "automations", label: "Automations", hint: "AI reply drafts and other automatic steps." },
] as const;

export function BusinessAiHub({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const { user } = useSession();
  const isMaster = useIsAdmin(user?.id).data === true;
  const ov = useServerFn(myAiOverview); const ms = useServerFn(myAiModels); const t = useServerFn(testMyModel); const base = useServerFn(myBusinessAi);
  const disc = useServerFn(discoverMyModels); const testKey = useServerFn(testMyAiKey); const logsFn = useServerFn(myAiLogs); const addModel = useServerFn(addMyAiModel);
  const forceLogsFn = useServerFn(forceDeleteBusinessLogs);
  const info = useQuery({ queryKey: ["my-ai", businessId], queryFn: () => base({ data: { businessId } }) });
  const [filters, setFilters] = useState<AnalyticsFilters>({ from: "", to: "", provider: "", model: "", feature: "", status: "all" });
  const [page, setPage] = useState(0);
  const [liveLogs, setLiveLogs] = useState(true);
  const [hideLogs, setHideLogs] = useState(false);
  const [forceOpen, setForceOpen] = useState(false);
  const [forcePhrase, setForcePhrase] = useState("");
  const [forceReason, setForceReason] = useState("");
  useEffect(() => {
    if (filters.from || filters.to) return;
    const now = new Date(); const to = now.toISOString().slice(0, 10); const from = new Date(now.getTime() - 29 * 86_400_000).toISOString().slice(0, 10);
    setFilters((current) => ({ ...current, from, to }));
  }, [filters.from, filters.to]);
  const [requestedTab, setRequestedTab] = useState("overview");
  const can = (permission: string) => isMaster || !info.data || info.data.access.hub_permissions.includes(permission);
  const overview = useQuery({ queryKey: ["my-ai-overview", businessId, filters], queryFn: () => ov({ data: { businessId, ...filters } }), enabled: !!info.data && can("usage") && !!filters.from && !!filters.to });
  const models = useQuery({ queryKey: ["my-ai-models", businessId], queryFn: () => ms({ data: { businessId } }), enabled: !!info.data && can("models") && can("keys") });
  const logs = useQuery({
    queryKey: ["my-ai-logs", businessId, filters, page],
    queryFn: () => logsFn({ data: { businessId, ...filters, page } }),
    enabled: !!info.data && can("logs") && !!filters.from && !!filters.to,
    refetchInterval: liveLogs && !!info.data && can("logs") && !!filters.from && !!filters.to ? 10_000 : false,
  });
  const forceLogsMut = useMutation({
    mutationFn: () =>
      forceLogsFn({
        data: {
          businessId,
          logType: "ai_call_logs",
          confirmPhrase: forcePhrase.trim(),
          reason: forceReason.trim(),
        },
      }),
    onSuccess: (r) => {
      toast.success(`Force deleted ${r.deleted.toLocaleString()} business AI log(s).`);
      setForceOpen(false);
      setForcePhrase("");
      setForceReason("");
      emitLiveSync({ businessId, domains: ["logs", "admin"] });
      refreshAll();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [pq, setPq] = useState("");
  const [manualModel, setManualModel] = useState({ providerId: "", modelId: "" });
  const pname = (id: string) => info.data?.providers.find((p) => p.id === id)?.name ?? info.data?.gateways.find((p) => p.id === id)?.name ?? "Provider";
  const kname = (id: string) => (id === "built-in" ? "Built-in AI" : info.data?.keys.find((k) => k.id === id)?.label ?? "Platform key");
  const access = info.data?.access;
  const mode = access ? effectiveStoredMode(access) : "byok";
  const overviewDescription = access && modeBlockMessage(mode, access.modePolicy)
    ? modeBlockMessage(mode, access.modePolicy)!
    : !access?.ai_enabled
      ? "AI is switched off for this business."
      : mode === "platform"
        ? "Admin-Managed AI is selected for this business; its own keys are not used."
        : mode === "byok"
          ? "Only this business's tested keys are used; platform AI is not a fallback."
          : access.hybrid_order === "managed_first"
            ? "Hybrid mode tries administrator-managed AI first, with your tested keys as backup."
            : overview.data?.platformBackup
              ? "Your tested key is tried first. Platform AI is used only as a backup when administrator settings allow it."
              : "Your tested keys are tried first, but platform AI backup is off for this business.";
  const refreshAll = () => {
    for (const k of ["my-ai-models", "my-ai-overview", "my-ai", "my-ai-logs", "my-ai-speed", "ai-branches", "ai-model-run", "ai-batch-providers"]) {
      void qc.invalidateQueries({ queryKey: [k, businessId] });
    }
  };
  const changeFilters = (updates: Partial<AnalyticsFilters>) => { setFilters((current) => ({ ...current, ...updates })); setPage(0); };
  async function run(id: string, fn: () => Promise<string>) { setBusy(id); try { toast.success(await fn()); refreshAll(); emitLiveSync({ businessId, domains: ["ai"] }); } catch (e) { toast.error(errorMessage(e)); } setBusy(null); }

  const keys = info.data?.keys ?? [];
  const providers = (info.data?.providers ?? []).filter((p) => !pq.trim() || p.name.toLowerCase().includes(pq.trim().toLowerCase()));
  const firstKey = (pid: string) => keys.find((k) => k.provider_id === pid && k.active) ?? keys.find((k) => k.provider_id === pid);
  const tabs = [
    ...(can("usage") ? ["overview"] : []),
    "speed",
    "routing_rules",
    ...(can("providers") ? ["providers"] : []),
    ...(can("models") && can("keys") ? ["models", "playground"] : []),
    ...(can("keys") || can("tasks") || can("routes") || can("limits") ? ["keys"] : []),
    ...(can("logs") ? ["logs"] : []),
    "workspace", "permissions",
  ];
  const activeTab = tabs.includes(requestedTab) ? requestedTab : tabs[0] ?? "overview";
  const missingHubAccessError = !!info.error && /missing permission|hub capability|not allowed/i.test(errorMessage(info.error));
  if (missingHubAccessError && !isMaster) return <BlockedNotice businessId={businessId} permKey="ai.own_keys" title="Missing permission: AI hub access" message="The administrator hasn't granted any AI hub capabilities to this business yet. Request own AI keys and the administrator can approve it from the Permissions Center." canRequest fix={{ label: "See all permissions", href: `/manage/${businessId}?tab=access` }} />;
  if (info.error && !info.isLoading) return <div role="alert" className="space-y-2"><p className="text-sm text-destructive">{errorMessage(info.error)}</p><Button size="sm" variant="outline" onClick={() => void info.refetch()}>Retry</Button></div>;
  if (info.data && !isMaster && info.data.access.hub_permissions.length === 0) return <BlockedNotice businessId={businessId} permKey="ai.own_keys" title="Missing permission: AI hub access" message="The administrator hasn't granted any AI hub capabilities to this business yet. Request own AI keys and the administrator can approve it from the Permissions Center." canRequest fix={{ label: "See all permissions", href: `/manage/${businessId}?tab=access` }} />;
  return (
    <Tabs value={activeTab} onValueChange={setRequestedTab} className="grid min-w-0 gap-4">
      <div className="overflow-x-auto pb-1">
        <TabsList className="min-w-full sm:min-w-0">
          {can("usage") && (
            <TabsTrigger value="overview">
              <LayoutDashboard className="size-3.5" /> Overview
            </TabsTrigger>
          )}
          <TabsTrigger value="speed">
            <Zap className="size-3.5" /> Fastest model
          </TabsTrigger>
          <TabsTrigger value="routing_rules">
            <Workflow className="size-3.5" /> Routing rules
          </TabsTrigger>
          <TabsTrigger value="workspace">
            <Sparkles className="size-3.5" /> Workspace &amp; tools
          </TabsTrigger>
          {can("providers") && (
            <TabsTrigger value="providers">
              <Building2 className="size-3.5" /> Providers
            </TabsTrigger>
          )}
          {(can("keys") || can("tasks") || can("routes") || can("limits")) && (
            <TabsTrigger value="keys">
              <KeyRound className="size-3.5" /> Keys &amp; routing
            </TabsTrigger>
          )}
          {can("models") && can("keys") && (
            <TabsTrigger value="models">
              <Library className="size-3.5" /> Model library
            </TabsTrigger>
          )}
          {can("models") && can("keys") && (
            <TabsTrigger value="playground">
              <Terminal className="size-3.5" /> Playground
            </TabsTrigger>
          )}
          {can("logs") && (
            <TabsTrigger value="logs">
              <Activity className="size-3.5" /> Usage &amp; logs
            </TabsTrigger>
          )}
          <TabsTrigger value="permissions">
            <ShieldCheck className="size-3.5" /> Permissions
          </TabsTrigger>
        </TabsList>
      </div>

      <TabsContent value="speed">
        <BusinessModelSpeedTab businessId={businessId} view="speed" />
      </TabsContent>

      <TabsContent value="routing_rules">
        <BusinessModelSpeedTab businessId={businessId} view="routing_rules" />
      </TabsContent>

      <TabsContent value="workspace">
        <SectionCard title="AI workspace & business tools" description="Every AI tool uses this business's AI settings above. Pick where to go.">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{AI_TOOL_LINKS.map((t) => (
            <Link key={t.tab} to="/manage/$businessId" params={{ businessId }} search={{ tab: t.tab }} className="rounded-xl border border-border p-3 text-sm hover:border-primary"><p className="text-xs text-muted-foreground">{t.group}</p><p className="font-medium">{t.label}</p><p className="text-xs text-muted-foreground">{t.hint}</p></Link>
          ))}</div>
        </SectionCard>
      </TabsContent>

      <TabsContent value="playground">
        <AiPlayground
          scope="business"
          businessId={businessId}
          providers={[...(info.data?.providers ?? []), ...(info.data?.gateways ?? [])].map((p) => ({ id: p.id, name: p.name }))}
          keys={keys.map((k) => ({ id: k.id, provider_id: k.provider_id, label: k.label, active: k.active }))}
          models={(models.data?.models ?? []).map((m) => ({ provider_id: m.provider_id, model_id: m.model_id }))}
        />
      </TabsContent>

      <TabsContent value="permissions">
        <SectionCard title="AI permissions for this business" description="Set by the administrator. Your AI never silently switches to administrator keys.">
          {access ? <ul className="grid gap-1 text-sm">
            <li>AI: <strong>{access.ai_enabled ? "On" : "Off"}</strong></li>
            <li>Mode: <strong>{!access.ai_enabled ? "AI disabled" : mode === "byok" ? "Your own keys only" : mode === "platform" ? "Administrator (platform) AI" : access.hybrid_order === "managed_first" ? "Administrator (platform) AI first, your keys as backup" : "Your keys first, platform AI as backup when allowed"}</strong></li>
            <li>Own keys allowed: <strong>{access.allow_byok ? "Yes" : "No"}</strong> · Platform AI allowed: <strong>{access.allow_platform ? "Yes" : "No"}</strong></li>
            <li>Hub sections you can open: <span className="text-muted-foreground">{access.hub_permissions.join(", ") || "none"}</span></li>
          </ul> : <Loader2 className="animate-spin" />}
          <Link className="mt-3 inline-block text-sm text-primary underline" to="/manage/$businessId" params={{ businessId }} search={{ tab: "access" }}>See or request permissions</Link>
        </SectionCard>
      </TabsContent>

      <TabsContent value="overview">
        {can("usage") && <AnalyticsFilterBar filters={filters} onChange={changeFilters} />}
        <SectionCard title="AI overview" description={overview.data ? overviewDescription : undefined}>
          {overview.isLoading ? <Loader2 className="animate-spin" /> : overview.error || !overview.data ? <div role="alert" className="space-y-2"><p className="text-sm text-destructive">{errorMessage(overview.error)}</p><Button size="sm" variant="outline" onClick={() => void overview.refetch()}>Retry</Button></div>
            : <AiOverviewView summary={overview.data.summary} scope="business" keyLabel={kname} />}
        </SectionCard>
      </TabsContent>

      <TabsContent value="providers">
        <SectionCard title="AI providers" description="Providers you can connect with your own key. Add or replace keys under Keys & settings; Test checks the key with a real request.">
          <div className="relative mb-3 max-w-sm"><Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input aria-label="Search providers" className="h-9 w-full rounded-md border border-input bg-background pl-8 pr-2 text-sm" placeholder="Search providers" value={pq} onChange={(e) => setPq(e.target.value)} /></div>
          {info.isLoading ? <Loader2 className="animate-spin" /> : providers.length === 0 ? <p className="text-sm text-muted-foreground">No providers available yet.</p> : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{providers.map((p) => {
              const ks = keys.filter((k) => k.provider_id === p.id);
              const k = firstKey(p.id);
              const nModels = (models.data?.models ?? []).filter((m) => m.provider_id === p.id);
              const state = !ks.length ? "Not configured" : k?.last_test_ok ? "Connected" : k?.last_test_ok === false ? "Connection failed" : "Not tested";
              return (
                <div key={p.id} className="rounded-xl border border-border p-3 text-sm">
                  <div className="flex items-center justify-between gap-2"><p className="font-medium">{p.name}</p>
                    <StatusBadge value={state === "Connected" ? "active" : state === "Connection failed" ? "failed" : state === "Not tested" ? "pending" : "inactive"} label={state} /></div>
                  <p className="mt-1 text-xs text-muted-foreground">{ks.length} key{ks.length === 1 ? "" : "s"} · {nModels.filter((m) => m.test_status === "ok").length} verified / {nModels.length} models{k?.last_test_at ? ` · tested ${new Date(k.last_test_at).toLocaleString()}` : ""}</p>
                  {k?.last_error ? <p className="mt-1 break-words text-xs text-destructive">{k.last_error.slice(0, 140)}</p> : null}
                  {k && <div className="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" variant="glass" disabled={busy === `t${p.id}`} onClick={() => void run(`t${p.id}`, async () => { const r = await testKey({ data: { businessId, keyId: k.id } }) as { ok?: boolean; error?: string; unsupported?: boolean; transient?: boolean; verifiedModel?: string | null } | undefined; if (r?.unsupported) return `${p.name}: add a model ID in Model Library and test generation`; if (r?.transient) return `${p.name}: provider is temporarily unavailable; the saved key remains unchanged`; if (r && r.ok === false) throw new Error(r.error || "Key test failed"); return r?.verifiedModel ? `${p.name}: connected — ${r.verifiedModel} answered a live test` : `${p.name}: connected; test a model in Model Library before AI features can use it`; })}>
                      {busy === `t${p.id}` ? <Loader2 className="size-4 animate-spin" /> : k.last_test_ok ? <CheckCircle2 className="size-4" /> : <XCircle className="size-4" />} Test connection</Button>
                    <Button size="sm" variant="ghost" disabled={busy === `d${p.id}`} onClick={() => void run(`d${p.id}`, async () => { const r = await disc({ data: { businessId, keyId: k.id } }); if ("unsupported" in r && r.unsupported) return `${p.name}: add a model ID in Model Library and test generation`; return `${p.name}: ${r.found} models found, ${r.added} new${r.unavailable ? `, ${r.unavailable} no longer offered` : ""}`; })}>
                      {busy === `d${p.id}` ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} Find models</Button>
                  </div>}
                </div>);
            })}</div>
          )}
        </SectionCard>
      </TabsContent>

      <TabsContent value="models">
        <SectionCard title="Models" description="Each test sends one tiny real request with your key. Working models are sorted to the top and non-working models to the bottom."
          actions={can("routes") && can("keys") && can("models") ? <ModelRunControl businessId={businessId} /> : undefined}>
          {can("models") && can("keys") && <div className="mb-3 flex flex-wrap items-end gap-2 border-b border-border pb-3">
            <div className="grid min-w-0 gap-1"><Label htmlFor="business-ai-manual-provider">Provider</Label><select id="business-ai-manual-provider" className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-sm" value={manualModel.providerId} onChange={(e) => setManualModel({ ...manualModel, providerId: e.target.value })}>
              <option value="">Choose a provider</option>{[...new Set(keys.map((key) => key.provider_id))].map((providerId) => <option key={providerId} value={providerId}>{pname(providerId)}</option>)}
            </select></div>
            <div className="grid gap-1"><Label htmlFor="business-ai-manual-model">Model ID</Label><Input id="business-ai-manual-model" maxLength={160} value={manualModel.modelId} onChange={(e) => setManualModel({ ...manualModel, modelId: e.target.value })} placeholder="e.g. model-name" /></div>
            <Button variant="glass" disabled={!manualModel.providerId || !manualModel.modelId.trim() || busy === "manual-model"} onClick={() => void run("manual-model", async () => { await addModel({ data: { businessId, providerId: manualModel.providerId, modelId: manualModel.modelId.trim() } }); setManualModel({ providerId: "", modelId: "" }); refreshAll(); return "Model added; test it with a saved key. Administrator approval may be required before use."; })}>Add model ID</Button>
            <p className="w-full text-xs text-muted-foreground">Use this when the provider doesn't list models. New models remain unavailable until tested and approved.</p>
          </div>}
          {models.isLoading ? <Loader2 className="animate-spin" /> : models.error ? <div role="alert" className="space-y-2"><p className="text-sm text-destructive">{errorMessage(models.error)}</p><Button size="sm" variant="outline" onClick={() => void models.refetch()}>Retry</Button></div> : (
            <ModelTestTable models={(models.data?.models ?? []).filter(isTestableTextModel)} keys={models.data?.keys ?? []} providerName={pname}
              onTest={async (modelId, keyId) => { const r = await t({ data: { businessId, modelId, keyId } }); refreshAll(); return r; }} />
          )}
        </SectionCard>
      </TabsContent>

      <TabsContent value="keys"><BusinessAiKeysCard businessId={businessId} /></TabsContent>

      <TabsContent value="logs">
        <SectionCard title="Request history" description="Every AI request for your business (live updates every 10s): which provider and model ran, whether your key or the backup was used, tokens, estimated cost and errors."
          actions={
            <div className="flex flex-wrap items-center gap-1.5">
              <Button type="button" size="sm" variant={liveLogs ? "secondary" : "outline"} aria-pressed={liveLogs} onClick={() => setLiveLogs((v) => !v)}>
                <Radio className={`size-3.5 ${liveLogs ? "animate-pulse text-success" : "text-muted-foreground"}`} />
                {liveLogs ? "Live · 10s" : "Paused"}
              </Button>
              <Button type="button" size="sm" variant="outline" disabled={logs.isFetching} onClick={() => void logs.refetch()}>
                <RefreshCw className={`size-3.5 ${logs.isFetching ? "animate-spin" : ""}`} /> Refresh
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!(logs.data?.rows.length)}
                onClick={() =>
                  downloadCsvFile(
                    `business-ai-logs-${businessId}-${new Date().toISOString().slice(0, 10)}.csv`,
                    ["Time", "Feature", "Provider", "Model", "Source", "Status", "Input Tokens", "Output Tokens", "Est Cost USD"],
                    (logs.data?.rows ?? []).map((l) => [
                      l.created_at,
                      l.is_test ? "Model test" : featureLabel(l.feature ?? l.task),
                      l.provider ?? "",
                      l.model ?? "",
                      sourceLabel(l.source, l.fallback),
                      l.ok ? "OK" : l.error_kind ?? "Failed",
                      l.input_tokens ?? 0,
                      l.output_tokens ?? 0,
                      l.est_cost ?? "",
                    ]),
                  )
                }
              >
                <Download className="size-3.5" /> Export CSV
              </Button>
              {isMaster && (
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  onClick={() => {
                    setForcePhrase("");
                    setForceReason("");
                    setForceOpen(true);
                  }}
                >
                  <ShieldAlert className="size-3.5" /> Force delete logs
                </Button>
              )}
              <Button type="button" size="sm" variant="ghost" onClick={() => setHideLogs((v) => !v)}>{hideLogs ? "Show logs" : "Hide logs"}</Button>
            </div>
          }>
          {hideLogs ? <p className="text-sm text-muted-foreground">Request history hidden from view.</p> : <>
          <div className="mb-3"><AnalyticsFilterBar filters={filters} onChange={changeFilters} /></div>
          {logs.isLoading ? <Loader2 className="animate-spin" /> : logs.error ? <div role="alert" className="space-y-2"><p className="text-sm text-destructive">{errorMessage(logs.error)}</p><Button size="sm" variant="outline" onClick={() => void logs.refetch()}>Retry</Button></div> : !logs.data?.rows.length ? <p className="text-sm text-muted-foreground">No requests match these filters.</p> : (
            <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[820px] text-sm tabular-nums">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Time</th><th>Feature</th><th>Provider · model</th><th>Source</th><th>Status</th><th>Tokens</th><th>Est. cost</th></tr></thead>
              <tbody>{logs.data.rows.map((l) => (
                <tr key={l.id} className="border-t border-border align-top">
                  <td className="whitespace-nowrap py-1.5 text-xs">{new Date(l.created_at).toLocaleString()}</td>
                  <td>{l.is_test ? "Model test" : featureLabel(l.feature ?? l.task)}</td>
                  <td className="text-xs">{l.provider ?? "—"} · <span className="font-mono">{l.model ?? "—"}</span></td>
                  <td className="text-xs">{sourceLabel(l.source, l.fallback)}{l.fallback_reason ? <span className="block text-muted-foreground">{FALLBACK_REASON_LABELS[l.fallback_reason as FallbackReason] ?? l.fallback_reason}</span> : null}</td>
                  <td><StatusBadge value={l.ok ? "active" : "failed"} label={l.ok ? "OK" : l.error_kind ?? "Failed"} /></td>
                  <td className="text-xs">{l.input_tokens != null || l.output_tokens != null ? `${l.input_tokens ?? 0} / ${l.output_tokens ?? 0}` : "—"}</td>
                  <td className="text-xs">{l.est_cost ? `$${Number(l.est_cost).toFixed(4)}` : "—"}</td>
                </tr>))}</tbody>
            </table></div>
          )}
          <div className="mt-3 flex gap-2">
            <Button size="sm" variant="ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>Newer</Button>
            <span className="self-center text-xs text-muted-foreground">Page {page + 1} of {Math.max(1, Math.ceil((logs.data?.total ?? 0) / 50))}</span>
            <Button size="sm" variant="ghost" disabled={(page + 1) * 50 >= (logs.data?.total ?? 0)} onClick={() => setPage(page + 1)}>Older</Button>
          </div>
          </>}
        </SectionCard>
        <Dialog open={forceOpen} onOpenChange={(o) => !forceLogsMut.isPending && setForceOpen(o)}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-destructive">
                <AlertTriangle className="size-4 shrink-0" /> Force delete business AI logs
              </DialogTitle>
              <DialogDescription>
                Permanently deletes all <code>ai_call_logs</code> &amp; <code>ai_request_history</code> for this business. Usage totals are preserved in daily rollups.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-3 py-1">
              <div className="grid gap-1">
                <Label htmlFor="bai-force-phrase">Type FORCE DELETE to confirm</Label>
                <Input id="bai-force-phrase" value={forcePhrase} onChange={(e) => setForcePhrase(e.target.value)} placeholder="FORCE DELETE" autoComplete="off" />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="bai-force-reason">Reason (required, min 3 chars)</Label>
                <Input id="bai-force-reason" maxLength={300} value={forceReason} onChange={(e) => setForceReason(e.target.value)} placeholder="Short reason for force deletion" />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={forceLogsMut.isPending} onClick={() => setForceOpen(false)}>Cancel</Button>
              <Button
                type="button"
                variant="destructive"
                disabled={forcePhrase.trim().toUpperCase() !== "FORCE DELETE" || forceReason.trim().length < 3 || forceLogsMut.isPending}
                onClick={() => forceLogsMut.mutate()}
              >
                {forceLogsMut.isPending ? <Loader2 className="animate-spin" /> : <ShieldAlert className="size-4" />} Force delete permanently
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </TabsContent>
    </Tabs>
  );
}
