// Zero-config ready-to-send follow-ups queue for high-intent customer segments:
// (a) Lapsed 30+ days, (b) Upcoming birthdays (next 7 days), (c) Uncontacted leads (>24h).
// Strictly respects explicit marketing consent and opt-outs.
// Every item tracks its own "contacted" state individually via crm_activities markers
// (and leads.status for leads), with zero hard 100-row cap.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isMasterAdmin } from "@/lib/admin-perms.server";
import { BUSINESS_ID_RE } from "@/lib/business-id";
import { chunkIds } from "@/lib/chunk";
import { readAllPages } from "@/lib/complete-read";
import {
  channelToActivityKind,
  followUpActivityPrefix,
  followUpChannelLabel,
  isFollowUpMarkerActivity,
  resolveFollowUpContactState,
  type FollowUpActivityLike,
  type FollowUpContactChannel,
  type FollowUpSourceTag,
} from "@/lib/followups-rules";
import { readLeadDncFlag } from "@/lib/crm-lead-assistant";
import { readLeadEntityInfo, type LeadEntityType } from "@/lib/crm-rules";
import { asUntypedDb } from "@/lib/untyped-db";
import { countryLocale, localeForCurrency } from "@/lib/world-locale";

const bid = z.string().regex(BUSINESS_ID_RE);

export type FollowUpChannel = {
  whatsapp: boolean;
  sms: boolean;
};

export type FollowUpSegmentItem = {
  id: string;
  name: string;
  company?: string;
  entityType?: LeadEntityType;
  contactPerson?: string;
  phone: string;
  detail: string;
  daysValue: number;
  channels: FollowUpChannel;
  sourceTag: FollowUpSourceTag;
  leadStatus?: string;
  contactedAt: string | null;
  contactedChannel: FollowUpContactChannel | null;
  contactedActivityId: string | null;
};

export type FollowUpActionLinks = {
  offerCode: string | null;
  offerTitle: string | null;
  offerPath: string | null;
  loyaltyProgramId: string | null;
  loyaltyProgramName: string | null;
  loyaltyPath: string | null;
  bookingEnabled: boolean;
  bookingPath: string | null;
};

export type FollowUpsPayload = {
  businessName: string;
  links: FollowUpActionLinks;
  lapsed: FollowUpSegmentItem[];
  birthdays: FollowUpSegmentItem[];
  uncontactedLeads: FollowUpSegmentItem[];
  totals: {
    lapsed: number;
    birthdays: number;
    uncontactedLeads: number;
    lapsedTotal: number;
    birthdaysTotal: number;
    uncontactedLeadsTotal: number;
    suppressedOptOuts: number;
  };
};

type RpcCaller = {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

type CustomerRow = {
  id: string;
  name: string;
  company: string | null;
  phone: string | null;
  phone_key: string | null;
  email: string | null;
  status: string | null;
  assigned_staff_id: string | null;
  branch_id: string | null;
  consent_whatsapp: boolean | null;
  consent_sms: boolean | null;
  created_at: string;
  custom?: unknown;
};

type VisitRow = {
  id: string;
  customer_id: string | null;
  visited_at: string;
};

type ConsentRow = {
  customer_id: string;
  promo_whatsapp: boolean;
  promo_sms: boolean;
  birthday: string | null;
  opted_out_at: string | null;
};

type LeadRow = {
  id: string;
  name: string;
  phone: string | null;
  phone_key: string | null;
  email: string | null;
  interest: string | null;
  status: string;
  consent: boolean;
  preferred_contact: string | null;
  customer_id: string | null;
  assigned_staff_id: string | null;
  branch_id: string | null;
  stage_changed_at: string | null;
  created_at: string;
};

type OptOutRow = {
  contact: string;
};

type OfferRow = {
  code: string;
  title: string;
  status: string;
  visibility: string;
  expires_at: string | null;
  max_uses: number | null;
  used_count: number | null;
};

type ProgramRow = {
  id: string;
  name: string;
  card_type: string;
  active: boolean;
};

function digitsOnly(value: string | null | undefined): string {
  return (value ?? "").replace(/\D/g, "");
}

function normalizeEmail(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

function isOptedOut(
  optOutExact: Set<string>,
  optOutDigits: Set<string>,
  phone: string | null | undefined,
  email: string | null | undefined,
): boolean {
  const em = normalizeEmail(email);
  if (em && optOutExact.has(em)) return true;
  const d = digitsOnly(phone);
  if (!d) return false;
  if (optOutDigits.has(d)) return true;
  if (d.length >= 10 && optOutDigits.has(d.slice(-10))) return true;
  return false;
}

function datePartsInZone(date: Date, timeZone: string): { year: number; month0: number; day: number } {
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  } catch {
    fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  }
  const parts = fmt.formatToParts(date);
  const year = Number(parts.find((p) => p.type === "year")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value);
  const day = Number(parts.find((p) => p.type === "day")?.value);
  return { year, month0: month - 1, day };
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function birthdayUtcMs(year: number, month0: number, day: number): number {
  // Celebrate Feb 29 birthdays on Feb 28 in non-leap years instead of rolling over to Mar 1.
  if (month0 === 1 && day === 29 && !isLeapYear(year)) {
    return Date.UTC(year, 1, 28);
  }
  return Date.UTC(year, month0, day);
}

function daysUntilNextBirthday(
  birthdayIso: string | null,
  today: Date,
  timeZone: string,
): number | null {
  if (!birthdayIso) return null;
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(birthdayIso.trim());
  if (!m) return null;
  const month0 = Number(m[1]) - 1;
  const day = Number(m[2]);
  if (month0 < 0 || month0 > 11 || day < 1 || day > 31) return null;
  const maxDays = month0 === 1 ? 29 : new Date(Date.UTC(2024, month0 + 1, 0)).getUTCDate();
  if (day > maxDays) return null;
  const nowParts = datePartsInZone(today, timeZone);
  const start = Date.UTC(nowParts.year, nowParts.month0, nowParts.day);
  let candidate = birthdayUtcMs(nowParts.year, month0, day);
  if (candidate < start) {
    candidate = birthdayUtcMs(nowParts.year + 1, month0, day);
  }
  const diffDays = Math.round((candidate - start) / 86_400_000);
  return diffDays >= 0 && diffDays <= 7 ? diffDays : null;
}

function formatMonthDay(birthdayIso: string, locale: string): string {
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(birthdayIso.trim());
  if (!m) return birthdayIso;
  const d = new Date(Date.UTC(2024, Number(m[1]) - 1, Number(m[2])));
  try {
    return d.toLocaleDateString(locale, { month: "short", day: "numeric", timeZone: "UTC" });
  } catch {
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  }
}

function leadChannelsFor(preferredContact: string | null | undefined): FollowUpChannel {
  const pref = (preferredContact ?? "").trim().toLowerCase();
  if (!pref || pref === "any" || pref === "either") {
    return { whatsapp: true, sms: true };
  }
  const mentionsWhatsapp = /whats\s*app|\bwa\b/.test(pref);
  const mentionsSms = /\bsms\b|\btext\b|\bmessage\b/.test(pref);
  if (mentionsWhatsapp || mentionsSms) {
    return { whatsapp: mentionsWhatsapp, sms: mentionsSms };
  }
  return { whatsapp: false, sms: false };
}

async function resolveBusinessClient(
  context: Parameters<typeof isMasterAdmin>[0] & { supabase: unknown; userId?: string },
  businessId: string,
) {
  const rpc = context.supabase as RpcCaller;
  const userId = context.userId ?? "";
  if (!userId) throw new Error("Please sign in again.");

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const adminDb = asUntypedDb(supabaseAdmin);

  const [
    viewAsRes,
    master,
    allowedRes,
    crmManageRes,
    crmViewRes,
    bizRes,
    staffRes,
  ] = await Promise.all([
    rpc.rpc("view_as_active_for", { _business_id: businessId }),
    isMasterAdmin(context),
    rpc.rpc("can_manage_business", { _business_id: businessId }),
    rpc.rpc("has_business_permission", { _business_id: businessId, _permission: "crm.manage" }),
    rpc.rpc("has_business_permission", { _business_id: businessId, _permission: "crm.view" }),
    adminDb
      .from<{
        id: string;
        account_status: string | null;
        deleted_at: string | null;
        archived_at: string | null;
      }>("businesses")
      .select("id, account_status, deleted_at, archived_at")
      .eq("id", businessId)
      .maybeSingle(),
    adminDb
      .from<{
        id: string;
        branch_id: string | null;
        business_roles?: { scope?: string | null } | null;
      }>("staff_members")
      .select("id, branch_id, business_roles(scope)")
      .eq("business_id", businessId)
      .eq("user_id", userId)
      .eq("status", "active")
      .is("deleted_at", null)
      .is("archived_at", null)
      .maybeSingle(),
  ]);

  if (viewAsRes.error) throw new Error(`Couldn't verify View-As status: ${viewAsRes.error.message}`);
  if (allowedRes.error) throw new Error(`Couldn't verify business access: ${allowedRes.error.message}`);
  if (crmManageRes.error) throw new Error(`Couldn't verify CRM manage permission: ${crmManageRes.error.message}`);
  if (crmViewRes.error) throw new Error(`Couldn't verify CRM view permission: ${crmViewRes.error.message}`);
  if (bizRes.error) throw new Error(`Couldn't verify business status: ${bizRes.error.message}`);
  if (staffRes.error) throw new Error(`Couldn't verify staff profile: ${staffRes.error.message}`);

  const biz = bizRes.data;
  if (!master) {
    if (!biz || biz.deleted_at) throw new Error("Business not found.");
    if (biz.archived_at || biz.account_status === "suspended" || biz.account_status === "archived") {
      throw new Error("This business is currently suspended or archived.");
    }
  }

  const canManageBiz = allowedRes.data === true;
  const canManageAll = master || canManageBiz || crmManageRes.data === true;
  const canSeeAll = canManageAll || crmViewRes.data === true;
  const staffRow = staffRes.data ?? null;
  const myStaffId = staffRow?.id ?? null;
  const myBranchId =
    !master && !canManageBiz && staffRow?.business_roles?.scope === "branch"
      ? (staffRow.branch_id ?? null)
      : null;

  if (!canSeeAll && !myStaffId) {
    throw new Error("You don't have permission to access follow-ups in this business.");
  }

  return {
    db: adminDb,
    bookingRpc: supabaseAdmin as unknown as RpcCaller,
    isViewAs: viewAsRes.data === true,
    master,
    canManageBiz,
    canManageAll,
    canSeeAll,
    myStaffId,
    myBranchId,
  };
}

export const getReadyFollowUps = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid }).parse(d))
  .handler(async ({ data, context }): Promise<FollowUpsPayload> => {
    const { db, bookingRpc, master, canManageBiz, canSeeAll, myStaffId, myBranchId } =
      await resolveBusinessClient(context, data.businessId);
    const now = new Date();
    const nowMs = now.getTime();
    const lapsedCutoffMs = nowMs - 30 * 86_400_000;
    const leadCutoffMs = nowMs - 24 * 3_600_000;

    const [
      bizRes,
      crmSettingsRes,
      bookingRes,
      customers,
      visits,
      leads,
      consents,
      optOuts,
      offers,
      programs,
      markerActivities,
    ] = await Promise.all([
      db.from("businesses").select("name, country, timezone").eq("id", data.businessId).maybeSingle(),
      db.from("crm_settings").select("currency").eq("business_id", data.businessId).maybeSingle(),
      bookingRpc.rpc("booking_page", { _business_id: data.businessId }),
      readAllPages<CustomerRow>((from, to) =>
        db
          .from<CustomerRow>("customers")
          .select("id, name, company, phone, phone_key, email, status, assigned_staff_id, branch_id, consent_whatsapp, consent_sms, created_at, custom")
          .eq("business_id", data.businessId)
          .order("id")
          .range(from, to),
      ),
      readAllPages<VisitRow>((from, to) =>
        db
          .from<VisitRow>("customer_visits")
          .select("id, customer_id, visited_at")
          .eq("business_id", data.businessId)
          .order("id")
          .range(from, to),
      ),
      readAllPages<LeadRow & { custom?: unknown }>((from, to) =>
        db
          .from<LeadRow & { custom?: unknown }>("leads")
          .select("id, name, phone, phone_key, email, interest, status, consent, preferred_contact, customer_id, assigned_staff_id, branch_id, stage_changed_at, created_at, custom")
          .eq("business_id", data.businessId)
          .in("status", ["new", "contacted"])
          .order("id")
          .range(from, to),
      ).then(async (rows) => {
        const { isDeletedLead } = await import("./crm-lead-assistant");
        return rows.filter((r) => !isDeletedLead(r));
      }),
      readAllPages<ConsentRow>((from, to) =>
        db
          .from<ConsentRow>("customer_consents")
          .select("customer_id, promo_whatsapp, promo_sms, birthday, opted_out_at")
          .eq("business_id", data.businessId)
          .order("customer_id")
          .range(from, to),
      ),
      readAllPages<OptOutRow>((from, to) =>
        db
          .from<OptOutRow>("contact_opt_outs")
          .select("contact")
          .eq("business_id", data.businessId)
          .order("id")
          .range(from, to),
      ),
      readAllPages<OfferRow>((from, to) =>
        db
          .from<OfferRow>("promotion_offers")
          .select("code, title, status, visibility, expires_at, max_uses, used_count")
          .eq("business_id", data.businessId)
          .eq("status", "active")
          .eq("visibility", "public")
          .is("deleted_at", null)
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to),
      ),
      readAllPages<ProgramRow>((from, to) =>
        db
          .from<ProgramRow>("loyalty_programs")
          .select("id, name, card_type, active")
          .eq("business_id", data.businessId)
          .eq("active", true)
          .is("archived_at", null)
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to),
      ),
      readAllPages<FollowUpActivityLike>((from, to) =>
        db
          .from<FollowUpActivityLike>("crm_activities")
          .select("id, customer_id, lead_id, kind, summary, outcome, done_at, created_at")
          .eq("business_id", data.businessId)
          .eq("outcome", "contacted")
          .ilike("summary", "[follow-up:%")
          .order("id")
          .range(from, to),
      ),
    ]);

    if (bizRes.error) throw new Error(bizRes.error.message);
    if (crmSettingsRes.error) throw new Error(crmSettingsRes.error.message);
    if (bookingRes.error) throw new Error(bookingRes.error.message);

    const bizData = bizRes.data as { name?: string; country?: string; timezone?: string } | null;
    const bizLocaleInfo = countryLocale(bizData?.country);
    const savedCurrency = String((crmSettingsRes.data as { currency?: string } | null)?.currency ?? "").trim();
    const businessLocale = savedCurrency ? localeForCurrency(savedCurrency) : bizLocaleInfo.locale;
    const businessTimeZone = (bizData?.timezone ?? "").trim() || bizLocaleInfo.timezone;
    const businessName = String(bizData?.name ?? "Our Business");

    const optOutExact = new Set<string>();
    const optOutDigits = new Set<string>();
    for (const row of optOuts) {
      const em = normalizeEmail(row.contact);
      if (em) optOutExact.add(em);
      const d = digitsOnly(row.contact);
      if (d) {
        optOutDigits.add(d);
        if (d.length >= 10) optOutDigits.add(d.slice(-10));
      }
    }

    const consentByCustomer = new Map<string, ConsentRow>();
    for (const row of consents) {
      consentByCustomer.set(row.customer_id, row);
    }

    const lastVisitByCustomer = new Map<string, number>();
    for (const v of visits) {
      if (!v.customer_id) continue;
      const ms = Date.parse(v.visited_at);
      if (!Number.isFinite(ms)) continue;
      const prev = lastVisitByCustomer.get(v.customer_id) ?? 0;
      if (ms > prev) lastVisitByCustomer.set(v.customer_id, ms);
    }

    // Index marker activities by target ID so lookup is O(1) per contact even with thousands of rows.
    const customerMarkers = new Map<string, FollowUpActivityLike[]>();
    const leadMarkers = new Map<string, FollowUpActivityLike[]>();
    for (const act of markerActivities) {
      if (act.customer_id) {
        const list = customerMarkers.get(act.customer_id);
        if (list) list.push(act);
        else customerMarkers.set(act.customer_id, [act]);
      }
      if (act.lead_id) {
        const list = leadMarkers.get(act.lead_id);
        if (list) list.push(act);
        else leadMarkers.set(act.lead_id, [act]);
      }
    }

    const canSeeRecord = (rec: { assigned_staff_id?: string | null; branch_id?: string | null }) => {
      if (master || canManageBiz) return true;
      if (myStaffId && rec.assigned_staff_id === myStaffId) return true;
      if (!canSeeAll) return false;
      if (myBranchId && rec.branch_id && rec.branch_id !== myBranchId) return false;
      return true;
    };

    const suppressedCustomerIds = new Set<string>();
    const countedSuppressedCustomerIds = new Set<string>();
    const countedSuppressedContacts = new Set<string>();
    const recordSuppressedContact = (
      phoneVal: string | null | undefined,
      emailVal: string | null | undefined,
    ) => {
      const em = normalizeEmail(emailVal);
      if (em) countedSuppressedContacts.add(`e:${em}`);
      const d = digitsOnly(phoneVal);
      if (d) {
        countedSuppressedContacts.add(`p:${d.length >= 10 ? d.slice(-10) : d}`);
      }
    };
    const isAlreadyCountedContact = (
      phoneVal: string | null | undefined,
      emailVal: string | null | undefined,
    ) => {
      const em = normalizeEmail(emailVal);
      if (em && countedSuppressedContacts.has(`e:${em}`)) return true;
      const d = digitsOnly(phoneVal);
      if (d && countedSuppressedContacts.has(`p:${d.length >= 10 ? d.slice(-10) : d}`)) return true;
      return false;
    };

    let suppressedOptOuts = 0;
    const lapsedAll: FollowUpSegmentItem[] = [];
    const birthdaysAll: FollowUpSegmentItem[] = [];

    for (const c of customers) {
      const con = consentByCustomer.get(c.id);
      const phone = (c.phone ?? "").trim();
      const status = (c.status ?? "").trim().toLowerCase();
      const contactOptedOut =
        status === "do_not_contact" ||
        readLeadDncFlag(c.custom).active ||
        Boolean(con?.opted_out_at) ||
        isOptedOut(optOutExact, optOutDigits, phone || c.phone_key, c.email);
      if (contactOptedOut) {
        suppressedCustomerIds.add(c.id);
      }
      if (!canSeeRecord(c)) continue;
      if (status === "inactive") continue;
      if (!digitsOnly(phone)) continue;

      const canWhatsapp = c.consent_whatsapp === true || con?.promo_whatsapp === true;
      const canSms = c.consent_sms === true || con?.promo_sms === true;
      if (!canWhatsapp && !canSms) continue;

      const lastVisitMs = lastVisitByCustomer.get(c.id);
      const referenceMs = lastVisitMs ?? Date.parse(c.created_at);
      const isLapsed = Number.isFinite(referenceMs) && referenceMs <= lapsedCutoffMs;
      const daysLeft = daysUntilNextBirthday(con?.birthday ?? null, now, businessTimeZone);
      const isBirthday = daysLeft !== null && Boolean(con?.birthday);
      if (!isLapsed && !isBirthday) continue;

      if (contactOptedOut) {
        if (!isAlreadyCountedContact(phone || c.phone_key, c.email)) {
          suppressedOptOuts += 1;
          countedSuppressedCustomerIds.add(c.id);
          recordSuppressedContact(phone || c.phone_key, c.email);
        }
        continue;
      }

      const cMarkers = customerMarkers.get(c.id) ?? [];
      const company = c.company?.trim() || undefined;
      const cEntity = readLeadEntityInfo(c.custom);

      if (isLapsed) {
        const daysAgo = Math.max(30, Math.floor((nowMs - referenceMs) / 86_400_000));
        const contactState = resolveFollowUpContactState("winback", c.id, cMarkers, nowMs);
        lapsedAll.push({
          id: c.id,
          name: c.name || "Customer",
          ...(company ? { company } : {}),
          ...(cEntity.entityType ? { entityType: cEntity.entityType } : {}),
          ...(cEntity.contactPerson ? { contactPerson: cEntity.contactPerson } : {}),
          phone,
          detail: lastVisitMs
            ? `Last visit ${daysAgo}d ago`
            : `No visit logged · added ${daysAgo}d ago`,
          daysValue: daysAgo,
          channels: { whatsapp: canWhatsapp, sms: canSms },
          sourceTag: "winback",
          contactedAt: contactState?.contactedAt || null,
          contactedChannel: contactState?.contactedChannel ?? null,
          contactedActivityId: contactState?.contactedActivityId ?? null,
        });
      }

      if (isBirthday && daysLeft !== null && con?.birthday) {
        const contactState = resolveFollowUpContactState("birthday", c.id, cMarkers, nowMs);
        const formattedDay = formatMonthDay(con.birthday, businessLocale);
        birthdaysAll.push({
          id: c.id,
          name: c.name || "Customer",
          ...(company ? { company } : {}),
          ...(cEntity.entityType ? { entityType: cEntity.entityType } : {}),
          ...(cEntity.contactPerson ? { contactPerson: cEntity.contactPerson } : {}),
          phone,
          detail: daysLeft === 0 ? `Today (${formattedDay})` : `In ${daysLeft}d (${formattedDay})`,
          daysValue: daysLeft,
          channels: { whatsapp: canWhatsapp, sms: canSms },
          sourceTag: "birthday",
          contactedAt: contactState?.contactedAt || null,
          contactedChannel: contactState?.contactedChannel ?? null,
          contactedActivityId: contactState?.contactedActivityId ?? null,
        });
      }
    }

    const leadsAll: FollowUpSegmentItem[] = [];
    for (const l of leads) {
      if (!canSeeRecord(l)) continue;
      const phone = (l.phone ?? "").trim();
      if (readLeadDncFlag((l as { custom?: unknown }).custom).active) continue;
      if (!l.consent || !digitsOnly(phone)) continue;
      const createdMs = Date.parse(l.created_at);
      if (!Number.isFinite(createdMs) || createdMs > leadCutoffMs) continue;

      const leadOptedOut =
        Boolean(l.customer_id && suppressedCustomerIds.has(l.customer_id)) ||
        isOptedOut(optOutExact, optOutDigits, phone || l.phone_key, l.email);
      if (leadOptedOut) {
        const linkedAlreadyCounted = Boolean(
          l.customer_id && countedSuppressedCustomerIds.has(l.customer_id),
        );
        if (!linkedAlreadyCounted && !isAlreadyCountedContact(phone || l.phone_key, l.email)) {
          suppressedOptOuts += 1;
          if (l.customer_id) countedSuppressedCustomerIds.add(l.customer_id);
          recordSuppressedContact(phone || l.phone_key, l.email);
        }
        continue;
      }

      const contactState = resolveFollowUpContactState(
        "lead_followup",
        l.id,
        leadMarkers.get(l.id) ?? [],
        nowMs,
        l.status,
        l.stage_changed_at ?? null,
      );
      if (l.status !== "new" && !contactState) continue;

      const channels = leadChannelsFor(l.preferred_contact);
      const hoursAgo = Math.floor((nowMs - createdMs) / 3_600_000);
      const daysAgo = Math.floor(hoursAgo / 24);
      const prefLabel = (l.preferred_contact ?? "").trim();
      const prefNote = !channels.whatsapp && !channels.sms && prefLabel ? ` · Prefers ${prefLabel}` : "";
      const lEntity = readLeadEntityInfo((l as { custom?: unknown }).custom);
      leadsAll.push({
        id: l.id,
        name: l.name || "Lead",
        ...(lEntity.businessName ? { company: lEntity.businessName } : {}),
        ...(lEntity.entityType ? { entityType: lEntity.entityType } : {}),
        ...(lEntity.contactPerson ? { contactPerson: lEntity.contactPerson } : {}),
        phone,
        detail: `${daysAgo >= 2 ? `${daysAgo}d` : `${hoursAgo}h`} ago${l.interest ? ` · ${l.interest}` : ""}${prefNote}`,
        daysValue: hoursAgo,
        channels,
        sourceTag: "lead_followup",
        leadStatus: l.status,
        contactedAt: contactState?.contactedAt || null,
        contactedChannel: contactState?.contactedChannel ?? null,
        contactedActivityId: contactState?.contactedActivityId ?? null,
      });
    }

    // Pending items surface first, keeping urgent items at the top of each group.
    lapsedAll.sort(
      (a, b) => Number(Boolean(a.contactedAt)) - Number(Boolean(b.contactedAt)) || b.daysValue - a.daysValue,
    );
    birthdaysAll.sort(
      (a, b) => Number(Boolean(a.contactedAt)) - Number(Boolean(b.contactedAt)) || a.daysValue - b.daysValue,
    );
    leadsAll.sort(
      (a, b) => Number(Boolean(a.contactedAt)) - Number(Boolean(b.contactedAt)) || b.daysValue - a.daysValue,
    );

    const activeOffer = offers.find((o) => {
      if (o.expires_at && Date.parse(o.expires_at) <= nowMs) return false;
      if (o.max_uses != null && (o.used_count ?? 0) >= o.max_uses) return false;
      return Boolean(o.code);
    });
    const stampProgram = programs.find((p) => p.card_type === "stamp") ?? programs[0] ?? null;
    const bookingEnabled = !bookingRes.error && bookingRes.data !== null;

    return {
      businessName,
      links: {
        offerCode: activeOffer?.code ?? null,
        offerTitle: activeOffer?.title ?? null,
        offerPath: activeOffer?.code ? `/offer/${encodeURIComponent(activeOffer.code)}` : null,
        loyaltyProgramId: stampProgram?.id ?? null,
        loyaltyProgramName: stampProgram?.name ?? null,
        loyaltyPath: stampProgram?.id ? `/join/${stampProgram.id}` : null,
        bookingEnabled,
        bookingPath: bookingEnabled ? `/book/${data.businessId}` : null,
      },
      lapsed: lapsedAll,
      birthdays: birthdaysAll,
      uncontactedLeads: leadsAll,
      totals: {
        lapsed: lapsedAll.filter((x) => !x.contactedAt).length,
        birthdays: birthdaysAll.filter((x) => !x.contactedAt).length,
        uncontactedLeads: leadsAll.filter((x) => !x.contactedAt).length,
        lapsedTotal: lapsedAll.length,
        birthdaysTotal: birthdaysAll.length,
        uncontactedLeadsTotal: leadsAll.length,
        suppressedOptOuts,
      },
    };
  });

const markFollowUpInput = z.object({
  businessId: bid,
  sourceTag: z.enum(["winback", "birthday", "lead_followup"]),
  targetId: z.string().uuid(),
  channel: z.enum(["whatsapp", "sms", "call", "manual"]).default("manual"),
  contacted: z.boolean(),
});

export const markFollowUpContacted = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => markFollowUpInput.parse(d))
  .handler(async ({ data, context }) => {
    const { db, isViewAs, master, canManageBiz, canManageAll, myStaffId, myBranchId } =
      await resolveBusinessClient(context, data.businessId);
    if (isViewAs) throw new Error("Exit View-As before updating follow-up status.");
    const isLead = data.sourceTag === "lead_followup";
    const prefix = followUpActivityPrefix(data.sourceTag);
    const nowIso = new Date().toISOString();

    // Verify target belongs to this exact business before changing anything.
    const targetTable = isLead ? "leads" : "customers";
    const { data: targetRow, error: targetErr } = await db
      .from<{
        id: string;
        status?: string;
        custom?: unknown;
        assigned_staff_id?: string | null;
        branch_id?: string | null;
      }>(targetTable)
      .select("id, status, custom, assigned_staff_id, branch_id")
      .eq("id", data.targetId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (targetErr) throw new Error(targetErr.message);
    if (!targetRow) throw new Error(isLead ? "Lead not found." : "Customer not found.");
    const canEditTarget =
      master ||
      canManageBiz ||
      (myStaffId !== null && targetRow.assigned_staff_id === myStaffId) ||
      (canManageAll && (!myBranchId || !targetRow.branch_id || targetRow.branch_id === myBranchId));
    if (!canEditTarget) {
      throw new Error("You can only update follow-ups for records assigned to you.");
    }
    if (isLead) {
      const { isDeletedLead } = await import("./crm-lead-assistant");
      if (isDeletedLead(targetRow)) throw new Error("Lead is in Deleted leads.");
    }
    if (
      data.contacted &&
      (targetRow.status === "do_not_contact" || readLeadDncFlag(targetRow.custom).active)
    ) {
      throw new Error("Do Not Contact hold is active for this record.");
    }
    if (data.contacted) {
      const { isContactBlockedByDncHistory } = await import("./crm-leads.functions");
      const { data: contactMeta, error: metaErr } = await db
        .from<{ phone?: string; email?: string; customer_id?: string | null }>(targetTable)
        .select(isLead ? "phone, email, customer_id" : "phone, email")
        .eq("id", data.targetId)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (metaErr) throw new Error(metaErr.message);
      if (
        contactMeta &&
        (await isContactBlockedByDncHistory(data.businessId, contactMeta.phone, contactMeta.email))
      ) {
        throw new Error("Do Not Contact hold is active for this record.");
      }
      if (isLead && contactMeta?.customer_id) {
        const { data: linkedCust, error: lcErr } = await db
          .from<{ status?: string; custom?: unknown }>("customers")
          .select("status, custom")
          .eq("id", contactMeta.customer_id)
          .eq("business_id", data.businessId)
          .maybeSingle();
        if (lcErr) throw new Error(lcErr.message);
        if (linkedCust && (linkedCust.status === "do_not_contact" || readLeadDncFlag(linkedCust.custom).active)) {
          throw new Error("Do Not Contact hold is active for the linked customer.");
        }
      }
    }

    if (data.contacted) {
      const targetCol = isLead ? "lead_id" : "customer_id";
      // Check if this individual item already has a valid marker so repeated taps stay idempotent.
      const { data: existingActs, error: existingErr } = await db
        .from<FollowUpActivityLike>("crm_activities")
        .select("id, customer_id, lead_id, kind, summary, outcome, done_at, created_at")
        .eq("business_id", data.businessId)
        .eq(targetCol, data.targetId)
        .eq("outcome", "contacted")
        .ilike("summary", `${prefix}%`);
      if (existingErr) throw new Error(existingErr.message);

      const already = resolveFollowUpContactState(
        data.sourceTag,
        data.targetId,
        existingActs ?? [],
        Date.parse(nowIso),
      );
      if (already) {
        if (isLead && targetRow.status === "new") {
          const { error: leadErr } = await db
            .from("leads")
            .update({ status: "contacted" })
            .eq("id", data.targetId)
            .eq("business_id", data.businessId)
            .eq("status", "new");
          if (leadErr) throw new Error(leadErr.message);
        }
        return {
          targetId: data.targetId,
          sourceTag: data.sourceTag,
          ...already,
        };
      }

      if (isLead && targetRow.status === "new") {
        const { error: leadErr } = await db
          .from("leads")
          .update({ status: "contacted" })
          .eq("id", data.targetId)
          .eq("business_id", data.businessId)
          .eq("status", "new");
        if (leadErr) throw new Error(leadErr.message);
      }

      const actorId = context.userId ?? null;
      const insertPayload: Record<string, unknown> = {
        business_id: data.businessId,
        kind: channelToActivityKind(data.channel),
        summary: `${prefix} Marked contacted via ${followUpChannelLabel(data.channel)}`,
        outcome: "contacted",
        done_at: nowIso,
        created_by: actorId,
        ...(isLead ? { lead_id: data.targetId } : { customer_id: data.targetId }),
      };
      const { data: inserted, error: insErr } = await db
        .from<{ id: string }>("crm_activities")
        .insert(insertPayload)
        .select("id")
        .single();
      if (insErr) throw new Error(insErr.message);

      return {
        targetId: data.targetId,
        sourceTag: data.sourceTag,
        contactedAt: nowIso,
        contactedChannel: data.channel,
        contactedActivityId: inserted?.id ?? null,
      };
    }

    // Undo / reopen strictly for THIS single (sourceTag, targetId).
    const targetCol = isLead ? "lead_id" : "customer_id";
    const { data: markerRows, error: fetchErr } = await db
      .from<FollowUpActivityLike>("crm_activities")
      .select("id, customer_id, lead_id, kind, summary, outcome, done_at, created_at")
      .eq("business_id", data.businessId)
      .eq(targetCol, data.targetId)
      .eq("outcome", "contacted")
      .ilike("summary", `${prefix}%`);
    if (fetchErr) throw new Error(fetchErr.message);

    const idsToDelete = (markerRows ?? [])
      .filter((row) => isFollowUpMarkerActivity(row, data.sourceTag))
      .map((row) => row.id);
    if (idsToDelete.length > 0) {
      for (const idChunk of chunkIds(idsToDelete, 40)) {
        const { error: delErr } = await db
          .from("crm_activities")
          .delete()
          .eq("business_id", data.businessId)
          .in("id", idChunk);
        if (delErr) throw new Error(delErr.message);
      }
    }

    if (isLead && targetRow.status === "contacted") {
      const { error: leadErr } = await db
        .from("leads")
        .update({ status: "new" })
        .eq("id", data.targetId)
        .eq("business_id", data.businessId)
        .eq("status", "contacted");
      if (leadErr) throw new Error(leadErr.message);
    }

    return {
      targetId: data.targetId,
      sourceTag: data.sourceTag,
      contactedAt: null,
      contactedChannel: null,
      contactedActivityId: null,
    };
  });
