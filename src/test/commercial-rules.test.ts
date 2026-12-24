import { describe, expect, it } from "vitest";
import {
  applyDiscounts,
  checkParentBeforeRestore,
  cyclePricePaise,
  evaluateVoucher,
  type DiscountRule,
  type VoucherRecord,
} from "@/lib/commercial-rules";

describe("commercial-rules", () => {
  it("computes quarterly, half-yearly, annual, and lifetime prices with setup fee and tax", () => {
    const plan = {
      monthly_price: 1000,
      quarterly_price: 2700,
      half_yearly_price: 5000,
      annual_price: 9600,
      lifetime_price: 49999,
      setup_fee: 500,
      tax_included: false,
    };
    expect(cyclePricePaise(plan, "quarterly")).toBe(Math.round(3200 * 100 * 1.18));
    expect(cyclePricePaise(plan, "lifetime")).toBe(Math.round(50499 * 100 * 1.18));
  });

  it("validates fixed voucher balance and blocks over-redemption or wrong business", () => {
    const v: VoucherRecord = {
      status: "active",
      discount_type: "fixed",
      value_paise: 50000,
      remaining_paise: 30000,
      percent_value: null,
      max_uses: 2,
      used_count: 1,
      target_business_id: "123456",
      expires_at: "2027-01-01T00:00:00Z",
    };
    const wrongBiz = evaluateVoucher(v, 40000, "999999", new Date("2026-06-01T00:00:00Z"));
    expect(wrongBiz.valid).toBe(false);

    const ok = evaluateVoucher(v, 40000, "123456", new Date("2026-06-01T00:00:00Z"));
    expect(ok.valid).toBe(true);
    expect(ok.discountPaise).toBe(30000);
    expect(ok.newRemainingPaise).toBe(0);
  });

  it("enforces discount priority, stacking rules, and max discount cap", () => {
    const rules: DiscountRule[] = [
      {
        id: "d1", name: "Agency 20%", discount_type: "percent", discount_value: 20,
        max_discount_paise: 15000, min_order_paise: 50000, stackable: true, priority: 1,
        eligible_account_types: ["agency"], eligible_plan_ids: [], status: "active",
        valid_from: "2026-01-01T00:00:00Z", valid_until: null,
      },
      {
        id: "d2", name: "Festival ₹100", discount_type: "fixed", discount_value: 100,
        max_discount_paise: null, min_order_paise: 0, stackable: true, priority: 2,
        eligible_account_types: ["business", "agency"], eligible_plan_ids: [], status: "active",
        valid_from: "2026-01-01T00:00:00Z", valid_until: null,
      },
    ];
    const res = applyDiscounts(100000, rules, { accountType: "agency", now: new Date("2026-06-01T00:00:00Z") });
    expect(res.appliedIds).toEqual(["d1", "d2"]);
    expect(res.totalDiscountPaise).toBe(25000);
    expect(res.finalPayablePaise).toBe(75000);
  });

  it("restricts new_user and early_bird discounts to unpaid accounts only", () => {
    const newOffer: DiscountRule[] = [{
      id: "nu1", name: "New User 20%", discount_category: "new_user", discount_type: "percent", discount_value: 20,
      max_discount_paise: null, min_order_paise: 0, stackable: false, priority: 1,
      eligible_account_types: ["business"], eligible_plan_ids: [], status: "active",
      valid_from: "2026-01-01T00:00:00Z", valid_until: null,
    }];
    expect(applyDiscounts(99900, newOffer, { accountType: "business", paidPayments: 0, now: new Date("2026-06-01T00:00:00Z") }).totalDiscountPaise).toBe(19980);
    expect(applyDiscounts(99900, newOffer, { accountType: "business", paidPayments: 1, now: new Date("2026-06-01T00:00:00Z") }).totalDiscountPaise).toBe(0);
  });

  it("blocks silent restore when parent business is deleted or archived", () => {
    expect(checkParentBeforeRestore("branch", { deleted_at: "2026-05-01T00:00:00Z", account_status: "active" }).allowed).toBe(false);
    expect(checkParentBeforeRestore("employee", { deleted_at: null, account_status: "archived" }).allowed).toBe(false);
    expect(checkParentBeforeRestore("branch", { deleted_at: null, account_status: "active" }).allowed).toBe(true);
    expect(checkParentBeforeRestore("business", null).allowed).toBe(true);
  });
});