// Shared branded HTML wrapper for transactional & business-white-label emails.
// Keeps every inline HTML email mobile-responsive, dark-mode-safe, and free of unescaped user text.
import { BRAND, ICON_QUERY } from "./brand";
import { COMPANY } from "./company";

export function escapeEmailHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface BrandedEmailOptions {
  /** Heading displayed at the top of the email card. */
  heading: string;
  /** Plain-text body copy; line breaks are preserved and HTML is escaped. */
  body: string;
  /** Optional short badge label above the heading (e.g. "System Test", "Offer"). */
  badge?: string;
  /** Optional preheader text shown by inbox clients next to the subject line. */
  previewText?: string;
  /** Sender / brand name in header and footer. Defaults to ReviewGeniePro. */
  brandName?: string;
  /** When true, hides ReviewGeniePro logo/contact details (used for tenant/reseller white-label emails). */
  whiteLabel?: boolean;
  /** Optional call-to-action button (must be https:// or http://). */
  cta?: { label: string; url: string };
  /** Optional footer disclaimer/note. */
  footerNote?: string;
  /** Optional metadata line (e.g. timestamp). */
  meta?: string;
}

function safeHref(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return escapeEmailHtml(parsed.toString());
  } catch {
    return null;
  }
}

export function renderBrandedEmailHtml(opts: BrandedEmailOptions): string {
  const brandName = (opts.brandName?.trim() || BRAND.name).slice(0, 120);
  const heading = escapeEmailHtml(opts.heading);
  const body = escapeEmailHtml(opts.body);
  const preheader = escapeEmailHtml(opts.previewText || opts.heading);
  const logoUrl = `${BRAND.website.replace(/\/+$/, "")}/android-chrome-192x192.png${ICON_QUERY}`;
  const href = opts.cta ? safeHref(opts.cta.url) : null;
  const isPlatform = !opts.whiteLabel && brandName === BRAND.name;

  const headerHtml = isPlatform
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;">
        <tr>
          <td style="vertical-align:middle;padding-right:10px;">
            <img src="${logoUrl}" width="36" height="36" alt="${BRAND.name}" style="display:block;border-radius:9px;border:0;" />
          </td>
          <td style="vertical-align:middle;font-size:19px;font-weight:700;letter-spacing:-0.02em;color:#101827;">
            ReviewGenie<span style="color:#5574FF;">Pro</span>
          </td>
        </tr>
      </table>`
    : `<p style="margin:0 0 18px;font-size:18px;font-weight:700;letter-spacing:-0.02em;color:#101827;">${escapeEmailHtml(brandName)}</p>`;

  const badgeHtml = opts.badge
    ? `<p style="margin:0 0 12px;"><span style="display:inline-block;padding:4px 10px;border-radius:999px;background:#eef2ff;border:1px solid #dbe4ff;color:#3d5afe;font-size:11px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;">${escapeEmailHtml(opts.badge)}</span></p>`
    : "";

  const ctaHtml =
    href && opts.cta
      ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 6px;">
          <tr>
            <td style="border-radius:10px;background:#5574FF;">
              <a href="${href}" style="display:inline-block;padding:12px 22px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:10px;">${escapeEmailHtml(opts.cta.label)}</a>
            </td>
          </tr>
        </table>`
      : "";

  const metaHtml = opts.meta
    ? `<p style="margin:18px 0 0;padding-top:14px;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;">${escapeEmailHtml(opts.meta)}</p>`
    : "";

  const footerText = opts.footerNote
    ? escapeEmailHtml(opts.footerNote)
    : isPlatform
      ? `Sent by ${BRAND.name}. Need help? Email ${COMPANY.email} or call ${COMPANY.phone}.`
      : `Sent by ${escapeEmailHtml(brandName)}.`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="color-scheme" content="light dark" />
  <meta name="supported-color-schemes" content="light dark" />
  <title>${heading}</title>
</head>
<body style="margin:0;padding:0;background-color:#f3f5fb;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#101827;-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${preheader}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f3f5fb;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="height:4px;background:linear-gradient(90deg,#5574FF 0%,#26D9E8 100%);background-color:#5574FF;font-size:0;line-height:0;">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:28px 28px 26px;">
              ${headerHtml}
              ${badgeHtml}
              <h1 style="margin:0 0 12px;font-size:21px;line-height:1.3;font-weight:700;letter-spacing:-0.02em;color:#101827;">${heading}</h1>
              <p style="margin:0;font-size:15px;line-height:1.65;color:#334155;white-space:pre-line;">${body}</p>
              ${ctaHtml}
              ${metaHtml}
            </td>
          </tr>
        </table>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
          <tr>
            <td style="padding:16px 12px 0;text-align:center;font-size:12px;line-height:1.5;color:#64748b;">
              ${footerText}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
