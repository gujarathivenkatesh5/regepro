import { effectiveStoredMode, modeBlockMessage } from "@/lib/ai-access-modes";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CheckCircle2, KeyRound, Loader2, RefreshCw, Save, Trash2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { SectionCard, Stat } from "@/components/manage/shared";
import { ConfirmActionDialog } from "@/components/ui/confirm-dialog";
import { StatusBadge } from "@/components/ops/common";
import { errorMessage } from "@/lib/db";
import { AI_FEATURES, KEY_STRATEGIES, budgetLevel, maskKey } from "@/lib/ai-features";
import { DEFAULT_ACCESS, featureAllowed, isTextGenerationModelType } from "@/lib/ai-hub-rules";
import { AiBulkImport } from "./AiBulkImport";
import { BlockedNotice } from "@/components/access/RequestAccessDialog";
import { explainAiKeys } from "@/lib/permission-requests";
import { BranchAiSettings } from "./BranchAiSettings";
import { useSavedDraft } from "@/hooks/use-saved-draft";
import { ProviderCatalog } from "@/components/ai/ProviderCatalog";
import { SmartConfigHelper } from "@/components/shared/SmartConfigHelper";
import { STATUS_LABEL, authLabel, integrationStatus, keyHint, keyLooksWrong } from "@/lib/ai-catalog";
import { useIsAdmin, useSession } from "@/hooks/use-auth";
import { emitLiveSync } from "@/lib/live-sync";
import { addMyAiKey, deleteMyGateway, myBusinessAi, removeMyAiKey, rotateMyAiKey, saveMyAiLimits, saveMyAiMode, saveMyAiStrategy, saveMyFeatureRoute, saveMyGateway, saveMyGatewayActive, testMyAiKey, updateMyAiKey } from "@/lib/ai-owner.functions";
import {
  CRM_CONTEXT_MAX_LEN,
  CRM_LEGACY_CONTEXT_MAX_LEN,
  CRM_LEGACY_PROMPT_MAX_LEN,
  CRM_PROMPT_MAX_LEN,
  packCrmPromptColumns,
  unpackCrmPromptColumns,
} from "@/lib/crm-prompts";

const sel = "h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-sm";
const blankGateway = { id: "", name: "", protocol: "openai" as "openai" | "anthropic" | "gemini" | "custom", base_url: "https://", auth_header: "bearer" as "bearer" | "x-api-key" | "api-key" | "none", timeout_ms: 45000, max_retries: 1, default_model: "" };
const blankKey = { label: "", key: "", role: "primary" as "primary" | "backup", priority: 0, weight: 1, keyGroup: "", branchIds: [] as string[] };
const when = (s: string | null) => (s ? new Date(s).toLocaleString() : "never");

/** Owner/manager "AI & API configuration": allowance, own keys, own gateways, model per feature, limits, history. */
export function BusinessAiKeysCard({ businessId }: { businessId: string }) {
  const { user } = useSession();
  const isMaster = useIsAdmin(user?.id).data === true;
  const qc = useQueryClient();
  const get = useServerFn(myBusinessAi); const add = useServerFn(addMyAiKey); const del = useServerFn(removeMyAiKey);
  const test = useServerFn(testMyAiKey); const upd = useServerFn(updateMyAiKey); const rot = useServerFn(rotateMyAiKey);
  const saveGw = useServerFn(saveMyGateway); const toggleGw = useServerFn(saveMyGatewayActive); const delGw = useServerFn(deleteMyGateway); const saveRoute = useServerFn(saveMyFeatureRoute); const saveLimits = useServerFn(saveMyAiLimits);
  const saveStrategy = useServerFn(saveMyAiStrategy); const saveMode = useServerFn(saveMyAiMode);
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["my-ai", businessId], queryFn: () => get({ data: { businessId } }) });
  const [f, setF] = useState(blankKey);
  const [picking, setPicking] = useState(false);
  const [selId, setSel] = useState<string | null>(null);
  const [gw, setGw] = useState(blankGateway);
  const [rotating, setRotating] = useState<{ id: string; key: string } | null>(null);
  const [limits, setLimits] = useState<{ daily: string; budget: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<{ type: "key" | "gateway"; id: string; name: string } | null>(null);
  const reload = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["my-ai", businessId] }),
      qc.invalidateQueries({ queryKey: ["my-ai-overview", businessId] }),
      qc.invalidateQueries({ queryKey: ["my-ai-speed", businessId] }),
      qc.invalidateQueries({ queryKey: ["my-ai-models", businessId] }),
      qc.invalidateQueries({ queryKey: ["ai-branches", businessId] }),
      qc.invalidateQueries({ queryKey: ["ai-batch-providers", businessId] }),
      qc.invalidateQueries({ queryKey: ["ai-model-run", businessId] }),
      qc.invalidateQueries({ queryKey: ["ai-onboarding", businessId] }),
    ]);
    emitLiveSync({ businessId, domains: ["ai"] });
  };
  async function run(id: string, fn: () => Promise<unknown>, ok?: string): Promise<boolean> { setBusy(id); try { await fn(); if (ok) toast.success(ok); await reload(); return true; } catch (e) { toast.error(errorMessage(e)); return false; } finally { setBusy(null); } }
  if (isLoading) return <Loader2 className="animate-spin" />;
  if (error || !data) return <div role="alert" className="space-y-2"><p className="text-sm text-destructive">{errorMessage(error)}</p><Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button></div>;
  const a = data.access;
  const can = (permission: string) => isMaster || a.hub_permissions.includes(permission);
  const pname = (id: string | null) => data.providers.find((p) => p.id === id)?.name ?? "provider";
  const keyCounts = data.keys.reduce<Record<string, number>>((m, k) => ({ ...m, [k.provider_id]: (m[k.provider_id] ?? 0) + 1 }), {});
  const selP = selId ? data.catalog.find((p) => p.id === selId) ?? null : null;
  const aiMode = effectiveStoredMode(a);
  const modeBlocked = modeBlockMessage(aiMode, a.modePolicy);
  const level = budgetLevel(data.spentThisMonth, a.monthly_budget_usd);
  const lim = limits ?? { daily: a.daily_request_quota?.toString() ?? "", budget: a.monthly_budget_usd?.toString() ?? "" };

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      {can("routes") && <SectionCard title="AI mode" description="Choose how this business uses AI. Administrator access controls always take priority.">
        <div className="flex flex-wrap items-end gap-2">
          <div className="grid gap-1.5"><Label htmlFor="business-ai-mode">Operating mode</Label><select id="business-ai-mode" className={sel} value={aiMode} onChange={(e) => { const mode = e.target.value as "platform" | "byok" | "hybrid"; void run("mode", () => saveMode({ data: { businessId, mode } }), "AI mode saved"); }}>
            <option value="platform" disabled={!a.allow_platform || !a.modePolicy.managed}>Admin-Managed AI{a.modePolicy.managed ? "" : " (switched off)"}</option>
            <option value="byok" disabled={!a.allow_byok || !a.modePolicy.byok}>Bring your own key (BYOK){a.modePolicy.byok ? "" : " (switched off)"}</option>
            <option value="hybrid" disabled={!a.allow_byok || !a.allow_platform || !a.modePolicy.hybrid}>Hybrid{a.modePolicy.hybrid ? "" : " (switched off)"}</option>
          </select></div>
          {modeBlocked && <p role="alert" className="max-w-2xl rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">{modeBlocked}</p>}
          <p className="max-w-2xl text-xs text-muted-foreground">
            Admin-Managed AI uses the platform's approved provider, with no key needed. BYOK uses only this business's tested keys.{" "}
            {a.hybrid_order === "managed_first"
              ? "Hybrid (admin-managed first) tries platform AI first, with your tested keys as backup."
              : "Hybrid tries your keys first and uses platform AI only when administrator settings allow it."}
          </p>
        </div>
      </SectionCard>}
      {can("usage") && <SectionCard title="AI allowance" description="Usage allowances and optional caps set by your administrator.">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="AI" value={a.ai_enabled ? "On" : "Off"} />
          <Stat label="Requests this month" value={`${data.usedThisMonth}${a.monthly_request_quota != null ? ` / ${a.monthly_request_quota}` : ""}`} />
          <Stat label="Requests today" value={`${data.usedToday}${a.daily_request_quota != null ? ` / ${a.daily_request_quota}` : ""}`} />
          <Stat label="Est. spend this month" value={`$${data.spentThisMonth.toFixed(2)}${a.monthly_budget_usd != null ? ` / $${a.monthly_budget_usd}` : ""}`} />
        </div>
        {level !== "ok" && <p className="mt-2 text-sm text-destructive">{level === "over" ? "Your monthly AI budget is used up; AI requests are paused until next month or a higher budget." : "You have used over 80% of your monthly AI budget."}</p>}
        <p className="mt-2 text-xs text-muted-foreground">{a.allow_platform ? "Platform AI is included." : "Platform AI is not included — AI runs only on your own keys."} Spend is an estimate from model prices.</p>
      </SectionCard>}

      {can("limits") && <SectionCard title="Your limits" description="Optional caps you set yourself. Empty means no extra cap.">
        <div className="flex flex-wrap items-end gap-2">
          <div className="grid gap-1.5"><Label htmlFor="ml-d">Requests per day</Label><Input id="ml-d" inputMode="numeric" className="w-40" value={lim.daily} onChange={(e) => setLimits({ ...lim, daily: e.target.value.replace(/\D/g, "") })} /></div>
          <div className="grid gap-1.5"><Label htmlFor="ml-b">Monthly budget (USD)</Label><Input id="ml-b" inputMode="decimal" className="w-40" value={lim.budget} onChange={(e) => setLimits({ ...lim, budget: e.target.value.replace(/[^\d.]/g, "") })} /></div>
          <Button variant="glass" disabled={busy === "lim"} onClick={() => void run("lim", () => saveLimits({ data: { businessId, daily: lim.daily === "" ? null : Number(lim.daily), budget: lim.budget === "" ? null : Number(lim.budget) } }), "Limits saved")}>Save limits</Button>
        </div>
      </SectionCard>}

      {can("tasks") && <TaskSettingsEditor businessId={businessId} />}

      {!a.allow_byok || !can("keys") ? <SectionCard title="Your own AI keys">{(() => { const ex = explainAiKeys({ allow_byok: a.allow_byok, hub_permissions: a.hub_permissions ?? [] }); return <BlockedNotice businessId={businessId} permKey="ai.own_keys" title={ex.title} message={ex.message} canRequest={ex.canRequest} fix={{ label: "See all permissions", href: `/manage/${businessId}?tab=access` }} />; })()}</SectionCard> : (<>
        <SectionCard title="Your own AI keys" description="Keys are saved encrypted and inactive until tested, and never shown again. You pay the provider directly. Primary keys are tried before backup keys, then by priority (0 first).">
          <label className="mb-3 flex flex-wrap items-center gap-2 text-sm">Key selection<select aria-label="Business key strategy" className={sel} value={a.key_strategy ?? "priority"} onChange={(e) => { const strategy = KEY_STRATEGIES.find((value) => value === e.target.value); if (strategy) void run("strategy", () => saveStrategy({ data: { businessId, strategy } }), "Key strategy saved"); }}>{KEY_STRATEGIES.map((value) => <option key={value} value={value}>{value.replaceAll("_", " ")}</option>)}</select></label>
          <ul className="grid gap-2">{data.keys.map((k) => (
            <li key={k.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-2 text-sm">
              {k.last_test_ok ? <CheckCircle2 className="size-4 text-primary" /> : k.last_test_ok === false ? <XCircle className="size-4 text-destructive" /> : <span className="size-4" />}
              <Input aria-label={`Key label ${k.label}`} className="w-40" defaultValue={k.label} maxLength={80} onBlur={(e) => { if (e.target.value.trim() && e.target.value !== k.label) void run(k.id, () => upd({ data: { businessId, keyId: k.id, label: e.target.value.trim() } })); }} /><span className="text-muted-foreground">{maskKey(k.last4)} · {pname(k.provider_id)}</span>
              <select aria-label="Key role" className={sel} value={k.role} onChange={(e) => void run(k.id, () => upd({ data: { businessId, keyId: k.id, role: e.target.value as "primary" } }))}><option value="primary">Primary</option><option value="backup">Backup</option></select>
              <Input aria-label="Priority" className="w-16" inputMode="numeric" defaultValue={k.priority} onBlur={(e) => { const n = Number(e.target.value) || 0; if (n !== k.priority) void run(k.id, () => upd({ data: { businessId, keyId: k.id, priority: n } })); }} />
              <Input aria-label={`Key group ${k.label}`} className="w-32" placeholder="Group" defaultValue={k.key_group} maxLength={80} onBlur={(e) => { if (e.target.value !== k.key_group) void run(k.id, () => upd({ data: { businessId, keyId: k.id, key_group: e.target.value } })); }} />
              <Input aria-label={`Key weight ${k.label}`} className="w-20" type="number" min={1} max={1000} defaultValue={k.weight} onBlur={(e) => { const weight = Number(e.target.value); if (weight !== k.weight) void run(k.id, () => upd({ data: { businessId, keyId: k.id, weight } })); }} />
              {k.cooldown_until && new Date(k.cooldown_until).getTime() > Date.now() && <span className="text-xs text-muted-foreground">Cooling until {when(k.cooldown_until)}</span>}
              <span className="text-xs text-muted-foreground">tested {when(k.last_test_at)} · last worked {when(k.last_success_at)}</span>
              {k.last_error ? <span className="text-xs text-destructive">{k.last_error.slice(0, 100)}</span> : null}
              <span className="ml-auto" />
              <Switch className="shrink-0" aria-label="Key on or off" disabled={!k.last_test_ok && !k.active} checked={k.active} onCheckedChange={(c) => void run(k.id, () => upd({ data: { businessId, keyId: k.id, active: c } }))} />
                <Button size="sm" variant="ghost" disabled={busy === "t" + k.id} onClick={() => void run("t" + k.id, async () => { const r = await test({ data: { businessId, keyId: k.id } }); const informational = ("unsupported" in r && r.unsupported) || ("transient" in r && r.transient); const verified = "verifiedModel" in r ? r.verifiedModel : null; toast[r.ok ? (verified ? "success" : "info") : informational ? "info" : "error"](r.ok ? (verified ? `Connected — ${verified} answered a live test. AI features can use this key.` : "Connected. No model has passed a live test on this key yet — test one in Model Library.") : r.error); if (r.ok) announceAutoModel(r.autoModel); })}>{busy === "t" + k.id ? <Loader2 className="animate-spin" /> : <RefreshCw />} Test</Button>
              <Button size="sm" variant="ghost" onClick={() => setRotating({ id: k.id, key: "" })}>Replace</Button>
              <Button size="icon" variant="ghost" aria-label="Remove key" onClick={() => setConfirmRemove({ type: "key", id: k.id, name: k.label || "this key" })}><Trash2 /></Button>
              {rotating?.id === k.id && <div className="flex w-full gap-2"><Input aria-label="New API key" type="password" placeholder="New API key" value={rotating.key} onChange={(e) => setRotating({ ...rotating, key: e.target.value })} /><Button variant="hero" disabled={!rotating.key || !!busy} onClick={() => void run("r" + k.id, async () => { const result = await rot({ data: { businessId, keyId: k.id, key: rotating.key } }); toast[result.discoveryUnsupported ? "info" : result.verifiedModel ? "success" : "info"](result.discoveryUnsupported ? result.discoveryError : result.verifiedModel ? `Key replaced — ${result.verifiedModel} answered a live test.` : "Key replaced and inactive. Test it before use."); }).then((saved) => { if (saved) setRotating(null); })}>Save replacement</Button><Button variant="ghost" onClick={() => setRotating(null)}>Cancel</Button></div>}
            </li>))}</ul>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button variant={picking ? "glass" : "hero"} onClick={() => { setPicking(!picking); setSel(null); }}><KeyRound /> {picking ? "Close provider list" : "Add API key"}</Button>
            <span className="text-xs text-muted-foreground">No limit on how many keys you add — add several for the same provider.</span>
          </div>
          {picking && !selP && <div className="mt-3"><ProviderCatalog providers={data.catalog} keyCounts={keyCounts} onAddKey={(p) => { setSel(p.id); setF({ ...blankKey, label: `${p.name} key ${(keyCounts[p.id] ?? 0) + 1}` }); }}
            onSetup={a.allow_custom_gateway && can("providers") ? (p) => { setGw({ ...blankGateway, name: p.name.slice(0, 80) }); setPicking(false); toast.info("Enter your public https address for this provider below, then add a key to it."); document.getElementById("own-gateways")?.scrollIntoView({ behavior: "smooth" }); } : undefined} setupLabel="Use my own address" /></div>}
          {selP && (
            <div className="mt-3 grid gap-3 rounded-xl border border-primary/40 bg-secondary/20 p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2 min-w-0"><span className="font-medium">{selP.name}</span><span className="min-w-0 break-all text-xs text-muted-foreground">{STATUS_LABEL[integrationStatus(selP)]} · {authLabel(selP)}{selP.base_url ? ` · ${selP.base_url}` : ""}{selP.region ? ` · region ${selP.region}` : ""}{selP.api_version ? ` · version ${selP.api_version}` : ""}</span>
                <span className="ml-auto" /><SmartConfigHelper provider={selP.slug || selP.name} fallbackUrl={selP.docs_url} /><Button size="sm" variant="ghost" onClick={() => setSel(null)}>Change provider</Button></div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="grid gap-1.5"><Label htmlFor="nk-label">Key name</Label><Input id="nk-label" maxLength={80} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} /></div>
                <div className="grid gap-1.5"><Label htmlFor="nk-key">API key</Label><Input id="nk-key" type="password" autoComplete="off" placeholder={keyHint(selP).placeholder} value={f.key} onChange={(e) => setF({ ...f, key: e.target.value })} />
                  {keyLooksWrong(selP, f.key) && <p className="text-xs text-muted-foreground">This doesn't look like a {selP.name} key ({keyHint(selP).placeholder}). You can still test it.</p>}</div>
                <div className="grid gap-1.5"><Label htmlFor="nk-role">Use as</Label><select id="nk-role" className={sel} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as "primary" })}><option value="primary">Primary</option><option value="backup">Backup</option></select></div>
                <div className="grid grid-cols-2 gap-2"><div className="grid gap-1.5"><Label htmlFor="nk-pri">Priority (0 first)</Label><Input id="nk-pri" type="number" min={0} max={100} value={f.priority} onChange={(e) => setF({ ...f, priority: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })} /></div>
                  <div className="grid gap-1.5"><Label htmlFor="nk-w">Weight</Label><Input id="nk-w" type="number" min={1} max={1000} value={f.weight} onChange={(e) => setF({ ...f, weight: Math.min(1000, Math.max(1, Number(e.target.value) || 1)) })} /></div></div>
                <div className="grid gap-1.5"><Label htmlFor="nk-g">Usage group (optional)</Label><Input id="nk-g" maxLength={80} placeholder="e.g. reviews" value={f.keyGroup} onChange={(e) => setF({ ...f, keyGroup: e.target.value })} /></div>
                {data.branches.length > 0 && <fieldset className="grid gap-1.5"><legend className="text-sm font-medium">Branches</legend><p className="text-xs text-muted-foreground">None ticked = every branch.</p>
                  <div className="flex flex-wrap gap-2">{data.branches.map((b) => <label key={b.id} className="flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs"><input type="checkbox" checked={f.branchIds.includes(b.id)} onChange={(e) => setF({ ...f, branchIds: e.target.checked ? [...f.branchIds, b.id] : f.branchIds.filter((x) => x !== b.id) })} />{b.name}</label>)}</div></fieldset>}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="hero" disabled={busy === "add" || !f.label.trim() || f.key.trim().length < 8} onClick={() => void run("add", async () => { const r = await add({ data: { businessId, providerId: selP.id, label: f.label.trim(), key: f.key, role: f.role, priority: f.priority, weight: f.weight, keyGroup: f.keyGroup, branchIds: f.branchIds } }); announceAutoModel(r.autoModel); toast[r.discoveryUnsupported ? "info" : r.verifiedModel ? "success" : "info"](r.discoveryUnsupported ? r.discoveryError : r.verifiedModel ? `Key saved — ${r.verifiedModel} answered a live test. AI features can use it now.` : "Key saved encrypted and inactive. Test it before use."); }).then((saved) => { if (saved) { setF(blankKey); setSel(null); setPicking(false); } })}>{busy === "add" ? <Loader2 className="animate-spin" /> : <KeyRound />} Save {selP.name} key</Button>
                <p className="text-xs text-muted-foreground">We try the provider's model list. If it isn't available, the key is saved inactive until you add a model ID and test it. Keys stay encrypted and hidden.</p>
              </div>
            </div>
          )}

        </SectionCard>

        {can("bulk_import") && <AiBulkImport businessId={businessId} />}
        {can("routes") && <BranchAiSettings businessId={businessId} providers={data.providers} models={data.models} />}

        {a.allow_custom_gateway && can("providers") && (
          <div id="own-gateways"><SectionCard title="Your own gateways" description="OpenAI, Anthropic or Gemini-compatible addresses. Only public https addresses are allowed. New models from a gateway need approval by the ReviewGeniePro team before use.">
            <ul className="mb-3 grid gap-1 text-sm">{data.gateways.map((g) => <li key={g.id} className="flex flex-wrap items-center gap-2">{g.name} <span className="text-xs text-muted-foreground">{g.protocol} · {g.base_url}</span><StatusBadge value={g.active ? "active" : "pending"} label={g.active ? "Connected" : "Test a key to connect"} /><label className="flex items-center gap-1.5 text-xs"><Switch className="shrink-0" checked={g.active} disabled={busy === "gw-" + g.id} aria-label={`Enable gateway ${g.name}`} onCheckedChange={(active) => void run("gw-" + g.id, () => toggleGw({ data: { businessId, id: g.id, active } }), active ? "Gateway enabled" : "Gateway disabled")} /><span>{g.active ? "On" : "Off"}</span></label><Button variant="ghost" size="sm" onClick={() => setGw({ ...blankGateway, ...g, protocol: ["openai", "anthropic", "gemini", "custom"].includes(g.protocol) ? g.protocol as typeof blankGateway.protocol : "openai", auth_header: ["bearer", "x-api-key", "api-key", "none"].includes(g.auth_header) ? g.auth_header as typeof blankGateway.auth_header : "bearer" })}>Edit</Button><Button size="icon" variant="ghost" aria-label="Delete gateway" onClick={() => setConfirmRemove({ type: "gateway", id: g.id, name: g.name })}><Trash2 /></Button></li>)}</ul>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <Input aria-label="Gateway name" placeholder="Name" value={gw.name} onChange={(e) => setGw({ ...gw, name: e.target.value })} />
              <select aria-label="Gateway type" className={sel} value={gw.protocol} onChange={(e) => setGw({ ...gw, protocol: e.target.value as "openai" })}><option value="openai">OpenAI-compatible</option><option value="anthropic">Anthropic</option><option value="gemini">Gemini</option><option value="custom">Custom (OpenAI format)</option></select>
              <Input aria-label="Gateway address" placeholder="https://…/v1" value={gw.base_url} onChange={(e) => setGw({ ...gw, base_url: e.target.value })} />
              <select aria-label="Gateway authorization" className={sel} value={gw.auth_header} onChange={(e) => setGw({ ...gw, auth_header: e.target.value as typeof gw.auth_header })}><option value="bearer">Bearer token</option><option value="x-api-key">x-api-key</option><option value="api-key">api-key</option><option value="none">No authorization header</option></select>
              <Input aria-label="Gateway timeout milliseconds" type="number" min={2000} max={120000} value={gw.timeout_ms} onChange={(e) => setGw({ ...gw, timeout_ms: Number(e.target.value) })} />
              <Input aria-label="Gateway retries" type="number" min={0} max={3} value={gw.max_retries} onChange={(e) => setGw({ ...gw, max_retries: Number(e.target.value) })} />
              <Input aria-label="Gateway default model" placeholder="Default model" value={gw.default_model} onChange={(e) => setGw({ ...gw, default_model: e.target.value })} />
              <Button variant="glass" disabled={!gw.name || busy === "gw"} onClick={() => void run("gw", () => saveGw({ data: { businessId, name: gw.name, protocol: gw.protocol, base_url: gw.base_url, auth_header: gw.auth_header, timeout_ms: gw.timeout_ms, max_retries: gw.max_retries, default_model: gw.default_model, ...(gw.id ? { id: gw.id } : {}), active: false } }), "Gateway saved; test a key to connect").then((saved) => { if (saved) setGw(blankGateway); })}>{gw.id ? "Save gateway" : "Add gateway"}</Button>
            </div>
          </SectionCard></div>
        )}

        {can("routes") && <SectionCard title="Model per feature" description="Which of your keys runs each AI feature, with a backup. Only approved models are listed.">
          <div className="grid gap-3">{AI_FEATURES.filter((feature) => featureAllowed({ ...DEFAULT_ACCESS, ...a }, feature.id)).map((ft) => <FeatureRow key={ft.id} label={ft.label} route={data.routes.find((r) => r.feature === ft.id) ?? (ft.id === "review_reply" ? data.routes.find((route) => route.feature === "growth") : undefined)} providers={data.providers} models={data.models} onSave={(v) => void run("f" + ft.id, () => saveRoute({ data: { businessId, feature: ft.id, ...v } }), "Saved")} />)}</div>
        </SectionCard>}
      </>)}

      {can("logs") && <SectionCard title={data.logs.length >= 50 ? "Request history (latest 50)" : "Request history"}>
        {data.logs.length === 0 ? <p className="text-sm text-muted-foreground">No AI requests yet.</p> : <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[680px] text-xs tabular-nums"><thead className="text-left text-muted-foreground"><tr><th className="py-1">When</th><th>Feature</th><th>Provider / model</th><th>Result</th><th>Tokens</th><th>Est. cost</th></tr></thead>
          <tbody>{data.logs.map((l) => <tr key={l.id} className="border-t border-border"><td className="py-1">{new Date(l.created_at).toLocaleString()}</td><td>{l.feature}</td><td>{l.provider} / {l.model}</td><td>{l.ok ? "OK" : `Failed (${l.error_kind || "error"})`}</td><td>{(l.input_tokens ?? 0) + (l.output_tokens ?? 0) || "—"}</td><td>{l.est_cost ? `$${Number(l.est_cost).toFixed(4)}` : "—"}</td></tr>)}</tbody></table></div>}
      </SectionCard>}
      <ConfirmActionDialog
        open={!!confirmRemove}
        onOpenChange={(open) => { if (!open) setConfirmRemove(null); }}
        title={confirmRemove?.type === "gateway" ? "Delete custom gateway?" : "Remove API key?"}
        description={confirmRemove?.type === "gateway" ? `Delete gateway "${confirmRemove.name}" and its saved keys?` : `Remove key "${confirmRemove?.name ?? ""}"? This cannot be undone.`}
        confirmLabel="Remove"
        destructive
        busy={!!busy && busy === confirmRemove?.id}
        onConfirm={async () => {
          if (!confirmRemove) return;
          const target = confirmRemove;
          const ok = target.type === "gateway"
            ? await run(target.id, () => delGw({ data: { businessId, id: target.id } }), "Gateway deleted")
            : await run(target.id, () => del({ data: { businessId, keyId: target.id } }), "Key removed");
          if (ok) setConfirmRemove(null);
        }}
      />
    </div>
  );
}

type R = { provider_id: string | null; model: string; backup_provider_id: string | null; backup_model: string };
function FeatureRow({ label, route, providers, models, onSave }: { label: string; route: R | undefined; providers: { id: string; name: string }[]; models: { provider_id: string; model_id: string; model_type: string; test_status: string }[]; onSave: (v: { providerId: string | null; model: string; backupProviderId: string | null; backupModel: string }) => void }) {
  const [p, setP] = useState(route?.provider_id ?? ""); const [m, setM] = useState(route?.model ?? "");
  const [bp, setBp] = useState(route?.backup_provider_id ?? ""); const [bm, setBm] = useState(route?.backup_model ?? "");
  useEffect(() => {
    setP(route?.provider_id ?? "");
    setM(route?.model ?? "");
    setBp(route?.backup_provider_id ?? "");
    setBm(route?.backup_model ?? "");
  }, [route?.provider_id, route?.model, route?.backup_provider_id, route?.backup_model]);
  const opts = (pid: string) => models.filter((x) => x.provider_id === pid && x.test_status === "ok" && isTextGenerationModelType(x.model_type));
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm"><span className="w-48">{label}</span>
      <select aria-label={`${label} provider`} className={sel} value={p} onChange={(e) => { setP(e.target.value); setM(""); }}><option value="">Platform default</option>{providers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
      {p && <select aria-label={`${label} model`} className={sel} value={m} onChange={(e) => setM(e.target.value)}><option value="">Model</option>{opts(p).map((x) => <option key={x.model_id} value={x.model_id}>{x.model_id}</option>)}</select>}
      <span className="text-xs text-muted-foreground">backup</span>
      <select aria-label={`${label} backup provider`} className={sel} value={bp} onChange={(e) => { setBp(e.target.value); setBm(""); }}><option value="">None</option>{providers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
      {bp && <select aria-label={`${label} backup model`} className={sel} value={bm} onChange={(e) => setBm(e.target.value)}><option value="">Model</option>{opts(bp).map((x) => <option key={x.model_id} value={x.model_id}>{x.model_id}</option>)}</select>}
      <Button size="sm" variant="glass" disabled={(!!p && !m) || (!!bp && !bm)} onClick={() => onSave({ providerId: p || null, model: m, backupProviderId: bp || null, backupModel: bm })}>Save</Button>
    </div>
  );
}

const EMPTY_TASK_FORM = { enabled: true, instructions: "", context: "", tone: "", language: "", outputFormat: "", temperature: "", maxTokens: "" };

type AiTaskSettingRow = Tables<"business_ai_task_settings">;

function TaskSettingsEditor({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const { data: rows = [], isLoading, error } = useQuery({
    queryKey: ["business-ai-task-settings", businessId],
    queryFn: async () => {
      const { data, error: queryError } = await supabase.from("business_ai_task_settings").select("*").eq("business_id", businessId);
      if (queryError) throw queryError;
      return data;
    },
  });
  return <SectionCard title="AI task settings" description="Set safe defaults for each AI task. The public review writer keeps its existing customer-selected style controls.">
    {error ? <p className="text-sm text-destructive">{errorMessage(error)}</p> : isLoading ? <Loader2 className="animate-spin" /> : (
      <div className="divide-y divide-border">
      {AI_FEATURES.filter((feature) => feature.id !== "review_reply").map((feature) => <TaskSettingRow key={feature.id} businessId={businessId} feature={feature.id} label={feature.label} setting={rows.find((row) => row.feature === feature.id) ?? null} />)}
      </div>
    )}
    <p className="mt-3 text-xs text-muted-foreground">Temperature applies to configured outside providers. Built-in AI supports an output-token ceiling but does not accept a temperature setting.</p>
  </SectionCard>;
}

function TaskSettingRow({ businessId, feature, label, setting }: { businessId: string; feature: (typeof AI_FEATURES)[number]["id"]; label: string; setting: AiTaskSettingRow | null }) {
  const qc = useQueryClient();
  const saved = useMemo(() => {
    const crmBundle =
      feature === "crm"
        ? unpackCrmPromptColumns(setting?.instructions, setting?.business_context)
        : null;
    return {
      enabled: setting?.enabled ?? true,
      instructions: crmBundle ? crmBundle.instructions : (setting?.instructions ?? ""),
      context: crmBundle ? crmBundle.businessContext : (setting?.business_context ?? ""),
      tone: feature === "crm" ? "" : (setting?.tone ?? ""),
      language: feature === "crm" ? "" : (setting?.language ?? ""),
      outputFormat: feature === "crm" ? "" : (setting?.output_format ?? ""),
      temperature: setting?.temperature == null ? "" : String(setting.temperature),
      maxTokens: setting?.max_tokens == null ? "" : String(setting.max_tokens),
    };
  }, [feature, setting]);
  const [draft, setDraft, markSaved] = useSavedDraft(`${businessId}:${feature}`, EMPTY_TASK_FORM, saved);
  const { enabled, instructions, context, tone, language, outputFormat, temperature, maxTokens } = draft;
  const setEnabled = (enabled: boolean) => setDraft((value) => ({ ...value, enabled }));
  const setInstructions = (instructions: string) => setDraft((value) => ({ ...value, instructions }));
  const setContext = (context: string) => setDraft((value) => ({ ...value, context }));
  const setTone = (tone: string) => setDraft((value) => ({ ...value, tone }));
  const setLanguage = (language: string) => setDraft((value) => ({ ...value, language }));
  const setOutputFormat = (outputFormat: string) => setDraft((value) => ({ ...value, outputFormat }));
  const setTemperature = (temperature: string) => setDraft((value) => ({ ...value, temperature }));
  const setMaxTokens = (maxTokens: string) => setDraft((value) => ({ ...value, maxTokens }));
  const [busy, setBusy] = useState(false);

  const insMax = feature === "crm" ? CRM_PROMPT_MAX_LEN : 2000;
  const ctxMax = feature === "crm" ? CRM_CONTEXT_MAX_LEN : 1200;

  async function save() {
    const temp = temperature.trim() ? Number(temperature) : null;
    const tokens = maxTokens.trim() ? Number(maxTokens) : null;
    if (temp !== null && (!Number.isFinite(temp) || temp < 0 || temp > 2)) { toast.error("Temperature must be from 0 to 2."); return; }
    if (tokens !== null && (!Number.isInteger(tokens) || tokens < 1 || tokens > 16384)) { toast.error("Output tokens must be from 1 to 16,384."); return; }
    let finalInstructions = instructions.trim().slice(0, insMax);
    let finalContext = context.trim().slice(0, ctxMax);
    const crmBundle =
      feature === "crm"
        ? unpackCrmPromptColumns(setting?.instructions, setting?.business_context)
        : null;
    if (crmBundle) {
      const packed = packCrmPromptColumns({
        instructions,
        businessContext: context,
        callQuestionMode: crmBundle.callQuestionMode,
        callQuestionCount: crmBundle.callQuestionCount,
        callCustomQuestions: crmBundle.callCustomQuestions,
      });
      if (packed.tooLong) {
        toast.error(`CRM AI settings exceed the maximum allowed size by ${packed.overflow} characters.`);
        return;
      }
      finalInstructions = packed.instructions;
      finalContext = packed.businessContext;
    }

    const persistValues = (ins: string, ctx: string) =>
      supabase.from("business_ai_task_settings").upsert(
        {
          business_id: businessId,
          feature,
          enabled,
          instructions: ins,
          business_context: ctx,
          tone: feature === "crm" ? "" : tone,
          language: feature === "crm" ? "" : language,
          output_format: feature === "crm" ? "" : outputFormat,
          temperature: temp,
          max_tokens: tokens,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "business_id,feature" },
      );

    setBusy(true);
    let result = await persistValues(finalInstructions, finalContext);
    if (
      crmBundle &&
      result.error &&
      (result.error.code === "23514" || /check constraint|char_length/i.test(result.error.message))
    ) {
      const legacyPacked = packCrmPromptColumns(
        {
          instructions,
          businessContext: context,
          callQuestionMode: crmBundle.callQuestionMode,
          callQuestionCount: crmBundle.callQuestionCount,
          callCustomQuestions: crmBundle.callCustomQuestions,
        },
        { instructionsMax: CRM_LEGACY_PROMPT_MAX_LEN, contextMax: CRM_LEGACY_CONTEXT_MAX_LEN },
      );
      if (!legacyPacked.tooLong) {
        result = await persistValues(legacyPacked.instructions, legacyPacked.businessContext);
      } else {
        setBusy(false);
        toast.error(
          `Your database still enforces legacy character limits (instructions ≤ ${CRM_LEGACY_PROMPT_MAX_LEN}, context ≤ ${CRM_LEGACY_CONTEXT_MAX_LEN}; ${legacyPacked.overflow} chars over).`,
        );
        return;
      }
    }
    setBusy(false);
    if (result.error) { toast.error(errorMessage(result.error)); return; }
    markSaved(draft);
    toast.success(`${label} settings saved`);
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["business-ai-task-settings", businessId] }),
      qc.invalidateQueries({ queryKey: ["my-ai", businessId] }),
      ...(feature === "crm" ? [qc.invalidateQueries({ queryKey: ["crm-custom-prompt", businessId] })] : []),
    ]);
    emitLiveSync({ businessId, domains: ["ai"] });
  }

  const ownerOnlyFields = feature !== "review";
  return <div className="grid gap-3 py-4 first:pt-0 last:pb-0">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h3 className="font-medium">{label}</h3>{feature === "review" && <p className="text-xs text-muted-foreground">Customer-facing review drafts keep the existing review and journey settings.</p>}</div>
      <label className="flex items-center gap-2 text-xs"><Switch className="shrink-0" checked={enabled} onCheckedChange={setEnabled} aria-label={`Enable ${label}`} />Enabled</label>
    </div>
    {ownerOnlyFields && <div className="grid gap-3 md:grid-cols-2">
      <div className="grid gap-1.5"><Label htmlFor={`ai-context-${feature}`}>Business context</Label><Textarea id={`ai-context-${feature}`} rows={2} maxLength={ctxMax} value={context} onChange={(e) => setContext(e.target.value)} placeholder="Owner-provided facts relevant to this task" /></div>
      <div className="grid gap-1.5"><Label htmlFor={`ai-instructions-${feature}`}>Additional instructions</Label><Textarea id={`ai-instructions-${feature}`} rows={2} maxLength={insMax} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Must not override the task's factual or safety rules" /></div>
      {feature === "crm" ? (
        <p className="text-xs text-muted-foreground md:col-span-2">CRM AI uses its own per-draft tone, language, and output format controls inside the CRM assistant panel. Saved call script question settings are preserved automatically when you save here.</p>
      ) : (
        <>
          <div className="grid gap-1.5"><Label htmlFor={`ai-tone-${feature}`}>Default tone</Label><select id={`ai-tone-${feature}`} className={sel} value={tone} onChange={(e) => setTone(e.target.value)}><option value="">Use task default</option>{["Friendly", "Professional", "Warm", "Concise", "Formal", "Conversational"].map((value) => <option key={value} value={value}>{value}</option>)}</select></div>
          <div className="grid gap-1.5"><Label htmlFor={`ai-language-${feature}`}>Default language</Label><select id={`ai-language-${feature}`} className={sel} value={language} onChange={(e) => setLanguage(e.target.value)}><option value="">Use task default</option>{["English", "Hindi", "Telugu", "Tamil", "Kannada", "Marathi", "Bengali", "Gujarati"].map((value) => <option key={value} value={value}>{value}</option>)}</select></div>
          <div className="grid gap-1.5"><Label htmlFor={`ai-format-${feature}`}>Output format</Label><select id={`ai-format-${feature}`} className={sel} value={outputFormat} onChange={(e) => setOutputFormat(e.target.value)}><option value="">Use task default</option>{["Plain text", "Bullets", "Short paragraphs", "JSON"].map((value) => <option key={value} value={value}>{value}</option>)}</select></div>
        </>
      )}
    </div>}
    <div className="flex flex-wrap items-end gap-2">
      <div className="grid gap-1.5"><Label htmlFor={`ai-temp-${feature}`}>Temperature</Label><Input id={`ai-temp-${feature}`} type="number" min="0" max="2" step="0.1" inputMode="decimal" className="w-32" value={temperature} onChange={(e) => setTemperature(e.target.value)} placeholder="Provider default" /></div>
      <div className="grid gap-1.5"><Label htmlFor={`ai-tokens-${feature}`}>Output token ceiling</Label><Input id={`ai-tokens-${feature}`} type="number" min="1" max="16384" step="1" inputMode="numeric" className="w-36" value={maxTokens} onChange={(e) => setMaxTokens(e.target.value)} placeholder="Provider default" /></div>
      <Button variant="glass" disabled={busy} onClick={() => void save()}>{busy ? <Loader2 className="animate-spin" /> : <Save />} Save {label}</Button>
    </div>
  </div>;
}

/** Tells the owner which model their own key now powers across all AI features (only when it was picked automatically). */
function announceAutoModel(m: { providerId: string; model: string } | null | undefined) {
  if (m) toast.success(`All AI features in this business now use your key with ${m.model}.`);
}
