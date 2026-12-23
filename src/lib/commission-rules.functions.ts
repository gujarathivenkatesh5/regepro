// Master Admin commission rules and holding period. Rules are applied by the database when a commission is created.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireGrowthAdmin } from "./growth-admin-auth.server";

export const commissionRulesData = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { db } = await requireGrowthAdmin(context);
    const [rules, plans, affs, settings] = await Promise.all([
      db.from("affiliate_commission_rules").select("*").order("created_at", { ascending: false }).limit(500),
      db.from("plans").select("id, name").neq("status", "archived").order("position").limit(500),
      db.from("affiliates").select("id, name, email").eq("status", "approved").order("name").limit(1000),
      db.from("growth_settings").select("affiliate_hold_days").eq("id", 1).maybeSingle(),
    ]);
    for (const r of [rules, plans, affs, settings]) if (r.error) throw new Error(r.error.message);
    return { rules: rules.data ?? [], plans: plans.data ?? [], affiliates: affs.data ?? [], holdDays: settings.data?.affiliate_hold_days ?? 30 };
  });

const ruleSchema = z.object({
  id: z.string().uuid().nullable(), planId: z.string().max(100).nullable(), affiliateId: z.string().uuid().nullable(),
  commissionType: z.enum(["percent", "fixed"]), percent: z.number().min(0).max(100), fixedPaise: z.number().int().min(0).max(100_000_000),
  recurring: z.boolean(), recurringPayments: z.number().int().min(1).max(120).nullable(), minPaymentPaise: z.number().int().min(0).max(100_000_000),
  holdDays: z.number().int().min(0).max(365).nullable(), startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(), active: z.boolean(), note: z.string().max(300),
}).refine((r) => !r.startsOn || !r.endsOn || r.endsOn >= r.startsOn, { message: "End date must be after the start date" });

export const saveCommissionRule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof ruleSchema>) => ruleSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { db } = await requireGrowthAdmin(context);
    const row = {
      plan_id: data.planId, affiliate_id: data.affiliateId, commission_type: data.commissionType, percent: data.percent, fixed_paise: data.fixedPaise,
      recurring: data.recurring, recurring_payments: data.recurring ? data.recurringPayments : null, min_payment_paise: data.minPaymentPaise,
      hold_days: data.holdDays, starts_on: data.startsOn, ends_on: data.endsOn, active: data.active, note: data.note, updated_at: new Date().toISOString(),
    };
    const q = data.id
      ? db.from("affiliate_commission_rules").update(row).eq("id", data.id)
      : db.from("affiliate_commission_rules").insert({ ...row, created_by: context.userId });
    const { error } = await q;
    if (error) throw new Error(error.message);
    await db.from("audit_logs").insert({
      actor_id: context.userId,
      action: data.id ? "growth.commission_rule_updated" : "growth.commission_rule_created",
      details: { id: data.id, planId: data.planId, affiliateId: data.affiliateId, active: data.active },
    });
    return { ok: true };
  });

export const deleteCommissionRule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db } = await requireGrowthAdmin(context);
    const { error } = await db.from("affiliate_commission_rules").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    await db.from("audit_logs").insert({ actor_id: context.userId, action: "growth.commission_rule_deleted", details: { id: data.id } });
    return { ok: true };
  });

export const saveHoldDays = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { days: number }) => z.object({ days: z.number().int().min(0).max(365) }).parse(d))
  .handler(async ({ data, context }) => {
    const { db } = await requireGrowthAdmin(context);
    const { error } = await db.from("growth_settings").update({ affiliate_hold_days: data.days, updated_at: new Date().toISOString() }).eq("id", 1);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
