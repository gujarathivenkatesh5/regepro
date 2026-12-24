import { describe, expect, it, vi } from "vitest";
import { buildAffiliateClickCounts, buildGrowthOverview, generateBatchCouponCode, inTimeWindow } from "@/lib/growth-overview";

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { __mockAdmin: true },
}));

import { requireGrowthAdmin } from "@/lib/growth-admin-auth.server";

function mockRpcClient(opts: { master: boolean; growth: boolean; error?: string }) {
  const client = {
    async rpc(name: string, args: Record<string, unknown>) {
      if (this !== client) throw new Error("Lost client receiver");
      if (opts.error) return { data: null, error: { message: opts.error } };
      if (name === "has_role" && args["_role"] === "admin") return { data: opts.master, error: null };
      if (name === "has_platform_permission" && args["_perm"] === "growth.manage") return { data: opts.growth, error: null };
      return { data: false, error: null };
    },
  };
  return client;
}

describe("requireGrowthAdmin", () => {
  it("allows Master Admin even if growth.manage is not explicitly listed", async () => {
    const res = await requireGrowthAdmin({ supabase: mockRpcClient({ master: true, growth: false }), userId: "admin-1" });
    expect(res.isMasterAdmin).toBe(true);
    expect(res.db).toEqual({ __mockAdmin: true });
  });

  it("allows delegated admin with growth.manage and marks non-master", async () => {
    const res = await requireGrowthAdmin({ supabase: mockRpcClient({ master: false, growth: true }), userId: "staff-1" });
    expect(res.isMasterAdmin).toBe(false);
    expect(res.db).toEqual({ __mockAdmin: true });
  });

  it("rejects users without admin role or growth.manage", async () => {
    await expect(
      requireGrowthAdmin({ supabase: mockRpcClient({ master: false, growth: false }), userId: "user-1" }),
    ).rejects.toThrow("Missing permission: Growth & Revenue");
  });

  it("fails closed when permission RPC returns an error", async () => {
    await expect(
      requireGrowthAdmin({ supabase: mockRpcClient({ master: true, growth: true, error: "RPC boom" }), userId: "admin-1" }),
    ).rejects.toThrow("RPC boom");
  });
});

describe("buildGrowthOverview", () => {
  const now = new Date("2026-12-23T12:00:00Z");

  it("matches SQL growth_overview metrics, windowing, campaigns, and referral leaders", () => {
    const overview = buildGrowthOverview({
      from: "2026-12-01T00:00:00Z",
      to: "2026-12-31T23:59:59Z",
      now,
      coupons: [
        { id: "c1", campaign_id: "g1", status: "active", expires_at: "2027-01-01T00:00:00Z", total_limit: 10, used_count: 2 },
        { id: "c2", campaign_id: "g1", status: "active", expires_at: "2026-11-01T00:00:00Z", total_limit: null, used_count: 0 },
        { id: "c3", campaign_id: null, status: "active", expires_at: null, total_limit: 5, used_count: 5 },
      ],
      redemptions: [
        { id: "r1", coupon_id: "c1", payment_id: "p1", status: "applied", discount_paise: 10000, created_at: "2026-12-10T10:00:00Z" },
        { id: "r2", coupon_id: "c1", payment_id: "p2", status: "applied", discount_paise: 5000, created_at: "2026-10-10T10:00:00Z" },
        { id: "r3", coupon_id: "c1", payment_id: null, status: "reversed", discount_paise: 5000, created_at: "2026-12-11T10:00:00Z" },
      ],
      payments: [
        { id: "p1", business_id: "BIZ1", status: "paid", coupon_id: "c1", gross_paise: 100000, amount_paise: 85000, refunded_paise: 5000, discount_paise: 10000, referral_discount_paise: 5000, paid_at: "2026-12-10T10:05:00Z", created_at: "2026-12-10T10:00:00Z" },
        { id: "p2", business_id: "BIZ2", status: "paid", coupon_id: "c1", gross_paise: null, amount_paise: 50000, refunded_paise: 0, discount_paise: 0, referral_discount_paise: 0, paid_at: "2026-10-10T10:05:00Z", created_at: "2026-10-10T10:00:00Z" },
        { id: "p3", business_id: "BIZ3", status: "pending", coupon_id: "c1", gross_paise: 50000, amount_paise: 50000, refunded_paise: 0, discount_paise: 0, referral_discount_paise: 0, paid_at: null, created_at: "2026-12-15T10:00:00Z" },
      ],
      wallet: [
        { entry_type: "credit", credit_type: "promotional", amount_paise: 20000, created_at: "2026-12-05T00:00:00Z" },
        { entry_type: "credit", credit_type: "referral", amount_paise: 15000, created_at: "2026-12-06T00:00:00Z" },
        { entry_type: "credit", credit_type: "ai", amount_paise: 500, created_at: "2026-12-06T00:00:00Z" },
        { entry_type: "debit", credit_type: "promotional", amount_paise: -8000, created_at: "2026-12-08T00:00:00Z" },
      ],
      referrals: [
        { code_id: "rc1", referred_business_id: "BIZ1", status: "rewarded", created_at: "2026-12-02T00:00:00Z" },
        { code_id: "rc2", referred_business_id: "BIZ4", status: "registered", created_at: "2026-12-04T00:00:00Z" },
      ],
      commissions: [
        { amount_paise: 12000, status: "pending", created_at: "2026-12-10T00:00:00Z" },
        { amount_paise: 9000, status: "approved", created_at: "2026-11-10T00:00:00Z" },
      ],
      fraudOpen: 2,
      campaigns: [{ id: "g1", name: "Winter Launch", code: "CMP-WINTER" }],
      codes: [
        { id: "rc1", code: "REF-BIZ", business_id: "BIZ9", group_id: null, affiliate_id: null },
        { id: "rc2", code: "REF-AFF", business_id: null, group_id: null, affiliate_id: "a1" },
      ],
      businessNames: new Map([["BIZ9", "Sunrise Clinic"]]),
      groupNames: new Map(),
      affiliateNames: new Map([["a1", "Ravi Partner"]]),
    });

    expect(overview.coupons_total).toBe(3);
    expect(overview.coupons_active).toBe(1);
    expect(overview.coupons_expired).toBe(1);
    expect(overview.redemptions).toBe(1);
    expect(overview.pending_payments_with_coupon).toBe(1);
    expect(overview.gross_sales_paise).toBe(100000);
    expect(overview.collected_paise).toBe(85000);
    expect(overview.refunded_paise).toBe(5000);
    expect(overview.discount_paise).toBe(15000);
    expect(overview.referral_revenue_paise).toBe(80000);
    expect(overview.promo_revenue_paise).toBe(80000);
    expect(overview.credits_issued_paise).toBe(35000);
    expect(overview.credits_used_paise).toBe(8000);
    expect(overview.referral_rewards_paise).toBe(15000);
    expect(overview.referrals_registered).toBe(2);
    expect(overview.referrals_successful).toBe(1);
    expect(overview.affiliate_conversions).toBe(1);
    expect(overview.commissions_pending_paise).toBe(12000);
    expect(overview.commissions_approved_paise).toBe(9000);
    expect(overview.fraud_open).toBe(2);
    expect(overview.top_campaigns).toEqual([{ name: "Winter Launch", code: "CMP-WINTER", redemptions: 1, discount_paise: 10000, revenue_paise: 80000 }]);
    expect(overview.referral_leaders).toEqual([
      { name: "Sunrise Clinic", code: "REF-BIZ", successful: 1, total: 1 },
      { name: "Ravi Partner", code: "REF-AFF", successful: 0, total: 1 },
    ]);
  });

  it("handles unbounded time windows cleanly", () => {
    expect(inTimeWindow("2020-01-01T00:00:00Z", null, null)).toBe(true);
    expect(inTimeWindow(null, null, null)).toBe(true);
    expect(inTimeWindow(null, Date.parse("2026-01-01T00:00:00Z"), null)).toBe(false);
  });

  it("includes platform voucher and auto-discount payments in promo_revenue_paise", () => {
    const overview = buildGrowthOverview({
      coupons: [],
      redemptions: [],
      payments: [
        { id: "v1", business_id: "BIZ1", status: "paid", coupon_id: null, voucher_id: "vid1", auto_discount_paise: 0, gross_paise: 99900, amount_paise: 69900, refunded_paise: 0, discount_paise: 30000, referral_discount_paise: 0, paid_at: "2026-12-20T00:00:00Z", created_at: "2026-12-20T00:00:00Z" },
        { id: "a1", business_id: "BIZ2", status: "paid", coupon_id: null, voucher_id: null, auto_discount_paise: 15000, gross_paise: 99900, amount_paise: 84900, refunded_paise: 0, discount_paise: 15000, referral_discount_paise: 0, paid_at: "2026-12-21T00:00:00Z", created_at: "2026-12-21T00:00:00Z" },
      ],
      wallet: [],
      referrals: [],
      commissions: [],
      fraudOpen: 0,
      campaigns: [],
      codes: [],
      businessNames: new Map(),
      groupNames: new Map(),
      affiliateNames: new Map(),
    });
    expect(overview.discount_paise).toBe(45000);
    expect(overview.promo_revenue_paise).toBe(154800);
  });
});

describe("buildAffiliateClickCounts & generateBatchCouponCode", () => {
  it("counts total and last-30-day affiliate link clicks", () => {
    const now = new Date("2026-12-23T00:00:00Z");
    const counts = buildAffiliateClickCounts(
      [
        { affiliate_id: "a1", created_at: "2026-12-20T00:00:00Z" },
        { affiliate_id: "a1", created_at: "2026-10-01T00:00:00Z" },
        { affiliate_id: "a2", created_at: "2026-12-22T00:00:00Z" },
      ],
      now,
    );
    expect(counts).toEqual([
      { affiliate_id: "a1", total: 2, last30: 1 },
      { affiliate_id: "a2", total: 1, last30: 1 },
    ]);
  });

  it("generates sanitized uppercase coupon batch codes", () => {
    expect(generateBatchCouponCode("fest-2026!")).toMatch(/^FEST2026-[A-Z2-9]{8}$/);
    expect(generateBatchCouponCode("")).toMatch(/^[A-Z2-9]{8}$/);
  });
});
