import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  adminFrom: vi.fn(),
  adminRpc: vi.fn(),
  adminAuth: {
    admin: {
      getUserById: vi.fn(),
      listUsers: vi.fn(),
      createUser: vi.fn(),
      updateUserById: vi.fn(),
      generateLink: vi.fn(),
      signOut: vi.fn(),
    },
  },
  publicVerifyOtp: vi.fn(),
  sendEmail: vi.fn(),
  sendSms: vi.fn(),
  sendWhatsapp: vi.fn(),
  pgConfigured: vi.fn(() => false),
  getPg: vi.fn(),
  razorpayConfigured: vi.fn(() => false),
  razorpay: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validator: ((d: unknown) => unknown) | null = null;
    const chain = {
      middleware: () => chain,
      inputValidator: (fn: (d: unknown) => unknown) => {
        validator = fn;
        return chain;
      },
      handler: (fn: (args: { data: unknown; context: unknown }) => unknown) =>
        async (args: { data?: unknown; context?: unknown }) => {
          const parsed = validator ? validator(args.data) : args.data;
          return fn({ data: parsed, context: args.context });
        },
    };
    return chain;
  },
}));
vi.mock("@tanstack/react-start/server", () => ({
  getRequestIP: () => "127.0.0.1",
  getRequestHeader: () => "127.0.0.1",
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: state.adminFrom,
    rpc: state.adminRpc,
    auth: state.adminAuth,
    storage: { from: () => ({ list: async () => ({ data: [], error: null }), remove: async () => ({ data: [], error: null }) }) },
  },
}));
vi.mock("@/lib/public-client.server", () => ({
  createPublicClient: () => ({
    auth: {
      verifyOtp: state.publicVerifyOtp,
      signInWithPassword: vi.fn(),
    },
  }),
}));
vi.mock("@/lib/email.server", () => ({
  emailConfigured: () => true,
  sendEmail: state.sendEmail,
}));
vi.mock("@/lib/messaging.server", () => ({
  smsConfigured: () => true,
  whatsappConfigured: () => true,
  sendSmsMessage: state.sendSms,
  sendWhatsappMessage: state.sendWhatsapp,
}));
vi.mock("@/lib/mobile-auth.server", () => ({
  findExistingAuthUser: vi.fn(async () => ({ id: "u-1", email: "user@example.com", userMetadata: {} })),
  resolveLoginByMobile: vi.fn(async () => ({ userId: "u-1", email: "user@example.com", source: "owner_accounts" })),
  syncAuthWalletMobileMeta: vi.fn(async () => undefined),
  mobileInUseByOther: vi.fn(async () => null),
}));
vi.mock("@/lib/pg.server", () => ({
  pgConfigured: state.pgConfigured,
  getPg: state.getPg,
}));
vi.mock("@/lib/razorpay.server", () => ({
  razorpayConfigured: state.razorpayConfigured,
  razorpay: state.razorpay,
  razorpayEnv: () => ({ keyId: "rzp_test_123" }),
}));

import { requestLoginOtp, verifyLoginOtp } from "@/lib/otp-auth.functions";
import { clearMyTemporaryPassword } from "@/lib/account.functions";
import { changeAdminRole, invitePlatformAdmin, setPlatformAdminPassword } from "@/lib/admin.functions";
import { decidePendingBusiness, saveAdminBiSettings } from "@/lib/admin-bi.functions";
import { clearPlatformActivityLogs } from "@/lib/admin-cleanup.functions";
import { assignBusinessPlan, businessPlanAdmin, saveBusinessOverride, savePlan } from "@/lib/plans-admin.functions";
import { previewPlanPrices, startPlanPayment } from "@/lib/billing.functions";
import { accessSearch } from "@/lib/access-control.functions";
import { listPermissionRequests, requestPermission } from "@/lib/permission-requests.functions";
import { paymentsMonitor } from "@/lib/payments-admin.functions";

function q(result: { data?: unknown; error?: { message: string } | null; count?: number | null }) {
  const payload = { data: result.data ?? null, error: result.error ?? null, count: result.count ?? null };
  let sliceRange: [number, number] | null = null;
  const chain: Record<string, unknown> = {};
  for (const m of [
    "select",
    "insert",
    "update",
    "upsert",
    "delete",
    "eq",
    "neq",
    "in",
    "is",
    "not",
    "or",
    "lt",
    "gt",
    "gte",
    "lte",
    "ilike",
    "like",
    "filter",
    "order",
    "limit",
    "maybeSingle",
    "single",
  ]) {
    chain[m] = () => chain;
  }
  chain["range"] = (from: number, to: number) => {
    sliceRange = [from, to];
    return chain;
  };
  chain["then"] = (res: (v: unknown) => unknown) => {
    if (sliceRange && Array.isArray(payload.data)) {
      return Promise.resolve({ ...payload, data: payload.data.slice(sliceRange[0], sliceRange[1] + 1) }).then(res);
    }
    return Promise.resolve(payload).then(res);
  };
  return chain;
}

function makeCaller(perms: Record<string, boolean>, isMaster = false, rpcImpl?: (fn: string, args: Record<string, unknown>) => unknown) {
  return {
    userId: "caller-1",
    claims: { email: "caller@example.com", amr: [{ method: "recovery", timestamp: 1000 }] },
    supabase: {
      rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
        if (rpcImpl) {
          const out = rpcImpl(fn, args);
          if (out !== undefined) return out;
        }
        if (fn === "has_role") return { data: isMaster, error: null };
        if (fn === "has_platform_permission") return { data: Boolean(perms[String(args["_perm"])]), error: null };
        if (fn === "can_manage_business") return { data: true, error: null };
        return { data: true, error: null };
      }),
      from: vi.fn(() => q({ data: null, error: null })),
    },
  };
}

function jwtWithSession(sessionId: string): string {
  const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
  return `${b64({ alg: "HS256" })}.${b64({ session_id: sessionId })}.sig`;
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env["OTP_SECRET"] = "test-otp-secret";
  state.adminAuth.admin.signOut.mockResolvedValue({ error: null });
  state.pgConfigured.mockReturnValue(false);
});

describe("OTP auth & temporary password hardening", () => {
  it("hides provider delivery errors and masks mobile->email neutrally", async () => {
    state.adminRpc.mockResolvedValue({ data: { ok: true, expires_in: 600 }, error: null });
    state.sendEmail.mockRejectedValue(new Error("SMTP 550 mailbox unavailable"));
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const res = await (requestLoginOtp as unknown as (a: { data: unknown }) => Promise<{ ok: boolean; maskedTarget: string }>)({
      data: { identifier: "+91 98765 43210", channel: "email" },
    });

    expect(res.ok).toBe(true);
    expect(res.maskedTarget).toBe("your linked email address");
    expect(errSpy).toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it("rejects expired temporary password in verifyLoginOtp before calling generateLink", async () => {
    state.adminRpc.mockResolvedValue({
      data: { ok: true, user_id: "u-1", login_email: "owner@example.com", channel: "email" },
      error: null,
    });
    state.adminFrom.mockImplementation((table: string) => {
      if (table === "owner_accounts") {
        return q({
          data: { must_change_password: true, temp_password_expires_at: "2020-01-01T00:00:00Z" },
        });
      }
      return q({ data: [] });
    });

    await expect(
      (verifyLoginOtp as unknown as (a: { data: unknown }) => Promise<unknown>)({
        data: { identifier: "owner@example.com", code: "123456" },
      }),
    ).rejects.toThrow(/temporary password has expired/i);
    expect(state.adminAuth.admin.generateLink).not.toHaveBeenCalled();
  });

  it("blocks clearMyTemporaryPassword from an OTP login session while allowing recovery", async () => {
    state.adminRpc.mockResolvedValue({
      data: { ok: true, user_id: "u-1", login_email: "owner@example.com", channel: "email" },
      error: null,
    });
    const insertedAudits: unknown[] = [];
    state.adminFrom.mockImplementation((table: string) => {
      if (table === "audit_logs") {
        return {
          ...q({ data: [{ id: "log-1" }] }),
          insert: (row: unknown) => {
            insertedAudits.push(row);
            return Promise.resolve({ error: null });
          },
        };
      }
      return q({ data: null });
    });
    state.adminAuth.admin.generateLink.mockResolvedValue({
      data: { properties: { hashed_token: "tok" } },
      error: null,
    });
    state.publicVerifyOtp.mockResolvedValue({
      data: { session: { access_token: jwtWithSession("sess-otp"), refresh_token: "ref" } },
      error: null,
    });

    await (verifyLoginOtp as unknown as (a: { data: unknown }) => Promise<unknown>)({
      data: { identifier: "owner@example.com", code: "123456" },
    });
    expect(insertedAudits[0]).toMatchObject({
      action: "auth.otp_login",
      details: { session_id: "sess-otp" },
    });

    await expect(
      (clearMyTemporaryPassword as unknown as (a: { context: unknown }) => Promise<unknown>)({
        context: {
          userId: "u-1",
          claims: { session_id: "sess-otp", amr: [{ method: "otp", timestamp: 1000 }] },
          supabase: {},
        },
      }),
    ).rejects.toThrow(/Account page/i);

    state.adminFrom.mockImplementation((table: string) => {
      if (table === "audit_logs") return q({ data: [] });
      return q({ data: null });
    });
    const ok = await (clearMyTemporaryPassword as unknown as (a: { context: unknown }) => Promise<{ ok: boolean }>)({
      context: {
        userId: "u-1",
        claims: { session_id: "sess-rec", amr: [{ method: "recovery", timestamp: 2000 }] },
        supabase: {},
      },
    });
    expect(ok).toEqual({ ok: true });
  });
});

describe("admin team & cleanup hardening", () => {
  it("refuses creating orphan auth users in setPlatformAdminPassword", async () => {
    state.adminAuth.admin.listUsers.mockResolvedValue({ data: { users: [] }, error: null });
    await expect(
      (setPlatformAdminPassword as unknown as (a: { data: unknown; context: unknown }) => Promise<unknown>)({
        data: { email: "nobody@example.com", password: "", sendEmail: false, roleLabel: "Admin" },
        context: makeCaller({}, true),
      }),
    ).rejects.toThrow(/No account was found/i);
    expect(state.adminAuth.admin.createUser).not.toHaveBeenCalled();
  });

  it("blocks peer Super Admin from resetting/overwriting another Super Admin in invitePlatformAdmin", async () => {
    state.adminAuth.admin.listUsers.mockResolvedValue({
      data: { users: [{ id: "peer-1", email: "peer@example.com" }] },
      error: null,
    });
    state.adminFrom.mockImplementation((table: string) => {
      if (table === "platform_admin_roles") {
        return q({ data: { id: "role-super", name: "Super Admin", permissions: ["admins.manage"], active: true } });
      }
      if (table === "platform_admins") {
        return q({ data: { id: "pa-1", role_id: "role-super", active: true } });
      }
      return q({ data: null });
    });

    await expect(
      (invitePlatformAdmin as unknown as (a: { data: unknown; context: unknown }) => Promise<unknown>)({
        data: { email: "peer@example.com", roleId: "role-support", note: "", sendEmail: false, resetPassword: true },
        context: makeCaller({ "admins.manage": true }, false),
      }),
    ).rejects.toThrow(/Super Admin/i);
    expect(state.adminAuth.admin.updateUserById).not.toHaveBeenCalled();
  });

  it("does not return unchanged in changeAdminRole when target admin is inactive", async () => {
    state.adminAuth.admin.getUserById.mockResolvedValue({
      data: { user: { id: "target-1", email: "t@example.com" } },
      error: null,
    });
    let upserted: Record<string, unknown> | null = null;
    state.adminFrom.mockImplementation((table: string) => {
      if (table === "user_roles") return q({ data: null });
      if (table === "platform_admins") {
        return {
          ...q({ data: { id: "pa-1", email: "t@example.com", role_id: "role-fin", active: false, note: "" } }),
          upsert: (row: Record<string, unknown>) => {
            upserted = row;
            return Promise.resolve({ error: null });
          },
        };
      }
      if (table === "platform_admin_roles") return q({ data: { id: "role-fin", name: "Finance Admin", active: true } });
      return q({ data: null });
    });

    const res = await (changeAdminRole as unknown as (a: { data: unknown; context: unknown }) => Promise<{ direction: string }>)({
      data: { userId: "00000000-0000-0000-0000-000000000002", targetRoleId: "role-fin" },
      context: makeCaller({}, true),
    });
    expect(res.direction).not.toBe("unchanged");
    expect(upserted?.["active"]).toBe(true);
  });

  it("blocks wiping all audit_logs in clearPlatformActivityLogs", async () => {
    await expect(
      (clearPlatformActivityLogs as unknown as (a: { data: unknown; context: unknown }) => Promise<unknown>)({
        data: { mode: "all", reason: "wipe everything" },
        context: makeCaller({}, true),
      }),
    ).rejects.toThrow(/cannot be wiped completely/i);
  });
});

describe("BI, plans, billing, access control, permission requests & payments", () => {
  it("accepts businesses.manage or accounts.manage in decidePendingBusiness and validates BI schemas strictly", async () => {
    const bizRes = await (decidePendingBusiness as unknown as (a: { data: unknown; context: unknown }) => Promise<{ ok: boolean }>)({
      data: { businessId: "BIZ123", decision: "approve" },
      context: makeCaller({ "businesses.manage": true }, false),
    });
    expect(bizRes.ok).toBe(true);

    const accRes = await (decidePendingBusiness as unknown as (a: { data: unknown; context: unknown }) => Promise<{ ok: boolean }>)({
      data: { businessId: "BIZ123", decision: "approve" },
      context: makeCaller({ "accounts.manage": true }, false),
    });
    expect(accRes.ok).toBe(true);

    await expect(
      (saveAdminBiSettings as unknown as (a: { data: unknown; context: unknown }) => Promise<unknown>)({
        data: { healthRules: { healthyMin: 40, attentionMin: 60, atRiskMin: 20, inactivityDays: 30, lowUsageAiThreshold: 3 } },
        context: makeCaller({ "security.manage": true }, false),
      }),
    ).rejects.toThrow();

    await expect(
      (saveAdminBiSettings as unknown as (a: { data: unknown; context: unknown }) => Promise<unknown>)({
        data: { extraKey: 123 },
        context: makeCaller({ "security.manage": true }, false),
      }),
    ).rejects.toThrow();

    state.adminFrom.mockImplementation(() => q({ data: null }));
    const saved = await (saveAdminBiSettings as unknown as (a: { data: unknown; context: unknown }) => Promise<{ ok: boolean }>)({
      data: {
        healthRules: { healthyMin: 75, attentionMin: 45, atRiskMin: 20, inactivityDays: 30, lowUsageAiThreshold: 3 },
        alertRules: { failedPaymentsThreshold: 1, pendingApprovalsThreshold: 1, expiringDays: 7, aiErrorRatePct: 20, inactivityDays: 30, channels: ["in_app"] },
      },
      context: makeCaller({ "security.manage": true }, false),
    });
    expect(saved.ok).toBe(true);
  });

  it("splits plans-admin permissions and handles multi-owner business_owners + widened override keys", async () => {
    const planPayload = {
      isNew: false,
      customBusinessId: null,
      plan: {
        id: "starter",
        name: "Starter",
        description: "",
        position: 1,
        monthly_price: 999,
        annual_price: 9990,
        trial_days: 7,
        status: "active",
        features: null,
        max_staff: 5,
        max_branches: 1,
        max_departments: 2,
        max_ai_drafts_month: 100,
        max_ai_requests_month: 100,
        max_bookings_month: 100,
        max_quotations_month: 100,
        max_storage_mb: 100,
      },
    };
    await expect(
      (savePlan as unknown as (a: { data: unknown; context: unknown }) => Promise<unknown>)({
        data: planPayload,
        context: makeCaller({ "businesses.manage": true }, false),
      }),
    ).rejects.toThrow(/Change bills & plans/i);

    await expect(
      (assignBusinessPlan as unknown as (a: { data: unknown; context: unknown }) => Promise<unknown>)({
        data: { businessId: "123456", action: "assign", planId: "starter" },
        context: makeCaller({ "businesses.manage": true }, false),
      }),
    ).rejects.toThrow(/Change bills & plans/i);

    await expect(
      (saveBusinessOverride as unknown as (a: { data: unknown; context: unknown }) => Promise<unknown>)({
        data: { businessId: "123456", kind: "feature", key: "module_v2_feature_1234567890_extra_long_key_name", enabled: true },
        context: makeCaller({ "businesses.manage": true }, false),
      }),
    ).rejects.toThrow(/Access Control/i);

    state.adminFrom.mockImplementation((table: string) => {
      if (table === "businesses") return q({ data: { id: "123456", bid: "BIZ-12345678", name: "Demo" } });
      if (table === "business_owners") return q({ data: [{ email: "owner1@example.com" }, { email: "owner2@example.com" }] });
      if (table === "owner_accounts" || table === "business_plans") return q({ data: null });
      return q({ data: [] });
    });
    const detail = await (businessPlanAdmin as unknown as (a: { data: unknown; context: unknown }) => Promise<{ ownerEmail: string }>)({
      data: { businessId: "123456" },
      context: makeCaller({ "businesses.view": true }, false),
    });
    expect(detail.ownerEmail).toBe("owner1@example.com");

    const ovOk = await (saveBusinessOverride as unknown as (a: { data: unknown; context: unknown }) => Promise<{ ok: boolean }>)({
      data: { businessId: "123456", kind: "feature", key: "module_v2_feature_1234567890_extra_long_key_name", enabled: true },
      context: makeCaller({ "access.manage": true }, false),
    });
    expect(ovOk.ok).toBe(true);
  });

  it("blocks inactive plans in startPlanPayment and previewPlanPrices", async () => {
    state.adminFrom.mockImplementation((table: string) => {
      if (table === "plans") {
        return q({ data: { id: "legacy", monthly_price: 999, annual_price: 9990, status: "inactive", is_custom: false, custom_business_id: null } });
      }
      return q({ data: [] });
    });

    await expect(
      (startPlanPayment as unknown as (a: { data: unknown; context: unknown }) => Promise<unknown>)({
        data: { businessId: "123456", plan: "legacy", months: 1 },
        context: makeCaller({}, false),
      }),
    ).rejects.toThrow(/can't be paid online/i);

    const preview = await (previewPlanPrices as unknown as (a: { data: unknown; context: unknown }) => Promise<unknown[]>)({
      data: { businessId: "123456", items: [{ plan: "legacy", months: 1 }] },
      context: makeCaller({}, false),
    });
    expect(preview).toEqual([]);
  });

  it("allows access.manage or businesses.view in accessSearch", async () => {
    state.adminFrom.mockImplementation(() => q({ data: [] }));
    const r1 = await (accessSearch as unknown as (a: { data: unknown; context: unknown }) => Promise<{ businesses: unknown[] }>)({
      data: { q: "coffee" },
      context: makeCaller({ "access.manage": true }, false),
    });
    expect(r1.businesses).toEqual([]);
    const r2 = await (accessSearch as unknown as (a: { data: unknown; context: unknown }) => Promise<{ businesses: unknown[] }>)({
      data: { q: "coffee" },
      context: makeCaller({ "businesses.view": true }, false),
    });
    expect(r2.businesses).toEqual([]);
  });

  it("batches business_plan_id lookups in listPermissionRequests and paginates requestPermission", async () => {
    state.adminRpc.mockImplementation(async (fn: string, args: Record<string, unknown>) => {
      if (fn === "business_plan_id") return { data: args["_business_id"] === "123456" ? "pro" : "trial", error: null };
      return { data: null, error: null };
    });
    const reqRows = [
      { id: "r1", business_id: "123456", permission_key: "crm", reason: "need", requested_days: null, status: "pending", decision_note: "", expires_at: null, created_at: "2026-01-01", decided_at: null, requester_email: "a@b.com" },
      { id: "r2", business_id: "123456", permission_key: "crm", reason: "need2", requested_days: null, status: "pending", decision_note: "", expires_at: null, created_at: "2026-01-02", decided_at: null, requester_email: "a@b.com" },
    ];
    state.adminFrom.mockImplementation((table: string) => {
      if (table === "permission_requests") return q({ data: reqRows });
      if (table === "access_permissions") return q({ data: [{ key: "crm", label: "CRM", plan_gated: true, parent_feature: null }] });
      if (table === "businesses") return q({ data: [{ id: "123456", name: "Acme", bid: "BIZ-12345678" }] });
      if (table === "plans") return q({ data: [{ id: "pro", features: ["crm"] }] });
      return q({ data: [] });
    });

    const list = await (listPermissionRequests as unknown as (a: { data: unknown; context: unknown }) => Promise<Array<{ plan_includes: boolean }>>)({
      data: { status: "pending" },
      context: makeCaller({ "access.manage": true }, false),
    });
    expect(list).toHaveLength(2);
    expect(list[0]?.plan_includes).toBe(true);
    expect(state.adminRpc).toHaveBeenCalledTimes(1);

    const catKeys = Array.from({ length: 600 }, (_, i) => ({ key: `perm_${i}` }));
    state.adminFrom.mockImplementation((table: string) => {
      if (table === "access_permissions") return q({ data: catKeys });
      return q({ data: [] });
    });
    const reqOk = await (requestPermission as unknown as (a: { data: unknown; context: unknown }) => Promise<{ ok: boolean }>)({
      data: { businessId: "123456", key: "perm_550", reason: "Need access for branch", days: 7 },
      context: {
        ...makeCaller({}, false),
        supabase: {
          ...makeCaller({}, false).supabase,
          from: () => ({ insert: async () => ({ error: null }) }),
        },
      },
    });
    expect(reqOk.ok).toBe(true);
  });

  it("emits truncation warnings when refunds or events hit 100 rows in paymentsMonitor", async () => {
    const hundredRefunds = Array.from({ length: 100 }, (_, i) => ({
      id: `rf-${i}`, payment_id: "p1", business_id: "123456", amount_paise: 100, status: "processed", reason: "", error: "", rzp_refund_id: `r_${i}`, created_at: "2026-01-01T00:00:00Z",
    }));
    const hundredEvents = Array.from({ length: 100 }, (_, i) => ({
      id: `ev-${i}`, event: "payment.captured", order_id: `o_${i}`, received_at: "2026-01-01T00:00:00Z", processed_at: "2026-01-01T00:00:01Z", result: "ok",
    }));
    state.adminFrom.mockImplementation((table: string) => {
      if (table === "payment_refunds") return q({ data: hundredRefunds });
      if (table === "razorpay_webhook_events") return q({ data: hundredEvents });
      return q({ data: [] });
    });

    const out = await (paymentsMonitor as unknown as (a: { context: unknown }) => Promise<{
      truncated: { refunds: boolean; events: boolean };
      warnings: string[];
    }>)({ context: makeCaller({ "payments.view": true }, false) });

    expect(out.truncated.refunds).toBe(true);
    expect(out.truncated.events).toBe(true);
    expect(out.warnings.some((w) => /Refunds list is capped/.test(w))).toBe(true);
    expect(out.warnings.some((w) => /Webhook events list is capped/.test(w))).toBe(true);
  });
});
