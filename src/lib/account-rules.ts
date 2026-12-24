// Owner login rules: identifiers, mobile numbers and temporary passwords. Pure, so they can be tested.

/** Days an admin-issued temporary password stays valid before the owner must ask for a new one. */
export const TEMP_PASSWORD_DAYS = 7;
export const MIN_PASSWORD_LENGTH = 8;

/** Mobile numbers are stored as digits with country code; a bare 10-digit Indian number gets 91 in front. */
export function normalizeMobile(input: string): string {
  const trimmed = input.trim();
  let digits = trimmed.replace(/\D/g, "");
  if (trimmed.startsWith("00") && digits.length > 2) digits = digits.slice(2);
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `91${digits.slice(1)}`;
  return digits;
}

/** Exact legacy formats to match when searching older owner/staff rows for a normalized mobile. */
export function mobileLookupVariants(input: string): string[] {
  const norm = normalizeMobile(input);
  if (!norm) return [];
  const set = new Set<string>([norm, `+${norm}`]);
  if (norm.startsWith("91") && norm.length === 12) {
    const local = norm.slice(2);
    set.add(local);
    set.add(`0${local}`);
  }
  return [...set];
}

export function isValidMobile(input: string): boolean {
  const n = normalizeMobile(input);
  return n.length >= 10 && n.length <= 15;
}

export function isEmailIdentifier(identifier: string): boolean {
  return identifier.includes("@");
}

/** Owners added with only a mobile number get an internal login address that never receives mail. */
export const MOBILE_LOGIN_DOMAIN = "mobile.reviewgeniepro.invalid";
export function mobileLoginEmail(mobile: string): string {
  return `m${normalizeMobile(mobile)}@${MOBILE_LOGIN_DOMAIN}`;
}
export function isMobileLoginEmail(email: string): boolean {
  return email.toLowerCase().endsWith(`@${MOBILE_LOGIN_DOMAIN}`);
}

/** Formats an internal mobile login address back into a human-readable phone number, or null for real emails. */
export function formatMobileFromLoginEmail(email: string): string | null {
  if (!isMobileLoginEmail(email)) return null;
  const digits = email.slice(1, email.indexOf("@"));
  if (!/^m/.test(email.toLowerCase()) || !/^\d{10,15}$/.test(digits)) return null;
  return digits.startsWith("91") && digits.length === 12
    ? `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`
    : `+${digits}`;
}

/**
 * Normalizes a mobile number using an optional selected country dial code (defaults to India "91").
 * Numbers written with "+" or "00" keep their own country code regardless of the selected dropdown.
 */
export function normalizeMobileWithDialCode(input: string, dialCode = "91"): string {
  const trimmed = input.trim();
  const rawDigits = trimmed.replace(/\D/g, "");
  if (!rawDigits) return "";
  if (trimmed.startsWith("+")) return rawDigits;
  if (trimmed.startsWith("00") && rawDigits.length > 2) return rawDigits.slice(2);
  const cc = dialCode.replace(/\D/g, "") || "91";
  const national = rawDigits.startsWith("0") && rawDigits.length >= 10 ? rawDigits.slice(1) : rawDigits;
  if (national.length > 10 && cc && national.startsWith(cc) && national.length <= 15) return national;
  if (cc === "91" && national.length === 10) return `91${national}`;
  if (national.startsWith(cc) && national.length >= cc.length + 7 && national.length <= 15) return national;
  return `${cc}${national}`;
}

/** Validates normalized digits for customer wallet mobile login across India and international numbers. */
export function isValidWalletMobile(normalizedDigits: string): boolean {
  if (!/^[1-9]\d{9,14}$/.test(normalizedDigits)) return false;
  if (normalizedDigits.startsWith("91") && normalizedDigits.length === 12) {
    return /^91[6-9]\d{9}$/.test(normalizedDigits);
  }
  return true;
}

/** At least 8 characters with a letter and a number. */
export function passwordStrongEnough(pw: string): boolean {
  return pw.length >= MIN_PASSWORD_LENGTH && /[A-Za-z]/.test(pw) && /\d/.test(pw);
}

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
/** 12-character temporary password without look-alike characters; always has a letter and a digit. */
export function generateTempPassword(random: (n: number) => Uint32Array = (n) => crypto.getRandomValues(new Uint32Array(n))): string {
  const r = random(12);
  let pw = "";
  for (let i = 0; i < 12; i++) pw += ALPHABET[r[i]! % ALPHABET.length];
  if (!/\d/.test(pw)) pw = pw.slice(0, 11) + String(2 + (r[0]! % 8));
  if (!/[A-Za-z]/.test(pw)) pw = "R" + pw.slice(1);
  return pw;
}

export function tempPasswordExpired(mustChange: boolean, expiresAt: string | null, now: Date): boolean {
  return mustChange && !!expiresAt && Date.parse(expiresAt) < now.getTime();
}

export const SIGN_IN_UNAVAILABLE = "The sign-in service is temporarily unavailable. Your password was not checked. Please try again shortly.";
/**
 * True when a sign-in failed because the service did not answer properly (no status,
 * or a server-side status), so it must never be reported as a wrong password.
 */
export function signInServiceDown(error: { status?: number | undefined; name?: string | undefined } | null | undefined): boolean {
  if (!error) return false;
  if (error.name === "AuthRetryableFetchError") return true;
  return error.status === undefined || error.status === 0 || error.status >= 500;
}

/** Strips spaces/dashes from an emailed verification code (OTP) and caps length at 8 digits. */
export function cleanOtpCode(input: string): string {
  return input.replace(/\D/g, "").slice(0, 8);
}

/** True when an entered OTP code contains 6 to 8 digits (GoTrue defaults to 6). */
export function isValidOtpCode(input: string): boolean {
  const digits = input.replace(/\D/g, "");
  return digits.length >= 6 && digits.length <= 8;
}

/** True when the session's sign-in methods include anything other than a typed password (reset link, one-time code). */
export function signedInByEmailLink(claims: unknown): boolean {
  const amr = (claims as { amr?: unknown } | null)?.amr;
  if (!Array.isArray(amr)) return false;
  return amr.some((x) => {
    const method = typeof x === "string" ? x : (x as { method?: unknown } | null)?.method;
    return typeof method === "string" && method !== "" && method !== "password";
  });
}
