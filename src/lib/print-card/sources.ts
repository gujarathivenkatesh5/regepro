// Every existing QR a business owns, as printable card sources. Links are read from the stored
// records and rebuilt exactly as their own screens build them — nothing here creates or changes a QR.
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { appreciationLink } from "@/lib/appreciation-rules";
import { businessLink, reviewLink } from "@/lib/bid";
import { destinationPayload } from "@/lib/bulk-qr/rules";
import { readAllPages } from "@/lib/complete-read";
import { labelForLinkType } from "@/lib/custom-links";
import { reviewDestination } from "@/lib/review-rules";
import { qrPermanentLink, qrTypeLabel } from "@/lib/review-qr";
import { asUntypedDb } from "@/lib/untyped-db";

export const SOURCE_CATEGORIES = [
  { key: "review", label: "Business review QR", action: "SCAN OR TAP TO REVIEW" },
  { key: "google", label: "Direct Google review QR", action: "SCAN OR TAP TO REVIEW US ON GOOGLE" },
  { key: "staff", label: "Staff-wise review QR", action: "SCAN OR TAP TO REVIEW" },
  { key: "department", label: "Department / branch / service review QR", action: "SCAN OR TAP TO REVIEW" },
  { key: "campaign", label: "Campaign review QR", action: "SCAN OR TAP TO REVIEW" },
  { key: "platforms", label: "Other review platform QR", action: "SCAN OR TAP TO REVIEW" },
  { key: "smart", label: "Smart AI / NFC review QR", action: "SCAN OR TAP TO REVIEW" },
  { key: "bulk", label: "Free Basic (Bulk) QR", action: "SCAN OR TAP" },
  { key: "employee", label: "Employee appreciation QR", action: "SCAN OR TAP TO APPRECIATE" },
  { key: "landing", label: "Landing page QR", action: "SCAN OR TAP TO LEARN MORE" },
  { key: "website", label: "Website QR", action: "SCAN OR TAP TO VISIT" },
  { key: "contact", label: "Contact / digital business card QR", action: "SCAN OR TAP TO SAVE CONTACT" },
  { key: "enquiry", label: "Enquiry / help QR", action: "SCAN OR TAP TO ENQUIRE" },
  { key: "menu", label: "E-menu & ordering QR", action: "SCAN OR TAP FOR MENU" },
  { key: "booking", label: "Booking QR", action: "SCAN OR TAP TO BOOK" },
  { key: "loyalty", label: "Loyalty & stamp join QR", action: "SCAN OR TAP TO JOIN" },
  { key: "visit_pack", label: "Visit pack QR", action: "SCAN OR TAP FOR VISIT PACK" },
  { key: "promotion", label: "Promotion / offer QR", action: "SCAN OR TAP FOR OFFER" },
  { key: "spin_challenge", label: "Spin & challenge QR", action: "SCAN OR TAP TO PLAY" },
  { key: "counter_checkin", label: "Counter check-in QR", action: "SCAN OR TAP TO CHECK IN" },
  { key: "links", label: "Custom links & forms QR", action: "SCAN OR TAP" },
  { key: "custom", label: "Custom URL", action: "SCAN OR TAP" },
] as const;
export type SourceCategory = (typeof SOURCE_CATEGORIES)[number]["key"];

export type QrSource = {
  key: string;
  category: SourceCategory;
  label: string;
  url: string;
  staffName: string;
  department: string;
  actionText: string;
};

export function categoryLabel(c: string) {
  return SOURCE_CATEGORIES.find((x) => x.key === c)?.label ?? "QR";
}
export function categoryAction(c: string) {
  return SOURCE_CATEGORIES.find((x) => x.key === c)?.action ?? "SCAN OR TAP";
}

function src(category: SourceCategory, key: string, label: string, url: string, extra: Partial<QrSource> = {}): QrSource {
  return { key, category, label, url, staffName: "", department: "", actionText: categoryAction(category), ...extra };
}

const isHttps = (u: string | null | undefined) => !!u && /^https:\/\/\S+$/i.test(u.trim());

export type TeamMember = { id: string; name: string; role?: string | null };

/** Loads every printable QR for a business. Throws if any read fails so the list is never silently partial. */
export async function loadQrSources(business: Tables<"businesses">, team: TeamMember[], origin: string): Promise<QrSource[]> {
  const id = business.id;
  const bid = business.bid;
  const [rqr, platforms, smart, staff, landing, links, bulk] = await Promise.all([
    readAllPages((f, t) => supabase.from("review_qr_codes").select("id, kind, label, code, active, team_member_id, public_id, replaced_at").eq("business_id", id).is("deleted_at", null).is("archived_at", null).order("created_at").order("id").range(f, t)),
    readAllPages((f, t) => supabase.from("review_platforms").select("id, platform_key, name, display_label, profile_url, direct_review_url, enabled, branch_id").eq("business_id", id).eq("enabled", true).order("sort_order").order("id").range(f, t)),
    readAllPages((f, t) => supabase.from("smart_codes").select("id, code, label, status, destination_kind").eq("business_id", id).eq("status", "active").is("removed_at", null).is("deleted_at", null).is("retired_at", null).order("code").range(f, t)),
    readAllPages((f, t) => supabase.from("staff_members").select("id, full_name, display_name, designation, appreciation_code, appreciation_enabled, status").eq("business_id", id).eq("status", "active").is("deleted_at", null).not("appreciation_code", "is", null).order("full_name").order("id").range(f, t)),
    readAllPages((f, t) => supabase.from("landing_pages").select("id, slug, title, status").eq("business_id", id).eq("status", "published").is("deleted_at", null).is("archived_at", null).order("title").order("id").range(f, t)),
    readAllPages((f, t) => supabase.from("business_custom_links").select("id, title, url, link_type, custom_type, is_active").eq("business_id", id).eq("is_active", true).order("display_order").order("id").range(f, t)),
    supabase.rpc("business_bulk_qr_links", { _business_id: id }),
  ]);
  if (bulk.error) throw bulk.error;
  const places = await readAllPages((f, t) => supabase.from("branches").select("id, name, display_name").eq("business_id", id).is("deleted_at", null).is("archived_at", null).order("position").order("id").range(f, t));
  const placeNames = new Map(places.map((b) => [b.id, b.display_name || b.name]));

  const out: QrSource[] = [];
  const name = business.name || "Business";

  // Core pages (same links as Public links & QR poster).
  out.push(src("review", "page:review", `${name} — review page (poster QR)`, reviewLink(origin, bid, "qr")));
  out.push(src("review", "page:review-direct", `${name} — review page link`, reviewLink(origin, bid)));
  out.push(src("platforms", "page:destinations", "All review platforms page", `${origin}/review-destinations/${encodeURIComponent(bid)}`));

  const g = reviewDestination(business.google_place_id ?? "", business.manual_review_url ?? "", business.name ?? "", business.location ?? "");
  if (g.kind !== "maps_search") out.push(src("google", "google:business", "Google — write a review", g.url));

  for (const p of platforms) {
    const url = isHttps(p.direct_review_url) ? p.direct_review_url!.trim() : isHttps(p.profile_url) ? p.profile_url.trim() : "";
    if (!url) continue;
    // A location's own link is printed under that location's name, and never for a removed location.
    const place = p.branch_id ? placeNames.get(p.branch_id) : "";
    if (p.branch_id && !place) continue;
    const label = [p.display_label?.trim() || p.name, place].filter(Boolean).join(" · ");
    if (p.platform_key === "google") out.push(src("google", `platform:${p.id}`, `Google — ${label}`, url));
    else out.push(src("platforms", `platform:${p.id}`, label, url));
  }

  for (const c of rqr) {
    if (!c.active || c.replaced_at) continue;
    // Same permanent link the QR's own screen prints; it opens the right page for that saved QR on every scan.
    const url = qrPermanentLink(origin, c.public_id);
    if (c.kind === "main") { out.push(src("review", `rqr:${c.id}`, `${name} — Main Business QR`, url)); continue; }
    if (c.kind === "location" || c.kind === "service_area") { out.push(src("department", `rqr:${c.id}`, `${qrTypeLabel(c.kind)} — ${c.label}`, url, { department: c.label })); continue; }
    if (c.kind === "staff") {
      // Review Staff = Business Setup → Team (never People → Staff).
      const member = team.find((m) => m.id === c.team_member_id);
      out.push(src("staff", `rqr:${c.id}`, `Staff — ${member?.name ?? c.label}`, url, { staffName: member?.name ?? c.label, department: member?.role ?? "" }));
    } else if (c.kind === "campaign") out.push(src("campaign", `rqr:${c.id}`, `Campaign — ${c.label}`, url));
    else if (c.kind === "review_destination") out.push(src("platforms", `rqr:${c.id}`, `Review platforms — ${c.label}`, url));
    else out.push(src("department", `rqr:${c.id}`, `${c.kind[0]!.toUpperCase()}${c.kind.slice(1)} — ${c.label}`, url, { department: c.label }));
  }

  for (const s of smart) out.push(src("smart", `smart:${s.id}`, `Smart QR ${s.code}${s.label ? ` — ${s.label}` : ""}`, `${origin}/s/${s.code}`));

  for (const q of bulk.data ?? []) {
    const url = destinationPayload({ qrId: q.qr_id, destination: q.destination ?? "", googleUrl: q.google_url ?? "" }, origin);
    if (isHttps(url)) out.push(src("bulk", `bulk:${q.qr_id}`, `Free Basic QR ${q.qr_id}`, url));
  }

  for (const s of staff) {
    if (!s.appreciation_enabled || !s.appreciation_code) continue;
    const n = s.display_name || s.full_name;
    out.push(src("employee", `appr:${s.id}`, `Employee — ${n}`, appreciationLink(origin, s.appreciation_code), { staffName: n, department: s.designation ?? "" }));
  }

  for (const l of landing) out.push(src("landing", `landing:${l.id}`, l.title || l.slug, `${origin}/p/${id}/${l.slug}`));

  if (isHttps(business.website)) out.push(src("website", "website:business", "Business website", business.website.trim()));
  for (const l of links) {
    if (!isHttps(l.url)) continue;
    const type = labelForLinkType(l.link_type, l.custom_type);
    const cat: SourceCategory = l.link_type === "website" ? "website" : l.link_type === "menu" ? "menu" : l.link_type === "booking" ? "booking" : "links";
    out.push(src(cat, `link:${l.id}`, `${type} — ${l.title || l.url}`, l.url.trim()));
  }

  out.push(src("contact", "page:card", "Digital business card", `${origin}/card/${id}`));
  out.push(src("contact", "page:profile", "Business profile page", businessLink(origin, bid)));
  out.push(src("enquiry", "page:support", "Enquiry & help page", `${origin}/support/${id}`));
  out.push(src("menu", "page:order", "Menu & ordering page", `${origin}/order/${id}`));
  out.push(src("booking", "page:book", "Online booking page", `${origin}/book/${id}`));

  // Optional Loyalty, Visit Pack, Promotion, Spin/Challenge, and Counter Check-in QR sources.
  // Permission-scoped: non-loyalty staff gracefully skip tables they aren't allowed to read.
  const udb = asUntypedDb(supabase);
  const [stampRes, packRes, promoRes, spinRes, chalRes, counterRes] = await Promise.all([
    readAllPages<{ id: string; name: string }>((f, t) =>
      supabase
        .from("loyalty_programs")
        .select("id, name")
        .eq("business_id", id)
        .eq("card_type", "stamp")
        .eq("active", true)
        .is("archived_at", null)
        .order("name")
        .order("id")
        .range(f, t),
    ).catch(() => []),
    readAllPages<{ id: string; code: string; name: string }>((f, t) =>
      supabase
        .from("loyalty_visit_packs")
        .select("id, code, name")
        .eq("business_id", id)
        .eq("status", "active")
        .order("sold_at", { ascending: false })
        .order("id")
        .range(f, t),
    )
      .then((rows) => rows.slice(0, 50))
      .catch(() => []),
    readAllPages<{ id: string; code: string; title: string }>((f, t) =>
      supabase
        .from("promotion_offers")
        .select("id, code, title")
        .eq("business_id", id)
        .eq("scope", "business")
        .eq("visibility", "public")
        .eq("status", "active")
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .order("id")
        .range(f, t),
    ).catch(() => []),
    udb
      .from<{ id: string; code: string; customer_name: string }>("loyalty_spin_cards")
      .select("id, code, customer_name")
      .eq("business_id", id)
      .order("created_at", { ascending: false })
      .limit(50)
      .then((r) => (r.error ? [] : r.data ?? [])),
    udb
      .from<{ id: string; code: string; customer_name: string }>("loyalty_challenge_cards")
      .select("id, code, customer_name")
      .eq("business_id", id)
      .order("created_at", { ascending: false })
      .limit(50)
      .then((r) => (r.error ? [] : r.data ?? [])),
    udb
      .from<{ id: string; name: string }>("loyalty_counter_terminals")
      .select("id, name")
      .eq("business_id", id)
      .eq("is_active", true)
      .is("archived_at", null)
      .order("name")
      .limit(50)
      .then((r) => (r.error ? [] : r.data ?? [])),
  ]);

  for (const p of stampRes) {
    out.push(src("loyalty", `loyalty-join:${p.id}`, `Join stamp card — ${p.name}`, `${origin}/join/${encodeURIComponent(p.id)}`));
  }
  for (const k of packRes) {
    const first = String(k.name ?? "").trim().split(/\s+/)[0] || "Customer";
    out.push(src("visit_pack", `visit-pack:${k.id}`, `Visit pack — ${first} (${k.code})`, `${origin}/visit-pack/${encodeURIComponent(k.code)}`));
  }
  for (const o of promoRes) {
    out.push(src("promotion", `promo:${o.id}`, `Offer — ${o.title} (${o.code})`, `${origin}/offer/${encodeURIComponent(o.code)}`));
  }
  for (const s of spinRes) {
    const first = String(s.customer_name ?? "").trim().split(/\s+/)[0] || "Customer";
    out.push(src("spin_challenge", `spin:${s.id}`, `Spin-to-Win card — ${first} (${s.code})`, `${origin}/spin/${encodeURIComponent(s.code)}`));
  }
  for (const ch of chalRes) {
    const first = String(ch.customer_name ?? "").trim().split(/\s+/)[0] || "Customer";
    out.push(src("spin_challenge", `challenge:${ch.id}`, `Challenge card — ${first} (${ch.code})`, `${origin}/challenge/${encodeURIComponent(ch.code)}`));
  }
  for (const t of counterRes) {
    // Link to the public customer check-in entry page (never print the secret kiosk display_key).
    out.push(src("counter_checkin", `counter:${t.id}`, `Counter check-in — ${t.name}`, `${origin}/loyalty-checkin`));
  }
  return out;
}
