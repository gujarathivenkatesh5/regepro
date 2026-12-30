// Pure rules for scan-only location-locked staff attendance, break timers,
// punctuality streaks, and policy serialization. Zero DB/framework dependencies.
// Covered by src/test/attendance-premises.test.ts.
import { z } from "zod";

export const MIN_GPS_ACCURACY_METERS = 30;
export const MAX_GPS_ACCURACY_METERS = 250;
export const DEFAULT_GPS_ACCURACY_METERS = 150;
export const MAX_ATTENDANCE_REVIEW_NOTE_LEN = 300;

export const attendanceSecurityPolicySchema = z.object({
  scanOnlyCheckIn: z.boolean().default(true),
  scanOnlyCheckOut: z.boolean().default(true),
  allowQrScan: z.boolean().default(true),
  allowNfcScan: z.boolean().default(true),
  breakTrackingEnabled: z.boolean().default(true),
  maxGpsAccuracyMeters: z
    .number()
    .int()
    .min(MIN_GPS_ACCURACY_METERS)
    .max(MAX_GPS_ACCURACY_METERS)
    .default(DEFAULT_GPS_ACCURACY_METERS),
});

export type AttendanceSecurityPolicy = z.infer<typeof attendanceSecurityPolicySchema>;

export const DEFAULT_ATTENDANCE_POLICY: AttendanceSecurityPolicy = {
  scanOnlyCheckIn: true,
  scanOnlyCheckOut: true,
  allowQrScan: true,
  allowNfcScan: true,
  breakTrackingEnabled: true,
  maxGpsAccuracyMeters: DEFAULT_GPS_ACCURACY_METERS,
};

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

export function clampGpsAccuracyMeters(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return DEFAULT_GPS_ACCURACY_METERS;
  return Math.round(
    Math.min(MAX_GPS_ACCURACY_METERS, Math.max(MIN_GPS_ACCURACY_METERS, n)),
  );
}

export function normalizeAttendancePolicy(
  raw: Partial<Record<keyof AttendanceSecurityPolicy, unknown>> | null | undefined,
): AttendanceSecurityPolicy {
  if (!raw || !isPlainRecord(raw)) return { ...DEFAULT_ATTENDANCE_POLICY };
  return {
    scanOnlyCheckIn:
      typeof raw.scanOnlyCheckIn === "boolean"
        ? raw.scanOnlyCheckIn
        : DEFAULT_ATTENDANCE_POLICY.scanOnlyCheckIn,
    scanOnlyCheckOut:
      typeof raw.scanOnlyCheckOut === "boolean"
        ? raw.scanOnlyCheckOut
        : DEFAULT_ATTENDANCE_POLICY.scanOnlyCheckOut,
    allowQrScan:
      typeof raw.allowQrScan === "boolean"
        ? raw.allowQrScan
        : DEFAULT_ATTENDANCE_POLICY.allowQrScan,
    allowNfcScan:
      typeof raw.allowNfcScan === "boolean"
        ? raw.allowNfcScan
        : DEFAULT_ATTENDANCE_POLICY.allowNfcScan,
    breakTrackingEnabled:
      typeof raw.breakTrackingEnabled === "boolean"
        ? raw.breakTrackingEnabled
        : DEFAULT_ATTENDANCE_POLICY.breakTrackingEnabled,
    maxGpsAccuracyMeters:
      raw.maxGpsAccuracyMeters !== undefined &&
      raw.maxGpsAccuracyMeters !== null &&
      typeof raw.maxGpsAccuracyMeters !== "boolean"
        ? clampGpsAccuracyMeters(raw.maxGpsAccuracyMeters)
        : DEFAULT_ATTENDANCE_POLICY.maxGpsAccuracyMeters,
  };
}

/**
 * Reads `_attendance_policy` from `business_feature_configs.custom_terminology`.
 * Defaults to strict scan-only check-in and check-out when unconfigured.
 */
export function parseAttendancePolicy(customTerminology: unknown): AttendanceSecurityPolicy {
  if (!isPlainRecord(customTerminology)) return { ...DEFAULT_ATTENDANCE_POLICY };
  return normalizeAttendancePolicy(
    customTerminology["_attendance_policy"] as
      | Partial<Record<keyof AttendanceSecurityPolicy, unknown>>
      | undefined,
  );
}

/**
 * Merges `_attendance_policy` into an existing `custom_terminology` JSON object
 * while preserving unrelated keys such as `_premises_radius_m`.
 */
export function mergeAttendancePolicyTerminology(
  existingTerm: unknown,
  policy: Partial<AttendanceSecurityPolicy> | AttendanceSecurityPolicy,
): Record<string, unknown> {
  const base = isPlainRecord(existingTerm) ? { ...existingTerm } : {};
  const current = parseAttendancePolicy(base);
  const nextPolicy = normalizeAttendancePolicy({ ...current, ...policy });
  return {
    ...base,
    _attendance_policy: nextPolicy,
  };
}

export interface AttendanceBreakInterval {
  startedAt: string;
  endedAt?: string | null | undefined;
}

export interface ShiftTimerSummary {
  elapsedMinutes: number;
  breakMinutes: number;
  netWorkedMinutes: number;
  activeBreakStartedAt: string | null;
  formattedElapsed: string;
  formattedNet: string;
}

export function formatDurationHms(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, "0")}h ${String(m).padStart(2, "0")}m ${String(s).padStart(2, "0")}s`;
}

/**
 * Computes elapsed shift duration, deducted break duration (both completed and active breaks),
 * net worked time, and `02h 14m 08s`-formatted live strings.
 */
export function calculateShiftTimerSummary(input: {
  checkInAt: string | null | undefined;
  checkOutAt?: string | null | undefined;
  breaks?: readonly AttendanceBreakInterval[] | null | undefined;
  nowMs?: number | undefined;
}): ShiftTimerSummary {
  const empty: ShiftTimerSummary = {
    elapsedMinutes: 0,
    breakMinutes: 0,
    netWorkedMinutes: 0,
    activeBreakStartedAt: null,
    formattedElapsed: "00h 00m 00s",
    formattedNet: "00h 00m 00s",
  };
  if (!input.checkInAt) return empty;
  const startMs = Date.parse(input.checkInAt);
  if (!Number.isFinite(startMs)) return empty;

  const fallbackNow =
    typeof input.nowMs === "number" && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
  const parsedOut = input.checkOutAt ? Date.parse(input.checkOutAt) : NaN;
  const hasCheckout = Number.isFinite(parsedOut);
  const endMs = hasCheckout ? parsedOut : fallbackNow;
  if (!Number.isFinite(endMs) || endMs <= startMs) return empty;

  const elapsedMs = Math.max(0, endMs - startMs);
  const intervals: Array<[number, number]> = [];
  let activeBreakStartedAt: string | null = null;

  for (const b of input.breaks ?? []) {
    if (!b?.startedAt) continue;
    const bStart = Date.parse(b.startedAt);
    if (!Number.isFinite(bStart)) continue;
    const bEndParsed = b.endedAt ? Date.parse(b.endedAt) : NaN;
    const isOpen = !Number.isFinite(bEndParsed);
    if (isOpen && !hasCheckout) {
      activeBreakStartedAt = b.startedAt;
    }
    const rawEnd = isOpen ? endMs : bEndParsed;
    const clampedStart = Math.max(startMs, bStart);
    const clampedEnd = Math.min(endMs, rawEnd);
    if (clampedEnd > clampedStart) {
      intervals.push([clampedStart, clampedEnd]);
    }
  }

  intervals.sort((a, b) => a[0] - b[0]);
  let breakMs = 0;
  let curStart = -1;
  let curEnd = -1;
  for (const [s, e] of intervals) {
    if (s > curEnd) {
      if (curEnd > curStart) breakMs += curEnd - curStart;
      curStart = s;
      curEnd = e;
    } else if (e > curEnd) {
      curEnd = e;
    }
  }
  if (curEnd > curStart) breakMs += curEnd - curStart;

  const netMs = Math.max(0, elapsedMs - breakMs);
  return {
    elapsedMinutes: Math.floor(elapsedMs / 60_000),
    breakMinutes: Math.floor(breakMs / 60_000),
    netWorkedMinutes: Math.floor(netMs / 60_000),
    activeBreakStartedAt,
    formattedElapsed: formatDurationHms(elapsedMs),
    formattedNet: formatDurationHms(netMs),
  };
}

export interface StreakRecordInput {
  work_date: string;
  flags?: readonly string[] | null | undefined;
  review_status?: string | null | undefined;
  check_in_at?: string | null | undefined;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function prevIsoDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d) - 86_400_000).toISOString().slice(0, 10);
}

/**
 * Counts consecutive valid non-late / non-rejected work days backwards
 * starting from `today` (or from `yesterday` if today has no entry yet).
 */
export function calculatePunctualityStreak(
  records: readonly StreakRecordInput[],
  today: string,
): number {
  if (!ISO_DATE_RE.test(today)) return 0;
  const dayValidity = new Map<string, boolean>();
  for (const r of records) {
    if (!r?.work_date || !ISO_DATE_RE.test(r.work_date) || r.work_date > today) continue;
    const isValid =
      r.review_status !== "rejected" &&
      !(r.flags ?? []).includes("late") &&
      r.check_in_at !== null;
    const prev = dayValidity.get(r.work_date);
    dayValidity.set(r.work_date, prev === undefined ? isValid : prev && isValid);
  }

  let cursor: string;
  if (dayValidity.has(today)) {
    if (!dayValidity.get(today)) return 0;
    cursor = today;
  } else {
    const yesterday = prevIsoDate(today);
    if (!dayValidity.get(yesterday)) return 0;
    cursor = yesterday;
  }

  let streak = 0;
  while (dayValidity.get(cursor) === true) {
    streak += 1;
    cursor = prevIsoDate(cursor);
  }
  return streak;
}

/**
 * Appends a concise break/verification note to `attendance_records.review_note`
 * while strictly respecting Postgres `CHECK (char_length(review_note) <= 300)`
 * and preserving existing manager approval/rejection notes.
 */
export function appendBreakNote(
  existingNote: string | null | undefined,
  addition: string,
): string {
  const base = (existingNote ?? "").trim().replace(/;+\s*$/, "");
  const add = addition.trim();
  if (!add) return base.slice(0, MAX_ATTENDANCE_REVIEW_NOTE_LEN);
  if (!base) return add.slice(0, MAX_ATTENDANCE_REVIEW_NOTE_LEN);

  const combined = `${base}; ${add}`;
  if (combined.length <= MAX_ATTENDANCE_REVIEW_NOTE_LEN) return combined;
  if (add.length >= MAX_ATTENDANCE_REVIEW_NOTE_LEN) {
    return add.slice(0, MAX_ATTENDANCE_REVIEW_NOTE_LEN);
  }
  const maxBaseLen = MAX_ATTENDANCE_REVIEW_NOTE_LEN - 2 - add.length;
  if (maxBaseLen <= 0) return add.slice(0, MAX_ATTENDANCE_REVIEW_NOTE_LEN);
  const clippedBase = base.slice(0, maxBaseLen).replace(/[\s;]+$/, "");
  return clippedBase ? `${clippedBase}; ${add}` : add.slice(0, MAX_ATTENDANCE_REVIEW_NOTE_LEN);
}

export function localClockHhmm(timeZone: string, at: Date): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hourCycle: "h23",
      hour: "2-digit",
      minute: "2-digit",
    }).format(at);
  } catch {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "UTC",
      hourCycle: "h23",
      hour: "2-digit",
      minute: "2-digit",
    }).format(at);
  }
}

export function localTimeToIso(workDate: string, hhmm: string, timeZone: string): string {
  if (!ISO_DATE_RE.test(workDate) || !/^\d{2}:\d{2}$/.test(hhmm)) {
    return new Date().toISOString();
  }
  const guess = new Date(`${workDate}T${hhmm}:00Z`);
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).formatToParts(guess);
    const g = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    const asLocal = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"));
    return new Date(guess.getTime() - (asLocal - guess.getTime())).toISOString();
  } catch {
    return guess.toISOString();
  }
}

export interface ParsedBreakDayState {
  activeBreakStartedAt: string | null;
  breaks: Array<{ startedAt: string; endedAt: string }>;
}

/**
 * Fallback parser reconstructing today's break intervals from `[Break HH:MM]` /
 * `[Break HH:MM-HH:MM]` markers inside `attendance_records.review_note` when Redis
 * is not configured.
 */
export function parseBreakNoteFallback(
  reviewNote: string | null | undefined,
  workDate: string,
  timeZone: string,
): ParsedBreakDayState {
  const note = reviewNote ?? "";
  if (!note) return { activeBreakStartedAt: null, breaks: [] };

  const completed: Array<{ startedAt: string; endedAt: string }> = [];
  let activeStart: string | null = null;
  const re = /\[Break\s+(\d{2}:\d{2})(?:-(\d{2}:\d{2}))?\]/g;
  let match: RegExpExecArray | null = null;

  while ((match = re.exec(note)) !== null) {
    const startHhmm = match[1];
    const endHhmm = match[2];
    if (!startHhmm) continue;
    const startIso = localTimeToIso(workDate, startHhmm, timeZone);
    if (endHhmm) {
      const endIso = localTimeToIso(workDate, endHhmm, timeZone);
      completed.push({ startedAt: startIso, endedAt: endIso });
      if (activeStart === startIso) activeStart = null;
    } else {
      activeStart = startIso;
    }
  }

  return { activeBreakStartedAt: activeStart, breaks: completed };
}
