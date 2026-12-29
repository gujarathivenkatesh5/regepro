// Client-side steps that turn a signed-in owner's details into a business, shared by the /register page and pending sign-ups.
import { supabase } from "@/integrations/supabase/client";
import type { TablesUpdate } from "@/integrations/supabase/types";
import { getDefaultServices } from "@/lib/business-types";
import { clearReferral, REF_CODE_RE, storedReferral } from "@/lib/referral-capture";
import { clearPromoCode, parsePromoCode, storedPromoCode } from "@/lib/promo-capture";

export type NewBusiness = {
  name: string; type: string; subcategory?: string; ownerName?: string; email?: string; phone: string; whatsapp?: string;
  country?: string; state?: string; district?: string; city: string; address?: string; website?: string; plan?: string; months?: 1 | 12; postalCode?: string; latitude?: number; longitude?: number; timezone?: string;
  promoCode?: string;
};

type Attach = (args: { data: { businessId: string; code: string } }) => Promise<{ result: string }>;
type ApplyPromo = (args: { data: { businessId: string; code: string } }) => Promise<{ mode: "redeemed" | "checkout" | "ignored"; code: string; benefit?: string; value?: number; label?: string; reason?: string }>;
const clip = (v: string | undefined, n: number) => (v ?? "").trim().slice(0, n) || undefined;

/** Picks the referral to apply: the browser's saved link first, then the one saved on the account at sign-up (survives a different device). */
export function referralFor(metaRef: unknown): string | null {
  let ref: string | null = null;
  try { ref = storedReferral(window.localStorage); } catch { /* storage blocked */ }
  if (!ref && typeof metaRef === "string" && REF_CODE_RE.test(metaRef)) ref = metaRef;
  return ref;
}

/** Picks the offer/coupon/voucher code to apply: explicit signup input first, then stored link param, then auth metadata. */
export function promoFor(explicit?: string | null, metaPromo?: unknown): string | null {
  const fromExplicit = parsePromoCode(explicit);
  if (fromExplicit) return fromExplicit;
  let code: string | null = null;
  try { code = storedPromoCode(window.localStorage); } catch { /* storage blocked */ }
  if (!code && typeof metaPromo === "string") code = parsePromoCode(metaPromo);
  return code;
}

export async function createBusiness(
  b: NewBusiness,
  attach: Attach,
  metaRef?: unknown,
  applyPromo?: ApplyPromo,
  metaPromo?: unknown,
): Promise<{ id: string; referral: string | null; promo: { mode: "redeemed" | "checkout" | "ignored"; code: string; benefit?: string; value?: number; label?: string; reason?: string } | null; warnings: string[] }> {
  const { data: id, error } = await supabase.rpc("register_business", { _name: b.name.trim(), _city: (b.city ?? "").trim().slice(0, 100), _phone: (b.phone ?? "").trim().slice(0, 30), _business_type: b.type });
  if (error || !id) throw new Error(error?.message ?? "Couldn't register the business");
  const warnings: string[] = [];
  const fields = {
    owner_name: clip(b.ownerName, 120), business_email: clip(b.email, 200), whatsapp: clip(b.whatsapp, 40), website: clip(b.website, 300),
    country: clip(b.country, 80), state: clip(b.state, 80), district: clip(b.district, 80), address: clip(b.address, 400), custom_subcategory: clip(b.subcategory, 120), postal_code: clip(b.postalCode, 30), timezone: clip(b.timezone, 64),
    latitude: typeof b.latitude === "number" ? b.latitude : undefined, longitude: typeof b.longitude === "number" ? b.longitude : undefined,
  };
  // Empty optional fields are undefined and left out of the update, so they keep their defaults.
  const extra = await supabase.from("businesses").update(Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as TablesUpdate<"businesses">).eq("id", id);
  if (extra.error) {
    console.error("Extra business details not saved", extra.error.message);
    warnings.push(`Some profile or address details could not be saved (${extra.error.message}). Please finish them in Setup.`);
  }
  const services = getDefaultServices(b.type).map((s, i) => ({ business_id: id, name: s.name, emoji: s.emoji, position: i }));
  if (services.length) {
    const sv = await supabase.from("business_services").insert(services);
    if (sv.error) {
      console.error("Default services not added", sv.error.message);
      warnings.push(`Starter services could not be added (${sv.error.message}). You can add them in Setup.`);
    }
  }
  const ref = referralFor(metaRef);
  let referral: string | null = null;
  if (ref) {
    try { referral = (await attach({ data: { businessId: id, code: ref } })).result; } catch { /* referral is optional */ }
    try { clearReferral(window.localStorage); } catch { /* ignore */ }
  }
  const promoCode = promoFor(b.promoCode, metaPromo);
  let promo: { mode: "redeemed" | "checkout" | "ignored"; code: string; benefit?: string; value?: number; label?: string; reason?: string } | null = null;
  if (promoCode && applyPromo) {
    try {
      promo = await applyPromo({ data: { businessId: id, code: promoCode } });
      if (promo.mode === "redeemed" || promo.mode === "ignored") {
        try { clearPromoCode(window.localStorage); } catch { /* ignore */ }
      }
    } catch { /* promo application is optional and never blocks signup */ }
  }
  // Link first-party ad attribution & fire verified registration event (non-blocking).
  try {
    const vid = window.localStorage.getItem("rgp_ad_vid");
    if (vid && vid.length >= 8) {
      void import("./ad-tracking-link.functions")
        .then((m) => m.linkMyAdAttribution({ data: { visitorId: vid, businessId: id, eventName: "CompleteRegistration" } }))
        .catch(() => undefined);
    }
  } catch { /* storage blocked */ }
  return { id, referral, promo, warnings };
}
