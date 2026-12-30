import { BusinessIdInput, BusinessIdLabel } from "@/components/ids/BusinessIdInput";
import { isBusinessId, normalizeBusinessIdInput } from "@/lib/business-id";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ExternalLink, Download, Loader2, Radio, RefreshCw, Search } from "lucide-react";
import { downloadCsvFile } from "@/lib/csv-tools";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { SectionCard, Stat } from "@/components/manage/shared";
import { StatusBadge } from "@/components/ops/common";
import { errorMessage } from "@/lib/db";
import { emitLiveSync } from "@/lib/live-sync";
import { AI_CATEGORY_LABELS } from "@/lib/ai-hub-rules";
import { AiOverviewView, ModelTestTable } from "@/components/ai/AiOverview";
import { ModelRunControl } from "@/components/ai/ModelRunControl";
import { isTestableTextModel } from "@/lib/ai-model-runs";
import { getAiOnboardingPolicy, saveAiOnboardingPolicy, aiAdminRequestLogs, aiFilteredUsageSummary, aiHubOverview, aiUsageSummary, getBusinessAiAccess, saveAiPlatformFallback, testAiModelNow, listAiCatalogue, listAiSetup, saveAiProvider, saveBusinessAiAccess, syncAiModelsNow } from "@/lib/ai-admin.functions";

import { AI_FEATURES as FEATURES } from "@/lib/ai-features";
import { effectiveStoredMode, normalizePreferredMode, type StoredMode } from "@/lib/ai-access-modes";
import { platformAiApproved } from "@/lib/ai-discovery-rules";
import { getLiveWriting, saveLiveWritingDefault } from "@/lib/live-writing.functions";
import { LIVE_STYLES, type LiveWritingPrefs } from "@/lib/live-writing";
import { AI_HUB_PERMISSION_DEFS, DEFAULT_AI_HUB_PERMISSIONS, isTextGenerationModelType, type AiHubPermission } from "@/lib/ai-hub-rules";

/** All registered providers. Catalogue entries carry no keys and stay off until the admin sets them up. */
export function AiCataloguePanel() {
  const qc = useQueryClient();
  const list = useServerFn(listAiCatalogue); const save = useServerFn(saveAiProvider);
  const [search, setSearch] = useState(""); const [category, setCategory] = useState(""); const [page, setPage] = useState(0);
  const [setup, setSetup] = useState<{ id: string; name: string; protocol: "openai" | "anthropic" | "gemini" | "custom"; base_url: string } | null>(null);
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["ai-catalogue", search, category, page], queryFn: () => list({ data: { search, category, page } }) });
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / 50));
  async function enable() {
    if (!setup) return;
    try {
      await save({ data: { id: setup.id, name: setup.name, protocol: setup.protocol, base_url: setup.base_url, active: false, notes: "" } });
      toast.success(`${setup.name} is saved. Add and test a key under AI providers to connect it.`); setSetup(null);
      emitLiveSync({ domains: ["ai"] });
      void qc.invalidateQueries({ queryKey: ["ai-catalogue"] }); void qc.invalidateQueries({ queryKey: ["ai-setup"] }); void qc.invalidateQueries({ queryKey: ["ai-diagnostics"] }); void qc.invalidateQueries({ queryKey: ["ai-playground-admin-setup"] }); void qc.invalidateQueries({ queryKey: ["ai-overview"] }); void qc.invalidateQueries({ queryKey: ["my-ai"] });
    } catch (e) { toast.error(errorMessage(e)); }
  }
  return (
    <SectionCard title={`Provider catalogue (${data?.total ?? "…"})`} description="A catalogue entry is not a connection. Check the provider's own documentation, then add and test a key; untested providers stay off.">
      <div className="mb-3 grid min-w-0 grid-cols-1 gap-2 sm:flex sm:flex-wrap">
        <div className="relative min-w-0 sm:min-w-52"><Search className="absolute left-2 top-2.5 size-4 text-muted-foreground" /><Input aria-label="Search providers" className="pl-8" placeholder="Search" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} /></div>
        <select aria-label="Category" className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-sm sm:w-auto" value={category} onChange={(e) => { setCategory(e.target.value); setPage(0); }}>
          <option value="">All categories</option>{Object.entries(AI_CATEGORY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      {setup && (
        <div className="mb-3 grid min-w-0 grid-cols-1 gap-2 rounded-xl border border-border p-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
          <div className="grid min-w-0 gap-1.5"><Label htmlFor="cat-u">{setup.name}: API address (https, from their docs)</Label><Input id="cat-u" value={setup.base_url} onChange={(e) => setSetup({ ...setup, base_url: e.target.value })} placeholder="https://api.example.com/v1" /></div>
          <select aria-label="Type" className="h-9 w-full min-w-0 max-w-full self-end rounded-md border border-input bg-card px-2 text-sm sm:w-auto" value={setup.protocol} onChange={(e) => setSetup({ ...setup, protocol: e.target.value as typeof setup.protocol })}><option value="openai">OpenAI-compatible</option><option value="anthropic">Anthropic</option><option value="gemini">Gemini</option><option value="custom">Custom (OpenAI format)</option></select>
          <div className="flex flex-wrap gap-2 self-end"><Button type="button" variant="hero" onClick={() => void enable()}>Save provider</Button><Button type="button" variant="ghost" onClick={() => setSetup(null)}>Cancel</Button></div>
        </div>
      )}
      {isLoading ? <Loader2 className="animate-spin" /> : error ? (
        <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
          <span>{errorMessage(error)}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
        </div>
      ) : (
        <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[560px] text-sm">
          <thead className="text-left text-muted-foreground"><tr><th className="py-2">Provider</th><th>Category</th><th>Connection</th><th>Status</th><th /></tr></thead>
          <tbody>{(data?.rows ?? []).map((p) => (
            <tr key={String(p["id"])} className="border-t border-border">
              <td className="py-2 font-medium">{String(p["name"])}</td>
              <td className="text-muted-foreground">{((p["categories"] as unknown as string[]) ?? []).map((c) => AI_CATEGORY_LABELS[c] ?? c).join(", ")}</td>
              <td className="text-xs text-muted-foreground">{p["catalogue_only"] ? "Address not set" : String(p["base_url"])}</td>
              <td><StatusBadge value={p["active"] ? "active" : "inactive"} label={p["catalogue_only"] ? "Catalogue only" : p["active"] && p["verification"] === "verified" ? "Connected" : p["active"] ? "Test required" : "Disabled"} />{p["verification"] === "failed" ? <StatusBadge value="failed" label="Test failed" /> : null}</td>
              <td className="text-right whitespace-nowrap">
                {p["docs_url"] ? <a className="mr-2 inline-flex items-center gap-1 text-xs underline" href={String(p["docs_url"])} target="_blank" rel="noreferrer">Docs <ExternalLink className="size-3" /></a> : null}
                {!p["active"] && <Button type="button" size="sm" variant="glass" onClick={() => setSetup({ id: String(p["id"]), name: String(p["name"]), protocol: (p["protocol"] as "openai") ?? "openai", base_url: p["catalogue_only"] ? "https://" : String(p["base_url"]) })}>Set up</Button>}
              </td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <div className="mt-3 flex items-center gap-2 text-sm"><Button type="button" size="sm" variant="ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button><span>Page {page + 1} of {pages}</span><Button type="button" size="sm" variant="ghost" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</Button></div>
    </SectionCard>
  );
}

export function AiUsagePanel() {
  type Filters = { from: string; to: string; provider: string; model: string; businessId: string; feature: string; status: "all" | "success" | "failed" };
  const summaryFn = useServerFn(aiFilteredUsageSummary); const logsFn = useServerFn(aiAdminRequestLogs); const metaFn = useServerFn(aiUsageSummary);
  const sync = useServerFn(syncAiModelsNow); const setupFn = useServerFn(listAiSetup); const qc = useQueryClient();
  const [busy, setBusy] = useState(false); const [page, setPage] = useState(0);
  const [live, setLive] = useState(true);
  const [filters, setFilters] = useState<Filters>({ from: "", to: "", provider: "", model: "", businessId: "", feature: "", status: "all" });
  const [hideRequests, setHideRequests] = useState(false);
  const validBusinessFilter = !filters.businessId || isBusinessId(filters.businessId);
  const queryEnabled = !!filters.from && !!filters.to && validBusinessFilter;
  useEffect(() => {
    if (filters.from || filters.to) return;
    const now = new Date(); const to = now.toISOString().slice(0, 10); const from = new Date(now.getTime() - 29 * 86_400_000).toISOString().slice(0, 10);
    setFilters((current) => ({ ...current, from, to }));
  }, [filters.from, filters.to]);
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ["ai-usage-summary", filters],
    queryFn: () => summaryFn({ data: filters }),
    enabled: queryEnabled,
    refetchInterval: live && queryEnabled ? 10_000 : false,
  });
  const logs = useQuery({
    queryKey: ["ai-request-logs", filters, page],
    queryFn: () => logsFn({ data: { ...filters, page } }),
    enabled: queryEnabled,
    refetchInterval: live && queryEnabled ? 10_000 : false,
  });
  const meta = useQuery({ queryKey: ["ai-usage-meta"], queryFn: () => metaFn() });
  const setup = useQuery({ queryKey: ["ai-setup"], queryFn: () => setupFn() });
  async function runSync() {
    setBusy(true);
    try {
      const r = await sync();
      toast.success(`Checked ${r.providers} providers, ${r.added} new models${r.errors.length ? `, ${r.errors.length} failed` : ""}`);
      emitLiveSync({ domains: ["ai"] });
      void qc.invalidateQueries({ queryKey: ["ai-usage-summary"] });
      void qc.invalidateQueries({ queryKey: ["ai-request-logs"] });
      void qc.invalidateQueries({ queryKey: ["ai-setup"] });
      void qc.invalidateQueries({ queryKey: ["ai-overview"] });
      void qc.invalidateQueries({ queryKey: ["ai-diagnostics"] });
      void qc.invalidateQueries({ queryKey: ["ai-usage-meta"] });
      void qc.invalidateQueries({ queryKey: ["ai-catalogue"] });
      void qc.invalidateQueries({ queryKey: ["ai-playground-admin-setup"] });
      void qc.invalidateQueries({ queryKey: ["ai-model-speed"] });
      void qc.invalidateQueries({ queryKey: ["my-ai-models"] });
      void qc.invalidateQueries({ queryKey: ["my-ai"] });
    } catch (e) { toast.error(errorMessage(e)); }
    setBusy(false);
  }
  const keyLabel = (id: string) => {
    if (id === "built-in") return "Built-in AI";
    const match = ((setup.data?.keys ?? []) as Record<string, unknown>[]).find((k) => k["id"] === id);
    return match?.["label"] ? String(match["label"]) : id;
  };
  const Table = ({ rows, label, formatKey }: { rows: { key: string; calls: number; failed: number; tokens: number; cost: number }[]; label: string; formatKey?: (k: string) => string }) => (
    <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[460px] text-sm tabular-nums"><thead className="text-left text-muted-foreground"><tr><th className="py-1">{label}</th><th>Calls</th><th>Failed</th><th>Tokens</th><th>Est. cost (USD)</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.key} className="border-t border-border"><td className="py-1">{label === "Business ID" && r.key !== "platform" ? <span className="font-mono"><BusinessIdLabel id={r.key} fallback={r.key} /></span> : formatKey ? formatKey(r.key) : r.key}</td><td>{r.calls}</td><td>{r.failed}</td><td>{r.tokens.toLocaleString()}</td><td>{r.cost ? r.cost.toFixed(4) : "—"}</td></tr>)}</tbody></table></div>
  );
  if (!validBusinessFilter) return <p className="text-sm text-muted-foreground">Enter a complete Business ID (BIZ-XXXXXXXX) or clear the field.</p>;
  if (!filters.from || !filters.to || isLoading) return <Loader2 className="animate-spin" />;
  if (error || !data) return (
    <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-4 text-sm">
      <span>{errorMessage(error)}</span>
      <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
    </div>
  );
  const providerRows = setup.data?.providers ?? [];
  const modelRows = setup.data?.models ?? [];
  return (
    <SectionCard title="AI usage and request history" description="Filter requests by date, provider, model, business, feature and outcome (live updates every 10s). Costs are estimates from saved model prices."
      actions={
        <div className="flex flex-wrap items-center gap-1.5">
          <Button type="button" size="sm" variant={live ? "secondary" : "outline"} aria-pressed={live} onClick={() => setLive((v) => !v)}>
            <Radio className={`size-3.5 ${live ? "animate-pulse text-success" : "text-muted-foreground"}`} />
            {live ? "Live · 10s" : "Paused"}
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={isFetching || logs.isFetching} onClick={() => { void refetch(); void logs.refetch(); }}>
            <RefreshCw className={isFetching || logs.isFetching ? "animate-spin" : undefined} /> Refresh
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={!logs.data?.rows.length} onClick={() => {
            const rows = logs.data?.rows ?? [];
            downloadCsvFile(
              `ai-usage-requests-${new Date().toISOString().slice(0, 10)}.csv`,
              ["When", "Business ID", "Feature", "Provider", "Model", "Outcome", "Tokens", "Est Cost USD"],
              rows.map((row) => [
                String(row["created_at"] ?? ""),
                String(row["business_id"] ?? "Platform"),
                String(row["feature"] ?? row["task"] ?? ""),
                String(row["provider"] ?? ""),
                String(row["model"] ?? ""),
                row["ok"] ? "OK" : String(row["error_kind"] ?? "Failed"),
                Number(row["input_tokens"] ?? 0) + Number(row["output_tokens"] ?? 0),
                String(row["est_cost"] ?? ""),
              ]),
            );
          }}>
            <Download className="size-3.5" /> Export CSV
          </Button>
          <Button type="button" size="sm" variant="glass" disabled={busy} onClick={() => void runSync()}>{busy ? <Loader2 className="animate-spin" /> : <RefreshCw />} Refresh models now</Button>
        </div>
      }>
      <div className="mb-4 grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <div className="grid min-w-0 gap-1"><Label htmlFor="ai-usage-from">From</Label><Input id="ai-usage-from" type="date" value={filters.from} onChange={(e) => { setFilters({ ...filters, from: e.target.value }); setPage(0); }} /></div>
        <div className="grid min-w-0 gap-1"><Label htmlFor="ai-usage-to">To</Label><Input id="ai-usage-to" type="date" value={filters.to} onChange={(e) => { setFilters({ ...filters, to: e.target.value }); setPage(0); }} /></div>
        <div className="grid min-w-0 gap-1"><Label htmlFor="ai-usage-provider">Provider</Label><select id="ai-usage-provider" className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-sm" value={filters.provider} onChange={(e) => { setFilters({ ...filters, provider: e.target.value }); setPage(0); }}><option value="">All providers</option>{providerRows.map((provider) => <option key={String(provider["id"])} value={String(provider["name"])}>{String(provider["name"])}</option>)}</select></div>
        <div className="grid min-w-0 gap-1"><Label htmlFor="ai-usage-model">Model</Label><select id="ai-usage-model" className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-sm" value={filters.model} onChange={(e) => { setFilters({ ...filters, model: e.target.value }); setPage(0); }}><option value="">All models</option>{modelRows.map((model) => <option key={String(model["id"])} value={String(model["model_id"])}>{String(model["model_id"])}</option>)}</select></div>
        <div className="grid min-w-0 gap-1"><Label htmlFor="ai-usage-business">Business ID</Label><BusinessIdInput id="ai-usage-business" value={filters.businessId} onResolve={(id) => { if (id !== filters.businessId) { setFilters({ ...filters, businessId: id }); setPage(0); } }} /></div>
        <div className="grid min-w-0 gap-1"><Label htmlFor="ai-usage-feature">Feature</Label><select id="ai-usage-feature" className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-sm" value={filters.feature} onChange={(e) => { setFilters({ ...filters, feature: e.target.value }); setPage(0); }}><option value="">All features</option>{FEATURES.map((feature) => <option key={feature.id} value={feature.id}>{feature.label}</option>)}</select></div>
        <div className="grid min-w-0 gap-1"><Label htmlFor="ai-usage-status">Outcome</Label><select id="ai-usage-status" className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-sm" value={filters.status} onChange={(e) => { setFilters({ ...filters, status: e.target.value as Filters["status"] }); setPage(0); }}><option value="all">All outcomes</option><option value="success">Successful</option><option value="failed">Failed</option></select></div>
      </div>
      <div className="mb-4 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3"><Stat label="Calls" value={data.total} /><Stat label="Failed" value={data.failed} /><Stat label="Est. cost" value={`$${data.cost.toFixed(2)}`} /></div>
      <p className="mb-3 text-xs text-muted-foreground">Model lists refresh automatically. Last refresh: {meta.data?.settings?.["last_sync_at"] ? new Date(String(meta.data.settings["last_sync_at"])).toLocaleString() : "never"}</p>
      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2"><Table rows={data.byProvider} label="Provider" /><Table rows={data.byBusiness} label="Business ID" />
        <Table rows={data.byModel} label="Model" /><Table rows={data.byFeature} label="Feature" /><Table rows={data.byKey} label="Key" formatKey={keyLabel} /></div>
      <div className="mt-6">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Matching requests · {logs.data?.total ?? "…"}</h3>
          <Button type="button" size="sm" variant="ghost" onClick={() => setHideRequests((v) => !v)}>{hideRequests ? "Show requests" : "Hide requests"}</Button>
        </div>
        {hideRequests ? <p className="text-sm text-muted-foreground">Matching requests hidden from view. Use AI log management to clear eligible logs.</p> : logs.isLoading ? <Loader2 className="animate-spin" /> : logs.error ? <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm"><span>{errorMessage(logs.error)}</span><Button type="button" size="sm" variant="outline" onClick={() => void logs.refetch()}>Retry</Button></div> : !logs.data?.rows.length ? <p className="text-sm text-muted-foreground">No requests match these filters.</p> : (
          <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[760px] text-sm tabular-nums"><thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">When</th><th>Business</th><th>Feature</th><th>Provider / model</th><th>Outcome</th><th>Tokens</th><th>Cost</th></tr></thead>
            <tbody>{logs.data.rows.map((row) => <tr key={String(row["id"])} className="border-t border-border"><td className="whitespace-nowrap py-1 text-xs">{new Date(String(row["created_at"])).toLocaleString()}</td><td className="font-mono text-xs">{row["business_id"] ? <BusinessIdLabel id={String(row["business_id"])} /> : "Platform"}</td><td>{String(row["feature"] ?? row["task"] ?? "—")}</td><td className="text-xs">{String(row["provider"] ?? "—")} / {String(row["model"] ?? "—")}</td><td><StatusBadge value={row["ok"] ? "active" : "failed"} label={row["ok"] ? "OK" : String(row["error_kind"] ?? "Failed")} />{row["is_test"] ? <span className="ml-1 text-xs text-muted-foreground">test</span> : null}</td><td>{(Number(row["input_tokens"] ?? 0) + Number(row["output_tokens"] ?? 0)).toLocaleString()}</td><td>{row["est_cost"] ? `$${Number(row["est_cost"]).toFixed(4)}` : "—"}</td></tr>)}</tbody>
          </table></div>
        )}
        <div className="mt-3 flex items-center gap-2"><Button type="button" size="sm" variant="ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>Newer</Button><span className="text-xs text-muted-foreground">Page {page + 1} of {Math.max(1, Math.ceil((logs.data?.total ?? 0) / 50))}</span><Button type="button" size="sm" variant="ghost" disabled={(page + 1) * 50 >= (logs.data?.total ?? 0)} onClick={() => setPage(page + 1)}>Older</Button></div>
      </div>
    </SectionCard>
  );
}

type Access = { ai_enabled: boolean; allow_platform: boolean; allow_byok: boolean; allow_custom_gateway: boolean; preferred_mode: StoredMode | null; hybrid_order: "own_first" | "managed_first" | null; hub_permissions: AiHubPermission[]; allowed_features: string[]; default_provider: string | null; default_model: string; fallback_provider: string | null; fallback_model: string; monthly_request_quota: number | null; daily_request_quota: number | null; monthly_budget_usd: number | null; rate_per_minute: number };
const BLANK: Access = { daily_request_quota: null, monthly_budget_usd: null, ai_enabled: true, allow_platform: false, allow_byok: true, allow_custom_gateway: false, preferred_mode: "byok", hybrid_order: null, hub_permissions: DEFAULT_AI_HUB_PERMISSIONS, allowed_features: [], default_provider: null, default_model: "", fallback_provider: null, fallback_model: "", monthly_request_quota: null, rate_per_minute: 30 };

function nextModeForFlags(prev: Access, allowByok: boolean, allowPlatform: boolean): StoredMode | null {
  if (!allowByok && !allowPlatform) return null;
  if (allowByok && !allowPlatform) return "byok";
  if (!allowByok && allowPlatform) return "platform";
  if (!(prev.allow_byok && prev.allow_platform)) return "hybrid";
  return prev.preferred_mode ?? "hybrid";
}

/** Per-business AI switch, features, monthly quota, rate and own-key permission. */
export function BusinessAiAccessPanel({ businessId }: { businessId?: string } = {}) {
  const qc = useQueryClient();
  const get = useServerFn(getBusinessAiAccess); const save = useServerFn(saveBusinessAiAccess); const setupFn = useServerFn(listAiSetup);
  const [bid, setBid] = useState(businessId ?? ""); const [form, setForm] = useState<Access | null>(null); const [info, setInfo] = useState<{ used: number; keys: number } | null>(null);
  const { data: setup } = useQuery({ queryKey: ["ai-setup"], queryFn: () => setupFn() });
  useEffect(() => { if (businessId) { setBid(businessId); void load(businessId); } }, [businessId]); // eslint-disable-line react-hooks/exhaustive-deps
  async function load(id = bid) {
    try {
      const r = await get({ data: { businessId: id } });
      const raw = { ...BLANK, ...(r.access as unknown as Partial<Access> ?? {}) };
      const allowPlatform = r.access
        ? platformAiApproved(r.access as unknown as { allow_platform: boolean; platform_approved_by?: string | null; platform_approved_at?: string | null; platform_approval_expires_at?: string | null })
        : false;
      const normalized = normalizePreferredMode({ allow_byok: raw.allow_byok, allow_platform: allowPlatform, preferred_mode: raw.preferred_mode ?? null });
      const preferredMode = raw.allow_byok || allowPlatform
        ? effectiveStoredMode({ allow_byok: raw.allow_byok, allow_platform: allowPlatform, preferred_mode: normalized })
        : null;
      const hybridOrder = raw.hybrid_order === "own_first" || raw.hybrid_order === "managed_first" ? raw.hybrid_order : null;
      setForm({ ...raw, allow_platform: allowPlatform, preferred_mode: preferredMode, hybrid_order: hybridOrder });
      const month = new Date().toISOString().slice(0, 7);
      setInfo({ used: r.counter?.["month"] === month ? Number(r.counter["month_requests"]) : 0, keys: r.keys.length });
    } catch (e) { toast.error(errorMessage(e)); }
  }
  async function submit() {
    if (!form) return;
    try {
      await save({ data: { businessId: bid, ...form } });
      toast.success("Saved");
      await load(bid);
      emitLiveSync({ domains: ["ai"], businessId: bid });
      void qc.invalidateQueries({ queryKey: ["ai-access-mgmt"] });
      void qc.invalidateQueries({ queryKey: ["ai-model-speed"] });
      void qc.invalidateQueries({ queryKey: ["my-ai", bid] });
      void qc.invalidateQueries({ queryKey: ["my-ai-overview", bid] });
      void qc.invalidateQueries({ queryKey: ["my-ai-speed", bid] });
      void qc.invalidateQueries({ queryKey: ["my-ai-models", bid] });
      void qc.invalidateQueries({ queryKey: ["my-ai-custom-policy", bid] });
      void qc.invalidateQueries({ queryKey: ["my-access", bid] });
      void qc.invalidateQueries({ queryKey: ["business-ai", bid] });
      void qc.invalidateQueries({ queryKey: ["ai-branches", bid] });
      void qc.invalidateQueries({ queryKey: ["ai-batch-providers", bid] });
    } catch (e) { toast.error(errorMessage(e)); }
  }
  const providers = (setup?.providers ?? []).filter((p) => p["active"]);
  const models = (pid: string | null) => (setup?.models ?? []).filter((m) => m["provider_id"] === pid && m["status"] === "enabled" && m["test_status"] === "ok" && isTextGenerationModelType(String(m["model_type"])));
  const effectiveMode = form && (form.allow_byok || form.allow_platform)
    ? effectiveStoredMode({ allow_byok: form.allow_byok, allow_platform: form.allow_platform, preferred_mode: normalizePreferredMode({ allow_byok: form.allow_byok, allow_platform: form.allow_platform, preferred_mode: form.preferred_mode }) })
    : null;
  return (
    <SectionCard title="AI per business" description="Switch AI on or off, grant specific AI hub actions, and set request limits. API key quantity is not capped.">
      {!businessId && <div className="mb-3 flex gap-2"><BusinessIdInput aria-label="Business ID" value={bid} onResolve={setBid} className="max-w-48" /><Button type="button" variant="glass" disabled={!isBusinessId(bid)} onClick={() => void load()}>Open</Button></div>}
      {form && (
        <div className="grid gap-3 text-sm">
          {info && <p className="text-muted-foreground">Used this month: {info.used}{form.monthly_request_quota != null ? ` of ${form.monthly_request_quota}` : ""} · own keys: {info.keys}</p>}
          <div className="flex flex-wrap gap-4">
            <label className="flex items-center gap-2"><Switch checked={form.ai_enabled} onCheckedChange={(c) => setForm({ ...form, ai_enabled: c })} /> AI on</label>
            <label className="flex items-center gap-2"><Switch checked={form.allow_platform} onCheckedChange={(c) => setForm({ ...form, allow_platform: c, preferred_mode: nextModeForFlags(form, form.allow_byok, c) })} /> May use platform AI</label>
            <label className="flex items-center gap-2"><Switch checked={form.allow_byok} onCheckedChange={(c) => setForm({ ...form, allow_byok: c, preferred_mode: nextModeForFlags(form, c, form.allow_platform) })} /> May add own keys</label>
            <label className="flex items-center gap-2"><Switch checked={form.allow_custom_gateway} onCheckedChange={(c) => setForm({ ...form, allow_custom_gateway: c })} /> May add own gateways</label>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="grid min-w-0 gap-1.5">
              <Label htmlFor="ba-mode">AI mode</Label>
              <select
                id="ba-mode"
                aria-label="Business AI mode"
                className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-sm"
                disabled={!form.allow_byok && !form.allow_platform}
                value={effectiveMode ?? ""}
                onChange={(e) => setForm({ ...form, preferred_mode: (e.target.value || null) as StoredMode | null })}
              >
                {!form.allow_byok && !form.allow_platform && <option value="">No AI mode enabled</option>}
                <option value="hybrid" disabled={!form.allow_byok || !form.allow_platform}>Hybrid (own keys + admin-managed)</option>
                <option value="byok" disabled={!form.allow_byok}>BYOK (own keys only)</option>
                <option value="platform" disabled={!form.allow_platform}>Admin-Managed AI only</option>
              </select>
            </div>
            <div className="grid min-w-0 gap-1.5">
              <Label htmlFor="ba-hybrid-order">Hybrid order</Label>
              <select
                id="ba-hybrid-order"
                aria-label="Business hybrid order"
                className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-sm"
                disabled={effectiveMode !== "hybrid"}
                value={form.hybrid_order ?? ""}
                onChange={(e) => setForm({ ...form, hybrid_order: (e.target.value || null) as Access["hybrid_order"] })}
              >
                <option value="">Platform default</option>
                <option value="own_first">Own key first, then admin-managed</option>
                <option value="managed_first">Admin-managed first, then own key</option>
              </select>
            </div>
          </div>
          <div><p className="mb-1 font-medium">Features (none ticked = all)</p><div className="flex flex-wrap gap-3">{FEATURES.map((f) => (
            <label key={f.id} className="flex cursor-pointer items-center gap-1.5"><Checkbox checked={form.allowed_features.includes(f.id)} onCheckedChange={(c) => setForm({ ...form, allowed_features: c === true ? [...form.allowed_features, f.id] : form.allowed_features.filter((x) => x !== f.id) })} />{f.label}</label>
          ))}</div></div>
          <div><p className="mb-1 font-medium">Business AI hub permissions</p><p className="mb-2 text-xs text-muted-foreground">These grants control actions, not the number of API keys.</p><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{AI_HUB_PERMISSION_DEFS.map((permission) => (
            <label key={permission.id} className="flex cursor-pointer items-center gap-2"><Checkbox checked={form.hub_permissions.includes(permission.id)} onCheckedChange={(c) => setForm({ ...form, hub_permissions: c === true ? [...new Set([...form.hub_permissions, permission.id])] : form.hub_permissions.filter((item) => item !== permission.id) })} />{permission.label}</label>
          ))}</div></div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="grid gap-1.5"><Label htmlFor="ba-q">Monthly requests (empty = no limit)</Label><Input id="ba-q" inputMode="numeric" value={form.monthly_request_quota ?? ""} onChange={(e) => setForm({ ...form, monthly_request_quota: e.target.value === "" ? null : Number(e.target.value.replace(/\D/g, "")) })} /></div>
            <div className="grid gap-1.5"><Label htmlFor="ba-dq">Daily requests (empty = no limit)</Label><Input id="ba-dq" inputMode="numeric" value={form.daily_request_quota ?? ""} onChange={(e) => setForm({ ...form, daily_request_quota: e.target.value === "" ? null : Number(e.target.value.replace(/\D/g, "")) })} /></div>
            <div className="grid gap-1.5"><Label htmlFor="ba-bu">Monthly budget USD (empty = none)</Label><Input id="ba-bu" inputMode="decimal" value={form.monthly_budget_usd ?? ""} onChange={(e) => setForm({ ...form, monthly_budget_usd: e.target.value === "" ? null : Number(e.target.value.replace(/[^\d.]/g, "")) || 0 })} /></div>
            <div className="grid gap-1.5"><Label htmlFor="ba-r">Requests per minute</Label><Input id="ba-r" inputMode="numeric" value={form.rate_per_minute} onChange={(e) => setForm({ ...form, rate_per_minute: Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1) })} /></div>
            {(["default", "fallback"] as const).map((w) => (
              <div key={w} className="grid min-w-0 gap-1.5"><Label>{w === "default" ? "Preferred provider & model" : "Backup provider & model"}</Label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <select aria-label={`${w} provider`} className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 sm:flex-1" value={form[`${w}_provider`] ?? ""} onChange={(e) => setForm({ ...form, [`${w}_provider`]: e.target.value || null, [`${w}_model`]: "" })}><option value="">Platform default</option>{providers.map((p) => <option key={String(p["id"])} value={String(p["id"])}>{String(p["name"])}</option>)}</select>
                  {form[`${w}_provider`] && <select aria-label={`${w} model`} className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 sm:flex-1" value={form[`${w}_model`]} onChange={(e) => setForm({ ...form, [`${w}_model`]: e.target.value })}><option value="">Pick model</option>{models(form[`${w}_provider`]).map((m) => <option key={String(m["id"])} value={String(m["model_id"])}>{String(m["model_id"])}</option>)}</select>}
                </div></div>
            ))}
          </div>
          <div><Button type="button" variant="hero" onClick={() => void submit()}>Save</Button></div>
        </div>
      )}
    </SectionCard>
  );
}

/** Admin AI overview with the platform backup switch and real model tests. */
export function AiPlatformOverviewPanel() {
  const qc = useQueryClient();
  const overview = useServerFn(aiHubOverview); const saveFb = useServerFn(saveAiPlatformFallback);
  const setup = useServerFn(listAiSetup); const testModel = useServerFn(testAiModelNow);
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["ai-overview"], queryFn: () => overview() });
  const { data: s, error: setupError, refetch: refetchSetup } = useQuery({ queryKey: ["ai-setup"], queryFn: () => setup() });
  const [fb, setFb] = useState<{ enabled: boolean; providerId: string | null; model: string } | null>(null);
  const cur = fb ?? data?.fallback ?? { enabled: true, providerId: null, model: "" };
  const models = ((s?.models ?? []) as Record<string, unknown>[]).filter((m) => m["status"] === "enabled" && m["test_status"] === "ok" && isTextGenerationModelType(String(m["model_type"])));
  const testable = ((s?.models ?? []) as Record<string, unknown>[]).filter((m) => isTestableTextModel({ model_id: String(m["model_id"]), status: String(m["status"]), model_type: String(m["model_type"]) }));
  const providerName = (id: string) => String(((s?.providers ?? []) as Record<string, unknown>[]).find((p) => p["id"] === id)?.["name"] ?? "Provider");
  const keyName = (id: string) => String(((s?.keys ?? []) as Record<string, unknown>[]).find((k) => k["id"] === id)?.["label"] ?? id);
  async function save() {
    try {
      await saveFb({ data: cur });
      toast.success("Platform backup saved");
      setFb(null);
      emitLiveSync({ domains: ["ai"] });
      void qc.invalidateQueries({ queryKey: ["ai-overview"] });
      void qc.invalidateQueries({ queryKey: ["ai-setup"] });
      void qc.invalidateQueries({ queryKey: ["ai-model-speed"] });
      void qc.invalidateQueries({ queryKey: ["ai-custom-policy-platform"] });
      void qc.invalidateQueries({ queryKey: ["my-ai-overview"] });
      void qc.invalidateQueries({ queryKey: ["my-ai-speed"] });
    }
    catch (e) { toast.error(errorMessage(e)); }
  }
  return (
    <>
      <SectionCard title="AI overview" description="Last 30 days, all businesses. Costs are estimates.">
        {error ? (
          <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
            <span>{errorMessage(error)}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
          </div>
        ) : isLoading || !data ? <Loader2 className="animate-spin" /> : <AiOverviewView summary={data.summary} scope="platform" keyLabel={(k) => (k === "built-in" ? "Built-in AI" : keyName(k))} />}
      </SectionCard>
      <SectionCard title="Platform backup" description="Used for Admin-Managed businesses, Hybrid businesses set to admin-managed first, and as a backup when own-key-first Hybrid businesses cannot use their own keys (only while Backup on is enabled).">
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
          <div className="flex items-center gap-2"><Switch id="fb-on" checked={cur.enabled} onCheckedChange={(v) => setFb({ ...cur, enabled: v })} /><Label htmlFor="fb-on">Backup on</Label></div>
          <div className="grid min-w-0 gap-1.5"><Label htmlFor="fb-p">Backup provider (optional)</Label>
            <select id="fb-p" className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-sm" value={cur.providerId ?? ""} onChange={(e) => setFb({ ...cur, providerId: e.target.value || null, model: "" })}>
              <option value="">Use each feature's platform model</option>{(data?.providers ?? []).filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
          <div className="grid min-w-0 gap-1.5"><Label htmlFor="fb-m">Backup model</Label>
            <select id="fb-m" className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-sm" disabled={!cur.providerId} value={cur.model} onChange={(e) => setFb({ ...cur, model: e.target.value })}>
              <option value="">Choose…</option>{models.filter((m) => m["provider_id"] === cur.providerId).map((m) => <option key={String(m["id"])} value={String(m["model_id"])}>{String(m["model_id"])}</option>)}</select></div>
          <Button type="button" variant="hero" onClick={() => void save()}>Save</Button>
        </div>
        {!cur.enabled && <p className="mt-2 text-xs text-muted-foreground">Businesses without a working own key will see a clear message instead of using your key.</p>}
      </SectionCard>
      <LiveWritingDefaultCard />
      <SectionCard title="Model verification" description="Each test sends one tiny real request. Only a real answer marks a model Verified (and switches it on); failures show the provider's reason. Listing a model never verifies it."
        actions={<ModelRunControl />}>
        {setupError ? (
          <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
            <span>{errorMessage(setupError)}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void refetchSetup()}>Retry</Button>
          </div>
        ) : (
        <ModelTestTable
          models={testable.map((m) => ({ status: String(m["status"]), id: String(m["id"]), provider_id: String(m["provider_id"]), model_id: String(m["model_id"]), test_status: String(m["test_status"] ?? "untested"), test_error: (m["test_error"] as string | null) ?? null, last_tested_at: (m["last_tested_at"] as string | null) ?? null, model_type: String(m["model_type"] ?? "text"), capabilities: Array.isArray(m["capabilities"]) ? m["capabilities"] as string[] : [], context_window: m["context_window"] == null ? null : Number(m["context_window"]), max_output: m["max_output"] == null ? null : Number(m["max_output"]), price_in_per_m: m["price_in_per_m"] == null ? null : Number(m["price_in_per_m"]), price_out_per_m: m["price_out_per_m"] == null ? null : Number(m["price_out_per_m"]) }))}
          keys={((s?.keys ?? []) as Record<string, unknown>[]).filter((k) => k["active"]).map((k) => ({ id: String(k["id"]), provider_id: String(k["provider_id"]), label: String(k["label"]) }))}
          providerName={providerName}
          onTest={async (modelId, keyId) => { const r = await testModel({ data: { modelId, keyId } }); emitLiveSync({ domains: ["ai"] }); void qc.invalidateQueries({ queryKey: ["ai-setup"] }); void qc.invalidateQueries({ queryKey: ["ai-overview"] }); void qc.invalidateQueries({ queryKey: ["ai-diagnostics"] }); void qc.invalidateQueries({ queryKey: ["ai-model-speed"] }); void qc.invalidateQueries({ queryKey: ["ai-playground-admin-setup"] }); void qc.invalidateQueries({ queryKey: ["ai-model-run", "platform"] }); void qc.invalidateQueries({ queryKey: ["my-ai-speed"] }); void qc.invalidateQueries({ queryKey: ["my-ai-models"] }); return r; }}
        />
        )}
      </SectionCard>
    </>
  );
}

/** Platform default for how live AI writing looks; each person can still pick their own style. */
function LiveWritingDefaultCard() {
  const load = useServerFn(getLiveWriting); const save = useServerFn(saveLiveWritingDefault);
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["live-writing-prefs"], queryFn: () => load() });
  const [draft, setDraft] = useState<LiveWritingPrefs | null>(null);
  const cur = draft ?? data?.platformDefault ?? null;
  if (!cur) return null;
  return (
    <SectionCard title="Live writing default" description="How AI text appears while it is being written, for everyone who hasn't chosen their own style. Animations only reveal text the AI has really sent.">
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1.5"><Label htmlFor="lw-style">Style</Label>
          <select id="lw-style" className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={cur.style} onChange={(e) => setDraft({ ...cur, style: e.target.value as LiveWritingPrefs["style"] })}>
            {LIVE_STYLES.map((st) => <option key={st.id} value={st.id}>{st.label}</option>)}</select></div>
        <div className="flex items-center gap-2"><Switch id="lw-cursor" checked={cur.cursor} onCheckedChange={(v) => setDraft({ ...cur, cursor: v })} /><Label htmlFor="lw-cursor">Cursor</Label></div>
        <div className="flex items-center gap-2"><Switch id="lw-hl" checked={cur.highlight} onCheckedChange={(v) => setDraft({ ...cur, highlight: v })} /><Label htmlFor="lw-hl">Highlight new text</Label></div>
        <div className="flex items-center gap-2"><Switch id="lw-scroll" checked={cur.autoScroll} onCheckedChange={(v) => setDraft({ ...cur, autoScroll: v })} /><Label htmlFor="lw-scroll">Follow text</Label></div>
        <Button type="button" variant="hero" onClick={async () => { try { await save({ data: { prefs: cur } }); toast.success("Default saved"); setDraft(null); emitLiveSync({ domains: ["ai"] }); void qc.invalidateQueries({ queryKey: ["live-writing-prefs"] }); } catch (e) { toast.error(errorMessage(e)); } }}>Save</Button>
      </div>
    </SectionCard>
  );
}

/** New-business AI setup step: required / optional / off, and whether new businesses may add their own keys. */
export function AiOnboardingPolicyPanel() {
  const qc = useQueryClient();
  const get = useServerFn(getAiOnboardingPolicy); const save = useServerFn(saveAiOnboardingPolicy);
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["ai-onboarding-policy"], queryFn: () => get() });
  const [busy, setBusy] = useState(false);
  async function update(patch: Partial<{ step: "required" | "optional" | "off"; newBusinessByok: boolean }>) {
    if (!data) return;
    setBusy(true);
    try { await save({ data: { step: data.step, newBusinessByok: data.newBusinessByok, ...patch } }); toast.success("Saved"); emitLiveSync({ domains: ["ai"] }); void qc.invalidateQueries({ queryKey: ["ai-onboarding-policy"] }); void qc.invalidateQueries({ queryKey: ["ai-setup"] }); void qc.invalidateQueries({ queryKey: ["ai-onboarding"] }); }
    catch (e) { toast.error(errorMessage(e)); }
    setBusy(false);
  }
  return <SectionCard title="New business AI setup" description="New businesses see an AI-key step before business setup. Skipping marks AI as not set up; it never switches on platform AI by itself.">
    {isLoading ? <Loader2 className="animate-spin" /> : error || !data ? <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm"><span>{errorMessage(error)}</span><Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button></div> : <div className="grid min-w-0 grid-cols-1 gap-3">
      <div className="grid min-w-0 gap-1.5 sm:max-w-md"><Label htmlFor="ai-onb-step">AI key step</Label>
        <select id="ai-onb-step" className="min-h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2.5 py-1.5 text-sm" disabled={busy} value={data.step} onChange={(e) => void update({ step: e.target.value as "required" | "optional" | "off" })}>
          <option value="required">Required — tested key needed</option>
          <option value="optional">Optional — owners may skip</option>
          <option value="off">Off — go straight to setup</option>
        </select></div>
      <label className="flex min-w-0 items-start gap-2.5 text-sm leading-snug"><Switch className="mt-0.5 shrink-0" checked={data.newBusinessByok} disabled={busy} onCheckedChange={(v) => void update({ newBusinessByok: v })} /><span className="min-w-0 flex-1 break-words">New businesses may add their own AI keys from the start</span></label>
      <p className="min-w-0 break-words text-xs leading-relaxed text-muted-foreground">Existing businesses keep their current AI access. Change a single business in Access Control.</p>
    </div>}
  </SectionCard>;
}
