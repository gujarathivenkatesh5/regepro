// Pure rules mirroring StampPass 1.4.2 (CardType.php, Challenge.php, CustomerImporter.php, LoyaltyService.php).
// Zero framework/DB imports — thoroughly unit-tested in src/test/stamppass-rules.test.ts.

export type SpinPrize = { title: string; weight: number; blank: boolean };
export type ChallengeLayout = "weeks" | "calendar" | "count" | "ring" | "stamps";
export type RestPeriod = "week" | "total";
export type StampStyle = "ink_seal" | "badge" | "postage";
export type BgPattern = "none" | "rings" | "grid" | "dots" | "stripes" | "waves";
export type EarnByMode = "visit" | "item" | "amount";

export const CHALLENGE_LAYOUTS: { id: ChallengeLayout; label: string }[] = [
  { id: "weeks", label: "Weekly grid" },
  { id: "calendar", label: "Calendar" },
  { id: "count", label: "Day counter" },
  { id: "ring", label: "Progress ring" },
  { id: "stamps", label: "Stamp circles" },
];

export const STAMP_STYLES: { id: StampStyle; label: string }[] = [
  { id: "ink_seal", label: "Ink seal" },
  { id: "badge", label: "Badge" },
  { id: "postage", label: "Postage stamp" },
];

export const BG_PATTERNS: { id: BgPattern; label: string }[] = [
  { id: "none", label: "Solid" },
  { id: "rings", label: "Rings" },
  { id: "grid", label: "Grid" },
  { id: "dots", label: "Dots" },
  { id: "stripes", label: "Stripes" },
  { id: "waves", label: "Waves" },
];

export const WEEKDAYS = [
  { id: 0, short: "Sun", label: "Sunday" },
  { id: 1, short: "Mon", label: "Monday" },
  { id: 2, short: "Tue", label: "Tuesday" },
  { id: 3, short: "Wed", label: "Wednesday" },
  { id: 4, short: "Thu", label: "Thursday" },
  { id: 5, short: "Fri", label: "Friday" },
  { id: 6, short: "Sat", label: "Saturday" },
] as const;

export const DEFAULT_SPIN_PRIZES: SpinPrize[] = [
  { title: "Free drink", weight: 10, blank: false },
  { title: "10% off today", weight: 40, blank: false },
  { title: "Better luck next time", weight: 50, blank: true },
];

export function isBlankPrize(prize: Partial<SpinPrize>): boolean {
  if (prize.blank === true) return true;
  return (prize.title ?? "").trim().toLowerCase() === "better luck next time";
}

/** Deterministic prize lookup from a uniform integer ticket in [1, totalWeight]. */
export function selectWeightedPrize(
  prizes: SpinPrize[],
  ticket: number,
): { index: number; prize: SpinPrize } {
  const valid = prizes.filter((p) => p.title.trim().length > 0 && p.weight > 0);
  if (valid.length === 0) throw new Error("Add at least one prize with a positive weight.");
  const total = valid.reduce((sum, p) => sum + p.weight, 0);
  let rem = ((((Math.floor(ticket) - 1) % total) + total) % total) + 1;
  for (let i = 0; i < valid.length; i++) {
    rem -= valid[i]!.weight;
    if (rem <= 0) return { index: i, prize: valid[i]! };
  }
  return { index: valid.length - 1, prize: valid[valid.length - 1]! };
}

export function prizeOddsPercent(prizes: SpinPrize[]): number[] {
  const total = prizes.reduce((sum, p) => sum + Math.max(0, p.weight), 0);
  if (total <= 0) return prizes.map(() => 0);
  return prizes.map((p) => Math.round((Math.max(0, p.weight) / total) * 1000) / 10);
}

/** Intermediate stamp treat check (e.g., treat at stamp 5 of 10). */
export function treatReachedForGain(opts: {
  beforeBalance: number;
  amount: number;
  stampsRequired: number;
  treatAt: number | null;
  treat: string | null;
}): string | null {
  const { beforeBalance, amount, stampsRequired, treatAt, treat } = opts;
  if (!treatAt || !treat?.trim() || amount < 1 || stampsRequired < 2) return null;
  for (let b = beforeBalance + 1; b <= beforeBalance + amount; b++) {
    if (b % stampsRequired === treatAt) return treat.trim();
  }
  return null;
}

/** Stamps earned for one counter action based on earn_by mode + double days. */
export function calculateStampsEarned(opts: {
  earnBy: EarnByMode;
  quantity: number;
  amountPaid: number;
  amountPerStamp: number;
  stampsPerVisit: number;
  doubleDays: number[];
  weekday: number;
}): { stamps: number; doubled: boolean } {
  const qty = Math.max(1, Math.min(10, Math.floor(opts.quantity || 1)));
  let base = qty * Math.max(1, opts.stampsPerVisit || 1);
  if (opts.earnBy === "item") base = qty;
  if (opts.earnBy === "amount") {
    const per = Math.max(0.01, opts.amountPerStamp || 100);
    base = Math.min(50, Math.floor(Math.max(0, opts.amountPaid) / per + 1e-9));
    if (base < 1) throw new Error(`Spend at least ${per} to earn 1 stamp.`);
  }
  const doubled = opts.doubleDays.includes(opts.weekday);
  return { stamps: doubled ? base * 2 : base, doubled };
}

export type ChallengeProgress = {
  start?: string;
  checked?: string;
  pending?: string;
  reminded?: string;
  finished?: boolean;
  log?: Record<string, "c" | "r">;
};

export type ChallengeRules = {
  days: number;
  restPer: RestPeriod;
  restDays: number;
  closedDays: number[];
};

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addDays(dateStr: string, delta: number): string {
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return isoDate(d);
}

function weekdayOf(dateStr: string): number {
  return new Date(`${dateStr}T00:00:00.000Z`).getUTCDay();
}

function mondayOfWeek(dateStr: string): string {
  const wd = weekdayOf(dateStr);
  const offset = wd === 0 ? -6 : 1 - wd;
  return addDays(dateStr, offset);
}

export function restDaysRemaining(
  rules: ChallengeRules,
  progress: ChallengeProgress,
  dateStr: string,
): number {
  const entries = Object.entries(progress.log ?? {}).filter(([, kind]) => kind === "r");
  const used =
    rules.restPer === "week"
      ? (() => {
          const mon = mondayOfWeek(dateStr);
          const sun = addDays(mon, 6);
          return entries.filter(([dt]) => dt >= mon && dt <= sun).length;
        })()
      : entries.length;
  return Math.max(0, rules.restDays - used);
}

/**
 * Catch up a challenge card through yesterday:
 * - Closed weekdays never count and never break a streak.
 * - Missed open days consume rest days; once exhausted, streak resets to 0.
 */
export function reviewChallengeStreak(opts: {
  rules: ChallengeRules;
  progress: ChallengeProgress;
  balance: number;
  todayStr: string;
}): { progress: ChallengeProgress; balance: number; lostStreak: number } {
  const { rules, balance, todayStr } = opts;
  const p: ChallengeProgress = {
    ...opts.progress,
    log: { ...(opts.progress.log ?? {}) },
  };
  if (!p.start || balance < 1 || balance >= rules.days)
    return { progress: p, balance, lostStreak: 0 };

  let day = p.checked ?? p.start;
  let guard = 0;
  while (day < todayStr && guard < 180) {
    guard++;
    p.checked = day;
    const isClosed = rules.closedDays.includes(weekdayOf(day));
    const hasLog = !!p.log?.[day];
    const isPending = p.pending === day;
    if (!hasLog && !isClosed && !isPending) {
      if (restDaysRemaining(rules, p, day) > 0) {
        p.log![day] = "r";
      } else {
        return {
          progress: { finished: Boolean(p.finished) },
          balance: 0,
          lostStreak: balance,
        };
      }
    }
    day = addDays(day, 1);
  }
  return { progress: p, balance, lostStreak: 0 };
}

export function streakEndsTonight(opts: {
  rules: ChallengeRules;
  progress: ChallengeProgress;
  balance: number;
  todayStr: string;
}): boolean {
  const { rules, progress, balance, todayStr } = opts;
  if (balance <= 0 || balance >= rules.days) return false;
  if (progress.log?.[todayStr] === "c" || progress.pending === todayStr) return false;
  if (rules.closedDays.includes(weekdayOf(todayStr))) return false;
  return restDaysRemaining(rules, progress, todayStr) < 1;
}

export type ChallengeCellKind = "c" | "r" | "w" | "x" | "t" | "e";

export function buildChallengeCells(opts: {
  rules: ChallengeRules;
  progress: ChallengeProgress;
  todayStr: string;
}): ChallengeCellKind[] {
  const { rules, progress, todayStr } = opts;
  const cells: ChallengeCellKind[] = [];
  let day = progress.start ?? todayStr;
  while (day <= todayStr && cells.length < 120) {
    const logged = progress.log?.[day];
    if (logged === "c" || logged === "r") cells.push(logged);
    else if (progress.pending === day) cells.push("w");
    else if (rules.closedDays.includes(weekdayOf(day))) cells.push("x");
    else if (day === todayStr) cells.push("t");
    else cells.push("r");
    day = addDays(day, 1);
  }
  while (cells.length < Math.min(rules.days, 60)) cells.push("e");
  return cells;
}

/** Quiet hours guard (wraps midnight, e.g. 21:00 to 08:00). */
export function isQuietHour(hour: number, startHour: number, endHour: number): boolean {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  if (startHour === endHour) return false;
  if (startHour < endHour) return h >= startHour && h < endHour;
  return h >= startHour || h < endHour;
}

/** CSV column auto-guessing matching StampPass CustomerImporter.php */
const CSV_ALIASES: Record<"name" | "email" | "phone" | "birthday" | "balance", string[]> = {
  name: ["name", "full name", "customer name", "customer", "first name", "nombre", "nom", "nome"],
  email: ["email", "e-mail", "email address", "mail", "correo"],
  phone: [
    "phone",
    "phone number",
    "mobile",
    "mobile number",
    "telephone",
    "tel",
    "whatsapp",
    "telefono",
  ],
  birthday: ["birthday", "birth date", "date of birth", "dob", "birthdate"],
  balance: ["balance", "stamps", "points", "visits", "credits"],
};

export function guessCsvMapping(
  headings: string[],
  sampleRows: readonly string[][] = [],
): Record<"name" | "email" | "phone" | "birthday" | "balance", number | null> {
  const norm = headings.map((h) =>
    h
      .replace(/^\uFEFF/, "")
      .trim()
      .toLowerCase(),
  );
  const find = (keys: string[]) => {
    for (const k of keys) {
      const idx = norm.indexOf(k);
      if (idx >= 0) return idx;
    }
    return null;
  };
  const out: Record<"name" | "email" | "phone" | "birthday" | "balance", number | null> = {
    name: find(CSV_ALIASES.name),
    email: find(CSV_ALIASES.email),
    phone: find(CSV_ALIASES.phone),
    birthday: find(CSV_ALIASES.birthday),
    balance: find(CSV_ALIASES.balance),
  };
  // Content-based auto-assignment fallback when headers are unfamiliar or missing.
  if (sampleRows.length > 0) {
    const cols = Math.max(headings.length, ...sampleRows.slice(0, 40).map((r) => r.length));
    const slice = sampleRows.slice(0, 60);
    const used = new Set(Object.values(out).filter((v): v is number => v !== null));
    for (let ci = 0; ci < cols; ci++) {
      if (used.has(ci)) continue;
      const vals = slice.map((r) => (r[ci] ?? "").trim()).filter((v) => v && !/^(-+|n\/?a|null)$/i.test(v));
      if (!vals.length) continue;
      const ratio = (fn: (s: string) => boolean) => vals.filter(fn).length / vals.length;
      if (out.email === null && ratio((v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) >= 0.5) {
        out.email = ci;
        used.add(ci);
      } else if (out.phone === null && ratio((v) => /^\+?\d[\d\s().-]{6,20}$/.test(v) && v.replace(/\D/g, "").length >= 7) >= 0.5) {
        out.phone = ci;
        used.add(ci);
      } else if (out.birthday === null && ratio((v) => /^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}$/.test(v)) >= 0.5) {
        out.birthday = ci;
        used.add(ci);
      } else if (out.balance === null && ratio((v) => /^\d{1,5}$/.test(v)) >= 0.6) {
        out.balance = ci;
        used.add(ci);
      }
    }
    if (out.name === null) {
      for (let ci = 0; ci < cols; ci++) {
        if (used.has(ci)) continue;
        const vals = slice.map((r) => (r[ci] ?? "").trim()).filter((v) => v && !/^(-+|n\/?a|null)$/i.test(v));
        if (vals.length > 0 && vals.some((v) => /\p{L}/u.test(v))) {
          out.name = ci;
          break;
        }
      }
    }
  }
  return out;
}

export function parseCsvText(raw: string): {
  separator: string;
  headings: string[];
  rows: string[][];
} {
  const cleaned = raw.replace(/^\uFEFF/, "");
  const firstLine = cleaned.split(/\r?\n/, 1)[0] ?? "";
  const separator =
    [",", ";", "\t"].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0] ??
    ",";
  const allRows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i]!;
    const next = cleaned[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === separator) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && next === "\n") i++;
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) allRows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) allRows.push(row);

  return {
    separator,
    headings: allRows[0] ?? [],
    rows: allRows.slice(1),
  };
}

export function parseWholeBalance(text: string): number {
  const stripped = text
    .trim()
    .replace(/[.,]\d{1,2}$/, "")
    .replace(/\D/g, "");
  const n = Number(stripped);
  return Number.isFinite(n) && n > 0 ? Math.min(1_000_000, Math.floor(n)) : 0;
}

export function generateLoyaltyCode(len = 8): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  const bytes = new Uint8Array(len);
  globalThis.crypto.getRandomValues(bytes);
  for (let i = 0; i < len; i++) out += chars[bytes[i]! % chars.length]!;
  return out;
}
