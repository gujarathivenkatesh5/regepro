// Integration diagnostics: what currently blocks AI, in plain words, with the fix for each item.
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { aiDiagnostics } from "@/lib/ai-admin.functions";

function Stat({ label, value, bad }: { label: string; value: string | number; bad?: boolean }) {
  return <div className="rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">{label}</p><p className={`mt-1 text-2xl font-semibold ${bad ? "text-destructive" : ""}`}>{value}</p></div>;
}

export function AiDiagnostics() {
  const fn = useServerFn(aiDiagnostics);
  const q = useQuery({ queryKey: ["ai-diagnostics"], queryFn: () => fn() });
  if (q.isPending) return <p className="text-sm text-muted-foreground">Checking AI setup…</p>;
  if (q.isError) return <div className="rounded-xl border border-destructive/40 p-4 text-sm">Diagnostics could not be loaded. <Button size="sm" variant="outline" onClick={() => q.refetch()}>Try again</Button></div>;
  const d = q.data;
  const issues = [
    ...(!d.secretSet ? ["The encryption secret AI_KEYS_SECRET is not set, so keys can't be saved. Add it in Project Settings → Secrets."] : []),
    ...d.endpointProblems.map((e) => `${e.provider}: ${e.problem}`),
    ...d.failingKeys.map((k) => `${k.provider}${k.label ? ` (${k.label})` : ""} key failed its last test: ${k.error || "no reason given"}`),
    ...(d.keys.total === 0 ? ["No platform API key is saved yet. Add one under Connected providers; until then the built-in AI is used."] : []),
    ...(d.keys.total > 0 && d.models.testedOk === 0 ? ["No model has passed a real test yet. Test a key, then test its models."] : []),
  ];
  return <div className="grid min-w-0 grid-cols-1 gap-4">
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Stat label="Encryption secret" value={d.secretSet ? "Set" : "Missing"} bad={!d.secretSet} />
      <Stat label="Connectable providers (active)" value={`${d.providers.connectable} (${d.providers.active})`} />
      <Stat label="Working keys / saved" value={`${d.keys.working} / ${d.keys.total}`} bad={d.failingKeys.length > 0} />
      <Stat label="Tested models" value={d.models.testedOk} />
      <Stat label="Requests (24 h)" value={d.last24h.requests} />
      <Stat label="Failed (24 h)" value={d.last24h.failed} bad={d.last24h.failed > 0} />
      <Stat label="Sign-in failures (24 h)" value={d.last24h.auth} bad={d.last24h.auth > 0} />
      <Stat label="Directory-only providers" value={d.providers.directoryOnly} />
    </div>
    <section className="rounded-xl border bg-card p-4">
      <div className="flex items-center justify-between gap-2"><h3 className="font-medium">What needs attention</h3><Button size="sm" variant="outline" onClick={() => q.refetch()} disabled={q.isFetching}>Re-check</Button></div>
      {issues.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Nothing is blocking AI right now.</p> :
        <ul className="mt-2 grid gap-2 text-sm">{issues.map((i) => <li key={i} className="rounded-lg bg-muted/50 p-2">{i}</li>)}</ul>}
    </section>
  </div>;
}
