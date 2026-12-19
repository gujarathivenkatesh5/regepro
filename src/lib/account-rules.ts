// Owner login rules: identifiers, mobile numbers and temporary passwords. Pure, so they can be tested.

/** Days an admin-issued temporary password stays valid before the owner must ask for a new one. */
export const TEMP_PASSWORD_DAYS = 7;
export const MIN_PASSWORD_LENGTH = 8;

/** Mobile numbers are stored as digits with country code; a bare 10-digit Indian number gets 91 in front. */
export function normalizeMobile(input: string): string {
  const digits = input.replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `91${digits.slice(1)}`;
  return digits;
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

/** True when the session's sign-in methods include anything other than a typed password (reset link, one-time code). */
export function signedInByEmailLink(claims: unknown): boolean {
  const amr = (claims as { amr?: unknown } | null)?.amr;
  if (!Array.isArray(amr)) return false;
  return amr.some((x) => {
    const method = typeof x === "string" ? x : (x as { method?: unknown } | null)?.method;
    return typeof method === "string" && method !== "" && method !== "password";
  });
}
