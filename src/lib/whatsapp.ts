import { z } from "zod";

/** Shown whenever a WhatsApp number field gets a link, letters or a wrong length. */
export const WHATSAPP_NUMBER_ERROR = "Enter a valid WhatsApp phone number, not a URL.";

export type WhatsAppParse = { ok: true; value: string } | { ok: false; error: string };

/**
 * Turns what a person typed into one stored form: "" (empty) or E.164 such as "+918885288817".
 * Accepts 10-digit Indian mobiles (with or without +91 / 91 / 0) and international numbers written with + or 11–15 digits.
 * Rejects any link or text: a WhatsApp field stores a phone number, links are generated when needed.
 */
export function parseWhatsAppNumber(input: string | null | undefined, defaultCountryCode = "91"): WhatsAppParse {
  const raw = (input ?? "").trim();
  if (!raw) return { ok: true, value: "" };
  const cleaned = raw.replace(/[\s().-]+/g, "");
  if (!/^\+?\d+$/.test(cleaned)) return { ok: false, error: WHATSAPP_NUMBER_ERROR };
  const plus = cleaned.startsWith("+");
  let d = plus ? cleaned.slice(1) : cleaned;
  if (!plus) {
    if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
    if (d.length === 10) d = `${defaultCountryCode}${d}`;
  }
  if (d.startsWith("91")) return /^91[6-9]\d{9}$/.test(d) ? { ok: true, value: `+${d}` } : { ok: false, error: WHATSAPP_NUMBER_ERROR };
  return /^[1-9]\d{7,14}$/.test(d) && (plus || d.length >= 11) ? { ok: true, value: `+${d}` } : { ok: false, error: WHATSAPP_NUMBER_ERROR };
}

/** The number inside an older saved WhatsApp chat link (wa.me/…, api.whatsapp.com/send?phone=…), or "" when none can be read safely. */
export function numberFromWhatsAppLink(value: string): string {
  const v = value.trim();
  let candidate = "";
  try {
    const u = new URL(v);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (host === "wa.me") candidate = u.pathname.replace(/^\/+|\/+$/g, "");
    else if (host === "api.whatsapp.com" || host === "web.whatsapp.com" || u.protocol === "whatsapp:") candidate = u.searchParams.get("phone") ?? "";
  } catch { return ""; }
  if (!/^\+?\d{10,15}$/.test(candidate)) return "";
  const r = parseWhatsAppNumber(candidate.startsWith("+") || candidate.length === 10 ? candidate : `+${candidate}`);
  return r.ok ? r.value : "";
}

/** Stored value (new number or older saved link) → number for forms. Unreadable links stay as they are so the owner can fix them. */
export function whatsappFieldValue(stored: string | null | undefined): string {
  const v = (stored ?? "").trim();
  if (!v) return "";
  const r = parseWhatsAppNumber(v);
  if (r.ok) return r.value;
  return numberFromWhatsAppLink(v) || v;
}

/** Chat link generated from the stored number; "" when there is no usable number. Never save this back into the field. */
export function whatsappHref(stored: string | null | undefined, message = ""): string {
  const n = whatsappFieldValue(stored);
  const r = parseWhatsAppNumber(n);
  if (!r.ok || !r.value) return "";
  const text = message.trim();
  return `https://wa.me/${r.value.slice(1)}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

/** Readable number, e.g. "+91 88852 88817"; "" when the stored value isn't a usable number. */
export function displayWhatsApp(stored: string | null | undefined): string {
  const r = parseWhatsAppNumber(whatsappFieldValue(stored));
  if (!r.ok || !r.value) return "";
  return r.value.startsWith("+91") && r.value.length === 13 ? `+91 ${r.value.slice(3, 8)} ${r.value.slice(8)}` : r.value;
}

/** Zod field for server checks: optional WhatsApp number, stored normalised. */
export const whatsappNumberField = z.string().max(40).transform((v, ctx) => {
  const r = parseWhatsAppNumber(v);
  if (!r.ok) { ctx.addIssue({ code: "custom", message: r.error }); return z.NEVER; }
  return r.value;
});
