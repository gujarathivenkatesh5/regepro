import { describe, expect, it } from "vitest";
import { basicPay, overtimeHours, parsePayLines, payslipTotals, periodStart } from "@/lib/payroll-rules";

describe("payroll preparation", () => {
  it("monthly salary is fixed whatever the attendance", () => {
    expect(basicPay("monthly", 20000, 3, 20)).toBe(20000);
  });
  it("daily pay multiplies by days present", () => {
    expect(basicPay("daily", 800, 22.5, 0)).toBe(18000);
  });
  it("hourly pay multiplies by hours worked", () => {
    expect(basicPay("hourly", 150, 0, 160.5)).toBe(24075);
  });
  it("overtime counts only hours beyond the standard day", () => {
    expect(overtimeHours([9.5, 7, 8, 10], 8)).toBe(3.5);
  });
  it("net = earnings minus deductions", () => {
    expect(
      payslipTotals({
        basic: 20000, allowances: [{ label: "Travel", amount: 1500 }], incentives: 1000, commission: 500,
        overtimePay: 300, reimbursements: 200, deductions: [{ label: "PF", amount: 1800 }, { label: "Advance", amount: 2000 }],
      }),
    ).toEqual({ gross: 23500, totalDeductions: 3800, net: 19700 });
  });
  it("drops lines without a label or with a negative amount", () => {
    expect(parsePayLines([{ label: "HRA", amount: 500 }, { label: "", amount: 1 }, { label: "x", amount: -5 }])).toEqual([{ label: "HRA", amount: 500 }]);
  });
  it("month must be valid", () => {
    expect(periodStart("2026-11")).toBe("2026-11-01");
    expect(periodStart("2026-13")).toBeNull();
  });
});
