// Admin: pick models by hand, or let the app route to the fastest / best-balanced healthy model, from real measurements.
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getModelSpeed, runSpeedCheckNow, saveModelSelection } from "@/lib/ai-speed.functions";
import { HEALTH_LABEL, MODEL_SELECTIONS, type HealthStatus, type ModelSelection } from "@/lib/ai-health";

const HOURS = [1, 3, 6, 12, 24] as const;
type Hours = (typeof HOURS)[number];
const err = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
const secs = (ms: number | null) => (ms != null ? `${(ms / 1000).toFixed(2)} s` : "Not measured");
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "—");
const HEALTH_VARIANT: Record<HealthStatus, "success" | "info" | "warning" | "destructive" | "outline"> = {
  fast: "success", healthy: "info", slow: "warning", not_tested: "outline", degraded: "destructive", rate_limited: "destructive",
  paused: "destructive", auth_failed: "destructive", invalid_model: "destructive", unavailable: "destructive",
};

export function ModelSpeedSelection() {
  const qc = useQueryClient();
  const load = useServerFn(getModelSpeed);
  const save = useServerFn(saveModelSelection);
  const check = useServerFn(runSpeedCheckNow);
  const q = useQuery({ queryKey: ["ai-model-speed"], queryFn: () => load() });
  const [selection, setSelection] = useState<ModelSelection>("manual");
  const [hours, setHours] = useState<Hours>(1);
  const [minRate, setMinRate] = useState(80);
  useEffect(() => {
    if (!q.data) return;
    setSelection(q.data.selection);
    setHours((HOURS as readonly number[]).includes(q.data.hours) ? q.data.hours as Hours : 1);
    setMinRate(q.data.minSuccessRate);
  }, [q.data]);
  const saveM = useMutation({ mutationFn: () => save({ data: { selection, hours, minSuccessRate: Math.min(100, Math.max(0, Math.round(minRate))) } }), onSuccess: () => { toast.success("Model selection saved"); void qc.invalidateQueries({ queryKey: ["ai-model-speed"] }); }, onError: (e) => toast.error(err(e)) });
  const checkM = useMutation({ mutationFn: () => check(), onSuccess: (r) => { toast.success(`Speed checked: ${r.ok} answered, ${r.failed} failed`); void qc.invalidateQueries({ queryKey: ["ai-model-speed"] }); }, onError: (e) => toast.error(err(e)) });
  const firstEligible = useMemo(() => q.data?.rows.findIndex((r) => r.autoEligible) ?? -1, [q.data]);

  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (q.error) return <p className="text-sm text-destructive">{err(q.error)}</p>;
  const d = q.data!;
  const hint = MODEL_SELECTIONS.find((m) => m.id === selection)?.hint ?? "";
  return <section className="grid min-w-0 grid-cols-1 gap-4 overflow-hidden rounded-xl border bg-card p-4">
    <div><h3 className="font-semibold">Model selection</h3><p className="text-sm text-muted-foreground">Choose models yourself, or let the app pick from real measured speed and reliability.</p></div>
    <div className="grid gap-3 sm:grid-cols-3">
      <label className="grid gap-1 text-sm">How models are chosen
        <Select value={selection} onValueChange={(v) => setSelection(v as ModelSelection)}>
          <SelectTrigger aria-label="How models are chosen"><SelectValue /></SelectTrigger>
          <SelectContent>{MODEL_SELECTIONS.map((m) => <SelectItem key={m.id} value={m.id}>{m.label}</SelectItem>)}</SelectContent>
        </Select>
      </label>
      <label className="grid gap-1 text-sm">Check speed every
        <Select value={String(hours)} onValueChange={(v) => setHours(Number(v) as Hours)}>
          <SelectTrigger aria-label="Check speed every"><SelectValue /></SelectTrigger>
          <SelectContent>{HOURS.map((h) => <SelectItem key={h} value={String(h)}>{h === 1 ? "1 hour" : `${h} hours`}</SelectItem>)}</SelectContent>
        </Select>
      </label>
      <label className="grid gap-1 text-sm">Minimum success rate (%)
        <Input type="number" min={0} max={100} value={minRate} onChange={(e) => setMinRate(Number(e.target.value))} aria-label="Minimum success rate" />
      </label>
    </div>
    <p className="text-xs text-muted-foreground">{hint} {selection !== "manual" && "Only tested models that are not paused and meet the success rate are picked; the next one is the backup. Speed checks send a tiny test message to each working model, which uses a small amount of each provider's quota."} Last check: {when(d.lastCheck)}.</p>
    <div className="flex flex-wrap gap-2">
      <Button onClick={() => saveM.mutate()} disabled={saveM.isPending}>Save</Button>
      <Button variant="outline" onClick={() => checkM.mutate()} disabled={checkM.isPending}>{checkM.isPending ? "Checking…" : "Check speed now"}</Button>
    </div>
    <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
      <table className="w-full min-w-[820px] text-sm">
        <thead><tr className="text-left text-muted-foreground">
          <th className="p-2">#</th><th className="p-2">Model</th><th className="p-2">Key</th><th className="p-2">Health</th>
          <th className="p-2">First words (median)</th><th className="p-2">Full reply (median)</th><th className="p-2">Success</th><th className="p-2">Last success / failure</th>
        </tr></thead>
        <tbody>{d.rows.length ? d.rows.map((r, i) => <tr key={`${r.provider}-${r.model}-${r.businessId ?? "p"}-${i}`} className="border-t align-top">
          <td className="p-2">{i + 1}{i === firstEligible && selection !== "manual" && <Badge className="ml-2">Picked first</Badge>}</td>
          <td className="p-2"><span className="font-medium">{r.model}</span> <span className="text-muted-foreground">· {r.provider}</span></td>
          <td className="p-2">{r.scope === "platform" ? "Admin" : "Business own key"}</td>
          <td className="p-2"><Badge variant={HEALTH_VARIANT[r.health]}>{HEALTH_LABEL[r.health]}</Badge>{r.pausedUntil && <span className="block text-xs text-muted-foreground">until {new Date(r.pausedUntil).toLocaleTimeString()}</span>}</td>
          <td className="p-2 tabular-nums">{secs(r.medianTtftMs)}{r.lastTtftMs != null && <span className="block text-xs text-muted-foreground">last {secs(r.lastTtftMs)}</span>}</td>
          <td className="p-2 tabular-nums">{secs(r.medianMs ?? r.avgMs)}{r.lastMs != null && <span className="block text-xs text-muted-foreground">last {secs(r.lastMs)}</span>}</td>
          <td className="p-2 tabular-nums">{r.successRate != null ? `${r.successRate}%` : "—"}<span className="block text-xs text-muted-foreground">{r.samples} recent tries</span></td>
          <td className="p-2 text-xs">{when(r.lastSuccessAt)}<span className="block text-muted-foreground">{r.lastFailureAt ? `${when(r.lastFailureAt)} (${r.lastFailureKind ?? "error"})` : "no failures"}</span></td>
        </tr>) : <tr><td colSpan={8} className="p-2 text-muted-foreground">No tested models yet. Test a model under Connected providers first.</td></tr>}</tbody>
      </table>
    </div>
    <p className="text-xs text-muted-foreground">All times are measured from real replies (last 10); "Not measured" means no reply has been timed yet. "First words" is measured only when the provider streams its reply.</p>
  </section>;
}
