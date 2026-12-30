import { describe, expect, it } from "vitest";
import {
  buildMenuToolOverrides,
  cleanOverrides,
  customerWord,
  defaultHiddenTools,
  overridesFor,
  toolVisible,
} from "@/lib/category-features";

describe("category tool visibility", () => {
  it("restaurants do not see quotations, sales dashboard or sales reports by default", () => {
    expect(defaultHiddenTools("food_beverage")).toEqual(["crm", "quotes", "sales_reports"]);
    expect(toolVisible("food_beverage", "quotes", {})).toBe(false);
  });
  it("project businesses such as construction keep quotations", () => {
    expect(toolVisible("real_estate_construction", "quotes", {})).toBe(true);
  });
  it("core sections like reviews and leads are always visible, even if an override says otherwise", () => {
    expect(toolVisible("food_beverage", "feedback", { feedback: false })).toBe(true);
    expect(toolVisible("food_beverage", "leads", {})).toBe(true);
  });
  it("owner choice wins over the category default", () => {
    expect(toolVisible("food_beverage", "quotes", { quotes: true })).toBe(true);
    expect(toolVisible("automotive", "awards", { awards: false })).toBe(false);
  });
  it("keeps industry module defaults and owner overrides through menu saves", () => {
    expect(toolVisible("healthcare_wellness", "menu", {})).toBe(false);
    expect(toolVisible("healthcare_wellness", "quotes", {})).toBe(true);
    expect(toolVisible("beauty_personal_care", "quotes", {})).toBe(true);
    expect(toolVisible("education_coaching", "quotes", {})).toBe(true);
    expect(toolVisible("healthcare_wellness", "menu", { menu: true })).toBe(true);
    expect(overridesFor("healthcare_wellness", { menu: true, orders: false, rooms: false, shoots: false, quotes: true })).toEqual({ menu: true });
  });
  it("ignores unknown or malformed stored choices", () => {
    expect(cleanOverrides({ quotes: "yes", hack: true, awards: false })).toEqual({ awards: false });
    expect(cleanOverrides([true])).toEqual({});
  });
  it("saves only choices that differ from the default", () => {
    expect(overridesFor("food_beverage", { quotes: true, crm: false, awards: true })).toEqual({ quotes: true });
  });
  it("uses the category's own word for customers", () => {
    expect(customerWord("healthcare_wellness").many).toBe("Patients");
    expect(customerWord("education_coaching").many).toBe("Students");
    expect(customerWord("automotive").many).toBe("Customers");
  });
  it("persists OFF toggles against contextual defaults and preserves universal_industries", () => {
    const tools = [
      { id: "quotes", suggested: true },
      { id: "crm", suggested: true },
      { id: "menu", suggested: false },
    ];
    expect(
      buildMenuToolOverrides(
        tools,
        { quotes: false, crm: true, menu: false },
        { universal_industries: ["photography_videography", "events_weddings"], quotes: true },
      ),
    ).toEqual({
      quotes: false,
      universal_industries: ["photography_videography", "events_weddings"],
    });
  });
});
