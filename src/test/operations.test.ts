import { describe, expect, it } from "vitest";
import {
  amountDue, buildMenuImportRowsFromSetup, cartTotal, cleanCart, cleanHours, freeByNight, freeSlots, moduleToolDefault, nextOrderStatus, nights, orderStatusLabel, stayTotal, weekdayOf, whatsappReminder, zonedToUtc,
} from "@/lib/operations";

const menu = [
  { id: "a", name: "Dosa", price: 80, is_available: true },
  { id: "b", name: "Idli", price: 40.5, is_available: true },
  { id: "c", name: "Thali", price: 200, is_available: false },
];

describe("business categories get matching tools", () => {
  it("restaurants get the menu, clinics bookings, hotels rooms, studios shoots", () => {
    expect(moduleToolDefault("food_beverage", "menu")).toBe(true);
    expect(moduleToolDefault("food_beverage", "bookings")).toBe(false);
    expect(moduleToolDefault("healthcare_wellness", "bookings")).toBe(true);
    expect(moduleToolDefault("travel_tourism", "rooms")).toBe(true);
    expect(moduleToolDefault("photography_videography", "shoots")).toBe(true);
    expect(moduleToolDefault("unknown_type", "menu")).toBe(false);
  });
});

describe("menu orders", () => {
  it("totals use menu prices and skip sold-out items", () => {
    const cart = cleanCart([{ id: "a", qty: 2 }, { id: "b", qty: 1 }, { id: "c", qty: 1 }, { id: "zz", qty: 3 }], menu);
    expect(cart).toEqual([{ id: "a", qty: 2 }, { id: "b", qty: 1 }]);
    expect(cartTotal(cart, menu)).toBe(200.5);
  });
  it("quantities are clamped to 1–50", () => {
    expect(cleanCart([{ id: "a", qty: 99 }], menu)).toEqual([{ id: "a", qty: 50 }]);
  });
  it("kitchen flow: takeaway skips served, finished orders have no next step", () => {
    expect(nextOrderStatus("placed", "dine_in")).toBe("accepted");
    expect(nextOrderStatus("ready", "dine_in")).toBe("served");
    expect(nextOrderStatus("ready", "takeaway")).toBe("completed");
    expect(nextOrderStatus("cancelled", "dine_in")).toBeNull();
  });
});

describe("bookings", () => {
  const base = {
    hours: cleanHours({ mon: [["09:00", "11:00"]] }),
    slotMinutes: 30, durationMin: 60, capacity: 1, leadHours: 0, maxDaysAhead: 30, tz: "Asia/Kolkata",
    now: new Date("2026-11-29T00:00:00Z"), busy: [] as { start_at: string; end_at: string }[],
  };
  it("converts India time to UTC", () => {
    expect(zonedToUtc("2026-11-30", 9 * 60, "Asia/Kolkata").toISOString()).toBe("2026-11-30T03:30:00.000Z");
    expect(weekdayOf("2026-11-30")).toBe("mon");
  });
  it("lists every slot from opening time that fits before closing", () => {
    expect(freeSlots({ ...base, date: "2026-11-30" })).toEqual(["2026-11-30T03:30:00.000Z", "2026-11-30T04:00:00.000Z", "2026-11-30T04:30:00.000Z"]);
  });
  it("closed days and full slots show nothing", () => {
    expect(freeSlots({ ...base, date: "2026-12-01" })).toEqual([]);
    const busy = [{ start_at: "2026-11-30T03:30:00.000Z", end_at: "2026-11-30T04:30:00.000Z" }];
    expect(freeSlots({ ...base, date: "2026-11-30", busy })).toEqual(["2026-11-30T04:30:00.000Z"]);
  });
  it("respects notice time", () => {
    expect(freeSlots({ ...base, date: "2026-11-30", now: new Date("2026-11-30T03:00:00Z"), leadHours: 1 })).toEqual(["2026-11-30T04:00:00.000Z", "2026-11-30T04:30:00.000Z"]);
  });
  it("rejects invalid opening hours", () => {
    expect(cleanHours({ mon: [["18:00", "09:00"], ["9am", "5pm"]], tue: [["10:00", "12:00"]] })).toEqual({ mon: [], tue: [["10:00", "12:00"]] });
  });
  it("WhatsApp reminder adds India code to 10-digit numbers", () => {
    expect(whatsappReminder("98765 43210", "Hi")).toBe("https://wa.me/919876543210?text=Hi");
    expect(whatsappReminder("123", "Hi")).toBeNull();
  });
});

describe("rooms", () => {
  it("nights and totals", () => {
    expect(nights("2026-12-01", "2026-12-04")).toBe(3);
    expect(stayTotal(2500, 2, "2026-12-01", "2026-12-04")).toBe(15000);
  });
  it("only confirmed and checked-in stays use rooms; check-out day is free", () => {
    const res = [
      { check_in: "2026-12-01", check_out: "2026-12-03", rooms: 2, status: "confirmed" },
      { check_in: "2026-12-02", check_out: "2026-12-03", rooms: 1, status: "enquiry" },
    ];
    expect(freeByNight(5, "2026-12-01", 3, res)).toEqual([3, 3, 5]);
  });
});

describe("photo shoots", () => {
  it("amount due is total minus payments", () => {
    expect(amountDue(50000, [{ amount: 10000 }, { amount: 15000.5 }])).toBe(24999.5);
  });
});

import { BUSINESS_TYPES } from "@/lib/business-types";
import { CATEGORY_MODULES } from "@/lib/operations";

describe("every business category has industry tools", () => {
  it("maps each supported business type to at least one module", () => {
    for (const t of BUSINESS_TYPES) expect(CATEGORY_MODULES[t.id]?.length ?? 0, t.id).toBeGreaterThan(0);
  });
});

describe("Copy from Business setup menu import", () => {
  it("imports every dish inside sub_services under its parent category and falls back only when empty", () => {
    const rows = buildMenuImportRowsFromSetup({
      businessId: "BIZ123",
      existingNames: ["Masala Dosa", "Already Added Dish"],
      startPosition: 2,
      setupServices: [
        {
          name: "South Indian Tiffins",
          description: "Steamed & crispy breakfast",
          service_category: "Veg",
          sub_services: ["Idli", "Masala Dosa", "Medu Vada", "Idli"],
        },
        {
          name: "Biryani & Rice",
          description: "Hyderabadi dum specialties",
          service_category: "Non-Veg",
          sub_services: ["Chicken Dum Biryani", "Mutton Haleem"],
        },
        {
          name: "Fresh Lime Soda",
          description: "Sweet or salted",
          service_category: "General",
          sub_services: [],
        },
      ],
    });
    expect(rows).toEqual([
      {
        business_id: "BIZ123",
        name: "Idli",
        category: "South Indian Tiffins",
        description: "",
        diet: "veg",
        price: 0,
        is_available: false,
        position: 2,
      },
      {
        business_id: "BIZ123",
        name: "Medu Vada",
        category: "South Indian Tiffins",
        description: "",
        diet: "veg",
        price: 0,
        is_available: false,
        position: 3,
      },
      {
        business_id: "BIZ123",
        name: "Chicken Dum Biryani",
        category: "Biryani & Rice",
        description: "",
        diet: "non_veg",
        price: 0,
        is_available: false,
        position: 4,
      },
      {
        business_id: "BIZ123",
        name: "Mutton Haleem",
        category: "Biryani & Rice",
        description: "",
        diet: "non_veg",
        price: 0,
        is_available: false,
        position: 5,
      },
      {
        business_id: "BIZ123",
        name: "Fresh Lime Soda",
        category: "",
        description: "Sweet or salted",
        diet: "",
        price: 0,
        is_available: false,
        position: 6,
      },
    ]);
  });

  it("localizes order status labels so non-food businesses show In Progress / Packing / Handed Over", () => {
    expect(orderStatusLabel("preparing", { businessType: "food_beverage" })).toBe("Preparing");
    expect(orderStatusLabel("served", { businessType: "food_beverage" })).toBe("Served");
    expect(orderStatusLabel("preparing", { businessType: "beauty_personal_care" })).toBe("In Progress");
    expect(orderStatusLabel("preparing", { businessType: "retail_ecommerce" })).toBe("Packing");
    expect(orderStatusLabel("served", { businessType: "beauty_personal_care" })).toBe("Handed Over");
  });
});
