/** Sunrise and sunset from real coordinates (standard sunrise equation, about ±2 minutes). Never guessed. */
export type SunTimes = { sunrise: Date | null; sunset: Date | null; polar: "day" | "night" | null };

const RAD = Math.PI / 180;
const toDate = (jd: number) => new Date((jd - 2440587.5) * 86400000);

/** `day` is a calendar date "YYYY-MM-DD" in the location's own time zone. */
export function sunTimes(day: string, latitude: number, longitude: number): SunTimes {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return { sunrise: null, sunset: null, polar: null };
  const n = Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12) / 86400000 + 2440587.5 - 2451545);
  const jStar = n - longitude / 360;
  const M = ((357.5291 + 0.98560028 * jStar) % 360 + 360) % 360;
  const C = 1.9148 * Math.sin(M * RAD) + 0.02 * Math.sin(2 * M * RAD) + 0.0003 * Math.sin(3 * M * RAD);
  const lambda = (M + C + 180 + 102.9372) % 360;
  const transit = 2451545 + jStar + 0.0053 * Math.sin(M * RAD) - 0.0069 * Math.sin(2 * lambda * RAD);
  const sinDec = Math.sin(lambda * RAD) * Math.sin(23.4397 * RAD);
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosW = (Math.sin(-0.833 * RAD) - Math.sin(latitude * RAD) * sinDec) / (Math.cos(latitude * RAD) * cosDec);
  if (cosW < -1) return { sunrise: null, sunset: null, polar: "day" };
  if (cosW > 1) return { sunrise: null, sunset: null, polar: "night" };
  const w = Math.acos(cosW) / RAD / 360;
  return { sunrise: toDate(transit - w), sunset: toDate(transit + w), polar: null };
}

/** Today's calendar date in a time zone, e.g. "2026-12-06". */
export function localDay(timeZone: string, now = new Date()): string {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now); }
  catch { return now.toISOString().slice(0, 10); }
}

export function formatLocalTime(date: Date | null, timeZone: string): string {
  if (!date) return "—";
  try { return new Intl.DateTimeFormat("en", { timeZone, hour: "2-digit", minute: "2-digit", hour12: true }).format(date); }
  catch { return date.toISOString().slice(11, 16) + " UTC"; }
}

/** Current UTC offset of a time zone, e.g. "UTC+05:30" (follows daylight saving). */
export function utcOffset(timeZone: string, now = new Date()): string {
  try {
    const part = new Intl.DateTimeFormat("en", { timeZone, timeZoneName: "longOffset" }).formatToParts(now).find((p) => p.type === "timeZoneName")?.value ?? "";
    return part === "GMT" ? "UTC+00:00" : part.replace("GMT", "UTC");
  } catch { return ""; }
}
