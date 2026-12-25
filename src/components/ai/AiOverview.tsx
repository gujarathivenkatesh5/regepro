// Shared AI hub overview + model test table. Admin and business hubs render the same layout with their own data.
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Loader2, PlayCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SectionCard, Stat } from "@/components/manage/shared";
import { StatusBadge } from "@/components/ops/common";
import { errorMessage } from "@/lib/db";
import { FALLBACK_REASON_LABELS, LIFECYCLE_LABEL, modelLifecycle, sortModelsByStatus, type FallbackReason, type Lifecycle } from "@/lib/ai-features";
import { AI_FEATURES } from "@/lib/ai-features";
import type { AiSummary, Group } from "@/lib/ai-analytics";

const featureLabel = (id: string) => AI_FEATURES.find((f) => f.id === id)?.label ?? id;

function GroupTable({ title, rows, label }: { title: string; rows: Group[]; label?: (k: string) => string }) {
  if (!rows.length) return null;
  return (
    <div className="overflow-x-auto">
      <p className="mb-1 text-sm font-semibold">{title}</p>
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Name</th><th>Requests</th><th>Success</th><th>Tokens</th><th>Est. cost</th></tr></thead>
        <tbody>{rows.slice(0, 10).map((r) => (
          <tr key={r.key} className="border-t border-border">
            <td className="py-1.5">{label ? label(r.key) : r.key}</td><td>{r.calls}</td>
            <td>{r.successRate === null ? "—" : `${r.successRate}%`}</td><td>{r.tokens.toLocaleString()}</td><td>{r.cost ? `$${r.cost.toFixed(4)}` : "—"}</td>
          </tr>))}</tbody>
      </table>
    </div>
  );
}

export function AiOverviewView({ summary, scope, keyLabel }: { summary: AiSummary; scope: "platform" | "business"; keyLabel?: (k: string) => string }) {
  const max = Math.max(1, ...summary.daily.map((d) => d.calls));
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Requests (30 days)" value={summary.total.toLocaleString()} />
        <Stat label="Success rate" value={summary.successRate === null ? "—" : `${summary.successRate}%`} hint={`${summary.failed} failed`} />
        <Stat label="Tokens" value={summary.tokens.toLocaleString()} />
        <Stat label="Estimated cost" value={summary.cost ? `$${summary.cost.toFixed(2)}` : "—"} hint="Estimate from model prices" />
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Own key (BYOK)" value={summary.ownKey} />
        <Stat label="Platform key" value={summary.platform} />
        <Stat label="Built-in AI" value={summary.builtin} />
        <Stat label="Backup used" value={summary.fallbackUsed} hint={scope === "business" ? "Your key wasn't used" : "Business key wasn't used"} />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Average response" value={summary.avgResponseMs === null ? "—" : `${summary.avgResponseMs} ms`} />
        <Stat label="Rate-limit events" value={summary.rateLimitEvents} />
        <Stat label="Fallback rate" value={summary.fallbackRate === null ? "—" : `${summary.fallbackRate}%`} />
      </div>
      {summary.monthly.length > 0 && (
        <div className="overflow-x-auto">
          <p className="mb-1 text-sm font-semibold">Monthly usage</p>
          <table className="w-full text-sm"><thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Month</th><th>Requests</th><th>Failed</th></tr></thead>
            <tbody>{summary.monthly.map((row) => <tr key={row.month} className="border-t border-border"><td className="py-1">{row.month}</td><td>{row.calls.toLocaleString()}</td><td>{row.failed.toLocaleString()}</td></tr>)}</tbody>
          </table>
        </div>
      )}
      <div>
        <p className="mb-1 text-sm font-semibold">Daily requests</p>
        <div className="flex h-24 items-end gap-0.5" role="img" aria-label="Requests per day for the last 30 days">
          {summary.daily.map((d) => (
            <div key={d.day} className="flex flex-1 flex-col justify-end" title={`${d.day}: ${d.calls} requests, ${d.failed} failed`}>
              <div className="rounded-t bg-destructive/70" style={{ height: `${(d.failed / max) * 96}px` }} />
              <div className="bg-primary/70" style={{ height: `${((d.calls - d.failed) / max) * 96}px` }} />
            </div>
          ))}
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <GroupTable title="By provider" rows={summary.byProvider} />
        <GroupTable title="By model" rows={summary.byModel} />
        <GroupTable title="By feature" rows={summary.byFeature} label={featureLabel} />
        {scope === "platform" && <GroupTable title="By business" rows={summary.byBusiness} />}
        <GroupTable title="By key" rows={summary.byKey} {...(keyLabel ? { label: keyLabel } : {})} />
        <GroupTable title="Why the backup was used" rows={summary.byReason} label={(k) => FALLBACK_REASON_LABELS[k as FallbackReason] ?? k} />
      </div>
      {summary.recentErrors.length > 0 && (
        <div className="overflow-x-auto">
          <p className="mb-1 text-sm font-semibold">Recent errors</p>
          <table className="w-full text-sm"><thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">When</th><th>Provider / model</th><th>Feature</th><th>Type</th></tr></thead>
            <tbody>{summary.recentErrors.map((e, i) => (
              <tr key={i} className="border-t border-border align-top">
                <td className="py-1.5 whitespace-nowrap">{new Date(e.created_at).toLocaleString()}</td><td>{e.provider} · {e.model}</td><td>{featureLabel(e.feature)}</td>
                <td><StatusBadge value="failed" label={e.error_kind} /></td>
              </tr>))}</tbody></table>
        </div>
      )}
    </div>
  );
}

export type TestableModel = { id: string; provider_id: string; model_id: string; test_status: string; test_error: string | null; last_tested_at: string | null; status?: string; model_type?: string | null; capabilities?: string[]; context_window?: number | null; max_output?: number | null; price_in_per_m?: number | null; price_out_per_m?: number | null };
export type TestKey = { id: string; provider_id: string; label: string; active?: boolean };
type TestResult = { ok: boolean; status: string; provider: string; model: string; ms: number; error: string; sample: string; enabled?: boolean };

const STATUS_LABEL: Record<string, string> = { untested: "Pending verification", testing: "Testing", ok: "Verified", failed: "Failed", unsupported: "Unsupported", unavailable: "Unavailable" };
const LC_BADGE: Record<Lifecycle, string> = { not_configured: "inactive", pending: "pending", testing: "pending", verified: "active", failed: "failed", unavailable: "inactive", unsupported: "failed" };

/** "Available" models (approved) with a real Test button; a model counts as working only after a real answer. */
export function ModelTestTable({ models, keys, providerName, onTest }: { models: TestableModel[]; keys: TestKey[]; providerName: (id: string) => string; onTest: (modelId: string, keyId: string) => Promise<TestResult> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<"all" | Lifecycle>("all");
  const [q, setQ] = useState("");
  if (!models.length) return <p className="text-sm text-muted-foreground">No models yet. Find the provider's model list or add a model ID manually.</p>;
  const lc = (m: TestableModel) => (busy === m.id ? "testing" : modelLifecycle({ test_status: m.test_status, hasKey: keys.some((k) => k.provider_id === m.provider_id && k.active !== false) }));
  const sorted = sortModelsByStatus(models, (pid) => keys.some((k) => k.provider_id === pid && k.active !== false));
  const shown = sorted.filter((m) => (filter === "all" || lc(m) === filter) && (!q.trim() || m.model_id.toLowerCase().includes(q.trim().toLowerCase())));
  async function run(m: TestableModel) {
    const keyId = picked[m.id] ?? keys.find((k) => k.provider_id === m.provider_id && k.active !== false)?.id ?? keys.find((k) => k.provider_id === m.provider_id)?.id;
    if (!keyId) { toast.error("Add a key for this provider first."); return; }
    setBusy(m.id);
    try {
      const r = await onTest(m.id, keyId);
      if (r.ok) toast.success(`${r.provider} · ${r.model} answered in ${r.ms} ms — Verified${r.enabled ? " and switched on" : ""}`); else toast.error(`${r.provider} · ${r.model}: ${r.error || STATUS_LABEL[r.status]}`);
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(null); }
  }
  return (
    <div className="grid gap-2">
    <div className="flex flex-wrap gap-2">
      <input aria-label="Search models" placeholder="Search models" className="h-8 rounded-md border border-input bg-background px-2 text-sm" value={q} onChange={(e) => setQ(e.target.value)} />
      <select aria-label="Filter by status" className="h-8 rounded-md border border-input bg-background px-2 text-sm" value={filter} onChange={(e) => setFilter(e.target.value as "all")}>
        <option value="all">All statuses ({models.length})</option>{(Object.keys(LIFECYCLE_LABEL) as Lifecycle[]).map((k) => <option key={k} value={k}>{LIFECYCLE_LABEL[k]} ({models.filter((m) => lc(m) === k).length})</option>)}</select>
    </div>
    <div className="overflow-x-auto"><table className="w-full text-sm">
      <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Provider</th><th>Model</th><th>Details</th><th>Verification</th><th>Last test</th><th>Key</th><th /></tr></thead>
      <tbody>{shown.slice(0, 200).map((m) => {
        const ks = keys.filter((k) => k.provider_id === m.provider_id);
        return (
          <tr key={m.id} className="border-t border-border align-top">
            <td className="py-1.5">{providerName(m.provider_id)}</td><td className="font-mono text-xs">{m.model_id}</td>
            <td className="max-w-xs text-xs text-muted-foreground">{[m.model_type?.replaceAll("_", " "), m.context_window != null ? `Context ${m.context_window.toLocaleString()}` : null, m.max_output != null ? `Max output ${m.max_output.toLocaleString()}` : null, m.price_in_per_m != null || m.price_out_per_m != null ? `$${m.price_in_per_m ?? 0}/$${m.price_out_per_m ?? 0} per million` : null, m.capabilities?.length ? m.capabilities.join(", ") : null].filter(Boolean).join(" · ") || "—"}</td>
            <td><StatusBadge value={LC_BADGE[lc(m)]} label={LIFECYCLE_LABEL[lc(m)]} />
              {lc(m) === "verified" && m.status && m.status !== "enabled" && <p className="mt-1 text-xs text-muted-foreground">Waiting for platform approval</p>}
              {m.test_error && <p className="mt-1 max-w-xs break-words text-xs text-muted-foreground">{m.test_error.slice(0, 160)}</p>}</td>
            <td className="whitespace-nowrap text-xs">{m.last_tested_at ? new Date(m.last_tested_at).toLocaleString() : "—"}</td>
            <td>{ks.length > 1 ? (
              <select aria-label="Key to test with" className="h-8 rounded-md border border-input bg-background px-1 text-xs" value={picked[m.id] ?? ks[0]?.id} onChange={(e) => setPicked({ ...picked, [m.id]: e.target.value })}>
                {ks.map((k) => <option key={k.id} value={k.id}>{k.label}{k.active === false ? " · inactive" : ""}</option>)}</select>) : <span className="text-xs">{ks[0]?.label ?? "No key"}{ks[0]?.active === false ? " · inactive" : ""}</span>}</td>
            <td className="text-right"><Button size="sm" variant="glass" disabled={!ks.length || busy === m.id} onClick={() => void run(m)}>
              {busy === m.id ? <Loader2 className="size-4 animate-spin" /> : <PlayCircle className="size-4" />} {m.last_tested_at ? "Retest" : "Test"}</Button></td>
          </tr>);
      })}</tbody>
    </table>{shown.length > 200 && <p className="py-2 text-xs text-muted-foreground">Showing 200 of {shown.length}. Search to narrow down.</p>}</div>
    </div>
  );
}

export function AiOverviewCard({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return <SectionCard title={title} {...(description ? { description } : {})}>{children}</SectionCard>;
}
