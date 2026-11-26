// Pure summary of AI request logs, shared by the admin AI hub and the business AI hub (same layout, different scope).
// Tested in src/test/ai-analytics.test.ts.
export type AiLog = {
  created_at: string; business_id?: string | null; provider: string; model: string; feature: string; key_id?: string | null;
  ok: boolean; est_cost: number | null; input_tokens: number | null; output_tokens: number | null; error_kind?: string | null;
  is_test?: boolean | null; source?: string | null; fallback?: boolean | null; fallback_reason?: string | null; error?: string | null; ms?: number | null;
};
export type Group = { key: string; calls: number; failed: number; tokens: number; cost: number; successRate: number | null };
export type AiSummary = {
  total: number; ok: number; failed: number; successRate: number | null; tokens: number; cost: number;
  ownKey: number; platform: number; builtin: number; fallbackUsed: number; fallbackRate: number | null;
  avgResponseMs: number | null; rateLimitEvents: number; monthly: { month: string; calls: number; failed: number }[];
  daily: { day: string; calls: number; failed: number }[];
  byProvider: Group[]; byModel: Group[]; byFeature: Group[]; byBusiness: Group[]; byKey: Group[]; byReason: Group[];
  recentErrors: { created_at: string; provider: string; model: string; feature: string; error_kind: string; error?: string }[];
};

const rate = (ok: number, total: number) => (total > 0 ? Math.round((ok / total) * 100) : null);

export function isValidAiAnalyticsDateRange(from: string, to: string): boolean {
  const validDate = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  };
  if (!validDate(from) || !validDate(to) || from > to) return false;
  const days = (Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / 86_400_000;
  return days <= 365;
}

export function summarizeAiLogs(all: AiLog[], days = 30, now = new Date()): AiSummary {
  const logs = all.filter((l) => !l.is_test);
  const group = (f: (l: AiLog) => string | null) => {
    const m = new Map<string, Group>();
    for (const l of logs) {
      const k = f(l); if (k === null) continue;
      const e = m.get(k) ?? { key: k, calls: 0, failed: 0, tokens: 0, cost: 0, successRate: null };
      e.calls++; if (!l.ok) e.failed++;
      e.tokens += (l.input_tokens ?? 0) + (l.output_tokens ?? 0); e.cost += Number(l.est_cost ?? 0);
      m.set(k, e);
    }
    return [...m.values()].map((g) => ({ ...g, cost: Math.round(g.cost * 10000) / 10000, successRate: rate(g.calls - g.failed, g.calls) })).sort((a, b) => b.calls - a.calls).slice(0, 50);
  };
  const daily: AiSummary["daily"] = [];
  const idx = new Map<string, number>();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86_400_000).toISOString().slice(0, 10);
    idx.set(d, daily.length); daily.push({ day: d, calls: 0, failed: 0 });
  }
  for (const l of logs) {
    const i = idx.get(l.created_at.slice(0, 10));
    if (i === undefined) continue;
    const row = daily[i]; if (!row) continue;
    row.calls++; if (!l.ok) row.failed++;
  }
  const ok = logs.filter((l) => l.ok).length;
  const src = (l: AiLog) => l.source ?? (l.provider === "Built-in AI" ? "builtin" : (l.key_id && l.fallback === false && l.business_id ? "byok" : "platform"));
  const fallbackUsed = logs.filter((l) => l.fallback).length;
  const measuredLatency = logs.filter((l) => Number.isFinite(l.ms));
  const monthlyMap = new Map<string, { month: string; calls: number; failed: number }>();
  for (const l of logs) {
    const month = l.created_at.slice(0, 7);
    const entry = monthlyMap.get(month) ?? { month, calls: 0, failed: 0 };
    entry.calls++;
    if (!l.ok) entry.failed++;
    monthlyMap.set(month, entry);
  }
  return {
    total: logs.length, ok, failed: logs.length - ok, successRate: rate(ok, logs.length),
    tokens: logs.reduce((s, l) => s + (l.input_tokens ?? 0) + (l.output_tokens ?? 0), 0),
    cost: Math.round(logs.reduce((s, l) => s + Number(l.est_cost ?? 0), 0) * 10000) / 10000,
    ownKey: logs.filter((l) => src(l) === "byok").length,
    platform: logs.filter((l) => src(l) === "platform").length,
    builtin: logs.filter((l) => src(l) === "builtin").length,
    fallbackUsed,
    fallbackRate: rate(fallbackUsed, logs.length),
    avgResponseMs: measuredLatency.length ? Math.round(measuredLatency.reduce((sum, log) => sum + Number(log.ms), 0) / measuredLatency.length) : null,
    rateLimitEvents: logs.filter((l) => l.error_kind === "rate").length,
    monthly: [...monthlyMap.values()].sort((a, b) => a.month.localeCompare(b.month)),
    daily,
    byProvider: group((l) => l.provider), byModel: group((l) => l.model || "—"), byFeature: group((l) => l.feature || "—"),
    byBusiness: group((l) => l.business_id ?? "platform"), byKey: group((l) => l.key_id ?? "built-in"),
    byReason: group((l) => (l.fallback && l.fallback_reason ? l.fallback_reason : null)),
    recentErrors: logs.filter((l) => !l.ok).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 20)
      .map((l) => ({ created_at: l.created_at, provider: l.provider, model: l.model, feature: l.feature, error_kind: l.error_kind ?? "other", error: (l.error ?? "").slice(0, 200) })),
  };
}
