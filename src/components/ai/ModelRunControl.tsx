import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Play, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getAiModelRun, runAiModelVerification } from "@/lib/ai-model-runs.functions";
import type { ModelRunProgress } from "@/lib/ai-model-runs";
import { errorMessage } from "@/lib/db";
import { emitLiveSync } from "@/lib/live-sync";

export function ModelRunControl({ businessId }: { businessId?: string }) {
  const load = useServerFn(getAiModelRun);
  const step = useServerFn(runAiModelVerification);
  const qc = useQueryClient();
  const scope = businessId ? { businessId } : {};
  const queryKey = ["ai-model-run", businessId ?? "platform"];
  const saved = useQuery({ queryKey, queryFn: () => load({ data: scope }) });
  const [current, setCurrent] = useState<ModelRunProgress | null>(null);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const run = current ?? saved.data;
  async function start() {
    if (busy) return;
    if (run?.status === "paused" && !confirm("The previous request may have been billed. Check its provider history first. Start a new paid test run?")) return;
    setBusy(true);
    try {
      let result = await step({ data: scope });
      if (mounted.current) setCurrent(result);
      let retries = 0;
      while (mounted.current && (result.status === "pending" || result.status === "running")) {
        try {
          if (result.status === "running") {
            if (retries >= 4) break;
            retries++;
            await new Promise((r) => setTimeout(r, 1500));
            const latest = await load({ data: scope });
            if (!latest) break;
            result = latest;
          } else {
            result = await step({ data: { ...scope, runId: result.id } });
            retries = 0;
          }
          if (mounted.current) setCurrent(result);
        } catch (err) {
          if (retries >= 3) throw err;
          retries++;
          await new Promise((r) => setTimeout(r, 1200));
          const refreshed = await load({ data: scope }).catch(() => null);
          if (!refreshed) throw err;
          result = refreshed;
          if (mounted.current) setCurrent(result);
        }
      }
      if (mounted.current && result.status === "completed") toast.success(`${result.tested} tested · ${result.passed} passed · ${result.failed} failed · ${result.working} working · ${result.assigned} tasks assigned`);
      if (mounted.current && result.status === "paused") toast.error(result.error || "Tests paused. Check provider access before starting another run.");
    } catch (e) { if (mounted.current) toast.error(errorMessage(e)); }
    finally {
      if (mounted.current) {
        setBusy(false);
        emitLiveSync({ domains: ["ai"], ...(businessId ? { businessId } : {}) });
        const keys: (readonly unknown[])[] = [
          queryKey,
          ["ai-setup"],
          ["ai-overview"],
          ["ai-model-speed"],
          ["ai-diagnostics"],
          ["ai-playground-admin-setup"],
          ...(businessId
            ? [
                ["my-ai", businessId],
                ["my-ai-models", businessId],
                ["my-ai-overview", businessId],
                ["my-ai-speed", businessId],
                ["my-ai-logs", businessId],
              ]
            : []),
        ];
        for (const key of keys) void qc.invalidateQueries({ queryKey: key });
      }
    }
  }
  return <div className="grid max-w-xl gap-2">
    <Button type="button" size="sm" variant="glass" disabled={busy || run?.status === "running"} onClick={() => void start()}>
      {busy ? <Loader2 className="size-4 animate-spin" /> : run?.status === "pending" ? <Play className="size-4" /> : <RefreshCw className="size-4" />}
      {busy ? "Testing models…" : run?.status === "pending" ? "Resume tests & assign" : "Test all & assign to tasks"}
    </Button>
    {run && <div role="status" className="text-xs text-muted-foreground">
      <p>{run.processed} / {run.total} processed · {run.passed} passed · {run.failed} failed · {run.skipped} skipped</p>
      {run.status === "completed" && <p>{run.working} working models · {run.assigned} tasks assigned</p>}
      {run.error && <p className="break-words text-destructive">{run.error}</p>}
      {run.status === "running" && !busy && <div className="flex flex-wrap items-center gap-2"><p>A request is still reserved. It will not be repeated automatically; check request history before another test.</p><Button type="button" size="sm" variant="ghost" onClick={async () => { const result = await saved.refetch(); if (result.data) setCurrent(result.data); }}><RefreshCw className="size-4" />Check status</Button></div>}
    </div>}
    {saved.error && <p className="text-xs text-destructive">{errorMessage(saved.error)}</p>}
  </div>;
}