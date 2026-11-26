// Attendance insights: spots patterns for a person to review. Nothing here changes pay or attendance;
// every item is a suggestion (tests: src/test/attendance-insights.test.ts).

export type AttRow = { id: string; staff_id: string; work_date: string; check_in_at: string | null; check_out_at: string | null; in_lat: number | null; in_lng: number | null; out_lat: number | null; out_lng: number | null; flags: string[] | null };
export type Insight = { staff_id: string; kind: "missing_checkout" | "repeated_late" | "impossible_travel" | "far_from_site" | "very_long_day"; detail: string; dates: string[] };

function km(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371; const r = (d: number) => (d * Math.PI) / 180;
  const x = Math.sin(r(bLat - aLat) / 2) ** 2 + Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(r(bLng - aLng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

export function attendanceInsights(rows: AttRow[], today: string, lateThreshold = 3): Insight[] {
  const out: Insight[] = [];
  const byStaff = new Map<string, AttRow[]>();
  for (const r of rows) byStaff.set(r.staff_id, [...(byStaff.get(r.staff_id) ?? []), r]);
  for (const [staff, list] of byStaff) {
    const missing = list.filter((r) => r.check_in_at && !r.check_out_at && r.work_date < today).map((r) => r.work_date);
    if (missing.length) out.push({ staff_id: staff, kind: "missing_checkout", detail: `${missing.length} day(s) checked in but never checked out`, dates: missing });
    const late = list.filter((r) => (r.flags ?? []).includes("late")).map((r) => r.work_date);
    if (late.length >= lateThreshold) out.push({ staff_id: staff, kind: "repeated_late", detail: `Late ${late.length} times in this period`, dates: late });
    const far = list.filter((r) => (r.flags ?? []).some((f) => f.startsWith("outside") || f === "far")).map((r) => r.work_date);
    if (far.length) out.push({ staff_id: staff, kind: "far_from_site", detail: `${far.length} check-in(s) away from the workplace location`, dates: far });
    const travel: string[] = []; const long: string[] = [];
    for (const r of list) {
      if (r.check_in_at && r.check_out_at) {
        const hours = (Date.parse(r.check_out_at) - Date.parse(r.check_in_at)) / 3_600_000;
        if (hours > 14) long.push(r.work_date);
        if (r.in_lat != null && r.in_lng != null && r.out_lat != null && r.out_lng != null && hours > 0) {
          const speed = km(r.in_lat, r.in_lng, r.out_lat, r.out_lng) / hours;
          if (speed > 150 && km(r.in_lat, r.in_lng, r.out_lat, r.out_lng) > 20) travel.push(r.work_date);
        }
      }
    }
    if (travel.length) out.push({ staff_id: staff, kind: "impossible_travel", detail: "Check-in and check-out places are too far apart for the time between them", dates: travel });
    if (long.length) out.push({ staff_id: staff, kind: "very_long_day", detail: `${long.length} day(s) over 14 hours — maybe a forgotten check-out`, dates: long });
  }
  return out;
}
