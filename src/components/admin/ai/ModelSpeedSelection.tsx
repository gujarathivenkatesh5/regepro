// Admin: pick models by hand, or let the app always use the fastest working model (checked on a schedule).
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getModelSpeed, runSpeedCheckNow, saveModelSelection } from "@/lib/ai-speed.functions";

const HOURS = [1, 3, 6, 12, 24] as const;
type Hours = (typeof HOURS)[number];
const err = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

export function ModelSpeedSelection() {
  const qc = useQueryClient();
  const load = useServerFn(getModelSpeed);
  const save = useServerFn(saveModelSelection);
  const check = useServerFn(runSpeedCheckNow);
  const q = useQuery({ queryKey: ["ai-model-speed"], queryFn: () => load() });
  const [selection, setSelection] = useState<"manual" | "fastest">("manual");
  const [hours, setHours] = useState<Hours>(1);
  useEffect(() => { if (q.data) { setSelection(q.data.selection); setHours((HOURS as readonly number[]).includes(q.data.hours) ? q.data.hours as Hours : 1); } }, [q.data]);
  const saveM = useMutation({ mutationFn: () => save({ data: { selection, hours } }), onSuccess: () => { toast.success("Model selection saved"); void qc.invalidateQueries({ queryKey: ["ai-model-speed"] }); }, onError: (e) => toast.error(err(e)) });
  const checkM = useMutation({ mutationFn: () => check(), onSuccess: (r) => { toast.success(`Speed checked: ${r.ok} answered, ${r.failed} failed`); void qc.invalidateQueries({ queryKey: ["ai-model-speed"] }); }, onError: (e) => toast.error(err(e)) });

  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (q.error) return <p className="text-sm text-destructive">{err(q.error)}</p>;
  const d = q.data!;
  return <section className="grid gap-4 rounded-lg border p-4">
    <div><h3 className="font-semibold">Model selection</h3><p className="text-sm text-muted-foreground">Choose models yourself, or always use the model that answers fastest.</p></div>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">How models are chosen
        <Select value={selection} onValueChange={(v) => setSelection(v as "manual" | "fastest")}>
          <SelectTrigger aria-label="How models are chosen"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="manual">I pick the models</SelectItem><SelectItem value="fastest">Always use the fastest model</SelectItem></SelectContent>
        </Select>
      </label>
      <label className="grid gap-1 text-sm">Check speed every
        <Select value={String(hours)} onValueChange={(v) => setHours(Number(v) as Hours)}>
          <SelectTrigger aria-label="Check speed every"><SelectValue /></SelectTrigger>
          <SelectContent>{HOURS.map((h) => <SelectItem key={h} value={String(h)}>{h === 1 ? "1 hour" : `${h} hours`}</SelectItem>)}</SelectContent>
        </Select>
      </label>
    </div>
    <p className="text-xs text-muted-foreground">{selection === "fastest" ? "Each request tries the fastest working models first, then the next fastest as backup. Each check sends a tiny test message to every working model, which uses a small amount of each provider's quota." : "Requests use the models chosen per task under Connected providers."} Last check: {d.lastCheck ? new Date(d.lastCheck).toLocaleString() : "never"}.</p>
    <div className="flex flex-wrap gap-2">
      <Button onClick={() => saveM.mutate()} disabled={saveM.isPending}>Save</Button>
      <Button variant="outline" onClick={() => checkM.mutate()} disabled={checkM.isPending}>{checkM.isPending ? "Checking…" : "Check speed now"}</Button>
    </div>
    <div className="overflow-x-auto">
      <table className="w-full text-sm"><thead><tr className="text-left text-muted-foreground"><th className="p-2">#</th><th className="p-2">Model</th><th className="p-2">Key</th><th className="p-2">Average</th><th className="p-2">Last</th></tr></thead>
        <tbody>{d.rows.length ? d.rows.map((r, i) => <tr key={`${r.provider}-${r.model}-${r.businessId ?? "p"}-${i}`} className="border-t">
          <td className="p-2">{i + 1}{i === 0 && r.avgMs != null && <Badge className="ml-2">Fastest</Badge>}</td>
          <td className="p-2"><span className="font-medium">{r.model}</span> <span className="text-muted-foreground">· {r.provider}</span></td>
          <td className="p-2">{r.scope === "platform" ? "Admin" : "Business own key"}</td>
          <td className="p-2">{r.avgMs != null ? `${(r.avgMs / 1000).toFixed(2)} s` : "Not checked"}</td>
          <td className="p-2">{r.lastMs != null ? `${(r.lastMs / 1000).toFixed(2)} s` : "—"}</td>
        </tr>) : <tr><td colSpan={5} className="p-2 text-muted-foreground">No working models yet. Test a model under Connected providers first.</td></tr>}</tbody>
      </table>
    </div>
  </section>;
}
