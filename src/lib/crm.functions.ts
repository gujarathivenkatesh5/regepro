import { BUSINESS_ID_RE } from "@/lib/business-id";
// CRM assistant. Reads only what the caller may read (their own session + RLS), rate-limited per person.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { readAllPages } from "@/lib/complete-read";
import { asUntypedDb } from "@/lib/untyped-db";
import { generateText } from "./ai.server";
import { getBusinessType } from "./business-types";
import { REVIEW_LANGUAGES } from "./review-rules";
import {
  buildPipelinePrompt,
  buildRecordAnalysis,
  buildRecordPrompt,
  CRM_TASKS,
  flattenRecordJson,
  type CrmTask,
  type RecordAnalysisPayload,
  type RecordFacts,
} from "./crm-prompts";
import {
  conversionRate,
  groupLeads,
  isOpen,
  leadScore,
  phoneKey,
  pipelineValue,
  scoreBand,
  sourceLabel,
  stageLabel,
} from "./crm-rules";

const DAY_MS = 86_400_000;

function daysSince(iso: string | null | undefined, nowMs: number): number | undefined {
  if (!iso) return undefined;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return undefined;
  return Math.max(0, Math.floor((nowMs - ms) / DAY_MS));
}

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
  .handler(async ({ data, context }): Promise<{ text: string; analysis?: RecordAnalysisPayload }> => {
    const sb = context.supabase;
    const { data: ok } = await sb.rpc("allow_crm_ai", { _business_id: data.businessId });
    if (!ok) throw new Error("The assistant isn't available right now (no CRM access, or the hourly limit was reached).");
    const { loadBusinessAiTaskSettings } = await import("./ai-task-settings.server");
    const taskSettings = await loadBusinessAiTaskSettings(sb, data.businessId, "crm");

    const currentUserId = (context as { user?: { id?: string } }).user?.id ?? null;

    const [{ data: b }, { data: services }, { data: settings }] = await Promise.all([
      sb
        .from("businesses")
        .select("name, owner_name, location, business_type, custom_business_type_name, description, phone, business_email")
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
        stale: ls.filter((l) => isOpen(l.status) && now - Date.parse(l.stage_changed_at) > 14 * DAY_MS).length,
        overdueFollowUps: acts.filter((a) => a.due_at && !a.done_at && Date.parse(a.due_at) < now).length,
        inactiveCustomers: customers.filter((c) => now - (lastAct.get(c.id) ?? Date.parse(c.created_at)) > 90 * DAY_MS).length,
      }, data.language);
      const { assertSafeContent } = await import("./review-safety");
      return { text: assertSafeContent(await generateText(prompt, "medium", "default", { businessId: data.businessId, feature: "crm", taskSettings }), "crm_pipeline") };
    }

    const nowMs = Date.now();
    // Resolve who is currently using the CRM assistant (team member or owner).
    const actorRes = currentUserId
      ? await sb
          .from("staff_members")
          .select("full_name, job_title, designation")
          .eq("business_id", data.businessId)
          .eq("user_id", currentUserId)
          .is("deleted_at", null)
          .maybeSingle()
      : { data: null };
    const actor = actorRes.data?.full_name
      ? {
          name: actorRes.data.full_name,
          role: actorRes.data.job_title || actorRes.data.designation || "Team member",
          isOwner: false,
        }
      : {
          name: b?.owner_name?.trim() || `${business.name} team`,
          role: "Business owner",
          isOwner: true,
        };

    const resolveStaffAndBranch = async (staffId: string | null, branchId: string | null) => {
      const [staffRes, branchRes] = await Promise.all([
        staffId
          ? sb
              .from("staff_members")
              .select("full_name, job_title, designation")
              .eq("id", staffId)
              .eq("business_id", data.businessId)
              .maybeSingle()
          : Promise.resolve({ data: null }),
        branchId
          ? sb
              .from("branches")
              .select("name")
              .eq("id", branchId)
              .eq("business_id", data.businessId)
              .maybeSingle()
          : Promise.resolve({ data: null }),
      ]);
      const assignedStaff = staffRes.data?.full_name
        ? {
            name: staffRes.data.full_name,
            title: staffRes.data.job_title || staffRes.data.designation || "",
          }
        : undefined;
      return { assignedStaff, branchName: branchRes.data?.name || undefined };
    };

    let facts: RecordFacts;
    if (data.leadId) {
      const { data: l } = await sb.from("leads").select("*").eq("id", data.leadId).eq("business_id", data.businessId).maybeSingle();
      if (!l) throw new Error("Lead not found.");
      const [{ data: acts }, { data: quotes }, { data: pageRow }, { data: linkedCust }, { assignedStaff, branchName }] =
        await Promise.all([
          sb.from("crm_activities").select("created_at, kind, summary, outcome, due_at, done_at").eq("lead_id", l.id).eq("business_id", data.businessId).order("created_at", { ascending: false }).limit(30),
          sb.from("quotations").select("number, total, status, title").eq("lead_id", l.id).eq("business_id", data.businessId).limit(20),
          l.landing_page_id
            ? sb.from("landing_pages").select("title").eq("id", l.landing_page_id).eq("business_id", data.businessId).maybeSingle()
            : Promise.resolve({ data: null }),
          l.customer_id
            ? sb.from("customers").select("code, company, category, address, tags").eq("id", l.customer_id).eq("business_id", data.businessId).maybeSingle()
            : Promise.resolve({ data: null }),
          resolveStaffAndBranch(l.assigned_staff_id, l.branch_id),
        ]);

      const activityList = acts ?? [];
      const overdueFollowUps = activityList.filter((a) => a.due_at && !a.done_at && Date.parse(a.due_at) < nowMs).length;
      const openFollowUps = activityList.filter((a) => a.due_at && !a.done_at).length;
      const computedScore = leadScore({
        phone: l.phone,
        email: l.email,
        consent: l.consent,
        source: l.source,
        interest: l.interest,
        message: l.message,
        value: Number(l.value),
        status: l.status,
        created_at: l.created_at,
      });
      const contactChannels = [l.phone?.trim() && "Phone", l.email?.trim() && "Email"].filter(Boolean) as string[];
      const linkedCustomerSummary = linkedCust
        ? [linkedCust.code, linkedCust.company, linkedCust.category, linkedCust.tags?.length ? `tags: ${linkedCust.tags.join(", ")}` : ""]
            .filter(Boolean)
            .join(" · ")
        : undefined;

      facts = {
        business,
        actor,
        currency,
        kind: "lead",
        name: l.name,
        ...(linkedCust?.company ? { company: linkedCust.company } : {}),
        ...(linkedCust?.code ? { customerCode: linkedCust.code } : {}),
        ...(linkedCust?.category ? { category: linkedCust.category } : {}),
        ...(linkedCust?.address ? { address: linkedCust.address } : {}),
        ...(linkedCust?.tags?.length ? { tags: linkedCust.tags } : {}),
        stage: stageLabel(l.status),
        source: sourceLabel(l.source),
        ...(l.campaign ? { campaign: l.campaign } : {}),
        ...(pageRow?.title ? { landingPageTitle: pageRow.title } : {}),
        ...(branchName ? { branchName } : {}),
        ...(assignedStaff ? { assignedStaff } : {}),
        value: Number(l.value),
        expectedClose: l.expected_close,
        interest: l.interest,
        message: l.message,
        notes: l.notes,
        ...(l.lost_reason ? { lostReason: l.lost_reason } : {}),
        consent: l.consent ? `yes${l.preferred_contact ? ` (prefers ${l.preferred_contact})` : ""}` : "not given",
        hasConsent: l.consent === true,
        ...(l.preferred_contact ? { preferredContact: l.preferred_contact } : {}),
        ...(l.preferred_time ? { preferredTime: l.preferred_time } : {}),
        contactChannels,
        createdAt: l.created_at,
        stageChangedAt: l.stage_changed_at,
        wonAt: l.won_at,
        leadScore: computedScore,
        scoreBand: scoreBand(computedScore),
        ...(daysSince(l.stage_changed_at, nowMs) !== undefined ? { daysInStage: daysSince(l.stage_changed_at, nowMs)! } : {}),
        ...(daysSince(l.created_at, nowMs) !== undefined ? { ageDays: daysSince(l.created_at, nowMs)! } : {}),
        overdueFollowUps,
        openFollowUps,
        lastActivityAt: activityList[0]?.created_at ?? null,
        ...(linkedCustomerSummary ? { linkedCustomerSummary } : {}),
        formAnswers: flattenRecordJson(l.answers),
        customAttributes: flattenRecordJson(l.custom),
        style: data.style,
        focusNote: data.focusNote ?? "",
        activities: activityList.map((a) => ({ when: a.created_at.slice(0, 10), kind: a.kind, summary: a.summary, outcome: a.outcome, due: a.due_at?.slice(0, 16) ?? null, done: !!a.done_at })),
        quotations: (quotes ?? []).map((q) => ({ ...q, total: Number(q.total) })),
      };
    } else {
      const { data: c } = await sb.from("customers").select("*").eq("id", data.customerId!).eq("business_id", data.businessId).maybeSingle();
      if (!c) throw new Error("Customer not found.");
      const pk = phoneKey(c.phone ?? "");
      const [{ data: acts }, { data: quotes }, { data: leads }, { assignedStaff, branchName }, visitsRes, fbRes] =
        await Promise.all([
          sb.from("crm_activities").select("created_at, kind, summary, outcome, due_at, done_at").eq("customer_id", c.id).eq("business_id", data.businessId).order("created_at", { ascending: false }).limit(30),
          sb.from("quotations").select("number, total, status, title").eq("customer_id", c.id).eq("business_id", data.businessId).limit(20),
          sb.from("leads").select("status, interest, value, source, campaign, message, lost_reason, created_at").eq("customer_id", c.id).eq("business_id", data.businessId).order("created_at", { ascending: false }).limit(15),
          resolveStaffAndBranch(c.assigned_staff_id, c.branch_id),
          asUntypedDb(sb)
            .from<{ visited_at: string }>("customer_visits")
            .select("visited_at")
            .eq("business_id", data.businessId)
            .eq("customer_id", c.id)
            .order("visited_at", { ascending: false })
            .limit(50)
            .then((r) => r, () => ({ data: null, error: null })),
          pk.length >= 7 || c.email
            ? sb
                .from("feedback")
                .select("rating, phone, email, created_at")
                .eq("business_id", data.businessId)
                .order("created_at", { ascending: false })
                .limit(200)
            : Promise.resolve({ data: null }),
        ]);

      const activityList = acts ?? [];
      const overdueFollowUps = activityList.filter((a) => a.due_at && !a.done_at && Date.parse(a.due_at) < nowMs).length;
      const openFollowUps = activityList.filter((a) => a.due_at && !a.done_at).length;
      const visits = Array.isArray(visitsRes.data) ? visitsRes.data : [];
      const visitsSummary = visits.length
        ? `${visits.length}${visits.length === 50 ? "+" : ""} visit(s), last ${daysSince(visits[0]?.visited_at, nowMs) ?? 0}d ago`
        : undefined;

      const em = (c.email ?? "").trim().toLowerCase();
      const matchedFb = (fbRes.data ?? []).filter(
        (fb) =>
          (pk.length >= 7 && phoneKey(fb.phone ?? "") === pk) ||
          (Boolean(em) && (fb.email ?? "").trim().toLowerCase() === em),
      );
      const feedbackSummary = matchedFb.length
        ? `${matchedFb.length} feedback entr${matchedFb.length === 1 ? "y" : "ies"}, avg ${(
            matchedFb.reduce((sum, x) => sum + Number(x.rating || 0), 0) / matchedFb.length
          ).toFixed(1)}/5`
        : undefined;

      const consent = [c.consent_whatsapp && "WhatsApp", c.consent_email && "email", c.consent_sms && "SMS"].filter(Boolean).join(", ");
      const hasConsent = c.status !== "do_not_contact" && Boolean(c.consent_whatsapp || c.consent_email || c.consent_sms);
      const contactChannels = [c.phone?.trim() && "Phone", c.email?.trim() && "Email"].filter(Boolean) as string[];
      const linkedLeadsSummary = (leads ?? []).map((l) =>
        [
          l.interest || "enquiry",
          stageLabel(l.status),
          Number(l.value) > 0 ? `${l.value} ${currency}` : "",
          l.source ? sourceLabel(l.source) : "",
          l.campaign ? `campaign: ${l.campaign}` : "",
          l.lost_reason ? `lost: ${l.lost_reason}` : "",
        ]
          .filter(Boolean)
          .join(" · "),
      );

      facts = {
        business,
        actor,
        currency,
        kind: "customer",
        name: c.name,
        ...(c.company ? { company: c.company } : {}),
        ...(c.code ? { customerCode: c.code } : {}),
        ...(c.category ? { category: c.category } : {}),
        ...(c.address ? { address: c.address } : {}),
        ...(c.tags?.length ? { tags: c.tags } : {}),
        status: c.status,
        source: sourceLabel(c.source),
        ...(branchName ? { branchName } : {}),
        ...(assignedStaff ? { assignedStaff } : {}),
        notes: c.notes,
        interest: linkedLeadsSummary.join("; "),
        consent: c.status === "do_not_contact" ? "do not contact" : consent || "no marketing consent",
        hasConsent,
        contactChannels,
        createdAt: c.created_at,
        ...(daysSince(c.created_at, nowMs) !== undefined ? { ageDays: daysSince(c.created_at, nowMs)! } : {}),
        overdueFollowUps,
        openFollowUps,
        lastActivityAt: activityList[0]?.created_at ?? null,
        ...(visitsSummary ? { visitsSummary } : {}),
        ...(feedbackSummary ? { feedbackSummary } : {}),
        ...(linkedLeadsSummary.length ? { linkedLeadsSummary } : {}),
        customAttributes: flattenRecordJson(c.custom),
        style: data.style,
        focusNote: data.focusNote ?? "",
        activities: activityList.map((a) => ({ when: a.created_at.slice(0, 10), kind: a.kind, summary: a.summary, outcome: a.outcome, due: a.due_at?.slice(0, 16) ?? null, done: !!a.done_at })),
        quotations: (quotes ?? []).map((q) => ({ ...q, total: Number(q.total) })),
      };
    }

    const analysis = buildRecordAnalysis(facts);
    const { assertSafeContent } = await import("./review-safety");
    const { applyScript } = await import("./language-script");
    const effort =
      data.task === "full_analysis" ||
      data.task === "proposal" ||
      data.task === "whatsapp_intro" ||
      data.task === "whatsapp_how_it_works" ||
      data.task === "whatsapp_value" ||
      data.task === "objections"
        ? "medium"
        : "low";
    const out = applyScript(
      await generateText(buildRecordPrompt(data.task, facts, data.language), effort, "default", {
        businessId: data.businessId,
        feature: "crm",
        taskSettings,
      }),
      data.language,
    );
    return { text: assertSafeContent(out, `crm_${data.task}`), analysis };
  });
