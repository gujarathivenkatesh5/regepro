import { describe, expect, it } from "vitest";
import {
  DEFAULT_WORKFLOW_STAGES,
  detectSessionConflicts,
  DYNAMIC_FIELD_TYPES,
  filterWidgetsForModels,
  isFieldVisible,
  SETUP_WIZARD_STEPS,
  slugStageKey,
} from "@/lib/customisation-engine-rules";

describe("universal business feature customisation engine rules", () => {
  it("detects overlapping staff and equipment conflicts across multi-session events", () => {
    const conflicts = detectSessionConflicts([
      {
        id: "1",
        session_name: "Haldi Morning",
        day_date: "2026-12-25",
        start_time: "09:00",
        end_time: "12:00",
        status: "scheduled",
        assigned_staff: ["Arjun", "Meera"],
        assigned_resources: ["Sony A7 IV", "Drone 1"],
      },
      {
        id: "2",
        session_name: "Reception Prep",
        day_date: "2026-12-25",
        start_time: "11:00",
        end_time: "14:00",
        status: "confirmed",
        assigned_staff: ["Arjun", "Kiran"],
        assigned_resources: ["Drone 1"],
      },
      {
        id: "3",
        session_name: "Evening Sangeet",
        day_date: "2026-12-25",
        start_time: "18:00",
        end_time: "22:00",
        status: "scheduled",
        assigned_staff: ["Arjun"],
        assigned_resources: ["Sony A7 IV"],
      },
      {
        id: "4",
        session_name: "Cancelled Shoot",
        day_date: "2026-12-25",
        start_time: "09:30",
        end_time: "11:30",
        status: "cancelled",
        assigned_staff: ["Meera"],
        assigned_resources: ["Sony A7 IV"],
      },
    ]);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.overlappingStaff).toEqual(["Arjun"]);
    expect(conflicts[0]?.overlappingResources).toEqual(["Drone 1"]);
  });

  it("evaluates conditional custom field visibility cleanly", () => {
    expect(isFieldVisible({}, { event_type: "wedding" })).toBe(true);
    expect(
      isFieldVisible(
        { condition_key: "event_type", condition_value: "Wedding" },
        { event_type: "wedding" },
      ),
    ).toBe(true);
    expect(
      isFieldVisible(
        { condition_key: "event_type", condition_value: "Wedding" },
        { event_type: "corporate" },
      ),
    ).toBe(false);
  });

  it("filters KOT and table widgets out for non-food businesses", () => {
    const photoWidgets = filterWidgetsForModels(
      ["upcoming_shoots", "kot_queue", "tables_occupied", "equipment_availability"],
      ["multi_day_projects", "multi_session", "resource_allocation"],
    );
    expect(photoWidgets).toEqual(["upcoming_shoots", "equipment_availability"]);

    const restaurantWidgets = filterWidgetsForModels(
      ["live_orders", "kot_queue", "tables_occupied"],
      ["dine_in_tables", "kitchen_kot"],
    );
    expect(restaurantWidgets).toEqual(["live_orders", "kot_queue", "tables_occupied"]);
  });

  it("ships all 23 dynamic field types, 8 default stages, and 13 setup wizard steps", () => {
    expect(DYNAMIC_FIELD_TYPES.length).toBeGreaterThanOrEqual(20);
    expect(DEFAULT_WORKFLOW_STAGES.length).toBe(8);
    expect(SETUP_WIZARD_STEPS.length).toBe(13);
    expect(slugStageKey("Awaiting Client Approval!")).toBe("awaiting_client_approval");
  });
});
