// Pure helpers for sharing Master Admin vouchers, coupons, and gift cards with users.
export type OfferShareKind = "coupon" | "voucher" | "gift";

export type OfferShareDetails = {
  code: string;
  title?: string;
  valueLabel: string;
  kind: OfferShareKind;
  expiresAt?: string | null;
  recipientName?: string;
};

export function offerKindLabel(kind: OfferShareKind): string {
  if (kind === "gift") return "Gift Card";
  if (kind === "voucher") return "Voucher";
  return "Coupon";
}

export function buildOfferShareLink(origin: string, code: string): string {
  const base = origin.replace(/\/+$/, "");
  return `${base}/register?code=${encodeURIComponent(code.trim().toUpperCase())}`;
}

export function buildOfferShareMessage(details: OfferShareDetails, link: string): string {
  const kindText = offerKindLabel(details.kind);
  const greeting = details.recipientName?.trim() ? `Hi ${details.recipientName.trim()},` : "Hi,";
  const heading = details.title?.trim() ? ` — ${details.title.trim()}` : "";
  const expiry = details.expiresAt
    ? `Valid until: ${new Date(details.expiresAt).toLocaleDateString("en-IN", { dateStyle: "medium" })}`
    : "";
  return [
    greeting,
    `Here is your ReviewGeniePro ${kindText}${heading}: ${details.valueLabel}.`,
    `Code: ${details.code.trim().toUpperCase()}`,
    expiry,
    `Claim it when signing up (works with your free trial!) or at checkout:`,
    link,
  ]
    .filter(Boolean)
    .join("\n");
}

export function buildOfferWhatsAppUrl(message: string, phone?: string): string {
  const digits = (phone ?? "").replace(/\D/g, "");
  const target = digits.length === 10 ? `91${digits}` : digits;
  const encoded = encodeURIComponent(message);
  return target ? `https://wa.me/${target}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function buildOfferMailtoUrl(email: string, subject: string, body: string): string {
  return `mailto:${encodeURIComponent(email.trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
