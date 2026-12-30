// Background job catalogue and pure schedule rules for Master Admin → Jobs & Health.
// `schedule` mirrors the live BullMQ schedule of each job in src/worker/index.ts — update both together.
// Only the four app jobs can be paused from the app (switches in background_job_settings, checked by the runner).

export const RUNNABLE_JOBS = ["wallet-sync", "google-review-sync", "ai-model-sync", "automations"] as const;
export type RunnableJob = (typeof RUNNABLE_JOBS)[number];

export type JobInfo = { label: string; description: string; schedule: string; essential: boolean; runnable: boolean };

export const JOB_CATALOGUE: Record<string, JobInfo> = {
  "wallet-sync": { label: "Wallet pass updates", description: "Retries Google Wallet pass updates that could not be sent straight away. Counter actions update passes immediately.", schedule: "*/5 * * * *", essential: false, runnable: true },
  "google-review-sync": { label: "Google review sync", description: "Collects new Google reviews for businesses that connected their own Google account.", schedule: "*/5 * * * *", essential: false, runnable: true },
  "ai-model-sync": { label: "AI model list refresh", description: "Refreshes the list of available AI models for every saved AI key.", schedule: "*/30 * * * *", essential: false, runnable: true },
  automations: { label: "Automations", description: "Runs due automation steps, overdue-invoice checks, outgoing webhooks and AI reply drafts.", schedule: "* * * * *", essential: false, runnable: true },
  "purge-expired-ai-logs": { label: "Expired AI log clean-up", description: "Deletes AI request logs that have passed their retention period.", schedule: "30 2 * * *", essential: true, runnable: false },
  "review-qr-purge-expired": { label: "Deleted review QR clean-up", description: "Permanently removes deleted review QR codes after their recovery period.", schedule: "27 2 * * *", essential: true, runnable: false },
  "approve-held-affiliate-commissions": { label: "Affiliate commission approval", description: "Approves affiliate commissions once their holding period ends.", schedule: "23 2 * * *", essential: true, runnable: false },
  "affiliate-coupon-expiry-reminders": { label: "Affiliate coupon reminders", description: "Notifies affiliates whose coupon is about to expire.", schedule: "29 2 * * *", essential: false, runnable: false },
};

export const jobInfo = (name: string): JobInfo | undefined => JOB_CATALOGUE[name];
export const isRunnableJob = (name: string): name is RunnableJob => (RUNNABLE_JOBS as readonly string[]).includes(name);
/** Only the four app jobs can be paused; clean-up, commission and reminder jobs always run. */
export const canPauseJob = (name: string) => isRunnableJob(name) && !jobInfo(name)?.essential;

function parseField(field: string, min: number, max: number): Set<number> | null {
  const out = new Set<number>();
  for (const part of field.split(",")) {
    const m = /^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/.exec(part);
    if (!m) return null;
    const range = m[1] ?? "*";
    const step = m[2] ? Number(m[2]) : 1;
    if (step < 1) return null;
    let from = min, to = max;
    if (range !== "*") {
      const [a, b] = range.split("-");
      from = Number(a);
      to = b !== undefined ? Number(b) : m[2] ? max : from;
    }
    if (from < min || to > max || from > to) return null;
    for (let v = from; v <= to; v += step) out.add(v);
  }
  return out;
}

type Parsed = { minute: Set<number>; hour: Set<number>; dom: Set<number>; month: Set<number>; dow: Set<number>; domAny: boolean; dowAny: boolean };
function parseCron(expr: string): Parsed | null {
  const f = expr.trim().split(/\s+/);
  if (f.length !== 5) return null;
  const [mi, h, d, mo, w] = f as [string, string, string, string, string];
  const minute = parseField(mi, 0, 59), hour = parseField(h, 0, 23), dom = parseField(d, 1, 31), month = parseField(mo, 1, 12), dow = parseField(w, 0, 7);
  if (!minute || !hour || !dom || !month || !dow) return null;
  if (dow.has(7)) dow.add(0);
  return { minute, hour, dom, month, dow, domAny: d === "*", dowAny: w === "*" };
}

/** Next start (UTC) of a five-field schedule after `from`, or null when it cannot be read. */
export function nextRun(expr: string, from: Date): Date | null {
  const p = parseCron(expr);
  if (!p) return null;
  const t = new Date(from.getTime());
  t.setUTCSeconds(0, 0);
  for (let i = 0; i < 60 * 24 * 370; i++) {
    t.setUTCMinutes(t.getUTCMinutes() + 1);
    if (!p.month.has(t.getUTCMonth() + 1) || !p.hour.has(t.getUTCHours()) || !p.minute.has(t.getUTCMinutes())) continue;
    const domOk = p.dom.has(t.getUTCDate()), dowOk = p.dow.has(t.getUTCDay());
    const dayOk = p.domAny && p.dowAny ? true : p.domAny ? dowOk : p.dowAny ? domOk : domOk || dowOk;
    if (dayOk) return t;
  }
  return null;
}

/** How many times a schedule starts in a normal day (a weekly job counts as its weekly starts ÷ 7). */
export function runsPerDay(expr: string): number | null {
  const p = parseCron(expr);
  if (!p) return null;
  const perDay = p.minute.size * p.hour.size;
  if (p.domAny && p.dowAny) return perDay;
  if (p.domAny) return (perDay * [0, 1, 2, 3, 4, 5, 6].filter((d) => p.dow.has(d)).length) / 7;
  return null;
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const two = (n: number) => String(n).padStart(2, "0");

/** Plain-words frequency for the schedules this app uses; falls back to the raw schedule. */
export function describeSchedule(expr: string): string {
  const p = parseCron(expr);
  if (!p) return expr;
  const minutes = [...p.minute].sort((a, b) => a - b), hours = [...p.hour].sort((a, b) => a - b);
  const everyDay = p.domAny && p.dowAny;
  if (everyDay && hours.length === 24) {
    if (minutes.length === 60) return "Every minute";
    if (minutes.length === 1) return "Every hour";
    const gap = (minutes[1] ?? 0) - (minutes[0] ?? 0);
    return gap === 1 ? "Every minute" : `Every ${gap} minutes`;
  }
  if (minutes.length !== 1) return expr;
  const at = (h: number) => `${two(h)}:${two(minutes[0] ?? 0)} UTC`;
  if (everyDay && hours.length === 1) return `Every day at ${at(hours[0] ?? 0)}`;
  if (everyDay) return `${hours.length} times a day (${hours.map(at).join(", ")})`;
  if (p.domAny && hours.length === 1) {
    const days = [0, 1, 2, 3, 4, 5, 6].filter((d) => p.dow.has(d));
    if (days.length === 1) return `Every ${DAYS[days[0] ?? 0]} at ${at(hours[0] ?? 0)}`;
  }
  return expr;
}
