import { describe, expect, it } from "vitest";
import { BUSINESS_TYPE_IDS } from "@/lib/business-types";
import {
  addDaysYmd,
  buildIcsExport,
  buildMonthGrid,
  buildWeekGrid,
  bucketForDate,
  CALENDAR_CATEGORY_META,
  CALENDAR_GROUP_BUCKETS,
  CALENDAR_SOURCE_LABELS,
  expandTeamShiftSummaries,
  expandUpcomingShiftEntries,
  extractProjectCalendarTeam,
  extractSessionCalendarTeam,
  filterCalendarItems,
  formatCategoryTeamNames,
  formatCategoryTeamsSummary,
  industryRecordCategory,
  recommendedCategoriesForBusiness,
  sortCalendarItems,
  summarizeByCategory,
  summarizeByTeamMember,
  taskCategoryKey,
  timelineSlotForTime,
  type CalendarSourceType,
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
    assigneeId: overrides.assigneeId ?? null,
    assigneeLabel: overrides.assigneeLabel ?? "Team",
    ...(overrides.relatedStaffIds !== undefined ? { relatedStaffIds: overrides.relatedStaffIds } : {}),
    ...(overrides.categoryTeams !== undefined ? { categoryTeams: overrides.categoryTeams } : {}),
    ...(overrides.assignedCategories !== undefined ? { assignedCategories: overrides.assignedCategories } : {}),
    ...(overrides.branchId !== undefined ? { branchId: overrides.branchId } : {}),
    branchLabel: overrides.branchLabel ?? "",
    ...(overrides.customerName !== undefined ? { customerName: overrides.customerName } : {}),
    ...(overrides.contactPhone !== undefined ? { contactPhone: overrides.contactPhone } : {}),
    ...(overrides.contactEmail !== undefined ? { contactEmail: overrides.contactEmail } : {}),
    ...(overrides.location !== undefined ? { location: overrides.location } : {}),
    ...(overrides.detailNotes !== undefined ? { detailNotes: overrides.detailNotes } : {}),
    ...(overrides.moduleLabel !== undefined ? { moduleLabel: overrides.moduleLabel } : {}),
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

    // Medical / surgery records
    expect(industryRecordCategory("clinic", "surgery")).toBe("bookings");
    expect(industryRecordCategory("clinic", "surgery_schedule")).toBe("bookings");
    expect(industryRecordCategory("clinic", "doctor_round")).toBe("bookings");
    expect(industryRecordCategory("clinic", "opd_visit")).toBe("bookings");
    expect(industryRecordCategory("clinic", "diagnostic_slot")).toBe("bookings");
    expect(industryRecordCategory("healthcare", "consultation")).toBe("bookings");
    expect(industryRecordCategory("custom", "surgery_schedule")).toBe("bookings");

    // Salon & spa records
    expect(industryRecordCategory("salon", "bridal_booking")).toBe("bookings");
    expect(industryRecordCategory("salon", "stylist_session")).toBe("bookings");

    // Service site visits & installations
    expect(industryRecordCategory("services", "site_visit")).toBe("service");
    expect(industryRecordCategory("services", "installation")).toBe("service");
    expect(industryRecordCategory("retail", "installation")).toBe("service");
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

describe("CALENDAR_SOURCE_LABELS", () => {
  it("provides a non-empty human label for every CalendarSourceType", () => {
    const allSources: CalendarSourceType[] = [
      "task",
      "lead",
      "crm_followup",
      "customer_visit",
      "quotation",
      "support_ticket",
      "invoice",
      "recurring_billing",
      "portal_document",
      "order",
      "appointment",
      "reservation",
      "waitlist",
      "room_stay",
      "shoot",
      "service_job",
      "asset_allocation",
      "maintenance",
      "warranty",
      "document_expiry",
      "workflow",
      "campaign",
      "stock_expiry",
      "project",
      "project_session",
      "purchase_order",
      "content",
      "shift",
      "leave",
      "booking_block",
      "special_day",
      "visit_pack",
    ];
    expect(Object.keys(CALENDAR_SOURCE_LABELS).sort()).toEqual([...allSources].sort());
    for (const src of allSources) {
      expect(CALENDAR_SOURCE_LABELS[src].trim().length).toBeGreaterThan(2);
    }
  });
});

describe("filterCalendarItems attribution, module & rich text search", () => {
  const today = "2026-12-28";
  const items: RoleCalendarItem[] = [
    makeItem({
      id: "task-asha",
      sourceType: "task",
      assigneeId: "s-asha",
      branchId: "br-main",
      assignedToMe: true,
      title: "Call supplier",
      detailNotes: "Verify granite shipment timing",
      moduleLabel: "Staff Tasks",
    }),
    makeItem({
      id: "task-branch",
      sourceType: "task",
      assigneeId: null,
      branchId: "br-main",
      title: "Sanitize reception",
      moduleLabel: "Staff Tasks",
    }),
    makeItem({
      id: "task-other-branch",
      sourceType: "task",
      assigneeId: null,
      branchId: "br-north",
      title: "Check generator",
      moduleLabel: "Staff Tasks",
    }),
    makeItem({
      id: "session-multi",
      sourceType: "project_session",
      categoryKey: "shoots",
      assigneeId: "s-kiran",
      relatedStaffIds: ["s-kiran", "s-asha"],
      branchId: "br-main",
      title: "Sangeet coverage",
      customerName: "Meera Nair",
      contactPhone: "+919876543210",
      location: "Taj West End Lawn",
      moduleLabel: "Project Sessions",
    }),
    makeItem({
      id: "visit-unassigned",
      sourceType: "customer_visit",
      categoryKey: "customer",
      assigneeId: null,
      branchId: "br-north",
      title: "Walk-in check-in",
      customerName: "Vikram Patel",
      contactPhone: "9988776655",
      moduleLabel: "Client Visits",
    }),
  ];

  it("filters by assigneeId including __mine__, __unassigned__, relatedStaffIds, and staffBranchId inheritance", () => {
    expect(filterCalendarItems(items, { assigneeId: "all", todayYmd: today })).toHaveLength(5);
    expect(filterCalendarItems(items, { assigneeId: "", todayYmd: today })).toHaveLength(5);
    expect(filterCalendarItems(items, { assigneeId: "__mine__", todayYmd: today }).map((x) => x.id)).toEqual([
      "task-asha",
    ]);
    expect(filterCalendarItems(items, { assigneeId: "__unassigned__", todayYmd: today }).map((x) => x.id)).toEqual([
      "task-other-branch",
      "task-branch",
      "visit-unassigned",
    ]);
    // Direct + relatedStaffIds + branch-task inheritance (not non-task visit even if unassigned)
    expect(
      filterCalendarItems(items, {
        assigneeId: "s-asha",
        staffBranchId: "br-main",
        todayYmd: today,
      }).map((x) => x.id),
    ).toEqual(["task-asha", "session-multi", "task-branch"]);
    // Without staffBranchId, branch-level unassigned task is not matched
    expect(
      filterCalendarItems(items, { assigneeId: "s-asha", todayYmd: today }).map((x) => x.id),
    ).toEqual(["task-asha", "session-multi"]);
    // Direct & related for Kiran
    expect(
      filterCalendarItems(items, { assigneeId: "s-kiran", staffBranchId: "br-north", todayYmd: today }).map(
        (x) => x.id,
      ),
    ).toEqual(["task-other-branch", "session-multi"]);
  });

  it("filters by sourceType and branchId", () => {
    expect(
      filterCalendarItems(items, { sourceType: "project_session", todayYmd: today }).map((x) => x.id),
    ).toEqual(["session-multi"]);
    expect(
      filterCalendarItems(items, { branchId: "br-north", todayYmd: today }).map((x) => x.id),
    ).toEqual(["task-other-branch", "visit-unassigned"]);
    expect(
      filterCalendarItems(items, { sourceType: "task", branchId: "br-main", todayYmd: today }).map((x) => x.id),
    ).toEqual(["task-asha", "task-branch"]);
  });

  it("matches search text across customerName, contactPhone, location, moduleLabel, and detailNotes", () => {
    expect(filterCalendarItems(items, { search: "meera", todayYmd: today }).map((x) => x.id)).toEqual([
      "session-multi",
    ]);
    expect(filterCalendarItems(items, { search: "9988776655", todayYmd: today }).map((x) => x.id)).toEqual([
      "visit-unassigned",
    ]);
    expect(filterCalendarItems(items, { search: "taj west", todayYmd: today }).map((x) => x.id)).toEqual([
      "session-multi",
    ]);
    expect(filterCalendarItems(items, { search: "client visits", todayYmd: today }).map((x) => x.id)).toEqual([
      "visit-unassigned",
    ]);
    expect(filterCalendarItems(items, { search: "granite", todayYmd: today }).map((x) => x.id)).toEqual([
      "task-asha",
    ]);
  });
});

describe("buildWeekGrid", () => {
  it("builds Mon..Sun 7-day UTC grids across month and year boundaries", () => {
    // 2026-12-30 is Wednesday -> Mon Dec 28, 2026 through Sun Jan 3, 2027
    const yearCross = buildWeekGrid("2026-12-30");
    expect(yearCross).toEqual([
      { ymd: "2026-12-28", weekdayShort: "Mon", dayNum: 28 },
      { ymd: "2026-12-29", weekdayShort: "Tue", dayNum: 29 },
      { ymd: "2026-12-30", weekdayShort: "Wed", dayNum: 30 },
      { ymd: "2026-12-31", weekdayShort: "Thu", dayNum: 31 },
      { ymd: "2027-01-01", weekdayShort: "Fri", dayNum: 1 },
      { ymd: "2027-01-02", weekdayShort: "Sat", dayNum: 2 },
      { ymd: "2027-01-03", weekdayShort: "Sun", dayNum: 3 },
    ]);

    // Sunday anchor stays in the same Mon..Sun week
    expect(buildWeekGrid("2027-01-03")).toEqual(yearCross);

    // Leap-year February -> March boundary (2028-02-29 is Tuesday)
    const leapWeek = buildWeekGrid("2028-02-29");
    expect(leapWeek[0]).toEqual({ ymd: "2028-02-28", weekdayShort: "Mon", dayNum: 28 });
    expect(leapWeek[1]).toEqual({ ymd: "2028-02-29", weekdayShort: "Tue", dayNum: 29 });
    expect(leapWeek[2]).toEqual({ ymd: "2028-03-01", weekdayShort: "Wed", dayNum: 1 });
    expect(leapWeek).toHaveLength(7);
  });
});

describe("summarizeByTeamMember", () => {
  const today = "2026-12-28";
  const members = [
    { id: "m1", name: "Asha", branchId: "b1", roleName: "Lead Coordinator" },
    { id: "m2", name: "Kiran", branchId: "b2", roleName: "Photographer" },
    { id: "m3", name: "Rohan", branchId: "b1" },
  ];

  it("summarizes tasks, leads, bookings, shoots, overdue, today, and appends __unassigned__ when needed", () => {
    const items: RoleCalendarItem[] = [
      makeItem({
        id: "t1",
        sourceType: "task",
        date: "2026-12-27",
        overdue: true,
        assigneeId: "m1",
        branchId: "b1",
      }),
      makeItem({
        id: "l1",
        sourceType: "lead",
        date: "2026-12-28",
        assigneeId: "m1",
        branchId: "b1",
      }),
      makeItem({
        id: "l2",
        sourceType: "crm_followup",
        date: "2026-12-29",
        assigneeId: "m1",
        branchId: "b1",
      }),
      makeItem({
        id: "b1",
        sourceType: "appointment",
        date: "2026-12-28",
        assigneeId: "m1",
        branchId: "b1",
      }),
      makeItem({
        id: "sh1",
        sourceType: "shoot",
        date: "2026-12-28",
        assigneeId: "m2",
        branchId: "b2",
      }),
      makeItem({
        id: "ps1",
        sourceType: "project_session",
        categoryKey: "shoots",
        date: "2026-12-30",
        assigneeId: "m2",
        relatedStaffIds: ["m2", "m1"],
      }),
      // Branch task inherited by both m1 & m3 (b1) AND also unassigned directly
      makeItem({
        id: "t-branch",
        sourceType: "task",
        date: "2026-12-28",
        assigneeId: null,
        branchId: "b1",
      }),
      // Pure unassigned booking
      makeItem({
        id: "bk-unassigned",
        sourceType: "reservation",
        date: "2026-12-26",
        overdue: true,
        assigneeId: null,
        branchId: "b2",
      }),
    ];

    const summary = summarizeByTeamMember(items, members, today);
    expect(summary).toEqual([
      {
        id: "m1",
        name: "Asha",
        roleName: "Lead Coordinator",
        branchId: "b1",
        total: 6,
        overdue: 1,
        today: 3,
        tasks: 2,
        leads: 2,
        bookings: 1,
        shoots: 1,
      },
      {
        id: "m2",
        name: "Kiran",
        roleName: "Photographer",
        branchId: "b2",
        total: 2,
        overdue: 0,
        today: 1,
        tasks: 0,
        leads: 0,
        bookings: 0,
        shoots: 2,
      },
      {
        id: "m3",
        name: "Rohan",
        roleName: "",
        branchId: "b1",
        total: 1,
        overdue: 0,
        today: 1,
        tasks: 1,
        leads: 0,
        bookings: 0,
        shoots: 0,
      },
      {
        id: "__unassigned__",
        name: "Unassigned / Desk",
        roleName: "Shared queue",
        branchId: null,
        total: 2,
        overdue: 1,
        today: 1,
        tasks: 1,
        leads: 0,
        bookings: 1,
        shoots: 0,
      },
    ]);
  });

  it("omits __unassigned__ when all items have an assigneeId or relatedStaffIds", () => {
    const items: RoleCalendarItem[] = [
      makeItem({ id: "a1", sourceType: "task", assigneeId: "m1" }),
      makeItem({
        id: "a2",
        sourceType: "shift",
        assigneeId: null,
        relatedStaffIds: ["m2"],
      }),
    ];
    const summary = summarizeByTeamMember(items, members, today);
    expect(summary.map((x) => x.id)).toEqual(["m1", "m2", "m3"]);
  });
});

describe("shift attribution & month-long team shift expansion", () => {
  it("populates assigneeId, relatedStaffIds, branchId, and moduleLabel on upcoming shifts and 31-day team shifts", () => {
    const personal = expandUpcomingShiftEntries({
      todayYmd: "2026-12-28",
      daysAhead: 2,
      shift: {
        id: "sh-1",
        name: "Morning",
        start_time: "09:00:00",
        end_time: "17:00:00",
        weekdays: [1],
      },
      approvedLeaveRanges: [],
      staffId: "s-1",
      staffName: "Asha",
      branchId: "br-1",
      branchLabel: "Main",
      assignedToMe: true,
    });
    expect(personal).toHaveLength(1);
    expect(personal[0]).toMatchObject({
      assigneeId: "s-1",
      relatedStaffIds: ["s-1"],
      branchId: "br-1",
      moduleLabel: "Shifts",
    });

    const team = expandTeamShiftSummaries({
      todayYmd: "2026-12-28",
      daysAhead: 28,
      shifts: [
        {
          id: "sh-team",
          name: "Studio",
          start_time: "10:00:00",
          end_time: "19:00:00",
          weekdays: [1], // 4 Mondays in 28 days
          branchId: "br-2",
          branchLabel: "Studio Branch",
          staffIds: ["s-1", "s-2"],
        },
      ],
      approvedLeaves: [],
    });
    expect(team).toHaveLength(4);
    expect(team[0]).toMatchObject({
      assigneeId: null,
      relatedStaffIds: ["s-1", "s-2"],
      branchId: "br-2",
      moduleLabel: "Team shifts",
    });
  });
});

describe("timelineSlotForTime & CALENDAR_GROUP_BUCKETS", () => {
  it("classifies morning, afternoon, evening, and all_day accurately", () => {
    expect(CALENDAR_GROUP_BUCKETS.map((b) => b.key)).toEqual([
      "all_day",
      "morning",
      "afternoon",
      "evening",
    ]);

    expect(timelineSlotForTime("00:00")).toBe("morning");
    expect(timelineSlotForTime("09:30")).toBe("morning");
    expect(timelineSlotForTime("11:59")).toBe("morning");
    expect(timelineSlotForTime("09:00–18:00")).toBe("morning");
    expect(timelineSlotForTime("SLA 08:45")).toBe("morning");
    expect(timelineSlotForTime("10 am")).toBe("morning");

    expect(timelineSlotForTime("12:00")).toBe("afternoon");
    expect(timelineSlotForTime("14:15")).toBe("afternoon");
    expect(timelineSlotForTime("16:59")).toBe("afternoon");
    expect(timelineSlotForTime("Pickup 13:00")).toBe("afternoon");
    expect(timelineSlotForTime("2:30 pm")).toBe("afternoon");

    expect(timelineSlotForTime("17:00")).toBe("evening");
    expect(timelineSlotForTime("19:45")).toBe("evening");
    expect(timelineSlotForTime("23:59")).toBe("evening");
    expect(timelineSlotForTime("Return 18:10")).toBe("evening");
    expect(timelineSlotForTime("6 pm – 11 pm")).toBe("evening");

    expect(timelineSlotForTime("All day")).toBe("all_day");
    expect(timelineSlotForTime("Due date")).toBe("all_day");
    expect(timelineSlotForTime("Active")).toBe("all_day");
    expect(timelineSlotForTime("Shoot day")).toBe("all_day");
    expect(timelineSlotForTime("")).toBe("all_day");
    expect(timelineSlotForTime("25:00")).toBe("all_day");
    expect(timelineSlotForTime("12:75")).toBe("all_day");
  });
});

describe("buildIcsExport", () => {
  it("generates RFC-5545 VCALENDAR with UTC timed events, DATE all-day events, and escaped text", () => {
    const timed = makeItem({
      id: "job:123",
      sourceId: "123",
      sourceType: "service_job",
      categoryKey: "bookings",
      categoryLabel: "Appointments & Queue",
      date: "2026-12-28",
      timeLabel: "10:30–12:15",
      title: "ACL Reconstruction, Patient A; Pre-op",
      subtitle: "Clinic · Surgery / Procedure Schedule",
      assigneeLabel: "Dr. Meera (Surgeon)",
      location: "OT-2, Floor 3; Main Wing",
      branchLabel: "City Hospital",
      customerName: "Rohan Das",
      contactPhone: "+919876543210",
      detailNotes: "Confirm fasting\\consent\nPrepare kit; sterile tray, extra gowns",
      moduleLabel: "Clinic · Surgery / Procedure Schedule",
      status: "in_progress",
      priority: "urgent",
    });
    const allDay = makeItem({
      id: "task:456",
      sourceId: "456",
      sourceType: "task",
      categoryKey: "general",
      categoryLabel: "General",
      date: "2026-12-31",
      timeLabel: "Due date",
      title: "Year-end stock audit",
      subtitle: "Store checklist",
      status: "cancelled",
      moduleLabel: "Staff Tasks",
    });

    const ics = buildIcsExport([timed, allDay], "City Hospital; Main, Calendar");
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("VERSION:2.0\r\n");
    expect(ics).toContain("X-WR-CALNAME:City Hospital\\; Main\\, Calendar\r\n");

    // Timed event UTC DTSTART/DTEND
    expect(ics).toContain("DTSTART:20261228T103000Z\r\n");
    expect(ics).toContain("DTEND:20261228T121500Z\r\n");
    expect(ics).toContain("SUMMARY:ACL Reconstruction\\, Patient A\\; Pre-op\r\n");
    expect(ics).toContain("LOCATION:OT-2\\, Floor 3\\; Main Wing · City Hospital\r\n");
    expect(ics).toContain("CATEGORIES:Appointments & Queue,Clinic · Surgery / Procedure Schedule\r\n");
    expect(ics).toContain(
      "DESCRIPTION:Clinic · Surgery / Procedure Schedule\\nCustomer: Rohan Das\\nPhone: +919876543210\\nAssigned: Dr. Meera (Surgeon)\\nStatus: in_progress\\nPriority: urgent\\nConfirm fasting\\\\consent\\nPrepare kit\\; sterile tray\\, extra gowns\r\n",
    );
    expect(ics).toContain("STATUS:CONFIRMED\r\n");

    // All-day event DATE DTSTART/DTEND across year boundary
    expect(ics).toContain("DTSTART;VALUE=DATE:20261231\r\n");
    expect(ics).toContain("DTEND;VALUE=DATE:20270101\r\n");
    expect(ics).toContain("STATUS:CANCELLED\r\n");
  });

  it("defaults single timed events to 1 hour duration and supports shorthand business aliases", () => {
    const singleTime = makeItem({
      id: "appt:789",
      date: "2026-12-28",
      timeLabel: "23:30",
      title: "Late round",
    });
    const ics = buildIcsExport([singleTime], "Clinic");
    expect(ics).toContain("DTSTART:20261228T233000Z\r\n");
    expect(ics).toContain("DTEND:20261229T003000Z\r\n");

    expect(recommendedCategoriesForBusiness("clinic")).toContain("bookings");
    expect(recommendedCategoriesForBusiness("studio")).toContain("shoots");
    expect(recommendedCategoriesForBusiness("salon")).toContain("bookings");
    expect(recommendedCategoriesForBusiness("restaurant")).toContain("dining");
    expect(recommendedCategoriesForBusiness("hotel")).toContain("hospitality");
    expect(recommendedCategoriesForBusiness("automobile")).toContain("service");
    expect(recommendedCategoriesForBusiness("education")).toContain("projects");
    expect(recommendedCategoriesForBusiness("retail")).toContain("inventory");
    expect(recommendedCategoriesForBusiness("services")).toContain("sales");
  });
});

describe("extractProjectCalendarTeam & extractSessionCalendarTeam", () => {
  const STAFF_RAHUL = "11111111-1111-4111-8111-111111111111";
  const STAFF_KIRAN = "22222222-2222-4222-8222-222222222222";
  const STAFF_PRIYA = "33333333-3333-4333-8333-333333333333";
  const STAFF_MGR = "44444444-4444-4444-8444-444444444444";

  const staffNameMap = new Map([
    [STAFF_RAHUL, "Rahul"],
    [STAFF_KIRAN, "Kiran"],
    [STAFF_PRIYA, "Priya"],
    [STAFF_MGR, "Asha"],
  ]);
  const staffLowerNameMap = new Map([
    ["rahul", STAFF_RAHUL],
    ["kiran", STAFF_KIRAN],
    ["priya", STAFF_PRIYA],
    ["asha", STAFF_MGR],
  ]);

  it("extracts deduplicated relatedStaffIds, categoryTeams, and formatted summary for parent projects", () => {
    const res = extractProjectCalendarTeam({
      managerStaffId: STAFF_MGR,
      custom: {
        team_ids: [STAFF_RAHUL, STAFF_MGR],
        team_names: ["Rahul", "Asha"],
        category_teams: [
          { category: "Traditional Photo", staffIds: [STAFF_RAHUL], staffNames: ["Rahul"] },
          { category: "Drone", staffIds: [STAFF_KIRAN], staffNames: ["Kiran", "Guest Pilot"] },
        ],
      },
      staffNameMap,
      staffLowerNameMap,
    });

    expect(res.relatedStaffIds).toEqual([STAFF_MGR, STAFF_RAHUL, STAFF_KIRAN]);
    expect(res.assignedCategories).toEqual(["Traditional Photo", "Drone"]);
    expect(res.categorySummary).toBe("Traditional Photo: Rahul; Drone: Kiran, Guest Pilot");
    expect(res.assigneeLabel).toBe("Traditional Photo: Rahul; Drone: Kiran, Guest Pilot");
    expect(res.categoryTeams).toEqual([
      { category: "Traditional Photo", staffIds: [STAFF_RAHUL], staffNames: ["Rahul"] },
      { category: "Drone", staffIds: [STAFF_KIRAN], staffNames: ["Kiran", "Guest Pilot"] },
    ]);

    // Project with manager & team_ids only (no category_teams)
    const simpleProj = extractProjectCalendarTeam({
      managerStaffId: STAFF_MGR,
      custom: { team_ids: [STAFF_PRIYA] },
      staffNameMap,
      staffLowerNameMap,
    });
    expect(simpleProj.relatedStaffIds).toEqual([STAFF_MGR, STAFF_PRIYA]);
    expect(simpleProj.categoryTeams).toEqual([]);
    expect(simpleProj.categorySummary).toBe("");
    expect(simpleProj.assigneeLabel).toBe("Asha, Priya");

    // Empty / malformed custom falls back cleanly
    const emptyProj = extractProjectCalendarTeam({
      managerStaffId: null,
      custom: null,
      staffNameMap,
      staffLowerNameMap,
      fallbackLabel: "Project team",
    });
    expect(emptyProj.relatedStaffIds).toEqual([]);
    expect(emptyProj.assigneeLabel).toBe("Project team");
  });

  it("extracts session category teams, combines with assigned_staff, and resolves token names", () => {
    const res = extractSessionCalendarTeam({
      categories: ["Traditional Photo", "Drone", "Same-Day Edit"],
      assignedStaff: [STAFF_RAHUL, "Priya (Lead)", "External Sound Guy"],
      customValues: {
        category_teams: [
          { category: "Traditional Photo", staffIds: [STAFF_RAHUL], staffNames: ["Rahul"] },
          { category: "Drone", staffIds: [STAFF_KIRAN], staffNames: [] },
        ],
      },
      staffNameMap,
      staffLowerNameMap,
    });

    expect(res.relatedStaffIds).toEqual([STAFF_RAHUL, STAFF_KIRAN, STAFF_PRIYA]);
    expect(res.assignedCategories).toEqual(["Traditional Photo", "Drone", "Same-Day Edit"]);
    expect(res.categorySummary).toBe("Traditional Photo: Rahul; Drone: Kiran");
    expect(res.assigneeLabel).toBe(
      "Traditional Photo: Rahul; Drone: Kiran; Team: Priya, External Sound Guy",
    );

    // Fallback when custom_values.category_teams is absent (e.g. clinic/construction categories + assigned_staff)
    const nonStudioFallback = extractSessionCalendarTeam({
      categories: ["Electrical & Lighting Team", "Carpentry & Custom Joinery"],
      assignedStaff: [STAFF_KIRAN, "Master Electrician"],
      customValues: {},
      staffNameMap,
      staffLowerNameMap,
    });
    expect(nonStudioFallback.relatedStaffIds).toEqual([STAFF_KIRAN]);
    expect(nonStudioFallback.assignedCategories).toEqual([
      "Electrical & Lighting Team",
      "Carpentry & Custom Joinery",
    ]);
    expect(nonStudioFallback.categorySummary).toBe(
      "Electrical & Lighting Team: Kiran, Master Electrician; Carpentry & Custom Joinery: Kiran, Master Electrician",
    );

    expect(
      formatCategoryTeamNames(
        { category: "Drone", staffIds: [STAFF_KIRAN], staffNames: ["Kiran", "Guest"] },
        staffNameMap,
      ),
    ).toEqual(["Kiran", "Guest"]);
    expect(
      formatCategoryTeamsSummary(
        [{ category: "Electrical", staffIds: [], staffNames: [] }],
        staffNameMap,
      ),
    ).toBe("Electrical: Unassigned");
  });

  it("filters, searches, and aggregates workload for multi-category project & session items", () => {
    const today = "2026-12-28";
    const projItem = makeItem({
      id: "project-due:p1",
      sourceId: "p1",
      sourceType: "project",
      categoryKey: "projects",
      date: "2026-12-30",
      assigneeId: STAFF_MGR,
      assigneeLabel: "Traditional Photo: Rahul; Drone: Kiran",
      relatedStaffIds: [STAFF_MGR, STAFF_RAHUL, STAFF_KIRAN],
      categoryTeams: [
        { category: "Traditional Photo", staffIds: [STAFF_RAHUL], staffNames: ["Rahul"] },
        { category: "Drone", staffIds: [STAFF_KIRAN], staffNames: ["Kiran"] },
      ],
      assignedCategories: ["Traditional Photo", "Drone"],
      title: "Project due: Kapoor Wedding",
    });
    const sessItem = makeItem({
      id: "session:s1",
      sourceId: "s1",
      sourceType: "project_session",
      categoryKey: "shoots",
      date: "2026-12-28",
      assigneeId: STAFF_RAHUL,
      assigneeLabel: "Consultation & Diagnostics: Priya",
      relatedStaffIds: [STAFF_PRIYA],
      categoryTeams: [
        { category: "Consultation & Diagnostics", staffIds: [STAFF_PRIYA], staffNames: ["Priya"] },
      ],
      assignedCategories: ["Consultation & Diagnostics"],
      title: "Day 1: Morning Haldi",
    });

    // Filtering by any category team member in relatedStaffIds
    expect(filterCalendarItems([projItem, sessItem], { assigneeId: STAFF_KIRAN, todayYmd: today }).map((x) => x.id)).toEqual([
      "project-due:p1",
    ]);
    // Search matches category role & crew names
    expect(filterCalendarItems([projItem, sessItem], { search: "diagnostics", todayYmd: today }).map((x) => x.id)).toEqual([
      "session:s1",
    ]);
    expect(filterCalendarItems([projItem, sessItem], { search: "drone", todayYmd: today }).map((x) => x.id)).toEqual([
      "project-due:p1",
    ]);

    const workload = summarizeByTeamMember(
      [projItem, sessItem],
      [
        { id: STAFF_MGR, name: "Asha", branchId: null },
        { id: STAFF_KIRAN, name: "Kiran", branchId: null },
        { id: STAFF_PRIYA, name: "Priya", branchId: null },
      ],
      today,
    );
    expect(workload.find((w) => w.id === STAFF_KIRAN)?.total).toBe(1);
    expect(workload.find((w) => w.id === STAFF_PRIYA)?.shoots).toBe(1);
    expect(workload.some((w) => w.id === "__unassigned__")).toBe(false);
  });
});
