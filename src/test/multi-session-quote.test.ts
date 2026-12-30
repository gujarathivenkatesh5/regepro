import { describe, expect, it } from "vitest";
import { quoteTotals } from "@/lib/crm-rules";
import {
  buildProjectScheduleFromQuote,
  createDraftDaysFromBlueprint,
  draftDaysFromSavedItems,
  extractSessionReviewItems,
  flattenDraftDaysToSavedItems,
  formatQuoteScheduleDigest,
  groupQuoteItemsBySession,
  isMultiSessionQuote,
  MULTI_SESSION_BLUEPRINTS,
  sanitizePublicQuoteItems,
  validateMultiSessionDays,
} from "@/lib/multi-session-quote";
import { ROLE_PRESETS } from "@/lib/people-rules";
import { searchSettings } from "@/lib/settings-registry";

describe("Universal Multi-Day / Multi-Session Quotations & Estimations", () => {
  it("supports a 3-day multi-session wedding quotation with per-session services, margin estimation, and team assignments", () => {
    const days = createDraftDaysFromBlueprint("wedding_photo_video", "2026-12-20");
    expect(days).toHaveLength(3);
    expect(days[0]!.dayDate).toBe("2026-12-20");
    expect(days[2]!.dayDate).toBe("2026-12-22");

    // Customize rates, internal estimated costs, and team assignments per session
    days[0]!.location = "Taj Krishna Lawn";
    days[0]!.sessions[0]!.lines[0]!.price = "25000";
    days[0]!.sessions[0]!.lines[0]!.estimatedCost = "12000";
    days[0]!.sessions[0]!.lines[0]!.assignedStaffIds = ["st-1"];
    days[0]!.sessions[0]!.lines[0]!.assignedStaffNames = ["Ravi Kiran"];
    days[0]!.sessions[0]!.lines[0]!.resources = ["Sony FX3", "Ronin Gimbal"];
    days[0]!.sessions[0]!.lines[1]!.price = "30000";
    days[0]!.sessions[0]!.lines[1]!.estimatedCost = "15000";
    for (let d = 1; d < days.length; d++) {
      for (const s of days[d]!.sessions) {
        for (const l of s.lines) {
          l.price = "15000";
          l.estimatedCost = "7000";
        }
      }
    }
    days[0]!.sessions[1]!.lines.forEach((l) => {
      l.price = "10000";
      l.estimatedCost = "4000";
    });

    expect(validateMultiSessionDays(days)).toBeNull();
    const teamMap = new Map([["st-1", "Ravi Kiran"]]);
    const saved = flattenDraftDaysToSavedItems(days, { teamNameById: teamMap });
    expect(isMultiSessionQuote(saved)).toBe(true);
    expect(saved.length).toBeGreaterThanOrEqual(10);

    // Compatible with standard database/CRM quoteTotals math
    const totals = quoteTotals(saved, 0);
    expect(totals.subtotal).toBeGreaterThan(0);
    expect(totals.total).toBeGreaterThan(totals.subtotal);

    const analysis = groupQuoteItemsBySession(saved);
    expect(analysis.totalDays).toBe(3);
    expect(analysis.totalSessions).toBe(5);
    expect(analysis.clientSubtotal).toBe(totals.subtotal);
    expect(analysis.estimatedCostTotal).toBeGreaterThan(0);
    expect(analysis.projectedMargin).toBe(analysis.clientSubtotal - analysis.estimatedCostTotal);
    expect(analysis.allStaffIds).toEqual(["st-1"]);
    expect(analysis.allResources).toContain("Sony FX3");

    // Round-trip back to editable draft preserves day dates, sessions, cost & crew
    const roundTripped = draftDaysFromSavedItems(saved);
    expect(roundTripped).toHaveLength(3);
    expect(roundTripped[0]!.sessions[0]!.lines[0]!.estimatedCost).toBe("12000");
    expect(roundTripped[0]!.sessions[0]!.lines[0]!.assignedStaffIds).toEqual(["st-1"]);
  });

  it("covers non-studio industries (construction phases, bridal salon, clinical care) and keeps standard flat quotes untouched", () => {
    for (const bp of MULTI_SESSION_BLUEPRINTS) {
      expect(bp.days.length).toBeGreaterThan(0);
    }

    const interiorDays = createDraftDaysFromBlueprint("construction_interior", "2027-01-10");
    interiorDays[0]!.sessions[0]!.lines[0]!.price = "120000";
    interiorDays[1]!.sessions[0]!.lines.forEach((l) => {
      l.price = "85000";
    });
    const saved = flattenDraftDaysToSavedItems(interiorDays);
    const sched = buildProjectScheduleFromQuote(saved);
    expect(sched.days).toHaveLength(2);
    expect(sched.sessions).toHaveLength(2);
    expect(sched.startDate).toBe("2027-01-10");
    expect(sched.dueDate).toBe("2027-01-11");
    expect(sched.totalBudget).toBe(290000);

    const flatItems = [{ name: "1-hour consult", qty: 1, price: 1500, tax: 18 }];
    expect(isMultiSessionQuote(flatItems)).toBe(false);
    expect(groupQuoteItemsBySession(flatItems).isMultiSession).toBe(false);
    expect(formatQuoteScheduleDigest(flatItems)).toContain("1× 1-hour consult");
  });

  it("strips internal estimated costs and staff IDs from public quote payloads", () => {
    const days = createDraftDaysFromBlueprint("clinic_treatment_plan");
    days[0]!.sessions[0]!.lines[0]!.price = "2000";
    days[0]!.sessions[0]!.lines[0]!.estimatedCost = "450";
    days[0]!.sessions[0]!.lines[0]!.assignedStaffIds = ["doc-123"];
    days[0]!.sessions[0]!.lines[0]!.assignedStaffNames = ["Dr. Mehta"];
    const saved = flattenDraftDaysToSavedItems(days);
    const pub = sanitizePublicQuoteItems(saved);
    expect(pub[0]!.estimated_cost).toBeUndefined();
    expect(pub[0]!.assigned_staff_ids).toBeUndefined();
    expect(pub[0]!.assigned_staff_names).toBeUndefined();
    expect(pub[0]!.day_label).toBe("Phase 1 — Diagnostics & First Sitting");
  });

  it("extracts session deliverables for customer review auto-selection and links all modules to Admin Assistant search & roles", () => {
    const items = extractSessionReviewItems({
      projectSessions: [
        {
          session_name: "Day 1: Haldi",
          session_type: "Daytime Ceremony",
          deliverables: ["1× Traditional Photography", "2× Candid Photography"],
          categories: ["Drone / Aerial Coverage"],
        },
      ],
    });
    expect(items.map((x) => x.name)).toEqual([
      "Traditional Photography",
      "Candid Photography",
      "Drone / Aerial Coverage",
    ]);

    expect(ROLE_PRESETS.some((r) => r.key === "multi_day_project_lead")).toBe(true);
    expect(ROLE_PRESETS.some((r) => r.key === "sales_quotations")).toBe(true);

    const quoteHits = searchSettings("multi day wedding quotation estimator", { isAdmin: false });
    expect(quoteHits.some((s) => s.id === "quotations")).toBe(true);

    const kotHits = searchSettings("kot bot drinks dispatch", { isAdmin: false });
    expect(kotHits.some((s) => s.id === "kot-bot")).toBe(true);

    const shopHits = searchSettings("online shop review link", { isAdmin: false });
    expect(shopHits.some((s) => s.id === "online-shop")).toBe(true);
  });
});
