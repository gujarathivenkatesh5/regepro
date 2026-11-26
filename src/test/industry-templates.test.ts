import { describe, expect, it } from "vitest";
import { fieldKey, INDUSTRY_TEMPLATES, templateAdditions } from "@/lib/industry-templates";

describe("industry templates", () => {
  it("offers about 20 industries with unique ids", () => {
    expect(INDUSTRY_TEMPLATES.length).toBeGreaterThanOrEqual(20);
    expect(new Set(INDUSTRY_TEMPLATES.map((t) => t.id)).size).toBe(INDUSTRY_TEMPLATES.length);
  });
  it("only adds what is missing and never touches existing items", () => {
    const tpl = INDUSTRY_TEMPLATES.find((t) => t.id === "restaurant")!;
    const add = templateAdditions(tpl, { departments: ["kitchen", "Accounts"], services: ["Dine-in"], fields: [{ entity: "customers", key: "birthday" }], workflows: ["PARTY ORDER"] });
    expect(add.departments).toEqual(["Service", "Billing", "Delivery"]);
    expect(add.services).toEqual(["Takeaway", "Home delivery", "Party orders"]);
    expect(add.fields.map((f) => f.label)).toEqual(["Food preference"]);
    expect(add.workflows).toEqual([]);
  });
  it("makes database-safe field keys", () => {
    expect(fieldKey("Weight (g)")).toBe("weight_g");
    expect(fieldKey("24K purity")).toBe("f_24k_purity");
    for (const t of INDUSTRY_TEMPLATES) for (const f of t.fields) expect(fieldKey(f.label)).toMatch(/^[a-z][a-z0-9_]{0,39}$/);
  });
  it("every workflow has at least two stages", () => {
    for (const t of INDUSTRY_TEMPLATES) for (const w of t.workflows) expect(w.stages.length).toBeGreaterThanOrEqual(2);
  });
});
