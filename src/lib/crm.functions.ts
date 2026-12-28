import { BUSINESS_ID_RE } from "@/lib/business-id";
// CRM assistant. Reads only what the caller may read (their own session + RLS), rate-limited per person.
// Runs deterministic multi-factor diagnostics BEFORE invoking any AI model so every output is grounded and logical.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { readAllPages } from "@/lib/complete-read";
import { asUntypedDb } from "@/lib/untyped-db";
import { generateText } from "./ai.server";
import { cleanAiOutput } from "./ai-text-cleaner";
import { getBusinessType } from "./business-types";
import { countryLocale } from "./world-locale";
import {
  computeIntelligenceBrief,
  type IntelligenceBrief,
} from "./crm-intelligence";
import { REVIEW_LANGUAGES } from "./review-rules";
import {
  buildCombinedRecordPrompt,
  buildPipelinePrompt,
  buildRecordAnalysis,
  buildRecordPrompt,
  buildRefinePrompt,
  CALL_SCRIPT_QUESTION_MODES,
  CRM_CALL_QUESTIONS_MAX_LEN,
  CRM_CONTEXT_MAX_LEN,
  CRM_DECORATIVE_ITEMS,
  CRM_DRAFT_STYLES,
  CRM_GOALS,
  CRM_LEGACY_CONTEXT_MAX_LEN,
  CRM_LEGACY_PROMPT_MAX_LEN,
  CRM_MAX_CALL_QUESTION_COUNT,
  CRM_PROMPT_MAX_LEN,
  CRM_REFINE_MODES,
  CRM_SALES_FRAMEWORKS,
  CRM_TASKS,
  DEFAULT_CRM_DECORATIVE,
  flattenRecordJson,
  isDoNotContactRecord,
  isRecordWhatsappTask,
  MAX_COMBINED_TASKS,
  packCrmPromptColumns,
  unpackCrmPromptColumns,
  type CallScriptQuestionMode,
  type CrmDecorativeOption,
  type CrmDraftGoal,
  type CrmDraftStyle,
  type CrmRefineMode,
  type CrmSalesFramework,
  type CrmTask,
  type RecordAnalysisPayload,
  type RecordFacts,
} from "./crm-prompts";
import {
  IMPORT_INTERNAL_CUSTOM_KEYS,
  summarizeLeadIntelForAi,
} from "./crm-lead-import";
import {
  conversionRate,
  groupLeads,
  isOpen,
  leadScore,
  LEAD_ENTITY_CUSTOM_KEYS,
  phoneKey,
  pipelineValue,
  readLeadEntityInfo,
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

function clip(text: string, max: number): string {
  const s = text.trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

function assertRpcOk(label: string, res: { error?: { message: string } | null }): void {
  if (res.error) throw new Error(`Couldn't verify CRM permissions (${label}): ${res.error.message}`);
}

type ActivityRow = {
  created_at: string;
  kind: string;
  summary: string;
  outcome: string;
  due_at: string | null;
  done_at: string | null;
};

function isRealCompletedActivityRow(a: ActivityRow): boolean {
  return a.kind !== "note" && a.kind !== "system" && (!a.due_at || Boolean(a.done_at));
}

function summarizeFeedback(
  rows: { rating: number; phone: string | null; email: string | null }[] | null | undefined,
  phone: string | null | undefined,
  email: string | null | undefined,
): string | undefined {
  const pk = phoneKey(phone ?? "");
  const em = (email ?? "").trim().toLowerCase();
  if (pk.length < 7 && !em) return undefined;
  const matchedFb = (rows ?? []).filter(
    (fb) =>
      (pk.length >= 7 && phoneKey(fb.phone ?? "") === pk) ||
      (Boolean(em) && (fb.email ?? "").trim().toLowerCase() === em),
  );
  if (!matchedFb.length) return undefined;
  const avg = matchedFb.reduce((sum, x) => sum + Number(x.rating || 0), 0) / matchedFb.length;
  return `${matchedFb.length} feedback entr${matchedFb.length === 1 ? "y" : "ies"}, avg ${avg.toFixed(1)}/5`;
}

async function loadRecordFacts(opts: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  client: any;
  currentUserId: string | null;
  businessId: string;
  leadId?: string | undefined;
  customerId?: string | undefined;
  nowMs: number;
}): Promise<RecordFacts> {
  const { client: sb, currentUserId, businessId, leadId, customerId, nowMs } = opts;

  const [bizRes, servicesRes, settingsRes, actorRes] = await Promise.all([
    sb
      .from("businesses")
      .select("name, owner_name, location, country, business_type, custom_business_type_name, industry_category, business_models, operating_structures, description, phone, business_email")
      .eq("id", businessId)
      .maybeSingle(),
    sb.from("business_services").select("name").eq("business_id", businessId).order("position"),
    sb.from("crm_settings").select("currency").eq("business_id", businessId).maybeSingle(),
    currentUserId
      ? sb
          .from("staff_members")
          .select("full_name, job_title, designation")
          .eq("business_id", businessId)
          .eq("user_id", currentUserId)
          .is("deleted_at", null)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (bizRes.error) throw new Error(`Couldn't load business profile: ${bizRes.error.message}`);
  if (servicesRes.error) throw new Error(`Couldn't load business services: ${servicesRes.error.message}`);
  if (settingsRes.error) throw new Error(`Couldn't load CRM settings: ${settingsRes.error.message}`);
  if (actorRes.error) throw new Error(`Couldn't load current staff profile: ${actorRes.error.message}`);

  const b = bizRes.data;
  const services = servicesRes.data;
  const settings = settingsRes.data;

  const business = {
    name: b?.name || "the business",
    category: b?.custom_business_type_name || getBusinessType(b?.business_type ?? "").label,
    location: b?.location ?? "",
    description: b?.description ?? "",
    phone: b?.phone ?? "",
    email: b?.business_email ?? "",
    services: ((services ?? []) as { name: string }[]).map((s) => s.name),
    ...(b?.industry_category ? { industryCategory: String(b.industry_category) } : {}),
    ...(Array.isArray(b?.business_models) && b.business_models.length ? { businessModels: b.business_models as string[] } : {}),
    ...(Array.isArray(b?.operating_structures) && b.operating_structures.length ? { operatingStructures: b.operating_structures as string[] } : {}),
  };
  const currency = settings?.currency?.trim() || countryLocale(b?.country).currency;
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
            .eq("business_id", businessId)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      branchId
        ? sb
            .from("branches")
            .select("name")
            .eq("id", branchId)
            .eq("business_id", businessId)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);
    if (staffRes.error) throw new Error(`Couldn't load assigned staff: ${staffRes.error.message}`);
    if (branchRes.error) throw new Error(`Couldn't load branch details: ${branchRes.error.message}`);
    const assignedStaff = staffRes.data?.full_name
      ? {
          name: staffRes.data.full_name,
          title: staffRes.data.job_title || staffRes.data.designation || "",
        }
      : undefined;
    return { assignedStaff, branchName: branchRes.data?.name || undefined };
  };

  const loadAllActivities = (column: "lead_id" | "customer_id", recordId: string) =>
    readAllPages<ActivityRow>((from, to) =>
      sb
        .from("crm_activities")
        .select("created_at, kind, summary, outcome, due_at, done_at")
        .eq(column, recordId)
        .eq("business_id", businessId)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to),
    );

  const loadAllFeedback = () =>
    readAllPages<{ rating: number; phone: string | null; email: string | null }>((from, to) =>
      sb
        .from("feedback")
        .select("rating, phone, email")
        .eq("business_id", businessId)
        .is("deleted_at", null)
        .order("id")
        .range(from, to),
    );

  if (leadId) {
    const leadRes = await sb
      .from("leads")
      .select("*")
      .eq("id", leadId)
      .eq("business_id", businessId)
      .maybeSingle();
    if (leadRes.error) throw new Error(`Couldn't load lead: ${leadRes.error.message}`);
    const l = leadRes.data;
    if (!l) throw new Error("Lead not found.");
    const [allActivities, quotesRes, pageRes, linkedCustRes, { assignedStaff, branchName }] =
      await Promise.all([
        loadAllActivities("lead_id", l.id),
        sb
          .from("quotations")
          .select("number, total, status, title")
          .eq("lead_id", l.id)
          .eq("business_id", businessId)
          .order("created_at", { ascending: false })
          .limit(20),
        l.landing_page_id
          ? sb.from("landing_pages").select("title").eq("id", l.landing_page_id).eq("business_id", businessId).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        l.customer_id
          ? sb
              .from("customers")
              .select("code, company, category, address, tags, status, consent_whatsapp, consent_email, consent_sms, notes, phone, email, custom")
              .eq("id", l.customer_id)
              .eq("business_id", businessId)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        resolveStaffAndBranch(l.assigned_staff_id, l.branch_id),
      ]);
    if (quotesRes.error) throw new Error(`Couldn't load lead quotations: ${quotesRes.error.message}`);
    if (pageRes.error) throw new Error(`Couldn't load landing page details: ${pageRes.error.message}`);
    if (linkedCustRes.error) throw new Error(`Couldn't verify linked customer record: ${linkedCustRes.error.message}`);

    const quotes = quotesRes.data;
    const pageRow = pageRes.data;
    const linkedCust = linkedCustRes.data;

    const leadCustPk = phoneKey(linkedCust?.phone ?? "");
    const leadCustEm = (linkedCust?.email ?? "").trim().toLowerCase();
    const leadFeedbackSummary =
      linkedCust && (leadCustPk.length >= 7 || leadCustEm)
        ? summarizeFeedback(await loadAllFeedback(), linkedCust.phone, linkedCust.email)
        : undefined;

    const overdueFollowUps = allActivities.filter((a) => a.due_at && !a.done_at && Date.parse(a.due_at) < nowMs).length;
    const openFollowUps = allActivities.filter((a) => a.due_at && !a.done_at).length;
    const lastRealActivity = allActivities.find(isRealCompletedActivityRow);
    const activityList = allActivities.slice(0, 30);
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
    const existingCustomerStatus = linkedCust?.status ? String(linkedCust.status) : undefined;
    const custDnc = existingCustomerStatus === "do_not_contact";
    const custConsentChannels = linkedCust
      ? [linkedCust.consent_whatsapp && "WhatsApp", linkedCust.consent_email && "email", linkedCust.consent_sms && "SMS"]
          .filter(Boolean)
          .join(", ")
      : "";
    // Never treat prior customer consent as consent for an un-rechecked new lead enquiry.
    const hasConsent = custDnc ? false : l.consent === true;
    const consent = custDnc
      ? "do not contact"
      : l.consent === true
        ? `yes${l.preferred_contact ? ` (prefers ${l.preferred_contact})` : ""}`
        : custConsentChannels
          ? `not re-checked on this lead enquiry (prior customer consent on file: ${custConsentChannels})`
          : "not given";
    const leadNotes = (l.notes ?? "").trim();
    const custNotes = (linkedCust?.notes ?? "").trim();
    const mergedNotes = leadNotes
      ? custNotes && custNotes !== leadNotes
        ? `${leadNotes}\n\n[Existing customer notes]: ${clip(custNotes, 600)}`
        : leadNotes
      : custNotes
        ? `[Existing customer notes]: ${clip(custNotes, 600)}`
        : "";
    const linkedCustomerSummary = linkedCust
      ? [
          linkedCust.code,
          linkedCust.company,
          linkedCust.category,
          existingCustomerStatus ? `status: ${existingCustomerStatus}` : "",
          linkedCust.tags?.length ? `tags: ${linkedCust.tags.join(", ")}` : "",
        ]
          .filter(Boolean)
          .join(" · ")
      : undefined;

    const leadEntity = readLeadEntityInfo(l.custom);
    const linkedEntity = readLeadEntityInfo(linkedCust?.custom);
    const entityType = leadEntity.entityType || linkedEntity.entityType || undefined;
    const resolvedCompany =
      leadEntity.businessName ||
      linkedCust?.company ||
      (entityType === "business" ? l.name : "");
    const resolvedCategory =
      leadEntity.businessCategory || linkedCust?.category || linkedEntity.businessCategory || "";
    const resolvedContactPerson = leadEntity.contactPerson || linkedEntity.contactPerson || "";
    const structuredExcludeKeys = new Set([
      ...IMPORT_INTERNAL_CUSTOM_KEYS,
      "contacts",
      "ratings_by_platform",
      "open_hours",
      "photo_urls",
      "photo_count",
      "individual_reviews",
      "extra_fields",
      "products",
      "services",
      "subcategory",
      "year_established",
      "address",
      "area",
      "city",
      "district",
      "state",
      "country",
      "pincode",
      "website",
      "listing_url",
      "listing_id",
    ]);
    const flattenedCustom = flattenRecordJson(l.custom) ?? {};
    const rawCustomAttrs = {
      ...summarizeLeadIntelForAi(l.custom),
      ...Object.fromEntries(
        Object.entries(flattenedCustom).filter(
          ([k]) =>
            !LEAD_ENTITY_CUSTOM_KEYS.has(k.toLowerCase()) &&
            !structuredExcludeKeys.has(k.toLowerCase()),
        ),
      ),
    };

    return {
      business,
      actor,
      currency,
      kind: "lead",
      name: l.name,
      ...(entityType ? { entityType } : {}),
      ...(resolvedContactPerson ? { contactPerson: resolvedContactPerson } : {}),
      ...(resolvedCompany ? { company: resolvedCompany } : {}),
      ...(linkedCust?.code ? { customerCode: linkedCust.code } : {}),
      ...(resolvedCategory ? { category: resolvedCategory } : {}),
      ...(linkedCust?.address ? { address: linkedCust.address } : {}),
      ...(linkedCust?.tags?.length ? { tags: linkedCust.tags } : {}),
      ...(existingCustomerStatus ? { existingCustomerStatus } : {}),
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
      notes: mergedNotes,
      ...(l.lost_reason ? { lostReason: l.lost_reason } : {}),
      consent,
      hasConsent,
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
      lastActivityAt: lastRealActivity?.created_at ?? null,
      ...(leadFeedbackSummary ? { feedbackSummary: leadFeedbackSummary } : {}),
      ...(linkedCustomerSummary ? { linkedCustomerSummary } : {}),
      formAnswers: flattenRecordJson(l.answers),
      customAttributes: rawCustomAttrs,
      activities: activityList.map((a) => ({
        when: a.created_at.slice(0, 10),
        kind: a.kind,
        summary: a.summary,
        outcome: a.outcome,
        due: a.due_at?.slice(0, 16) ?? null,
        done: a.due_at ? Boolean(a.done_at) : true,
      })),
      quotations: ((quotes ?? []) as { number: string; total: number; status: string; title: string }[]).map((q) => ({
        ...q,
        total: Number(q.total),
      })),
    };
  }

  const custRes = await sb
    .from("customers")
    .select("*")
    .eq("id", customerId!)
    .eq("business_id", businessId)
    .maybeSingle();
  if (custRes.error) throw new Error(`Couldn't load customer: ${custRes.error.message}`);
  const c = custRes.data;
  if (!c) throw new Error("Customer not found.");
  const pk = phoneKey(c.phone ?? "");
  const [allActivities, quotesRes, leadsRes, { assignedStaff, branchName }, visitsRes, fbRows] =
    await Promise.all([
      loadAllActivities("customer_id", c.id),
      sb
        .from("quotations")
        .select("number, total, status, title")
        .eq("customer_id", c.id)
        .eq("business_id", businessId)
        .order("created_at", { ascending: false })
        .limit(20),
      sb
        .from("leads")
        .select("status, interest, value, source, campaign, message, lost_reason, created_at")
        .eq("customer_id", c.id)
        .eq("business_id", businessId)
        .order("created_at", { ascending: false })
        .limit(15),
      resolveStaffAndBranch(c.assigned_staff_id, c.branch_id),
      asUntypedDb(sb)
        .from<{ visited_at: string }>("customer_visits")
        .select("visited_at")
        .eq("business_id", businessId)
        .eq("customer_id", c.id)
        .order("visited_at", { ascending: false })
        .limit(50),
      pk.length >= 7 || (c.email ?? "").trim()
        ? loadAllFeedback()
        : Promise.resolve(null),
    ]);
  if (quotesRes.error) throw new Error(`Couldn't load customer quotations: ${quotesRes.error.message}`);
  if (leadsRes.error) throw new Error(`Couldn't load linked leads: ${leadsRes.error.message}`);
  if (visitsRes.error) throw new Error(`Couldn't load customer visits: ${visitsRes.error.message}`);

  const overdueFollowUps = allActivities.filter((a) => a.due_at && !a.done_at && Date.parse(a.due_at) < nowMs).length;
  const openFollowUps = allActivities.filter((a) => a.due_at && !a.done_at).length;
  const lastRealActivity = allActivities.find(isRealCompletedActivityRow);
  const activityList = allActivities.slice(0, 30);
  const visits = Array.isArray(visitsRes.data) ? visitsRes.data : [];
  const visitsSummary = visits.length
    ? `${visits.length}${visits.length === 50 ? "+" : ""} visit(s), last ${daysSince(visits[0]?.visited_at, nowMs) ?? 0}d ago`
    : undefined;

  const feedbackSummary = fbRows ? summarizeFeedback(fbRows, c.phone, c.email) : undefined;

  const consent = [c.consent_whatsapp && "WhatsApp", c.consent_email && "email", c.consent_sms && "SMS"]
    .filter(Boolean)
    .join(", ");
  const hasConsent =
    c.status !== "do_not_contact" && Boolean(c.consent_whatsapp || c.consent_email || c.consent_sms);
  const contactChannels = [c.phone?.trim() && "Phone", c.email?.trim() && "Email"].filter(Boolean) as string[];
  const leadRows = (leadsRes.data ?? []) as {
    status: string;
    interest: string;
    value: number;
    source: string;
    campaign: string;
    message?: string | null;
    lost_reason: string;
  }[];
  const distinctInterests = [
    ...new Set(leadRows.map((l) => (l.interest ?? "").trim()).filter(Boolean)),
  ].join(", ");
  const linkedLeadsSummary = leadRows.map((l) => {
    const msgSnippet = clip((l.message ?? "").replace(/\s+/g, " "), 120);
    return [
      l.interest || "enquiry",
      stageLabel(l.status),
      Number(l.value) > 0 ? `${l.value} ${currency}` : "",
      l.source ? sourceLabel(l.source) : "",
      l.campaign ? `campaign: ${l.campaign}` : "",
      msgSnippet ? `msg: ${msgSnippet}` : "",
      l.lost_reason ? `lost: ${l.lost_reason}` : "",
    ]
      .filter(Boolean)
      .join(" · ");
  });

  const custEntity = readLeadEntityInfo(c.custom);
  const custCompany =
    c.company || custEntity.businessName || (custEntity.entityType === "business" ? c.name : "");
  const custCategory = c.category || custEntity.businessCategory || "";
  const flattenedCustCustom = flattenRecordJson(c.custom) ?? {};
  const cleanedCustCustom = {
    ...summarizeLeadIntelForAi(c.custom),
    ...Object.fromEntries(
      Object.entries(flattenedCustCustom).filter(
        ([k]) =>
          !LEAD_ENTITY_CUSTOM_KEYS.has(k.toLowerCase()) &&
          !IMPORT_INTERNAL_CUSTOM_KEYS.has(k.toLowerCase()) &&
          !["contacts", "ratings_by_platform", "open_hours", "photo_urls", "photo_count", "individual_reviews", "extra_fields", "products", "services", "subcategory", "year_established", "address", "area", "city", "district", "state", "country", "pincode", "website", "listing_url", "listing_id"].includes(k.toLowerCase()),
      ),
    ),
  };

  return {
    business,
    actor,
    currency,
    kind: "customer",
    name: c.name,
    ...(custEntity.entityType ? { entityType: custEntity.entityType } : {}),
    ...(custEntity.contactPerson ? { contactPerson: custEntity.contactPerson } : {}),
    ...(custCompany ? { company: custCompany } : {}),
    ...(c.code ? { customerCode: c.code } : {}),
    ...(custCategory ? { category: custCategory } : {}),
    ...(c.address ? { address: c.address } : {}),
    ...(c.tags?.length ? { tags: c.tags } : {}),
    status: c.status,
    source: sourceLabel(c.source),
    ...(branchName ? { branchName } : {}),
    ...(assignedStaff ? { assignedStaff } : {}),
    notes: c.notes,
    interest: distinctInterests,
    consent: c.status === "do_not_contact" ? "do not contact" : consent || "no marketing consent",
    hasConsent,
    contactChannels,
    createdAt: c.created_at,
    ...(daysSince(c.created_at, nowMs) !== undefined ? { ageDays: daysSince(c.created_at, nowMs)! } : {}),
    overdueFollowUps,
    openFollowUps,
    lastActivityAt: lastRealActivity?.created_at ?? null,
    ...(visitsSummary ? { visitsSummary } : {}),
    ...(feedbackSummary ? { feedbackSummary } : {}),
    ...(linkedLeadsSummary.length ? { linkedLeadsSummary } : {}),
    customAttributes: cleanedCustCustom,
    activities: activityList.map((a) => ({
      when: a.created_at.slice(0, 10),
      kind: a.kind,
      summary: a.summary,
      outcome: a.outcome,
      due: a.due_at?.slice(0, 16) ?? null,
      done: a.due_at ? Boolean(a.done_at) : true,
    })),
    quotations: ((quotesRes.data ?? []) as { number: string; total: number; status: string; title: string }[]).map((q) => ({
      ...q,
      total: Number(q.total),
    })),
  };
}

/** Returns the shared CRM Custom Prompt & merged Call Script Questions stored in business_ai_task_settings (feature = "crm"). */
export const getCrmCustomPrompt = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE) }).parse(d))
  .handler(
    async ({
      data,
      context,
    }): Promise<{
      businessContext: string;
      instructions: string;
      callQuestionMode: CallScriptQuestionMode;
      callQuestionCount: number;
      callCustomQuestions: string;
      canEdit: boolean;
    }> => {
      const sb = context.supabase;
      const [manageBizRes, crmManageRes, crmViewRes, crmOwnRes, crmReportsRes, viewAsRes] = await Promise.all([
        sb.rpc("can_manage_business", { _business_id: data.businessId }),
        sb.rpc("has_business_permission", { _business_id: data.businessId, _permission: "crm.manage" }),
        sb.rpc("has_business_permission", { _business_id: data.businessId, _permission: "crm.view" }),
        sb.rpc("has_business_permission", { _business_id: data.businessId, _permission: "crm.own" }),
        sb.rpc("has_business_permission", { _business_id: data.businessId, _permission: "crm.reports" }),
        sb.rpc("view_as_active_for", { _business_id: data.businessId }),
      ]);
      assertRpcOk("can_manage_business", manageBizRes);
      assertRpcOk("crm.manage", crmManageRes);
      assertRpcOk("crm.view", crmViewRes);
      assertRpcOk("crm.own", crmOwnRes);
      assertRpcOk("crm.reports", crmReportsRes);
      assertRpcOk("view_as_active_for", viewAsRes);

      const isViewAs = viewAsRes.data === true;
      // Master Admin outside View-As passes can_manage_business per RLS; View-As and suspended/archived businesses fail closed.
      const canEdit = !isViewAs && manageBizRes.data === true && crmManageRes.data === true;
      const canRead =
        isViewAs ||
        manageBizRes.data === true ||
        crmManageRes.data === true ||
        crmViewRes.data === true ||
        crmOwnRes.data === true ||
        crmReportsRes.data === true;
      if (!canRead) throw new Error("You don't have CRM access in this business.");

      const { data: row, error } = await sb
        .from("business_ai_task_settings")
        .select("business_context, instructions")
        .eq("business_id", data.businessId)
        .eq("feature", "crm")
        .maybeSingle();
      if (error) throw new Error(`Couldn't load the shared CRM custom prompt: ${error.message}`);
      const parsed = unpackCrmPromptColumns(row?.instructions, row?.business_context);
      return {
        businessContext: parsed.businessContext,
        instructions: parsed.instructions,
        callQuestionMode: parsed.callQuestionMode,
        callQuestionCount: parsed.callQuestionCount,
        callCustomQuestions: parsed.callCustomQuestions,
        canEdit,
      };
    },
  );

/** Saves the shared CRM Custom Prompt & Call Script Questions applied across all leads, customers, drafts, and pipeline insights. */
export const saveCrmCustomPrompt = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(BUSINESS_ID_RE),
        businessContext: z.string().max(CRM_CONTEXT_MAX_LEN).default(""),
        instructions: z.string().max(CRM_PROMPT_MAX_LEN).default(""),
        callQuestionMode: z
          .enum(
            CALL_SCRIPT_QUESTION_MODES.map((m) => m.id) as [
              CallScriptQuestionMode,
              ...CallScriptQuestionMode[],
            ],
          )
          .default("auto"),
        callQuestionCount: z.number().int().min(0).max(CRM_MAX_CALL_QUESTION_COUNT).default(2),
        callCustomQuestions: z.string().max(CRM_CALL_QUESTIONS_MAX_LEN).default(""),
      })
      .parse(d),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<{
      businessContext: string;
      instructions: string;
      callQuestionMode: CallScriptQuestionMode;
      callQuestionCount: number;
      callCustomQuestions: string;
    }> => {
      const sb = context.supabase;
      const [manageBizRes, crmManageRes, viewAsRes] = await Promise.all([
        sb.rpc("can_manage_business", { _business_id: data.businessId }),
        sb.rpc("has_business_permission", { _business_id: data.businessId, _permission: "crm.manage" }),
        sb.rpc("view_as_active_for", { _business_id: data.businessId }),
      ]);
      assertRpcOk("can_manage_business", manageBizRes);
      assertRpcOk("crm.manage", crmManageRes);
      assertRpcOk("view_as_active_for", viewAsRes);

      if (viewAsRes.data === true) {
        throw new Error("Exit View-As before updating the shared CRM custom prompt.");
      }
      if (manageBizRes.data !== true || crmManageRes.data !== true) {
        throw new Error("You don't have permission to update the shared CRM custom prompt in this business.");
      }

      let packed = packCrmPromptColumns({
        instructions: data.instructions,
        businessContext: data.businessContext,
        callQuestionMode: data.callQuestionMode,
        callQuestionCount: data.callQuestionCount,
        callCustomQuestions: data.callCustomQuestions,
      });
      if (packed.tooLong) {
        throw new Error(
          `Shared CRM settings exceed the maximum allowed size by ${packed.overflow} characters.`,
        );
      }
      const nowIso = new Date().toISOString();

      const persistPacked = async (cols: { instructions: string; businessContext: string }) =>
        sb.from("business_ai_task_settings").upsert(
          {
            business_id: data.businessId,
            feature: "crm",
            business_context: cols.businessContext,
            instructions: cols.instructions,
            updated_at: nowIso,
          },
          { onConflict: "business_id,feature" },
        );

      let writeRes = await persistPacked(packed);
      if (
        writeRes.error &&
        (writeRes.error.code === "23514" || /check constraint|char_length/i.test(writeRes.error.message))
      ) {
        // Fallback for databases that still keep the legacy 2000 / 1200 CHECK constraints.
        const legacyPacked = packCrmPromptColumns(
          {
            instructions: data.instructions,
            businessContext: data.businessContext,
            callQuestionMode: data.callQuestionMode,
            callQuestionCount: data.callQuestionCount,
            callCustomQuestions: data.callCustomQuestions,
          },
          { instructionsMax: CRM_LEGACY_PROMPT_MAX_LEN, contextMax: CRM_LEGACY_CONTEXT_MAX_LEN },
        );
        if (!legacyPacked.tooLong) {
          packed = legacyPacked;
          writeRes = await persistPacked(packed);
        } else {
          throw new Error(
            `Your database still enforces legacy character limits (instructions ≤ ${CRM_LEGACY_PROMPT_MAX_LEN}, extra context ≤ ${CRM_LEGACY_CONTEXT_MAX_LEN}; ${legacyPacked.overflow} chars over). Remove the two char_length CHECK constraints on public.business_ai_task_settings to lift this limit permanently.`,
          );
        }
      }
      if (writeRes.error) throw new Error(`Couldn't save CRM custom prompt: ${writeRes.error.message}`);
      const saved = unpackCrmPromptColumns(packed.instructions, packed.businessContext);
      return {
        businessContext: saved.businessContext,
        instructions: saved.instructions,
        callQuestionMode: saved.callQuestionMode,
        callQuestionCount: saved.callQuestionCount,
        callCustomQuestions: saved.callCustomQuestions,
      };
    },
  );

/** Fast, zero-token deterministic CRM analysis shown immediately when opening the AI assistant tab. */
export const analyzeCrmRecord = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(BUSINESS_ID_RE),
        leadId: z.string().uuid().optional(),
        customerId: z.string().uuid().optional(),
      })
      .refine((v) => !!v.leadId || !!v.customerId, { message: "Pick a lead or customer first." })
      .refine((v) => !(v.leadId && v.customerId), { message: "Pick either a lead or a customer, not both." })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<{ analysis: RecordAnalysisPayload; intelligence: IntelligenceBrief }> => {
    const sb = context.supabase;
    const nowMs = Date.now();
    const facts = await loadRecordFacts({
      client: sb,
      currentUserId: (context as { user?: { id?: string } }).user?.id ?? null,
      businessId: data.businessId,
      leadId: data.leadId,
      customerId: data.customerId,
      nowMs,
    });
    const intelligence = computeIntelligenceBrief(facts, nowMs);
    const analysis = buildRecordAnalysis(facts);
    return { analysis, intelligence };
  });

export const crmAssist = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(BUSINESS_ID_RE),
        task: z.enum(CRM_TASKS.map((t) => t.id) as [CrmTask, ...CrmTask[]]),
        selectedTasks: z
          .array(
            z.enum(
              CRM_TASKS.filter((t) => t.scope === "record").map((t) => t.id) as [
                Exclude<CrmTask, "pipeline">,
                ...Exclude<CrmTask, "pipeline">[],
              ],
            ),
          )
          .min(1)
          .max(MAX_COMBINED_TASKS)
          .optional(),
        leadId: z.string().uuid().optional(),
        customerId: z.string().uuid().optional(),
        language: z.enum(REVIEW_LANGUAGES).default("English"),
        style: z
          .enum(CRM_DRAFT_STYLES.map((s) => s.id) as [CrmDraftStyle, ...CrmDraftStyle[]])
          .default("friendly"),
        decorative: z
          .array(
            z.enum(
              CRM_DECORATIVE_ITEMS.map((d) => d.id) as [CrmDecorativeOption, ...CrmDecorativeOption[]],
            ),
          )
          .max(CRM_DECORATIVE_ITEMS.length)
          .default([...DEFAULT_CRM_DECORATIVE]),
        length: z.enum(["short", "balanced", "detailed"]).default("balanced"),
        goal: z
          .enum(CRM_GOALS.map((g) => g.id) as [CrmDraftGoal, ...CrmDraftGoal[]])
          .default("auto"),
        framework: z
          .enum(
            CRM_SALES_FRAMEWORKS.map((f) => f.id) as [CrmSalesFramework, ...CrmSalesFramework[]],
          )
          .default("auto"),
        focusNote: z.string().max(8000).optional(),
        callQuestionMode: z
          .enum(
            CALL_SCRIPT_QUESTION_MODES.map((m) => m.id) as [
              CallScriptQuestionMode,
              ...CallScriptQuestionMode[],
            ],
          )
          .optional(),
        callQuestionCount: z.number().int().min(0).max(CRM_MAX_CALL_QUESTION_COUNT).optional(),
        callCustomQuestions: z.string().max(CRM_CALL_QUESTIONS_MAX_LEN).optional(),
        refineMode: z
          .enum(CRM_REFINE_MODES.map((m) => m.id) as [CrmRefineMode, ...CrmRefineMode[]])
          .optional(),
        currentDraft: z.string().max(8000).optional(),
      })
      .refine((v) => v.task === "pipeline" || !!v.leadId || !!v.customerId, {
        message: "Pick a lead or customer first.",
      })
      .refine((v) => !(v.leadId && v.customerId), {
        message: "Pick either a lead or a customer, not both.",
      })
      .parse(d),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<{ text: string; analysis?: RecordAnalysisPayload; intelligence?: IntelligenceBrief }> => {
      const sb = context.supabase;
      const loadPromptContext = async () => {
        const { loadBusinessAiTaskSettings } = await import("./ai-task-settings.server");
        const { loadOwnerAiGuidance } = await import("./review-settings.server");
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const [rawTaskSettings, ownerGuidance] = await Promise.all([
          loadBusinessAiTaskSettings(supabaseAdmin, data.businessId, "crm"),
          loadOwnerAiGuidance(data.businessId),
        ]);
        // Split out merged Call Script settings from either column so non-call prompts never carry call metadata.
        const savedBundle = unpackCrmPromptColumns(rawTaskSettings?.instructions, rawTaskSettings?.business_context);
        return { rawTaskSettings, ownerGuidance, savedBundle };
      };
      const checkRateLimit = async () => {
        const { data: ok, error } = await sb.rpc("allow_crm_ai", { _business_id: data.businessId });
        if (error) {
          throw new Error(`Couldn't verify CRM AI quota right now: ${error.message}`);
        }
        if (!ok) {
          throw new Error(
            "The assistant isn't available right now (no CRM access, or the hourly limit was reached).",
          );
        }
      };

      if (data.task === "pipeline") {
        const userId = (context as { user?: { id?: string } }).user?.id;
        const [masterRes, manageBizRes, crmManageRes, crmViewRes, crmOwnRes, crmReportsRes] = await Promise.all([
          userId ? sb.rpc("has_role", { _user_id: userId, _role: "admin" }) : Promise.resolve({ data: false, error: null }),
          sb.rpc("can_manage_business", { _business_id: data.businessId }),
          sb.rpc("has_business_permission", { _business_id: data.businessId, _permission: "crm.manage" }),
          sb.rpc("has_business_permission", { _business_id: data.businessId, _permission: "crm.view" }),
          sb.rpc("has_business_permission", { _business_id: data.businessId, _permission: "crm.own" }),
          sb.rpc("has_business_permission", { _business_id: data.businessId, _permission: "crm.reports" }),
        ]);
        assertRpcOk("has_role", masterRes);
        assertRpcOk("can_manage_business", manageBizRes);
        assertRpcOk("crm.manage", crmManageRes);
        assertRpcOk("crm.view", crmViewRes);
        assertRpcOk("crm.own", crmOwnRes);
        assertRpcOk("crm.reports", crmReportsRes);
        const canRead =
          masterRes.data === true ||
          manageBizRes.data === true ||
          crmManageRes.data === true ||
          crmViewRes.data === true ||
          crmOwnRes.data === true ||
          crmReportsRes.data === true;
        if (!canRead) throw new Error("You don't have CRM access in this business.");

        const [bizRes, servicesRes, settingsRes, leads, acts, customers] = await Promise.all([
          sb
            .from("businesses")
            .select("name, country, business_type, custom_business_type_name, description")
            .eq("id", data.businessId)
            .maybeSingle(),
          sb.from("business_services").select("name").eq("business_id", data.businessId).order("position"),
          sb.from("crm_settings").select("currency").eq("business_id", data.businessId).maybeSingle(),
          readAllPages((from, to) =>
            sb
              .from("leads")
              .select(
                "id, status, value, source, created_at, won_at, expected_close, assigned_staff_id, branch_id, lost_reason, stage_changed_at",
              )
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
              .select("id, created_at, status")
              .eq("business_id", data.businessId)
              .order("id")
              .range(from, to),
          ),
        ]);
        if (bizRes.error) throw new Error(`Couldn't load business profile: ${bizRes.error.message}`);
        if (servicesRes.error) throw new Error(`Couldn't load business services: ${servicesRes.error.message}`);
        if (settingsRes.error) throw new Error(`Couldn't load CRM settings: ${settingsRes.error.message}`);
        const b = bizRes.data;
        const services = servicesRes.data;
        const settings = settingsRes.data;
        const ls = leads.map((l) => ({ ...l, value: Number(l.value) }));
        if (!ls.length) throw new Error("There are no leads to analyse yet.");
        await checkRateLimit();
        const { rawTaskSettings, ownerGuidance, savedBundle } = await loadPromptContext();
        const pipelineTaskSettings = rawTaskSettings
          ? {
              ...rawTaskSettings,
              instructions: savedBundle.instructions,
              business_context: savedBundle.businessContext,
              tone: "",
              language: "",
              output_format: "",
            }
          : undefined;
        const now = Date.now();
        const lastAct = new Map<string, number>();
        for (const a of acts) {
          if (a.customer_id) {
            lastAct.set(a.customer_id, Math.max(lastAct.get(a.customer_id) ?? 0, Date.parse(a.created_at)));
          }
        }
        const stageCounts: Record<string, number> = {};
        for (const l of ls) stageCounts[stageLabel(l.status)] = (stageCounts[stageLabel(l.status)] ?? 0) + 1;
        const lostReasons: Record<string, number> = {};
        for (const l of ls.filter((x) => x.status === "lost")) {
          const reason = (l.lost_reason || "").trim() || "Not given";
          lostReasons[reason] = (lostReasons[reason] ?? 0) + 1;
        }
        const pv = pipelineValue(ls);
        const prompt = buildPipelinePrompt(
          {
            business: {
              name: b?.name || "the business",
              category: b?.custom_business_type_name || getBusinessType(b?.business_type ?? "").label,
              ...(b?.description ? { description: b.description } : {}),
              services: ((services ?? []) as { name: string }[]).map((s) => s.name),
              ...(ownerGuidance.brandVoice ? { brandVoice: ownerGuidance.brandVoice } : {}),
              ...(ownerGuidance.customInstructions ? { customInstructions: ownerGuidance.customInstructions } : {}),
            },
            currency: settings?.currency?.trim() || countryLocale(b?.country).currency,
            stageCounts,
            openValue: pv.open,
            weighted: pv.weighted,
            conversion: conversionRate(ls),
            bySource: groupLeads(ls, (l) => sourceLabel(l.source)),
            lostReasons,
            stale: ls.filter((l) => isOpen(l.status) && now - Date.parse(l.stage_changed_at) > 14 * DAY_MS).length,
            overdueFollowUps: acts.filter((a) => a.due_at && !a.done_at && Date.parse(a.due_at) < now).length,
            inactiveCustomers: customers.filter(
              (c) =>
                c.status !== "do_not_contact" &&
                c.status !== "inactive" &&
                now - (lastAct.get(c.id) ?? Date.parse(c.created_at)) > 90 * DAY_MS,
            ).length,
            ...(data.focusNote?.trim() ? { focusNote: data.focusNote.trim() } : {}),
          },
          data.language,
        );
        const { assertSafeContent } = await import("./review-safety");
        return {
          text: assertSafeContent(
            cleanAiOutput(
              await generateText(prompt, "medium", "default", {
                businessId: data.businessId,
                feature: "crm",
                taskSettings: pipelineTaskSettings,
              }),
              { mode: "plain" },
            ),
            "crm_pipeline",
          ),
        };
      }

      // Validate record read access and DNC hold before burning hourly AI quota.
      const nowMs = Date.now();
      const rawFacts = await loadRecordFacts({
        client: sb,
        currentUserId: (context as { user?: { id?: string } }).user?.id ?? null,
        businessId: data.businessId,
        leadId: data.leadId,
        customerId: data.customerId,
        nowMs,
      });
      const isRefinement = Boolean(data.refineMode && data.currentDraft?.trim());
      if (isRefinement && isDoNotContactRecord(rawFacts)) {
        throw new Error(
          "This contact is marked Do Not Contact. Refining outreach drafts is blocked under the compliance hold.",
        );
      }

      await checkRateLimit();
      const { rawTaskSettings, ownerGuidance, savedBundle } = await loadPromptContext();
      const taskSettings = rawTaskSettings
        ? {
            ...rawTaskSettings,
            instructions: savedBundle.instructions,
            business_context: savedBundle.businessContext,
            tone: "",
            language: "",
            output_format: "",
          }
        : undefined;

      const intelligence = computeIntelligenceBrief(rawFacts, nowMs);
      const facts: RecordFacts = {
        ...rawFacts,
        business: {
          ...rawFacts.business,
          ...(ownerGuidance.brandVoice ? { brandVoice: ownerGuidance.brandVoice } : {}),
          ...(ownerGuidance.customInstructions ? { customInstructions: ownerGuidance.customInstructions } : {}),
        },
        intelligence,
        style: data.style,
        decorative: data.decorative,
        length: data.length,
        goal: data.goal,
        framework: data.framework,
        focusNote: data.focusNote ?? "",
        callQuestionMode: data.callQuestionMode ?? savedBundle.callQuestionMode,
        callQuestionCount: data.callQuestionCount ?? savedBundle.callQuestionCount,
        ...((data.callCustomQuestions?.trim() || savedBundle.callCustomQuestions.trim())
          ? {
              callCustomQuestions:
                data.callCustomQuestions !== undefined
                  ? data.callCustomQuestions.trim()
                  : savedBundle.callCustomQuestions.trim(),
            }
          : {}),
      };
      const analysis = buildRecordAnalysis(facts);

      const { assertSafeContent } = await import("./review-safety");
      const { applyScript } = await import("./language-script");

      const comboTasks =
        !isRefinement && data.selectedTasks?.length
          ? [...new Set(data.selectedTasks)].slice(0, MAX_COMBINED_TASKS)
          : null;
      const isCombo = Boolean(comboTasks && comboTasks.length > 1);
      const isRefinePlaybook = Boolean(
        isRefinement && /^##\s+/m.test(data.currentDraft ?? ""),
      );
      const prompt = isRefinement
        ? buildRefinePrompt({
            currentDraft: data.currentDraft!,
            mode: data.refineMode!,
            language: data.language,
            hasConsent: facts.hasConsent === true,
            isDnc: isDoNotContactRecord(facts),
            isPlaybook: isRefinePlaybook,
            decorative: data.decorative,
            focusNote: data.focusNote ?? "",
            ...(ownerGuidance.brandVoice ? { brandVoice: ownerGuidance.brandVoice } : {}),
            ...(ownerGuidance.customInstructions ? { customInstructions: ownerGuidance.customInstructions } : {}),
          })
        : isCombo && comboTasks
          ? buildCombinedRecordPrompt(comboTasks, facts, data.language)
          : buildRecordPrompt(comboTasks?.[0] ?? data.task, facts, data.language);

      const isNonEnglish = data.language !== "English" && data.language !== "Indian English";
      const effectiveTask = comboTasks?.[0] ?? data.task;
      const taskMeta = CRM_TASKS.find((t) => t.id === effectiveTask);
      // Always use medium effort for combined playbooks, non-English/native scripts, or standard-tier tasks.
      const effort = isCombo || isRefinePlaybook || isNonEnglish || taskMeta?.tier === "standard" ? "medium" : "low";

      const hasWhatsappDecor =
        data.refineMode !== "no_emojis" &&
        (data.decorative.includes("emojis") ||
          data.decorative.includes("headings") ||
          data.decorative.includes("numbered_steps") ||
          data.refineMode === "more_emojis");

      const allWhatsapp = !isCombo && !isRefinePlaybook && isRecordWhatsappTask(effectiveTask);
      const out = cleanAiOutput(
        applyScript(
          await generateText(prompt, effort, "default", {
            businessId: data.businessId,
            feature: "crm",
            taskSettings,
          }),
          data.language,
        ),
        {
          mode:
            isCombo || isRefinePlaybook
              ? "playbook"
              : effectiveTask === "email"
                ? "email"
                : hasWhatsappDecor && (allWhatsapp || data.refineMode === "more_emojis")
                  ? "whatsapp"
                  : "plain",
          maxBoldSpans: isCombo && comboTasks ? Math.min(20, comboTasks.length * 3) : effectiveTask === "sequence" ? 8 : 3,
        },
      );

      return {
        text: assertSafeContent(
          out,
          isRefinement
            ? `crm_refine_${data.refineMode}`
            : isCombo && comboTasks
              ? `crm_combo_${comboTasks.length}`
              : `crm_${effectiveTask}`,
        ),
        analysis,
        intelligence,
      };
    },
  );
