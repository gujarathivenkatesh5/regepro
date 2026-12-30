import { describe, expect, it } from "vitest";
import {
  CAPABILITY_DEFS,
  hasCapability,
  isModuleAllowedForIndustry,
  resolveAllowedModules,
  validateCapabilityActivation,
} from "@/lib/industry-capabilities";

describe("industry-capabilities", () => {
  it("strictly blocks KOT, BOT, tables, reservations, and recipes for Photography studios", () => {
    expect(isModuleAllowedForIndustry("kds_kot", "photography_videography")).toBe(false);
    expect(isModuleAllowedForIndustry("kds_bot", "photography_videography")).toBe(false);
    expect(isModuleAllowedForIndustry("pos_floor", "photography_videography")).toBe(false);
    expect(isModuleAllowedForIndustry("runner_pass", "photography_videography")).toBe(false);
    expect(isModuleAllowedForIndustry("reservations", "photography_videography")).toBe(false);
    expect(isModuleAllowedForIndustry("recipes_reports", "photography_videography")).toBe(false);
    // Universal commerce/dispatch modules are no longer hard-locked behind food_tables.
    expect(isModuleAllowedForIndustry("orders", "retail_ecommerce")).toBe(true);
    expect(isModuleAllowedForIndustry("dispatch_board", "rentals_leasing")).toBe(true);
    // Even with a rogue override, food-only capabilities stay blocked for Photography!
    expect(
      isModuleAllowedForIndustry("kds_kot", "photography_videography", { food_kot: true }),
    ).toBe(false);
    // Photography DOES receive shoots, equipment assets, and projects!
    expect(isModuleAllowedForIndustry("shoots", "photography_videography")).toBe(true);
    expect(isModuleAllowedForIndustry("universal_workspace", "photography_videography")).toBe(true);
    expect(isModuleAllowedForIndustry("projects", "photography_videography")).toBe(true);
  });

  it("enables full KOT, BOT, tables, POS, reservations, and recipes for Restaurants", () => {
    expect(isModuleAllowedForIndustry("kds_kot", "food_beverage")).toBe(true);
    expect(isModuleAllowedForIndustry("kds_bot", "food_beverage")).toBe(true);
    expect(isModuleAllowedForIndustry("pos_floor", "food_beverage")).toBe(true);
    expect(isModuleAllowedForIndustry("pos_billing", "food_beverage")).toBe(true);
    expect(isModuleAllowedForIndustry("reservations", "food_beverage")).toBe(true);
    expect(isModuleAllowedForIndustry("recipes_reports", "food_beverage")).toBe(true);
    // Restaurant does NOT receive Photo Studio shoots by default
    expect(isModuleAllowedForIndustry("shoots", "food_beverage")).toBe(false);
    // Restaurant owner can disable BOT cleanly if they don't run a bar
    expect(isModuleAllowedForIndustry("kds_bot", "food_beverage", { food_bot: false })).toBe(false);
  });

  it("allows hotels (travel_tourism) to opt into restaurant KOT only when explicitly enabled", () => {
    expect(hasCapability("travel_tourism", "food_kot")).toBe(false);
    expect(hasCapability("travel_tourism", "food_kot", { food_kot: true })).toBe(true);
  });

  it("blocks KOT on salons, clinics, retail, and unknown business types", () => {
    for (const type of [
      "beauty_personal_care",
      "healthcare_wellness",
      "retail_ecommerce",
      "custom",
      null,
    ]) {
      expect(isModuleAllowedForIndustry("kds_kot", type)).toBe(false);
      expect(isModuleAllowedForIndustry("kds_bot", type)).toBe(false);
      expect(isModuleAllowedForIndustry("pos_floor", type)).toBe(false);
    }
    expect(CAPABILITY_DEFS.length).toBeGreaterThanOrEqual(12);
  });

  it("enforces module dependencies before enabling KOT or recipes", () => {
    const kotNoPos = validateCapabilityActivation("food_beverage", "food_kot", {
      pos_billing: false,
    });
    expect(kotNoPos.ok).toBe(false);
    if (!kotNoPos.ok) expect(kotNoPos.missing).toContain("pos_billing");

    const kotWithPos = validateCapabilityActivation("food_beverage", "food_kot", {
      pos_billing: true,
    });
    expect(kotWithPos.ok).toBe(true);

    const photoKot = validateCapabilityActivation("photography_videography", "food_kot", {
      pos_billing: true,
    });
    expect(photoKot.ok).toBe(false);
  });

  it("resolves deduplicated allowed modules cleanly for Photography vs Restaurant", () => {
    const all = [
      "kds_kot",
      "kds_bot",
      "pos_floor",
      "shoots",
      "shoots",
      "universal_workspace",
      "projects",
    ];
    expect(resolveAllowedModules(all, "photography_videography")).toEqual([
      "shoots",
      "universal_workspace",
      "projects",
    ]);
    expect(resolveAllowedModules(all, "food_beverage")).toEqual([
      "kds_kot",
      "kds_bot",
      "pos_floor",
      "universal_workspace",
      "projects",
    ]);
    // Maximized industry capability defaults: salons, clinics, auto, etc. get full non-food modules cleanly
    expect(isModuleAllowedForIndustry("pos_billing", "beauty_personal_care")).toBe(true);
    expect(isModuleAllowedForIndustry("universal_workspace", "automotive")).toBe(true);
    expect(isModuleAllowedForIndustry("contracts_vault", "healthcare_wellness")).toBe(true);
  });
});
