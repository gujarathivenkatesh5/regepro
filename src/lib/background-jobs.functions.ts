// Master Admin → Jobs & Health: list, pause/resume and "Run now" for background jobs.
// Permission ("Security & jobs") is checked with the caller's session, in the database for reads and switches.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { JOB_CATALOGUE, RUNNABLE_JOBS } from "./background-jobs";
import type { UntypedDbClient } from "./untyped-db";

type Caller = UntypedDbClient & {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};
const jobSchema = z.object({ job: z.enum(RUNNABLE_JOBS) });

async function requireJobsPermission(db: Caller) {
  const { data, error } = await db.rpc("has_platform_permission", { _perm: "security.manage" });
  if (error) throw new Error("Your permission couldn't be checked. Please try again.");
  if (data !== true) throw new Error('You need the "Security & jobs" permission.');
}

export type JobRow = {
  name: string; label: string; description: string; schedule: string; essential: boolean; runnable: boolean; enabled: boolean;
  last: { startedAt: string; finishedAt: string | null; ok: boolean | null; summary: string | null; trigger: string } | null;
  runs7d: number; failures7d: number;
};

export const listBackgroundJobs = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<JobRow[]> => {
  const db = context.supabase as unknown as Caller;
  await requireJobsPermission(db);
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const [switches, recent, latest] = await Promise.all([
    db.from("background_job_settings").select("job,enabled"),
    db.from("background_job_runs").select("job,ok,finished_at").gte("started_at", since).order("started_at", { ascending: false }).limit(1000),
    Promise.all(RUNNABLE_JOBS.map((j) => db.from("background_job_runs").select("job,started_at,finished_at,ok,summary,trigger").eq("job", j).order("started_at", { ascending: false }).limit(1))),
  ]);
  if (switches.error || recent.error || latest.some((l) => l.error)) throw new Error("Job history couldn't be loaded. Please try again.");
  const enabled = new Map<string, boolean>(((switches.data ?? []) as { job: string; enabled: boolean }[]).map((r) => [r.job, r.enabled]));
  const week = (recent.data ?? []) as { job: string; ok: boolean | null; finished_at: string | null }[];
  const last = new Map<string, JobRow["last"]>();
  for (const l of latest) {
    const r = ((l.data ?? []) as { job: string; started_at: string; finished_at: string | null; ok: boolean | null; summary: string | null; trigger: string }[])[0];
    if (r) last.set(r.job, { startedAt: r.started_at, finishedAt: r.finished_at, ok: r.ok, summary: r.summary, trigger: r.trigger });
  }
  return Object.entries(JOB_CATALOGUE).map(([name, info]) => ({
    name, ...info, enabled: enabled.get(name) ?? true, last: last.get(name) ?? null,
    runs7d: week.filter((r) => r.job === name).length, failures7d: week.filter((r) => r.job === name && r.ok === false).length,
  }));
});

export const setBackgroundJobEnabled = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => jobSchema.extend({ enabled: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await (context.supabase as unknown as Caller).rpc("admin_set_background_job", { _job: data.job, _enabled: data.enabled });
    if (error) throw new Error(/permission/i.test(error.message) ? 'You need the "Security & jobs" permission.' : "The job couldn't be changed. Please try again.");
    return { job: data.job, enabled: data.enabled };
  });

export const runBackgroundJobNow = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => jobSchema.parse(d))
  .handler(async ({ data, context }): Promise<{ status: "done" | "already_running" | "paused" | "failed"; summary: string }> => {
    await requireJobsPermission(context.supabase as unknown as Caller);
    const { runBackgroundJob } = await import("./background-job-runner.server");
    const outcome = await runBackgroundJob(data.job, "manual", context.userId);
    return { status: outcome.status, summary: "summary" in outcome ? outcome.summary : "" };
  });
