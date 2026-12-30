import { createElement } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BUSINESS_TYPE_IDS } from "@/lib/business-types";
import { INDUSTRY_CATEGORIES } from "@/lib/industry-directory";
import {
  createDraftDaysFromSpecBlueprint,
  findBlueprintForCategory,
  getCategorySpecialisation,
  UNIVERSAL_MULTI_DAY_PRESETS,
} from "@/lib/business-category-specialisation";
import {
  buildProjectScheduleFromQuote,
  flattenDraftDaysToSavedItems,
  groupQuoteItemsBySession,
  validateMultiSessionDays,
} from "@/lib/multi-session-quote";

const supabaseMocks = vi.hoisted(() => ({
  from: vi.fn(),
}));

const serverFnMock = vi.hoisted(() => ({
  useServerFn: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: supabaseMocks.from,
  },
}));

vi.mock("@tanstack/react-start", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-start")>();
  return {
    ...actual,
    useServerFn: (fn: unknown) => serverFnMock.useServerFn(fn),
  };
});

afterEach(() => {
  cleanup();
  supabaseMocks.from.mockReset();
  serverFnMock.useServerFn.mockReset();
});

describe("Business Category Specialisation Engine", () => {
  it("covers all 28 BUSINESS_TYPE_IDS with distinct roles, blueprints, nouns, and modules", () => {
    expect(BUSINESS_TYPE_IDS).toHaveLength(28);

    for (const id of BUSINESS_TYPE_IDS) {
      const spec = getCategorySpecialisation(id);
      expect(spec.businessType).toBe(id);
      expect(spec.label.trim().length).toBeGreaterThan(2);
      expect(spec.icon.trim().length).toBeGreaterThan(0);
      expect(spec.sectorBadge.trim().length).toBeGreaterThan(3);
      expect(spec.summary.trim().length).toBeGreaterThan(20);
      expect(spec.projectNoun.trim().length).toBeGreaterThan(2);
      expect(spec.dayNoun.trim().length).toBeGreaterThan(2);
      expect(spec.sessionNoun.trim().length).toBeGreaterThan(2);

      // 6–10 distinct multi-category team roles per business category
      expect(spec.teamRolePresets.length).toBeGreaterThanOrEqual(6);
      expect(spec.teamRolePresets.length).toBeLessThanOrEqual(10);
      const uniqueRoles = new Set(spec.teamRolePresets.map((r) => r.trim().toLowerCase()));
      expect(uniqueRoles.size).toBe(spec.teamRolePresets.length);

      // 4–6 key modules
      expect(spec.keyModules.length).toBeGreaterThanOrEqual(4);
      expect(spec.keyModules.length).toBeLessThanOrEqual(6);

      // 2–3 specialized multi-day / multi-session presets compatible with Quote & Schedule engines
      expect(spec.multiDayBlueprintPresets.length).toBeGreaterThanOrEqual(2);
      expect(spec.multiDayBlueprintPresets.length).toBeLessThanOrEqual(3);

      for (const bp of spec.multiDayBlueprintPresets) {
        expect(bp.days.length).toBeGreaterThanOrEqual(1);
        const draftDays = createDraftDaysFromSpecBlueprint(bp, "2026-12-20");
        expect(draftDays[0]!.dayDate).toBe("2026-12-20");
        if (bp.id === "custom_schedule") {
          draftDays[0]!.sessions[0]!.lines[0]!.name = "Custom Scope";
        }
        for (const day of draftDays) {
          for (const ses of day.sessions) {
            for (const ln of ses.lines) {
              ln.price = "1500";
              ln.estimatedCost = "600";
            }
          }
        }
        expect(validateMultiSessionDays(draftDays)).toBeNull();
        const saved = flattenDraftDaysToSavedItems(draftDays);
        expect(saved.length).toBeGreaterThan(0);
        const analysis = groupQuoteItemsBySession(saved);
        expect(analysis.isMultiSession).toBe(true);
        const sched = buildProjectScheduleFromQuote(saved);
        expect(sched.days.length).toBe(draftDays.length);
      }
    }
  });

  it("never forces photography/studio terminology onto non-studio business categories", () => {
    const studioOnlyTerms = ["Traditional Photo", "Candid Photo", "Album Design", "Photo Editing"];
    const nonStudioIds = BUSINESS_TYPE_IDS.filter(
      (id) => id !== "photography_videography" && id !== "events_entertainment",
    );

    for (const id of nonStudioIds) {
      const spec = getCategorySpecialisation(id);
      const joined = [
        spec.sectorBadge,
        spec.summary,
        spec.projectNoun,
        spec.dayNoun,
        spec.sessionNoun,
        ...spec.teamRolePresets,
        ...spec.multiDayBlueprintPresets.map((b) => b.label),
      ].join(" ");
      for (const term of studioOnlyTerms) {
        expect(joined).not.toContain(term);
      }
    }
  });

  it("covers all 50 INDUSTRY_CATEGORIES and refines coarse baseTypes accurately", () => {
    expect(INDUSTRY_CATEGORIES).toHaveLength(50);

    for (const cat of INDUSTRY_CATEGORIES) {
      const byId = getCategorySpecialisation(cat.baseType, cat.id);
      const byIdOnly = getCategorySpecialisation(null, cat.id);
      const byLabel = getCategorySpecialisation(null, cat.label);

      expect(byId.sectorBadge.length).toBeGreaterThan(2);
      expect(byId.teamRolePresets.length).toBeGreaterThanOrEqual(6);
      expect(byId.multiDayBlueprintPresets.length).toBeGreaterThanOrEqual(2);
      expect(byIdOnly.categoryId).toBe(byId.categoryId);
      expect(byLabel.categoryId).toBe(byId.categoryId);
    }

    // Specific refinements for coarse baseType mappings
    const gym = getCategorySpecialisation("healthcare_wellness", "sports_fitness_wellness");
    expect(gym.sectorBadge).toBe("Fitness, Gym & Sports Academy");
    expect(gym.teamRolePresets).toContain("Personal Trainer");
    expect(gym.teamRolePresets).not.toContain("Surgeon / Specialist");

    const elec = getCategorySpecialisation("technology_communication", "electronics_technology_retail");
    expect(elec.sectorBadge).toBe("Electronics Retail & Repair");
    expect(elec.teamRolePresets).toContain("Hardware Repair Tech");

    const logistics = getCategorySpecialisation("rentals_leasing", "transport_logistics_delivery");
    expect(logistics.sectorBadge).toBe("Transport, Logistics & Courier");
    expect(logistics.teamRolePresets).toContain("Dispatch Controller");

    const solar = getCategorySpecialisation("manufacturing_industrial", "energy_power_renewables");
    expect(solar.sectorBadge).toBe("Solar, Power & Renewables");
    expect(solar.teamRolePresets).toContain("Solar Site Engineer");

    const security = getCategorySpecialisation("custom", "security_safety_services");
    expect(security.sectorBadge).toBe("Security, CCTV & Fire Safety");
    expect(security.teamRolePresets).toContain("CCTV & Access Tech");

    const marine = getCategorySpecialisation("travel_tourism", "marine_shipping_aviation");
    expect(marine.sectorBadge).toBe("Marine, Cargo & Aviation");
    expect(marine.teamRolePresets).not.toContain("Housekeeping");
  });

  it("resolves freeform industryCategory keywords cleanly and avoids compound misrouting", () => {
    const cases: [string, string, string][] = [
      ["Dental Clinic & Implant Center", "healthcare_wellness", "Clinical & Healthcare Care"],
      ["Wedding Photography & Film Studio", "photography_videography", "Photography & Studio Ops"],
      ["Bridal Makeup & Mehendi Salon", "beauty_personal_care", "Salon, Bridal & Beauty"],
      ["Multi-Brand Car Detailing Garage", "automotive", "Auto Workshop & Dealership"],
      ["Car Rental & Chauffeur Fleet", "rentals_leasing", "Rentals, Fleet & Leasing"],
      ["Camera Rental House", "rentals_leasing", "Rentals, Fleet & Leasing"],
      ["Wedding Catering & Kitchen", "food_beverage", "Restaurant, Cafe & Catering"],
      ["Packers and Movers Logistics", "rentals_leasing", "Transport, Logistics & Courier"],
      ["Corporate Law Firm & Notary", "legal_notary_compliance", "Legal, Notary & Regulatory"],
      ["Veterinary & Pet Grooming", "pets_agriculture_nature", "Veterinary, Pet Care & Nursery"],
      ["Solar Power EPC", "manufacturing_industrial", "Solar, Power & Renewables"],
      ["Cold Chain Pharma Distribution", "chemical_pharma_distribution", "Pharma, Chemical & Cold-Chain"],
      ["Bespoke Bridal Jewellery", "jewelry_accessories", "Jewellery, Gold & Custom Design"],
      ["Drip Irrigation & Agronomy", "farming_rural_agritech", "Agri-Tech, Farm & Rural Ops"],
      ["Competitive Exam Coaching Academy", "education_coaching", "Academy, Coaching & Cohorts"],
    ];

    for (const [kw, expectedType, expectedBadge] of cases) {
      const spec = getCategorySpecialisation(null, kw);
      expect(spec.businessType).toBe(expectedType);
      expect(spec.sectorBadge).toBe(expectedBadge);
    }
  });

  it("falls back safely to custom without losing valid explicit businessType", () => {
    expect(getCategorySpecialisation().businessType).toBe("custom");
    expect(getCategorySpecialisation(null, null).sectorBadge).toBe("Custom Multi-Service Ops");
    expect(getCategorySpecialisation("", "   ").businessType).toBe("custom");
    expect(getCategorySpecialisation("unknown_slug", "unrecognized_xyz").businessType).toBe("custom");

    // Valid businessType must NOT be downgraded when industryCategory is generic/unknown
    expect(getCategorySpecialisation("automotive", "other_custom_business_types").businessType).toBe(
      "automotive",
    );
    expect(getCategorySpecialisation("food_beverage", "unrecognized_custom_text").businessType).toBe(
      "food_beverage",
    );
  });

  it("looks up both specialized and universal blueprints and preserves date progression", () => {
    const clinicSpec = getCategorySpecialisation("healthcare_wellness");
    const universalWedding = findBlueprintForCategory("wedding_photo_video", clinicSpec);
    expect(universalWedding.id).toBe("wedding_photo_video");
    expect(UNIVERSAL_MULTI_DAY_PRESETS.some((b) => b.id === "wedding_photo_video")).toBe(true);

    const autoSpec = getCategorySpecialisation("automotive");
    const autoBp = findBlueprintForCategory(autoSpec.multiDayBlueprintPresets[0]!.id, autoSpec);
    const days = createDraftDaysFromSpecBlueprint(autoBp, "2027-02-01");
    expect(days.map((d) => d.dayDate)).toEqual(["2027-02-01", "2027-02-02"]);
  });
});

describe("MultiSessionQuoteBuilder specialisation integration", () => {
  it("fetches business_type via supabase when omitted and displays specialized badge, roles, and templates", async () => {
    const { MultiSessionQuoteBuilder } = await import("@/components/crm/MultiSessionQuoteBuilder");

    supabaseMocks.from.mockImplementation((table: string) => {
      const chain: Record<string, unknown> = {};
      for (const method of ["select", "eq"]) {
        chain[method] = () => chain;
      }
      chain["maybeSingle"] = () =>
        Promise.resolve({
          data:
            table === "businesses"
              ? {
                  business_type: "healthcare_wellness",
                  industry_category: "healthcare_medical",
                  custom_business_type_name: "",
                  name: "Apollo Care Clinic",
                }
              : null,
          error: null,
        });
      return chain;
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const clinicSpec = getCategorySpecialisation("healthcare_wellness");
    const initialDays = createDraftDaysFromSpecBlueprint(clinicSpec.multiDayBlueprintPresets[0]!);
    const onChange = vi.fn();

    render(
      createElement(
        QueryClientProvider,
        { client: qc },
        createElement(MultiSessionQuoteBuilder, {
          businessId: "BIZ_CLINIC_1",
          days: initialDays,
          onChange,
          team: [{ id: "st-1", full_name: "Dr. Rao" }],
          priceList: [],
          currency: "INR",
          disabled: false,
        }),
      ),
    );

    await waitFor(() => {
      expect(screen.getByText(/Specialized for/i).textContent).toContain(
        "Clinical & Healthcare Care",
      );
    });

    expect(supabaseMocks.from).toHaveBeenCalledWith("businesses");
    const roleBtns = screen.getAllByRole("button", { name: /\+ Lead Doctor/i });
    expect(roleBtns.length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /Load Industry Template/i })).toBeTruthy();

    fireEvent.click(roleBtns[0]!);
    expect(onChange).toHaveBeenCalled();
  });

  it("renders MultiDaySessionsPanel, FeatureCustomisationEngine & AssignedWorkPanel with category specialisation & quick role chips", async () => {
    if (typeof globalThis.ResizeObserver === "undefined") {
      globalThis.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    }

    const { MultiDaySessionsPanel } = await import("@/components/ops/MultiDaySessionsPanel");
    const { FeatureCustomisationEngine } = await import(
      "@/components/ops/FeatureCustomisationEngine"
    );
    const { AssignedWorkPanel } = await import("@/components/ops/AssignedWorkPanel");

    const ce = await import("@/lib/customisation-engine.functions");
    const ops = await import("@/lib/ops-suite.functions");

    serverFnMock.useServerFn.mockImplementation((fn: unknown) => {
      if (fn === ce.listUniversalProjects) {
        return async () => [
          {
            id: "proj-1",
            name: "Fleet Overhaul",
            number: "PRJ-1",
            status: "active",
            start_date: "2026-12-20",
            due_date: "2026-12-22",
            budget: 50000,
            manager_staff_id: null,
            description: "",
            custom: {},
          },
        ];
      }
      if (fn === ce.loadProjectTimeline) {
        return async () => ({ days: [], sessions: [] });
      }
      if (fn === ce.listProjectTeamMembers) {
        return async () => [{ id: "st-1", full_name: "Karthik", role_name: "Mechanic" }];
      }
      if (fn === ce.listModuleCategories || fn === ce.listWorkflowStages) {
        return async () => [];
      }
      if (fn === ce.loadCustomisationState) {
        return async () => ({
          packages: [],
          config: {
            business_id: "BIZ_AUTO_1",
            operational_models: [],
            enabled_widgets: [],
            completed_wizard_steps: [],
            active_package_keys: [],
          },
        });
      }
      if (fn === ops.getStaffAssignedWork) {
        return async () => ({
          myStaffId: null,
          canManageAll: true,
          staffNames: {},
          activePackages: ["automotive_ops"],
          enabledWidgets: [],
          projects: [],
          shoots: [],
          customWork: [],
          workflows: [],
          assets: [],
          quotes: [],
          summary: { assignedToMeCount: 0 },
        });
      }
      return async () => ({});
    });

    supabaseMocks.from.mockImplementation((table: string) => {
      const chain: Record<string, unknown> = {};
      for (const method of ["select", "eq"]) {
        chain[method] = () => chain;
      }
      chain["maybeSingle"] = () =>
        Promise.resolve({
          data:
            table === "businesses"
              ? {
                  business_type: "automotive",
                  industry_category: "automotive_vehicles",
                  custom_business_type_name: "",
                  name: "Apex Auto Garage",
                  country: "IN",
                  timezone: "Asia/Kolkata",
                }
              : null,
          error: null,
        });
      return chain;
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      createElement(
        QueryClientProvider,
        { client: qc },
        createElement(
          "div",
          null,
          createElement(MultiDaySessionsPanel, {
            businessId: "BIZ_AUTO_1",
            canWrite: true,
          }),
          createElement(FeatureCustomisationEngine, {
            businessId: "BIZ_AUTO_1",
            perms: { all: true, perms: [] },
          }),
          createElement(AssignedWorkPanel, {
            businessId: "BIZ_AUTO_1",
            mode: "owner",
          }),
        ),
      ),
    );

    await waitFor(() => {
      expect(screen.getAllByText(/Specialized for/i).length).toBeGreaterThanOrEqual(3);
    });

    for (const badge of screen.getAllByText(/Specialized for/i)) {
      expect(badge.textContent).toContain("Auto Workshop & Dealership");
    }

    // CategoryTeamEditor surfaces automotive quick role chips (1-click)
    const mechChip = screen.getByRole("button", { name: /\+ Mechanical Service/i });
    expect(mechChip).toBeTruthy();
    fireEvent.click(mechChip);
    expect(screen.getByDisplayValue("Mechanical Service")).toBeTruthy();
  });
});
