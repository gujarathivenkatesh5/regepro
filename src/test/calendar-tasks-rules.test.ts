import { describe, expect, it } from "vitest";
import { BUSINESS_TYPE_IDS } from "@/lib/business-types";
import {
  addDaysYmd,
  buildMonthGrid,
  bucketForDate,
  CALENDAR_CATEGORY_META,
  expandTeamShiftSummaries,
  expandUpcomingShiftEntries,
  filterCalendarItems,
  industryRecordCategory,
  recommendedCategoriesForBusiness,
  sortCalendarItems,
  summarizeByCategory,
  taskCategoryKey,
  type RoleCalendarItem,
} from "@/lib/calendar-tasks-rules";
import { TASK_CATEGORIES } from "@/lib/task-rules";

function makeItem(overrides: Partial<RoleCalendarItem> = {}): RoleCalendarItem {
  return {
    id: overrides.id ?? "item:1",
    sourceId: overrides.sourceId ?? "1",
    sourceType: overrides.sourceType ?? "task",
    categoryKey: overrides.categoryKey ?? "general",
    categoryLabel:
      overrides.categoryLabel ??
      CALENDAR_CATEGORY_META[overrides.categoryKey ?? "general"].label,
    date: overrides.date ?? "2026-12-28",
    timeLabel: overrides.timeLabel ?? "09:00",
    title: overrides.title ?? "Sample item",
    subtitle: overrides.subtitle ?? "Details",
    priority: overrides.priority ?? "normal",
    status: overrides.status ?? "todo",
    overdue: overrides.overdue ?? false,
    assignedToMe: overrides.assignedToMe ?? false,
    assigneeLabel: overrides.assigneeLabel ?? "Team",
    branchLabel: overrides.branchLabel ?? "",
    manageTab: overrides.manageTab ?? "tasks",
    workView: overrides.workView ?? "my_tasks",
    canToggleTask: overrides.canToggleTask ?? false,
    taskAllowedStatuses: overrides.taskAllowedStatuses ?? [],
  };
}

describe("addDaysYmd", () => {
  it("adds positive and negative days across month, year, and leap-day boundaries", () => {
    expect(addDaysYmd("2026-12-28", 1)).toBe("2026-12-29");
    expect(addDaysYmd("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysYmd("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDaysYmd("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDaysYmd("2026-12-01", -14)).toBe("2026-11-17");
  });
});

describe("bucketForDate", () => {
  const today = "2026-12-28";

  it("classifies overdue, today, tomorrow, this_week, and later cleanly", () => {
    expect(bucketForDate("2026-12-27", today)).toBe("overdue");
    expect(bucketForDate("2026-12-28", today, true)).toBe("overdue");
    expect(bucketForDate("2026-12-28", today)).toBe("today");
    expect(bucketForDate("2026-12-29", today)).toBe("tomorrow");
    expect(bucketForDate("2026-12-30", today)).toBe("this_week");
    expect(bucketForDate("2027-01-04", today)).toBe("this_week"); // +7 days inclusive
    expect(bucketForDate("2027-01-05", today)).toBe("later"); // +8 days
  });
});

describe("sortCalendarItems", () => {
  it("orders overdue first, then date, timeLabel, priority rank, and title", () => {
    const items: RoleCalendarItem[] = [
      makeItem({ id: "later-low", date: "2026-12-30", timeLabel: "10:00", priority: "low", title: "Zeta" }),
      makeItem({ id: "today-normal", date: "2026-12-28", timeLabel: "11:00", priority: "normal", title: "Beta" }),
      makeItem({ id: "today-urgent", date: "2026-12-28", timeLabel: "11:00", priority: "urgent", title: "Gamma" }),
      makeItem({ id: "today-early", date: "2026-12-28", timeLabel: "08:30", priority: "low", title: "Alpha" }),
      makeItem({ id: "overdue", date: "2026-12-29", timeLabel: "15:00", overdue: true, priority: "normal", title: "SLA overdue" }),
    ];

    const sorted = sortCalendarItems(items);
    expect(sorted.map((x) => x.id)).toEqual([
      "overdue",
      "today-early",
      "today-urgent",
      "today-normal",
      "later-low",
    ]);
  });
});

describe("filterCalendarItems", () => {
  const today = "2026-12-28";
  const items: RoleCalendarItem[] = [
    makeItem({
      id: "lead-1",
      sourceType: "lead",
      categoryKey: "sales",
      date: "2026-12-28",
      priority: "high",
      assignedToMe: true,
      title: "Assigned lead: Acme Dental",
      subtitle: "Qualified · Root canal",
      assigneeLabel: "Priya",
    }),
    makeItem({
      id: "inv-1",
      sourceType: "invoice",
      categoryKey: "finance",
      date: "2026-12-27",
      overdue: true,
      priority: "high",
      assignedToMe: false,
      title: "Invoice INV-2026-019 · Ravi Traders",
      subtitle: "Due ₹4,500 · issued",
      assigneeLabel: "Finance & Billing",
    }),
    makeItem({
      id: "ord-1",
      sourceType: "order",
      categoryKey: "orders",
      date: "2026-12-29",
      priority: "normal",
      assignedToMe: false,
      title: "Order #108 · Table 4",
      subtitle: "dine in · preparing",
      assigneeLabel: "Kitchen",
    }),
    makeItem({
      id: "tkt-1",
      sourceType: "support_ticket",
      categoryKey: "customer",
      date: "2027-01-06",
      priority: "urgent",
      assignedToMe: true,
      title: "TKT-12 · Warranty claim",
      subtitle: "Anita · Support (open)",
      assigneeLabel: "Priya",
    }),
  ];

  it("filters by category, bucket, day, onlyMine, priority, and search", () => {
    expect(filterCalendarItems(items, { category: "finance", todayYmd: today }).map((x) => x.id)).toEqual(["inv-1"]);
    expect(filterCalendarItems(items, { bucket: "overdue", todayYmd: today }).map((x) => x.id)).toEqual(["inv-1"]);
    expect(filterCalendarItems(items, { bucket: "tomorrow", todayYmd: today }).map((x) => x.id)).toEqual(["ord-1"]);
    expect(filterCalendarItems(items, { day: "2026-12-28", todayYmd: today }).map((x) => x.id)).toEqual(["lead-1"]);
    expect(filterCalendarItems(items, { onlyMine: true, todayYmd: today }).map((x) => x.id)).toEqual(["lead-1", "tkt-1"]);
    expect(filterCalendarItems(items, { priority: "urgent", todayYmd: today }).map((x) => x.id)).toEqual(["tkt-1"]);
    expect(filterCalendarItems(items, { search: "ravi", todayYmd: today }).map((x) => x.id)).toEqual(["inv-1"]);
    expect(
      filterCalendarItems(items, { category: "sales", onlyMine: true, search: "dental", todayYmd: today }).map((x) => x.id),
    ).toEqual(["lead-1"]);
  });
});

describe("summarizeByCategory", () => {
  it("computes total and overdue counts sorted by overdue desc, total desc, then label", () => {
    const summary = summarizeByCategory([
      makeItem({ id: "1", categoryKey: "orders" }),
      makeItem({ id: "2", categoryKey: "orders" }),
      makeItem({ id: "3", categoryKey: "orders" }),
      makeItem({ id: "4", categoryKey: "finance", overdue: true }),
      makeItem({ id: "5", categoryKey: "finance", overdue: true }),
      makeItem({ id: "6", categoryKey: "sales", overdue: true }),
      makeItem({ id: "7", categoryKey: "sales" }),
    ]);

    expect(summary).toEqual([
      { key: "finance", label: CALENDAR_CATEGORY_META.finance.label, total: 2, overdue: 2 },
      { key: "sales", label: CALENDAR_CATEGORY_META.sales.label, total: 2, overdue: 1 },
      { key: "orders", label: CALENDAR_CATEGORY_META.orders.label, total: 3, overdue: 0 },
    ]);
  });
});

describe("taskCategoryKey & industryRecordCategory", () => {
  it("maps every valid staff_tasks.category and falls back to general for unknown values", () => {
    for (const c of TASK_CATEGORIES) {
      expect(taskCategoryKey(c.value)).toBe(c.value);
    }
    expect(taskCategoryKey("unknown_cat")).toBe("general");
    expect(taskCategoryKey(null)).toBe("general");
    expect(taskCategoryKey(undefined)).toBe("general");
  });

  it("maps industry_module_records across verticals into meaningful calendar categories", () => {
    expect(industryRecordCategory("hotel", "housekeeping")).toBe("hospitality");
    expect(industryRecordCategory("clinic", "admin_intake")).toBe("bookings");
    expect(industryRecordCategory("clinic", "consultation_bill")).toBe("finance");
    expect(industryRecordCategory("salon", "no_show")).toBe("bookings");
    expect(industryRecordCategory("automobile", "job_card")).toBe("service");
    expect(industryRecordCategory("services", "work_order")).toBe("service");
    expect(industryRecordCategory("supermarket", "expiry_audit")).toBe("inventory");
    expect(industryRecordCategory("retail", "return_exchange")).toBe("orders");
    expect(industryRecordCategory("retail", "credit_sale")).toBe("finance");
    expect(industryRecordCategory("education", "batch_plan")).toBe("projects");
    expect(industryRecordCategory("education", "fee_installment")).toBe("finance");
    expect(industryRecordCategory("real_estate", "site_visit")).toBe("sales");
  });
});

describe("recommendedCategoriesForBusiness", () => {
  it("covers all 28 business types with valid calendar categories", () => {
    expect(BUSINESS_TYPE_IDS).toHaveLength(28);
    for (const bt of BUSINESS_TYPE_IDS) {
      const cats = recommendedCategoriesForBusiness(bt);
      expect(cats.length).toBeGreaterThanOrEqual(4);
      expect(new Set(cats).size).toBe(cats.length);
      for (const c of cats) {
        expect(CALENDAR_CATEGORY_META[c]).toBeDefined();
      }
    }
    expect(recommendedCategoriesForBusiness("food_beverage")).toContain("orders");
    expect(recommendedCategoriesForBusiness("food_beverage")).toContain("dining");
    expect(recommendedCategoriesForBusiness("photography_videography")).toContain("shoots");
    expect(recommendedCategoriesForBusiness("travel_tourism")).toContain("hospitality");
    expect(recommendedCategoriesForBusiness("healthcare_wellness")).toContain("bookings");
    expect(recommendedCategoriesForBusiness("automotive")).toContain("service");
    expect(recommendedCategoriesForBusiness("retail_ecommerce")).toContain("finance");
    expect(
      recommendedCategoriesForBusiness("technology_communication", "electronics_technology_retail"),
    ).toContain("orders");
  });
});

describe("expandUpcomingShiftEntries", () => {
  // 2026-12-28 is Monday (jsDay = 1), 2027-01-03 is Sunday (jsDay = 0)
  const monShift = {
    id: "shift-1",
    name: "Morning Shift",
    start_time: "09:00:00",
    end_time: "18:00:00",
    weekdays: [1, 2, 3, 4, 5, 6], // Mon..Sat in 0=Sun..6=Sat DB convention
  };

  it("uses 0=Sun..6=Sat weekday mapping matching Postgres & ShiftsTab and excludes approved leaves", () => {
    const entries = expandUpcomingShiftEntries({
      todayYmd: "2026-12-28", // Mon
      daysAhead: 8, // Mon Dec 28 through Mon Jan 4
      shift: monShift,
      approvedLeaveRanges: [
        { start_date: "2026-12-30", end_date: "2026-12-31" }, // Wed + Thu off
      ],
      staffName: "Asha",
      branchLabel: "Main Branch",
      assignedToMe: true,
    });

    const dates = entries.map((e) => e.date);
    // Expected: Mon 28, Tue 29, [Wed 30 leave], [Thu 31 leave], Fri 01, Sat 02, [Sun 03 off shift], Mon 04
    expect(dates).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2027-01-01",
      "2027-01-02",
      "2027-01-04",
    ]);
    expect(dates).not.toContain("2027-01-03"); // Sunday excluded
    expect(dates).not.toContain("2026-12-30"); // Leave excluded
    expect(dates).not.toContain("2026-12-31"); // Leave excluded
    expect(entries[0]).toMatchObject({
      sourceType: "shift",
      categoryKey: "workforce",
      timeLabel: "09:00–18:00",
      title: "Shift: Morning Shift",
      assignedToMe: true,
      assigneeLabel: "Asha",
      branchLabel: "Main Branch",
      manageTab: "shifts",
      workView: "me",
    });
  });

  it("supports string weekday names and Sunday (0) shifts", () => {
    const sunWed = expandUpcomingShiftEntries({
      todayYmd: "2026-12-28", // Mon
      daysAhead: 7,
      shift: {
        id: "shift-2",
        name: "Weekend + Midweek",
        start_time: "10:30",
        end_time: "19:30",
        weekdays: ["Sun", "wed"],
      },
      approvedLeaveRanges: [],
      staffName: "Kiran",
      branchLabel: "",
      assignedToMe: false,
    });
    expect(sunWed.map((e) => e.date)).toEqual(["2026-12-30", "2027-01-03"]);
  });

  it("returns empty array when shift is null or weekdays are empty", () => {
    expect(
      expandUpcomingShiftEntries({
        todayYmd: "2026-12-28",
        shift: null,
        approvedLeaveRanges: [],
        staffName: "Asha",
        branchLabel: "",
        assignedToMe: true,
      }),
    ).toEqual([]);

    expect(
      expandUpcomingShiftEntries({
        todayYmd: "2026-12-28",
        shift: { ...monShift, weekdays: [] },
        approvedLeaveRanges: [],
        staffName: "Asha",
        branchLabel: "",
        assignedToMe: true,
      }),
    ).toEqual([]);
  });
});

describe("expandTeamShiftSummaries", () => {
  it("computes daily active vs on-leave counts and raises priority when fully uncovered", () => {
    const out = expandTeamShiftSummaries({
      todayYmd: "2026-12-28", // Mon
      daysAhead: 3, // Mon 28, Tue 29, Wed 30
      shifts: [
        {
          id: "sh-team",
          name: "Front Desk",
          start_time: "09:00:00",
          end_time: "17:00:00",
          weekdays: [1, 2, 3],
          branchLabel: "Main",
          staffIds: ["s1", "s2"],
        },
        {
          id: "sh-empty",
          name: "Night Watch",
          start_time: "22:00:00",
          end_time: "06:00:00",
          weekdays: [1],
          branchLabel: "Main",
          staffIds: [],
        },
      ],
      approvedLeaves: [
        { staff_id: "s1", start_date: "2026-12-28", end_date: "2026-12-29" },
        { staff_id: "s2", start_date: "2026-12-29", end_date: "2026-12-29" },
      ],
    });

    const mon = out.find((x) => x.id === "team-shift:sh-team:2026-12-28");
    const tue = out.find((x) => x.id === "team-shift:sh-team:2026-12-29");
    const wed = out.find((x) => x.id === "team-shift:sh-team:2026-12-30");
    const empty = out.find((x) => x.id === "team-shift:sh-empty:2026-12-28");

    expect(mon?.subtitle).toBe("1 scheduled · 1 on leave");
    expect(mon?.priority).toBe("normal");
    expect(tue?.subtitle).toBe("0 scheduled · 2 on leave");
    expect(tue?.priority).toBe("high");
    expect(wed?.subtitle).toBe("2 staff scheduled");
    expect(empty?.subtitle).toBe("No staff assigned yet");
    expect(empty?.priority).toBe("normal");
  });
});

describe("buildMonthGrid", () => {
  it("builds Mon..Sun aligned calendar cells with accurate inMonth flags", () => {
    // December 2026 starts on Tuesday (2026-12-01), so Monday 2026-11-30 leads the grid
    const dec2026 = buildMonthGrid(2026, 11);
    expect(dec2026.length % 7).toBe(0);
    expect(dec2026[0]).toEqual({ ymd: "2026-11-30", inMonth: false });
    expect(dec2026[1]).toEqual({ ymd: "2026-12-01", inMonth: true });
    expect(dec2026.filter((c) => c.inMonth)).toHaveLength(31);

    // Leap year February 2028
    const feb2028 = buildMonthGrid(2028, 1);
    expect(feb2028.filter((c) => c.inMonth)).toHaveLength(29);
    expect(feb2028.some((c) => c.ymd === "2028-02-29" && c.inMonth)).toBe(true);
  });
});
