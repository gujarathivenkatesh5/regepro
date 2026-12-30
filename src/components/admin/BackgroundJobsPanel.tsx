import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, Pause, Play, Radio, RefreshCw, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SectionCard } from "@/components/manage/shared";
import { canPauseJob, describeSchedule, nextRun, runsPerDay, type RunnableJob } from "@/lib/background-jobs";
import { listBackgroundJobs, runBackgroundJobNow, setBackgroundJobEnabled, type JobRow } from "@/lib/background-jobs.functions";
import { emitLiveSync } from "@/lib/live-sync";
import { LogRetentionControl } from "./LogRetentionControl";
import { errorMessage } from "@/lib/db";

const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString() : "—");
const message = (e: unknown) => errorMessage(e);

function duration(last: NonNullable<JobRow["last"]>) {
  if (!last.finishedAt) return "in progress";
  const s = Math.max(0, (new Date(last.finishedAt).getTime() - new Date(last.startedAt).getTime()) / 1000);
  return s < 1 ? "under 1 s" : `${s.toFixed(1)} s`;
}

function JobCard({ job, busy, onRun, onToggle }: { job: JobRow; busy: boolean; onRun: () => void; onToggle: () => void }) {
  const next = job.enabled ? nextRun(job.schedule, new Date()) : null;
  return (
    <li className="min-w-0 overflow-hidden rounded-xl border border-border p-4" data-testid={`job-${job.name}`}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <p className="break-words font-semibold">{job.label}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{job.description}</p>
        </div>
        <div className="flex flex-wrap gap-1.5 sm:shrink-0 sm:justify-end">
          {job.essential && <Badge variant="outline"><ShieldCheck className="mr-1 h-3 w-3" />Essential</Badge>}
          <Badge variant={job.enabled ? "success" : "secondary"}>{job.enabled ? "On" : "Paused"}</Badge>
        </div>
      </div>
      <dl className="mt-3 grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
        <div><dt className="inline text-muted-foreground">Runs: </dt><dd className="inline">{describeSchedule(job.schedule)}</dd></div>
        <div><dt className="inline text-muted-foreground">Next run: </dt><dd className="inline">{job.enabled ? when(next?.toISOString()) : "Paused"}</dd></div>
        {job.runnable ? (
          <>
            <div><dt className="inline text-muted-foreground">Last run: </dt><dd className="inline">{job.last ? `${when(job.last.startedAt)} (${job.last.trigger === "manual" ? "Run now" : "schedule"}, ${duration(job.last)})` : "No run recorded yet"}</dd></div>
            <div><dt className="inline text-muted-foreground">Last result: </dt><dd className={`inline ${job.last?.ok === false ? "text-destructive" : ""}`}>{job.last ? (job.last.summary ?? (job.last.finishedAt ? "—" : "Running…")) : "—"}</dd></div>
            <div><dt className="inline text-muted-foreground">Last 7 days: </dt><dd className="inline">{job.runs7d} runs, {job.failures7d} failed</dd></div>
          </>
        ) : (
          <div className="sm:col-span-2 text-muted-foreground">Runs inside the database by itself. It can't be paused or started from here.</div>
        )}
      </dl>
      {job.runnable && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" variant="glass" disabled={busy} onClick={onRun}>{busy ? <Loader2 className="animate-spin" /> : <RefreshCw />} Run now</Button>
          {canPauseJob(job.name) && <Button size="sm" variant="outline" disabled={busy} onClick={onToggle}>{job.enabled ? <><Pause /> Pause</> : <><Play /> Resume</>}</Button>}
        </div>
      )}
    </li>
  );
}

export function BackgroundJobsPanel() {
  const qc = useQueryClient();
  const [live, setLive] = useState(true);
  const list = useServerFn(listBackgroundJobs);
  const run = useServerFn(runBackgroundJobNow);
  const toggle = useServerFn(setBackgroundJobEnabled);
  const q = useQuery({
    queryKey: ["background-jobs"],
    queryFn: () => list(),
    refetchInterval: live ? 5000 : false,
  });
  const refresh = () => {
    emitLiveSync({ domains: ["logs", "admin"] });
    return Promise.all([
      qc.invalidateQueries({ queryKey: ["background-jobs"] }),
      qc.invalidateQueries({ queryKey: ["platform-health"] }),
      qc.invalidateQueries({ queryKey: ["log-retention-single", "background_job_runs"] }),
    ]);
  };
  const runNow = useMutation({
    mutationFn: (job: RunnableJob) => run({ data: { job } }),
    onSuccess: (r) => {
      if (r.status === "done") toast.success(`Finished: ${r.summary}`);
      else if (r.status === "already_running") toast.info("This job is already running. Try again in a minute.");
      else toast.error(r.summary || "The job did not finish.");
    },
    onError: (e) => toast.error(message(e)),
    onSettled: () => void refresh(),
  });
  const setOn = useMutation({
    mutationFn: (v: { job: RunnableJob; enabled: boolean }) => toggle({ data: v }),
    onSuccess: (r) => toast.success(r.enabled ? "Job resumed." : "Job paused. It will not run on its schedule until you resume it."),
    onError: (e) => toast.error(message(e)),
    onSettled: () => void refresh(),
  });
  const jobs = q.data ?? [];
  const perDay = jobs.filter((j) => j.enabled).reduce((n, j) => n + (runsPerDay(j.schedule) ?? 0), 0);
  return (
    <SectionCard
      title="Background jobs"
      description="Work the app does by itself (live status every 5s). Times are shown in your local time unless marked UTC."
      actions={
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant={live ? "secondary" : "outline"}
            aria-pressed={live}
            onClick={() => setLive((v) => !v)}
          >
            <Radio className={`size-3.5 ${live ? "animate-pulse text-success" : "text-muted-foreground"}`} />
            {live ? "Live · 5s" : "Paused"}
          </Button>
          <Button type="button" size="sm" variant="glass" disabled={q.isFetching} onClick={() => void q.refetch()}>
            <RefreshCw className={q.isFetching ? "animate-spin" : undefined} /> Refresh
          </Button>
        </div>
      }
    >
      <LogRetentionControl logKey="background_job_runs" label="Background Job Run Logs" className="mb-3" onCleared={() => void refresh()} />
      {q.isLoading ? <Loader2 className="animate-spin" /> : q.error ? <p role="alert" className="text-sm text-destructive">{message(q.error)}</p> : (
        <>
          <p className="mb-3 text-xs text-muted-foreground">About {Math.round(perDay * 10) / 10} scheduled starts a day in total across unlimited self-hosted VPS / Mac mini worker schedules (<code className="font-mono">src/worker/index.ts</code>).</p>
          <ul className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-2">
            {jobs.map((j) => (
              <JobCard key={j.name} job={j} busy={(runNow.isPending && runNow.variables === j.name) || (setOn.isPending && setOn.variables?.job === j.name)}
                onRun={() => runNow.mutate(j.name as RunnableJob)} onToggle={() => setOn.mutate({ job: j.name as RunnableJob, enabled: !j.enabled })} />
            ))}
          </ul>
        </>
      )}
    </SectionCard>
  );
}
