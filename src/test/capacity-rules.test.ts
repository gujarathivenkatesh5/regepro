import { describe, expect, it } from "vitest";
import { bookingFits, guestsBooked, hoursFor, isBlocked, placesLeft, slotCapacity } from "@/lib/capacity-rules";

const page = { open_hours: { "1": ["12:00", "23:00"] as [string, string] }, venue_capacity: 40, slot_capacity: { "12:00": 30, "12:30": 35 }, special_days: [{ day: "2026-12-31", closed: false, open: "18:00", close: "23:59", capacity: 80 }, { day: "2026-12-25", closed: true, open: null, close: null, capacity: null }] };

describe("slot capacity", () => {
  it("uses the per-time limit, then the venue capacity", () => {
    expect(slotCapacity(page, "2026-11-30", "12:00")).toBe(30);
    expect(slotCapacity(page, "2026-11-30", "12:30")).toBe(35);
    expect(slotCapacity(page, "2026-11-30", "13:00")).toBe(40);
  });
  it("special day capacity wins", () => { expect(slotCapacity(page, "2026-12-31", "12:00")).toBe(80); });
  it("special days change or close the hours", () => {
    expect(hoursFor(page, "2026-12-31", 4)).toEqual(["18:00", "23:59"]);
    expect(hoursFor(page, "2026-12-25", 5)).toBeNull();
    expect(hoursFor(page, "2026-11-30", 1)).toEqual(["12:00", "23:00"]);
  });
});

describe("overbooking", () => {
  const t = (h: string) => Date.parse(`2026-11-30T${h}:00Z`);
  const load = [{ starts_at: "2026-11-30T12:00:00Z", ends_at: "2026-11-30T13:30:00Z", guests: 28 }];
  it("counts overlapping guests including the buffer", () => {
    expect(guestsBooked(load, t("12:00"), t("13:30"), 0)).toBe(28);
    expect(guestsBooked(load, t("13:30"), t("15:00"), 0)).toBe(0);
    expect(guestsBooked(load, t("13:30"), t("15:00"), 15)).toBe(28);
  });
  it("refuses a booking that would exceed the slot (30 at 12:00 with 28 booked)", () => {
    expect(bookingFits({ capacity: 30, booked: 28, guests: 3, maxGuests: 20, blocked: false }).ok).toBe(false);
    expect(bookingFits({ capacity: 30, booked: 28, guests: 2, maxGuests: 20, blocked: false }).ok).toBe(true);
    expect(placesLeft(30, 32)).toBe(0);
  });
  it("max guests per booking and blocked periods", () => {
    expect(bookingFits({ capacity: null, booked: 0, guests: 21, maxGuests: 20, blocked: false }).ok).toBe(false);
    expect(bookingFits({ capacity: null, booked: 0, guests: 2, maxGuests: 20, blocked: true }).ok).toBe(false);
    expect(isBlocked([{ starts_at: "2026-11-30T18:00:00Z", ends_at: "2026-11-30T22:00:00Z" }], t("19:00"), t("20:00"))).toBe(true);
  });
  it("manager override needs a reason", () => {
    expect(bookingFits({ capacity: 30, booked: 30, guests: 4, maxGuests: 20, blocked: false, override: { reason: "" } }).ok).toBe(false);
    expect(bookingFits({ capacity: 30, booked: 30, guests: 4, maxGuests: 20, blocked: false, override: { reason: "VIP table" } }).ok).toBe(true);
  });
});
