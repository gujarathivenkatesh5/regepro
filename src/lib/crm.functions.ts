import { BUSINESS_ID_RE } from "@/lib/business-id";
// CRM assistant. Reads only what the caller may read (their own session + RLS), rate-limited per person.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { readAllPages } from "@/lib/complete-read";
import { generateText } from "./ai.server";
import { getBusinessType } from "./business-types";
import { REVIEW_LANGUAGES } from "./review-rules";
import { buildPipelinePrompt, buildRecordPrompt, CRM_TASKS, type CrmTask } from "./crm-prompts";
import { conversionRate, groupLeads, isOpen, pipelineValue, sourceLabel, stageLabel } from "./crm-rules";

export const crmAssist = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(BUSINESS_ID_RE),
        task: z.enum(CRM_TASKS.map((t) => t.id) as [CrmTask, ...CrmTask[]]),
        leadId: z.string().uuid().optional(),
        customerId: z.string().uuid().optional(),
        language: z.enum(REVIEW_LANGUAGES).default("English"),
        style: z.enum(["decorative", "friendly", "clean"]).default("decorative"),
        focusNote: z.string().max(300).optional(),
      })
      .refine((v) => v.task === "pipeline" || !!v.leadId || !!v.customerId, { message: "Pick a lead or customer first." })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const sb = context.supabase;
    const { data: ok } = await sb.rpc("allow_crm_ai", { _business_id: data.businessId });
    if (!ok) throw new Error("The assistant isn't available right now (no CRM access, or the hourly limit was reached).");
    const { loadBusinessAiTaskSettings } = await import("./ai-task-settings.server");
    const taskSettings = await loadBusinessAiTaskSettings(sb, data.businessId, "crm");

    const [{ data: b }, { data: services }, { data: settings }] = await Promise.all([
      sb
        .from("businesses")
        .select("name, location, business_type, custom_business_type_name, description, phone, business_email")
        .eq("id", data.businessId)
        .maybeSingle(),
      sb.from("business_services").select("name").eq("business_id", data.businessId).order("position"),
      sb.from("crm_settings").select("currency").eq("business_id", data.businessId).maybeSingle(),
    ]);
    const business = {
      name: b?.name || "the business",
      category: b?.custom_business_type_name || getBusinessType(b?.business_type ?? "").label,
      location: b?.location ?? "",
      description: b?.description ?? "",
      phone: b?.phone ?? "",
      email: b?.business_email ?? "",
      services: (services ?? []).map((s) => s.name),
    };
    const currency = settings?.currency?.trim() || "USD";

    if (data.task === "pipeline") {
      const [leads, acts, customers] = await Promise.all([
        readAllPages((from, to) =>
          sb
            .from("leads")
            .select("id, status, value, source, created_at, won_at, expected_close, assigned_staff_id, branch_id, lost_reason, stage_changed_at")
            .eq("business_id", data.businessId)
            .order("id")
            .range(from, to),
        ),
        readAllPages((from, to) =>
          sb
            .from("crm_activities")
            .select("id, due_at, done_at, customer_id, created_at")
            .eq("business_id", data.businessId)
            .order("id")
            .range(from, to),
        ),
        readAllPages((from, to) =>
          sb
            .from("customers")
            .select("id, created_at")
            .eq("business_id", data.businessId)
            .order("id")
            .range(from, to),
        ),
      ]);
      const ls = leads.map((l) => ({ ...l, value: Number(l.value) }));
      if (!ls.length) throw new Error("There are no leads to analyse yet.");
      const now = Date.now();
      const lastAct = new Map<string, number>();
      for (const a of acts) if (a.customer_id) lastAct.set(a.customer_id, Math.max(lastAct.get(a.customer_id) ?? 0, Date.parse(a.created_at)));
      const stageCounts: Record<string, number> = {};
      for (const l of ls) stageCounts[stageLabel(l.status)] = (stageCounts[stageLabel(l.status)] ?? 0) + 1;
      const lostReasons: Record<string, number> = {};
      for (const l of ls.filter((x) => x.status === "lost")) lostReasons[l.lost_reason] = (lostReasons[l.lost_reason] ?? 0) + 1;
      const pv = pipelineValue(ls);
      const prompt = buildPipelinePrompt({
        business, currency, stageCounts, openValue: pv.open, weighted: pv.weighted, conversion: conversionRate(ls),
        bySource: groupLeads(ls, (l) => sourceLabel(l.source)),
        lostReasons,
        stale: ls.filter((l) => isOpen(l.status) && now - Date.parse(l.stage_changed_at) > 14 * 86_400_000).length,
        overdueFollowUps: acts.filter((a) => a.due_at && !a.done_at && Date.parse(a.due_at) < now).length,
        inactiveCustomers: customers.filter((c) => now - (lastAct.get(c.id) ?? Date.parse(c.created_at)) > 90 * 86_400_000).length,
      }, data.language);
      const { assertSafeContent } = await import("./review-safety");
      return { text: assertSafeContent(await generateText(prompt, "medium", "default", { businessId: data.businessId, feature: "crm", taskSettings }), "crm_pipeline") };
    }

    let facts;
    if (data.leadId) {
      const { data: l } = await sb.from("leads").select("*").eq("id", data.leadId).eq("business_id", data.businessId).maybeSingle();
      if (!l) throw new Error("Lead not found.");
      const [{ data: acts }, { data: quotes }] = await Promise.all([
        sb.from("crm_activities").select("created_at, kind, summary, outcome, due_at, done_at").eq("lead_id", l.id).order("created_at", { ascending: false }).limit(25),
        sb.from("quotations").select("number, total, status, title").eq("lead_id", l.id).limit(10),
      ]);
      facts = {
        business, currency, kind: "lead" as const, name: l.name, stage: stageLabel(l.status), source: sourceLabel(l.source), value: Number(l.value),
        interest: l.interest, message: l.message, notes: l.notes, expectedClose: l.expected_close,
        consent: l.consent ? `yes${l.preferred_contact ? ` (prefers ${l.preferred_contact})` : ""}` : "not given",
        hasConsent: l.consent === true,
        style: data.style,
        focusNote: data.focusNote ?? "",
        activities: (acts ?? []).map((a) => ({ when: a.created_at.slice(0, 10), kind: a.kind, summary: a.summary, outcome: a.outcome, due: a.due_at?.slice(0, 16) ?? null, done: !!a.done_at })),
        quotations: (quotes ?? []).map((q) => ({ ...q, total: Number(q.total) })),
      };
    } else {
      const { data: c } = await sb.from("customers").select("*").eq("id", data.customerId!).eq("business_id", data.businessId).maybeSingle();
      if (!c) throw new Error("Customer not found.");
      const [{ data: acts }, { data: quotes }, { data: leads }] = await Promise.all([
        sb.from("crm_activities").select("created_at, kind, summary, outcome, due_at, done_at").eq("customer_id", c.id).order("created_at", { ascending: false }).limit(25),
        sb.from("quotations").select("number, total, status, title").eq("customer_id", c.id).limit(10),
        sb.from("leads").select("status, interest, value").eq("customer_id", c.id).limit(10),
      ]);
      const consent = [c.consent_whatsapp && "WhatsApp", c.consent_email && "email", c.consent_sms && "SMS"].filter(Boolean).join(", ");
      const hasConsent = c.status !== "do_not_contact" && Boolean(c.consent_whatsapp || c.consent_email || c.consent_sms);
      facts = {
        business, currency, kind: "customer" as const, name: c.name, status: c.status, source: sourceLabel(c.source), notes: c.notes,
        interest: (leads ?? []).map((l) => `${l.interest || "enquiry"} (${stageLabel(l.status)}${Number(l.value) ? `, ${l.value}` : ""})`).join("; "),
        consent: consent || "no marketing consent",
        hasConsent,
        style: data.style,
        focusNote: data.focusNote ?? "",
        activities: (acts ?? []).map((a) => ({ when: a.created_at.slice(0, 10), kind: a.kind, summary: a.summary, outcome: a.outcome, due: a.due_at?.slice(0, 16) ?? null, done: !!a.done_at })),
        quotations: (quotes ?? []).map((q) => ({ ...q, total: Number(q.total) })),
      };
    }
    const { assertSafeContent } = await import("./review-safety");
    const { applyScript } = await import("./language-script");
    const effort =
      data.task === "proposal" ||
      data.task === "whatsapp_intro" ||
      data.task === "whatsapp_how_it_works" ||
      data.task === "whatsapp_value" ||
      data.task === "objections"
        ? "medium"
        : "low";
    const out = applyScript(await generateText(buildRecordPrompt(data.task, facts, data.language), effort, "default", { businessId: data.businessId, feature: "crm", taskSettings }), data.language);
    return { text: assertSafeContent(out, `crm_${data.task}`) };
  });
