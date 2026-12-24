import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { priceCheckout } from "@/lib/growth-checkout.server";

function makeFakeDb(opts: {
  failedAttempts?: number;
  coupon?: Record<string, unknown> | null;
  voucher?: Record<string, unknown> | null;
}) {
  const insertedAttempts: { ok: boolean }[] = [];
  const queriedTables: string[] = [];

  const chain = (table: string) => {
    const state = { headCount: false };
    const result = () => {
      if (table === "coupon_attempts") return { data: null, count: opts.failedAttempts ?? 0, error: null };
      if (table === "coupons") return { data: opts.coupon ?? null, error: null };
      if (table === "platform_vouchers") return { data: opts.voucher ?? null, error: null };
      if (table === "businesses") return { data: { country: "India" }, error: null };
      if (table === "growth_settings") return { data: { referral_enabled: false, referee_discount_paise: 0 }, error: null };
      if (table === "subscription_payments" && state.headCount) return { data: null, count: 0, error: null };
      if (table === "coupon_redemptions" && state.headCount) return { data: null, count: 0, error: null };
      return { data: [], count: 0, error: null };
    };
    const q: Record<string, unknown> = {
      select(_cols?: string, o?: { count?: string; head?: boolean }) {
        if (o?.head) state.headCount = true;
        return q;
      },
      eq() { return q; },
      gt() { return q; },
      gte() { return q; },
      ilike() { return q; },
      order() { return q; },
      insert(row: { ok: boolean }) {
        if (table === "coupon_attempts") insertedAttempts.push(row);
        return Promise.resolve({ data: null, error: null });
      },
      maybeSingle() { return Promise.resolve(result()); },
      then(resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) {
        return Promise.resolve(result()).then(resolve, reject);
      },
    };
    return q;
  };

  const client = {
    from(table: string) {
      queriedTables.push(table);
      return chain(table);
    },
    rpc() {
      return Promise.resolve({ data: 0, error: null });
    },
  } as unknown as SupabaseClient<Database>;

  return { client, insertedAttempts, queriedTables };
}

describe("priceCheckout coupon_attempts rate limiting", () => {
  const baseInput = {
    businessId: "biz-1",
    userId: "user-1",
    planId: "growth",
    months: 1,
    grossPaise: 100_000,
    couponCode: "TESTCODE",
  };

  it("does not record a failed attempt when a coupon exists but was created by the same user", async () => {
    const db = makeFakeDb({
      coupon: {
        id: "c-1",
        code: "TESTCODE",
        status: "active",
        benefit: "percent",
        value: 20,
        created_by: "user-1",
        min_purchase_paise: 0,
        per_business_limit: 1,
        total_limit: null,
        used_count: 0,
        plan_ids: [],
        stackable: false,
      },
    });
    const res = await priceCheckout(db.client, baseInput);
    expect(res.couponMessage).toBe("You can't use a code you created");
    expect(db.insertedAttempts).toEqual([]);
  });

  it("does not record a failed attempt when a voucher exists but was created by the same user", async () => {
    const db = makeFakeDb({
      voucher: {
        id: "v-1",
        code: "TESTCODE",
        name: "Test",
        status: "active",
        discount_type: "fixed",
        value_paise: 10_000,
        remaining_paise: 10_000,
        percent_value: null,
        max_uses: 10,
        used_count: 0,
        target_business_id: null,
        expires_at: null,
        created_by: "user-1",
      },
    });
    const res = await priceCheckout(db.client, baseInput);
    expect(res.couponMessage).toBe("You can't use a voucher you created");
    expect(db.insertedAttempts).toEqual([]);
  });

  it("records a failed attempt when a code does not exist in coupons or vouchers", async () => {
    const db = makeFakeDb({ coupon: null, voucher: null });
    const res = await priceCheckout(db.client, baseInput);
    expect(res.couponMessage).toBe("This code doesn't exist");
    expect(db.insertedAttempts).toEqual([{ business_id: "biz-1", user_id: "user-1", ok: false }]);
  });

  it("does not record a failed attempt when recordAttempt is false", async () => {
    const db = makeFakeDb({ coupon: null, voucher: null });
    const res = await priceCheckout(db.client, { ...baseInput, recordAttempt: false });
    expect(res.couponMessage).toBe("This code doesn't exist");
    expect(db.insertedAttempts).toEqual([]);
  });

  it("returns prices with rate-limit message instead of throwing once locked out", async () => {
    const db = makeFakeDb({ failedAttempts: 10 });
    const res = await priceCheckout(db.client, baseInput);
    expect(res.netPaise).toBe(100_000);
    expect(res.couponMessage).toBe("Too many wrong codes. Please try again in an hour.");
    expect(db.queriedTables).not.toContain("coupons");
    expect(db.queriedTables).not.toContain("platform_vouchers");
    expect(db.insertedAttempts).toEqual([]);
  });
});
