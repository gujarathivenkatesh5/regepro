import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { pointsSourceRules, prepaidSourceRules } from "./loyalty-source";
import type { AccountProgram, LoyaltyAccount, PublicLoyaltyAccount } from "./loyalty-accounts";
const common = { reason: z.string().trim().min(3).max(300), requestId: z.string().uuid() };
export const listLoyaltyAccounts = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().min(1).max(40), offset: z.number().int().min(0).default(0), query: z.string().trim().max(100).default(""), unlinked: z.boolean().default(false) }).parse(d))
  .handler(async ({ data, context }) => {
    const [isMasterRes, allowed] = await Promise.all([
      context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" }),
      context.supabase.rpc("loyalty_can", { _business_id: data.businessId, _action: "read" }),
    ]);
    if (isMasterRes.data !== true && (allowed.error || allowed.data !== true)) throw new Error("not_allowed");
    const q = context.supabase.from("loyalty_accounts").select("id,code,program_id,customer_id,card_type,balance,tier,expires_at,status,frozen_at,frozen_scope,created_at,customer:customers(name,phone)", { count: "exact" }).eq("business_id", data.businessId).order("created_at", { ascending: false }).order("id").range(data.offset, data.offset + 49);
    if (data.unlinked) q.is("customer_id", null);
    if (data.query) q.ilike("code", `%${data.query.replace(/[%_]/g, "")}%`);
    const [accounts, programs] = await Promise.all([q, context.supabase.from("loyalty_programs").select("id,name,card_type,description,reward,color,active,account_tiers,status,source_rules").eq("business_id", data.businessId).in("card_type", ["points", "prepaid", "gift", "membership", "rewards", "cashback", "custom"]).order("created_at", { ascending: false })]);
    if (accounts.error) throw new Error(accounts.error.message); if (programs.error) throw new Error(programs.error.message);
    const rows = (accounts.data ?? []) as unknown as LoyaltyAccount[];
    const ids = rows.filter((a) => a.card_type === "points" && a.customer_id).map((a) => a.customer_id as string);
    if (ids.length) {
      const points = await context.supabase.from("customer_points").select("customer_id,balance").eq("business_id", data.businessId).in("customer_id", ids);
      if (points.error) throw new Error(points.error.message);
      const map = new Map((points.data ?? []).map((p) => [p.customer_id, p.balance]));
      for (const a of rows) if (a.card_type === "points") a.balance = a.customer_id ? Number(map.get(a.customer_id) ?? 0) : 0;
    }
    return { rows, total: accounts.count ?? 0, programs: (programs.data ?? []) as AccountProgram[] };
  });
export const issueLoyaltyAccount = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ ...common, programId: z.string().uuid(), customerId: z.string().uuid(), initial: z.number().min(0).max(1000000), tier: z.string().max(80), expiresAt: z.string().datetime().nullable() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: result, error } = await context.supabase.rpc("loyalty_account_issue", { _program_id: data.programId, _customer_id: data.customerId, _initial: data.initial, _tier: data.tier, _expires_at: data.expiresAt as string, _reason: data.reason, _request_id: data.requestId });
    if (error) throw new Error(error.message); return result as { code: string; duplicate: boolean };
  });
export const actLoyaltyAccount = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ ...common, code: z.string().regex(/^[A-Za-z0-9]{6,12}$/), kind: z.enum(["credit","redeem","adjust","reverse","details","revoke","restore"]), amount: z.number().min(-1000000).max(1000000), tier: z.string().max(80), expiresAt: z.string().datetime().nullable(), customerId: z.string().uuid().nullable(), eventId: z.string().uuid().nullable().default(null) }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: result, error } = await context.supabase.rpc("loyalty_account_action", { _code: data.code, _kind: data.kind, _amount: data.amount, _tier: data.tier, _expires_at: data.expiresAt as string, _customer_id: data.customerId as string, _reason: data.reason, _request_id: data.requestId, _event_id: data.eventId as string });
    if (error) throw new Error(error.message); return result;
  });
export const getLoyaltyAccount = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ code: z.string().regex(/^[A-Za-z0-9]{6,12}$/) }).parse(d))
  .handler(async ({ data }): Promise<(PublicLoyaltyAccount & { business_theme?: import("./theme").BusinessThemeChoice | null }) | null> => {
    const { createPublicClient } = await import("./public-client.server");
    const result = await createPublicClient().rpc("loyalty_account_public", { _code: data.code });
    if (result.error) throw new Error("This card couldn't be loaded.");
    const acc = (result.data as (PublicLoyaltyAccount & { business_theme?: import("./theme").BusinessThemeChoice | null }) | null) ?? null;
    if (!acc) return null;
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { loadPublicBusinessTheme } = await import("./public-review.server");
      const { countryLocale } = await import("./world-locale");
      const { data: row } = await supabaseAdmin
        .from("loyalty_accounts")
        .select("business_id")
        .eq("code", data.code)
        .maybeSingle();
      if (row?.business_id) {
        const [theme, crm, biz] = await Promise.all([
          loadPublicBusinessTheme(row.business_id),
          supabaseAdmin.from("crm_settings").select("currency").eq("business_id", row.business_id).maybeSingle(),
          supabaseAdmin.from("businesses").select("country").eq("id", row.business_id).maybeSingle(),
        ]);
        acc.business_theme = theme;
        const saved = typeof crm.data?.currency === "string" ? crm.data.currency.trim() : "";
        const fromCountry = biz.data?.country ? countryLocale(biz.data.country).currency : "";
        acc.currency = (saved || fromCountry || "INR").toUpperCase();
      } else {
        acc.business_theme = null;
        acc.currency = acc.currency || "INR";
      }
    } catch {
      acc.business_theme = null;
      acc.currency = acc.currency || "INR";
    }
    return acc;
  });

export const saveLoyaltySourceRules = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
 .inputValidator((d: unknown) => z.object({ businessId: z.string().min(1).max(40), programId: z.string().uuid(), rules: z.union([pointsSourceRules, prepaidSourceRules]).nullable() }).parse(d))
 .handler(async ({ data, context }) => {
  const [isMasterRes, allowed, viewAsRes] = await Promise.all([
    context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" }),
    context.supabase.rpc("has_business_permission", { _business_id: data.businessId, _permission: "loyalty.manage" }),
    context.supabase.rpc("view_as_active_for", { _business_id: data.businessId }),
  ]);
  if (viewAsRes.error) throw new Error(`Couldn't verify View-As status: ${viewAsRes.error.message}`);
  if (viewAsRes.data === true && isMasterRes.data !== true) throw new Error("Exit View-As before making changes.");
  if (isMasterRes.data !== true && (allowed.error || allowed.data !== true)) throw new Error("not_allowed");
  const saved = await context.supabase.from("loyalty_programs").update({ source_rules: data.rules }).eq("business_id", data.businessId).eq("id", data.programId).select("id").single();
  if (saved.error) throw new Error(saved.error.message);
  return { saved: true };
 });
export const actLoyaltySource = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
 .inputValidator((d: unknown) => z.object({ code: z.string().regex(/^[A-Za-z0-9]{6,12}$/), expectedRules: z.union([pointsSourceRules, prepaidSourceRules]), action: z.enum(["purchase", "top_up", "reward"]), minor: z.number().int().min(1).max(100_000_000).nullable(), rewardIndex: z.number().int().min(0).max(11).nullable(), reason: z.string().trim().min(3).max(220), requestId: z.string().uuid() }).parse(d))
 .handler(async ({ data, context }) => {
  const result = await context.supabase.rpc("loyalty_source_action", { _code: data.code, _expected_rules: data.expectedRules, _action: data.action, _minor: data.minor as number, _reward_index: data.rewardIndex as number, _reason: data.reason, _request_id: data.requestId });
  if (result.error) throw new Error(result.error.message);
  return result.data;
 });
