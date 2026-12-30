import { describe, expect, it } from "vitest";
import { quoteTotals } from "@/lib/crm-rules";
import {
  aggregateProjectTeamFromSessions,
  buildProjectScheduleFromQuote,
  createDraftDaysFromBlueprint,
  draftDaysFromSavedItems,
  extractSessionCategoryTeams,
  extractSessionReviewItems,
  flattenDraftDaysToSavedItems,
  formatQuoteScheduleDigest,
  groupQuoteItemsBySession,
  isMultiSessionQuote,
  MULTI_SESSION_BLUEPRINTS,
  normalizeCategoryTeams,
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

describe("Multi-category team normalization, extraction & schedule sync", () => {
  const STAFF_RAHUL = "11111111-1111-4111-8111-111111111111";
  const STAFF_KIRAN = "22222222-2222-4222-8222-222222222222";
  const STAFF_PRIYA = "33333333-3333-4333-8333-333333333333";
  const STAFF_DR_MEHTA = "44444444-4444-4444-8444-444444444444";
  const STAFF_NURSE_ANITA = "55555555-5555-4555-8555-555555555555";
  const STAFF_ARJUN = "66666666-6666-4666-8666-666666666666";

  it("normalizeCategoryTeams merges case-insensitive categories, supports snake_case aliases, and deduplicates staff", () => {
    const normalized = normalizeCategoryTeams([
      { category: "Traditional Photo", staffIds: [STAFF_RAHUL], staffNames: ["Rahul"] },
      { role: "traditional photo", staff_ids: [STAFF_RAHUL, STAFF_PRIYA], staff_names: ["Rahul", "Priya"] },
      { category: "Drone", staffIds: [STAFF_KIRAN], staffNames: ["Kiran", "Kiran"] },
      { category: "   ", staffIds: ["ignored"] },
      null,
    ]);

    expect(normalized).toEqual([
      {
        category: "Traditional Photo",
        staffIds: [STAFF_RAHUL, STAFF_PRIYA],
        staffNames: ["Rahul", "Priya"],
      },
      {
        category: "Drone",
        staffIds: [STAFF_KIRAN],
        staffNames: ["Kiran"],
      },
    ]);
  });

  it("extractSessionCategoryTeams reads custom_values.category_teams and falls back to categories + assigned_staff", () => {
    const fromCustom = extractSessionCategoryTeams({
      categories: ["Ignored Fallback"],
      assigned_staff: [STAFF_RAHUL],
      custom_values: {
        category_teams: [
          { category: "Cinematic Video", staffIds: [STAFF_PRIYA], staffNames: ["Priya"] },
          { category: "Drone", staffIds: [STAFF_KIRAN], staffNames: ["Kiran", "External Pilot"] },
        ],
      },
    });
    expect(fromCustom).toEqual([
      { category: "Cinematic Video", staffIds: [STAFF_PRIYA], staffNames: ["Priya"] },
      { category: "Drone", staffIds: [STAFF_KIRAN], staffNames: ["Kiran", "External Pilot"] },
    ]);

    const fallback = extractSessionCategoryTeams({
      categories: ["Electrical & Lighting Team", "Carpentry & Custom Joinery"],
      assigned_staff: [STAFF_ARJUN, "Subcontractor Team B"],
      custom_values: {},
    });
    expect(fallback).toEqual([
      {
        category: "Electrical & Lighting Team",
        staffIds: [STAFF_ARJUN],
        staffNames: ["Subcontractor Team B"],
      },
      {
        category: "Carpentry & Custom Joinery",
        staffIds: [STAFF_ARJUN],
        staffNames: ["Subcontractor Team B"],
      },
    ]);

    expect(extractSessionCategoryTeams({ categories: [], assigned_staff: [STAFF_ARJUN], custom_values: {} })).toEqual([]);
  });

  it("aggregateProjectTeamFromSessions merges session teams with existing project custom metadata", () => {
    const agg = aggregateProjectTeamFromSessions(
      [
        {
          assigned_staff: [STAFF_RAHUL, "Extra Lighting"],
          categories: ["Traditional Photo"],
          custom_values: {
            category_teams: [{ category: "Traditional Photo", staffIds: [STAFF_RAHUL], staffNames: ["Rahul"] }],
          },
        },
        {
          assigned_staff: [STAFF_KIRAN],
          categories: ["Drone"],
          custom_values: {
            category_teams: [{ category: "Drone", staffIds: [STAFF_KIRAN], staffNames: ["Kiran"] }],
          },
        },
      ],
      {
        team_ids: [STAFF_PRIYA],
        team_names: ["Priya"],
        category_teams: [{ category: "Candid Photo", staffIds: [STAFF_PRIYA], staffNames: ["Priya"] }],
      },
    );

    expect(agg.teamIds).toEqual([STAFF_PRIYA, STAFF_RAHUL, STAFF_KIRAN]);
    expect(agg.teamNames).toEqual(["Priya", "Extra Lighting", "Rahul", "Kiran"]);
    expect(agg.categoryTeams).toEqual([
      { category: "Candid Photo", staffIds: [STAFF_PRIYA], staffNames: ["Priya"] },
      { category: "Traditional Photo", staffIds: [STAFF_RAHUL], staffNames: ["Rahul"] },
      { category: "Drone", staffIds: [STAFF_KIRAN], staffNames: ["Kiran"] },
    ]);
  });

  it("buildProjectScheduleFromQuote computes teamIds, teamNames, projectCategoryTeams & per-session category_teams for studio quotes", () => {
    const days = createDraftDaysFromBlueprint("wedding_photo_video", "2026-12-20");
    // Day 1 Morning Haldi: Traditional Photo (Rahul), Candid Photo (Priya)
    days[0]!.sessions[0]!.lines[0]!.price = "20000";
    days[0]!.sessions[0]!.lines[0]!.assignedStaffIds = [STAFF_RAHUL];
    days[0]!.sessions[0]!.lines[0]!.assignedStaffNames = ["Rahul"];
    days[0]!.sessions[0]!.lines[1]!.price = "25000";
    days[0]!.sessions[0]!.lines[1]!.assignedStaffIds = [STAFF_PRIYA];
    days[0]!.sessions[0]!.lines[1]!.assignedStaffNames = ["Priya"];
    // Day 2 Sangeet: Drone (Kiran)
    const droneLine = days[1]!.sessions[0]!.lines.find((l) => l.serviceRole === "Drone / Aerial Coverage")!;
    droneLine.price = "15000";
    droneLine.assignedStaffIds = [STAFF_KIRAN];
    droneLine.assignedStaffNames = ["Kiran"];

    const teamMap = new Map([
      [STAFF_RAHUL, "Rahul"],
      [STAFF_KIRAN, "Kiran"],
      [STAFF_PRIYA, "Priya"],
    ]);
    const saved = flattenDraftDaysToSavedItems(days, { teamNameById: teamMap });
    const schedule = buildProjectScheduleFromQuote(saved);

    expect(schedule.startDate).toBe("2026-12-20");
    expect(schedule.dueDate).toBe("2026-12-22");
    expect(schedule.teamIds).toEqual([STAFF_RAHUL, STAFF_PRIYA, STAFF_KIRAN]);
    expect(schedule.teamNames).toEqual(["Rahul", "Priya", "Kiran"]);
    expect(schedule.projectCategoryTeams).toEqual([
      { category: "Traditional Photography", staffIds: [STAFF_RAHUL], staffNames: ["Rahul"] },
      { category: "Candid Photography", staffIds: [STAFF_PRIYA], staffNames: ["Priya"] },
      { category: "Cinematic Videography", staffIds: [], staffNames: [] },
      { category: "Traditional Videography", staffIds: [], staffNames: [] },
      { category: "Drone / Aerial Coverage", staffIds: [STAFF_KIRAN], staffNames: ["Kiran"] },
    ]);

    expect(schedule.sessions[0]!.category_teams).toEqual([
      { category: "Traditional Photography", staffIds: [STAFF_RAHUL], staffNames: ["Rahul"] },
      { category: "Candid Photography", staffIds: [STAFF_PRIYA], staffNames: ["Priya"] },
    ]);
    expect(schedule.sessions[0]!.assigned_staff).toEqual([STAFF_RAHUL, STAFF_PRIYA]);
    expect(
      schedule.sessions[2]!.category_teams.find((ct) => ct.category === "Drone / Aerial Coverage"),
    ).toEqual({
      category: "Drone / Aerial Coverage",
      staffIds: [STAFF_KIRAN],
      staffNames: ["Kiran"],
    });
  });

  it("buildProjectScheduleFromQuote works cleanly for non-studio (clinic, construction, bridal salon, events) inputs", () => {
    // 1. Clinic treatment plan
    const clinicDays = createDraftDaysFromBlueprint("clinic_treatment_plan", "2027-02-01");
    clinicDays[0]!.sessions[0]!.lines[0]!.price = "2500";
    clinicDays[0]!.sessions[0]!.lines[0]!.assignedStaffIds = [STAFF_DR_MEHTA];
    clinicDays[0]!.sessions[0]!.lines[0]!.assignedStaffNames = ["Dr. Mehta"];
    clinicDays[1]!.sessions[0]!.lines[0]!.price = "18000";
    clinicDays[1]!.sessions[0]!.lines[0]!.assignedStaffIds = [STAFF_DR_MEHTA, STAFF_NURSE_ANITA];
    clinicDays[1]!.sessions[0]!.lines[0]!.assignedStaffNames = ["Dr. Mehta", "Nurse Anita"];
    clinicDays[2]!.sessions[0]!.lines[0]!.price = "1000";
    clinicDays[2]!.sessions[0]!.lines[0]!.assignedStaffIds = [STAFF_NURSE_ANITA];
    clinicDays[2]!.sessions[0]!.lines[0]!.assignedStaffNames = ["Nurse Anita"];

    const clinicSchedule = buildProjectScheduleFromQuote(flattenDraftDaysToSavedItems(clinicDays));
    expect(clinicSchedule.startDate).toBe("2027-02-01");
    expect(clinicSchedule.dueDate).toBe("2027-02-03");
    expect(clinicSchedule.teamIds).toEqual([STAFF_DR_MEHTA, STAFF_NURSE_ANITA]);
    expect(clinicSchedule.teamNames).toEqual(["Dr. Mehta", "Nurse Anita"]);
    expect(clinicSchedule.projectCategoryTeams).toEqual([
      { category: "Consultation & Diagnostics", staffIds: [STAFF_DR_MEHTA], staffNames: ["Dr. Mehta"] },
      {
        category: "Procedure / Treatment Sitting",
        staffIds: [STAFF_DR_MEHTA, STAFF_NURSE_ANITA],
        staffNames: ["Dr. Mehta", "Nurse Anita"],
      },
      { category: "Lab & Consumables", staffIds: [], staffNames: [] },
      { category: "Follow-up Review", staffIds: [STAFF_NURSE_ANITA], staffNames: ["Nurse Anita"] },
    ]);
    expect(clinicSchedule.sessions[1]!.category_teams[0]).toEqual({
      category: "Procedure / Treatment Sitting",
      staffIds: [STAFF_DR_MEHTA, STAFF_NURSE_ANITA],
      staffNames: ["Dr. Mehta", "Nurse Anita"],
    });

    // 2. Construction & Interior phased estimate with external crew + internal lead
    const interiorDays = createDraftDaysFromBlueprint("construction_interior", "2027-03-10");
    interiorDays[0]!.sessions[0]!.lines[0]!.price = "140000";
    interiorDays[0]!.sessions[0]!.lines[0]!.assignedStaffIds = [STAFF_ARJUN];
    interiorDays[0]!.sessions[0]!.lines[0]!.assignedStaffNames = ["Arjun"];
    interiorDays[0]!.sessions[0]!.lines[1]!.price = "55000";
    interiorDays[0]!.sessions[0]!.lines[1]!.assignedStaffNames = ["Volt Electricals"];
    interiorDays[1]!.sessions[0]!.lines[0]!.price = "90000";
    interiorDays[1]!.sessions[0]!.lines[1]!.price = "45000";

    const interiorSchedule = buildProjectScheduleFromQuote(flattenDraftDaysToSavedItems(interiorDays));
    expect(interiorSchedule.startDate).toBe("2027-03-10");
    expect(interiorSchedule.dueDate).toBe("2027-03-11");
    expect(interiorSchedule.teamIds).toEqual([STAFF_ARJUN]);
    expect(interiorSchedule.teamNames).toEqual(["Volt Electricals", "Arjun"]);
    expect(
      interiorSchedule.sessions[0]!.category_teams.find((ct) => ct.category === "Electrical & Lighting Team"),
    ).toEqual({
      category: "Electrical & Lighting Team",
      staffIds: [],
      staffNames: ["Volt Electricals"],
    });

    // 3. Events & Catering + Bridal Salon smoke checks
    const eventDays = createDraftDaysFromBlueprint("events_catering", "2027-04-05");
    eventDays[1]!.sessions[0]!.lines[1]!.assignedStaffIds = [STAFF_PRIYA];
    eventDays[1]!.sessions[0]!.lines[1]!.assignedStaffNames = ["Priya"];
    const eventSchedule = buildProjectScheduleFromQuote(flattenDraftDaysToSavedItems(eventDays));
    expect(eventSchedule.teamIds).toEqual([STAFF_PRIYA]);
    expect(eventSchedule.projectCategoryTeams.some((ct) => ct.category === "Event Coordination")).toBe(true);

    const bridalDays = createDraftDaysFromBlueprint("beauty_bridal_course", "2027-05-12");
    bridalDays[1]!.sessions[0]!.lines[0]!.assignedStaffIds = [STAFF_PRIYA];
    bridalDays[1]!.sessions[0]!.lines[0]!.assignedStaffNames = ["Priya"];
    const bridalSchedule = buildProjectScheduleFromQuote(flattenDraftDaysToSavedItems(bridalDays));
    expect(bridalSchedule.teamIds).toEqual([STAFF_PRIYA]);
    expect(bridalSchedule.sessions[1]!.category_teams[0]).toEqual({
      category: "HD / Airbrush Bridal Makeup",
      staffIds: [STAFF_PRIYA],
      staffNames: ["Priya"],
    });
  });

  it("supports custom Day end dates, per-session custom dates, and product/package line items end-to-end", () => {
    const days = createDraftDaysFromBlueprint("custom_schedule", "2027-06-01");
    days[0]!.endDate = "2027-06-03";
    days[0]!.sessions[0]!.sessionDate = "2027-06-02";
    days[0]!.sessions[0]!.lines[0] = {
      ...days[0]!.sessions[0]!.lines[0]!,
      name: "Custom Modular Wardrobe Kit",
      itemType: "product",
      qty: "2",
      unit: "sets",
      price: "45000",
      estimatedCost: "28000",
    };

    expect(validateMultiSessionDays(days)).toBeNull();
    const saved = flattenDraftDaysToSavedItems(days);
    expect(saved[0]!.day_end_date).toBe("2027-06-03");
    expect(saved[0]!.session_date).toBe("2027-06-02");
    expect(saved[0]!.item_type).toBe("product");

    const sched = buildProjectScheduleFromQuote(saved);
    expect(sched.days[0]!.day_end_date).toBe("2027-06-03");
    expect(sched.sessions[0]!.day_date).toBe("2027-06-02");
    expect(sched.sessions[0]!.line_items[0]).toMatchObject({
      name: "Custom Modular Wardrobe Kit",
      item_type: "product",
      qty: 2,
      price: 45000,
    });
    expect(sched.startDate).toBe("2027-06-01");
    expect(sched.dueDate).toBe("2027-06-03");

    const roundTripped = draftDaysFromSavedItems(saved);
    expect(roundTripped[0]!.endDate).toBe("2027-06-03");
    expect(roundTripped[0]!.sessions[0]!.sessionDate).toBe("2027-06-02");
    expect(roundTripped[0]!.sessions[0]!.lines[0]!.itemType).toBe("product");

    // Rejects invalid reversed Day end date
    days[0]!.endDate = "2027-05-30";
    expect(validateMultiSessionDays(days)).toContain("End date cannot be earlier");
  });
});
