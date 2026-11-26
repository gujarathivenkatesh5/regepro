// Booking capacity rules (mirrors the database trigger `appointments_check` and `slot_capacity_for`).
// Tested in src/test/capacity-rules.test.ts.
export type SpecialDay = { day: string; closed: boolean; open: string | null; close: string | null; capacity: number | null };
export type CapacityPage = {
  open_hours: Record<string, [string, string]>; venue_capacity: number | null; slot_capacity: Record<string, number>;
  special_days: SpecialDay[]; blocks: { starts_at: string; ends_at: string }[]; buffer_minutes: number; capacity_mode: "resource" | "guests";
};
export type Load = { starts_at: string; ends_at: string; guests: number };

/** Opening hours for a date: a special day overrides the weekly hours; closed → null. */
export function hoursFor(page: Pick<CapacityPage, "open_hours" | "special_days">, date: string, weekday: number): [string, string] | null {
  const sd = page.special_days.find((d) => d.day === date);
  if (sd?.closed) return null;
  if (sd?.open && sd.close) return [sd.open, sd.close];
  return page.open_hours[String(weekday)] ?? null;
}

/** Guest capacity for a start time: special-day capacity > per-time limit > venue capacity; null = no limit. */
export function slotCapacity(page: Pick<CapacityPage, "venue_capacity" | "slot_capacity" | "special_days">, date: string, time: string): number | null {
  const sd = page.special_days.find((d) => d.day === date);
  if (sd && sd.capacity != null) return sd.capacity;
  const v = page.slot_capacity[time];
  if (typeof v === "number" && Number.isFinite(v)) return v;
  return page.venue_capacity;
}

export function usesGuestCapacity(page: Pick<CapacityPage, "capacity_mode" | "venue_capacity">): boolean {
  return page.capacity_mode === "guests" || page.venue_capacity != null;
}

export function isBlocked(blocks: CapacityPage["blocks"], start: number, end: number): boolean {
  return blocks.some((b) => Date.parse(b.starts_at) < end && Date.parse(b.ends_at) > start);
}

/** Guests already booked that overlap [start, end), with the buffer added around existing bookings. */
export function guestsBooked(load: Load[], start: number, end: number, bufferMinutes: number): number {
  const buf = bufferMinutes * 60_000;
  return load.filter((l) => Date.parse(l.starts_at) - buf < end && Date.parse(l.ends_at) + buf > start).reduce((s, l) => s + l.guests, 0);
}

/** Places left for a new booking; null when there is no limit. Never negative. */
export function placesLeft(capacity: number | null, booked: number): number | null {
  return capacity == null ? null : Math.max(0, capacity - booked);
}

/** Whether a booking fits: blocked times never fit; a manager override with a reason always fits. */
export function bookingFits(input: { capacity: number | null; booked: number; guests: number; maxGuests: number; blocked: boolean; override?: { reason: string } | null }): { ok: boolean; reason?: string } {
  if (input.override) return input.override.reason.trim() ? { ok: true } : { ok: false, reason: "Give a reason to override" };
  if (input.blocked) return { ok: false, reason: "That time is blocked" };
  if (input.guests < 1 || input.guests > input.maxGuests) return { ok: false, reason: `At most ${input.maxGuests} guests per booking` };
  if (input.capacity != null && input.booked + input.guests > input.capacity) return { ok: false, reason: `Only ${Math.max(0, input.capacity - input.booked)} places left` };
  return { ok: true };
}
