// Zero-config ready-to-send follow-ups queue for high-intent customer segments:
// (a) Lapsed 30+ days, (b) Upcoming birthdays (next 7 days), (c) Uncontacted leads (>24h).
// Strictly respects explicit marketing consent and opt-outs.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isMasterAdmin } from "@/lib/admin-perms.server";
import { BUSINESS_ID_RE } from "@/lib/business-id";
import { readAllPages } from "@/lib/complete-read";
import { asUntypedDb } from "@/lib/untyped-db";

const bid = z.string().regex(BUSINESS_ID_RE);

export type FollowUpChannel = {
  whatsapp: boolean;
  sms: boolean;
};

export type FollowUpSegmentItem = {
  id: string;
  name: string;
  phone: string;
  detail: string;
  daysValue: number;
  channels: FollowUpChannel;
  sourceTag: "winback" | "birthday" | "lead_followup";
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
  phone: string | null;
  phone_key: string | null;
  email: string | null;
  consent_whatsapp: boolean | null;
  consent_sms: boolean | null;
  created_at: string;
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

function daysUntilNextBirthday(birthdayIso: string | null, todayUtc: Date): number | null {
  if (!birthdayIso) return null;
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(birthdayIso.trim());
  if (!m) return null;
  const month = Number(m[1]) - 1;
  const day = Number(m[2]);
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  const start = Date.UTC(todayUtc.getUTCFullYear(), todayUtc.getUTCMonth(), todayUtc.getUTCDate());
  let candidate = Date.UTC(todayUtc.getUTCFullYear(), month, day);
  if (candidate < start) {
    candidate = Date.UTC(todayUtc.getUTCFullYear() + 1, month, day);
  }
  const diffDays = Math.round((candidate - start) / 86_400_000);
  return diffDays >= 0 && diffDays <= 7 ? diffDays : null;
}

function formatMonthDay(birthdayIso: string): string {
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(birthdayIso.trim());
  if (!m) return birthdayIso;
  const d = new Date(Date.UTC(2024, Number(m[1]) - 1, Number(m[2])));
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

const MAX_RETURNED_PER_SEGMENT = 100;

export const getReadyFollowUps = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid }).parse(d))
  .handler(async ({ data, context }): Promise<FollowUpsPayload> => {
    const rpc = context.supabase as unknown as RpcCaller;
    const master = await isMasterAdmin(context);
    let readClient: unknown = context.supabase;
    let bookingRpc: RpcCaller = rpc;
    if (master) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      readClient = supabaseAdmin;
      bookingRpc = supabaseAdmin as unknown as RpcCaller;
    } else {
      const { data: allowed } = await rpc.rpc("can_manage_business", {
        _business_id: data.businessId,
      });
      if (allowed !== true) {
        throw new Error("You don't have permission to manage this business.");
      }
    }

    const db = asUntypedDb(readClient);
    const now = new Date();
    const nowMs = now.getTime();
    const lapsedCutoffMs = nowMs - 30 * 86_400_000;
    const leadCutoffMs = nowMs - 24 * 3_600_000;

    const [
      bizRes,
      bookingRes,
      customers,
      visits,
      leads,
      consents,
      optOuts,
      offers,
      programs,
    ] = await Promise.all([
      db.from("businesses").select("name").eq("id", data.businessId).maybeSingle(),
      bookingRpc.rpc("booking_page", { _business_id: data.businessId }),
      readAllPages<CustomerRow>((from, to) =>
        db
          .from<CustomerRow>("customers")
          .select("id, name, phone, phone_key, email, consent_whatsapp, consent_sms, created_at")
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
      readAllPages<LeadRow>((from, to) =>
        db
          .from<LeadRow>("leads")
          .select("id, name, phone, phone_key, email, interest, status, consent, created_at")
          .eq("business_id", data.businessId)
          .eq("status", "new")
          .order("id")
          .range(from, to),
      ),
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
    ]);

    const businessName = String((bizRes.data as { name?: string } | null)?.name ?? "Our Business");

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

    let suppressedOptOuts = 0;
    const lapsedAll: FollowUpSegmentItem[] = [];
    const birthdaysAll: FollowUpSegmentItem[] = [];

    for (const c of customers) {
      const con = consentByCustomer.get(c.id);
      const phone = (c.phone ?? "").trim();
      const contactOptedOut =
        Boolean(con?.opted_out_at) ||
        isOptedOut(optOutExact, optOutDigits, phone || c.phone_key, c.email);
      if (contactOptedOut) {
        suppressedOptOuts += 1;
        continue;
      }
      if (!digitsOnly(phone)) continue;

      const canWhatsapp = c.consent_whatsapp === true || con?.promo_whatsapp === true;
      const canSms = c.consent_sms === true || con?.promo_sms === true;
      if (!canWhatsapp && !canSms) continue;

      const lastVisitMs = lastVisitByCustomer.get(c.id);
      const referenceMs = lastVisitMs ?? Date.parse(c.created_at);
      if (Number.isFinite(referenceMs) && referenceMs <= lapsedCutoffMs) {
        const daysAgo = Math.max(30, Math.floor((nowMs - referenceMs) / 86_400_000));
        lapsedAll.push({
          id: c.id,
          name: c.name || "Customer",
          phone,
          detail: lastVisitMs ? `Last visit ${daysAgo}d ago` : `No visit logged · added ${daysAgo}d ago`,
          daysValue: daysAgo,
          channels: { whatsapp: canWhatsapp, sms: canSms },
          sourceTag: "winback",
        });
      }

      const daysLeft = daysUntilNextBirthday(con?.birthday ?? null, now);
      if (daysLeft !== null && con?.birthday) {
        birthdaysAll.push({
          id: c.id,
          name: c.name || "Customer",
          phone,
          detail:
            daysLeft === 0
              ? `Today (${formatMonthDay(con.birthday)})`
              : `In ${daysLeft}d (${formatMonthDay(con.birthday)})`,
          daysValue: daysLeft,
          channels: { whatsapp: canWhatsapp, sms: canSms },
          sourceTag: "birthday",
        });
      }
    }

    const leadsAll: FollowUpSegmentItem[] = [];
    for (const l of leads) {
      const phone = (l.phone ?? "").trim();
      if (isOptedOut(optOutExact, optOutDigits, phone || l.phone_key, l.email)) {
        suppressedOptOuts += 1;
        continue;
      }
      if (!l.consent || !digitsOnly(phone)) continue;
      const createdMs = Date.parse(l.created_at);
      if (!Number.isFinite(createdMs) || createdMs > leadCutoffMs) continue;
      const hoursAgo = Math.floor((nowMs - createdMs) / 3_600_000);
      const daysAgo = Math.floor(hoursAgo / 24);
      leadsAll.push({
        id: l.id,
        name: l.name || "Lead",
        phone,
        detail: `${daysAgo >= 2 ? `${daysAgo}d` : `${hoursAgo}h`} ago${l.interest ? ` · ${l.interest}` : ""}`,
        daysValue: hoursAgo,
        channels: { whatsapp: true, sms: true },
        sourceTag: "lead_followup",
      });
    }

    lapsedAll.sort((a, b) => b.daysValue - a.daysValue);
    birthdaysAll.sort((a, b) => a.daysValue - b.daysValue);
    leadsAll.sort((a, b) => b.daysValue - a.daysValue);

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
      lapsed: lapsedAll.slice(0, MAX_RETURNED_PER_SEGMENT),
      birthdays: birthdaysAll.slice(0, MAX_RETURNED_PER_SEGMENT),
      uncontactedLeads: leadsAll.slice(0, MAX_RETURNED_PER_SEGMENT),
      totals: {
        lapsed: lapsedAll.length,
        birthdays: birthdaysAll.length,
        uncontactedLeads: leadsAll.length,
        suppressedOptOuts,
      },
    };
  });
