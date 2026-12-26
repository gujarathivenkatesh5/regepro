// Pure validation & metadata helpers for Customer Wallet profile (email, cell, optional DOB).

export function todayIsoDate(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function isValidOptionalDob(raw: string | null | undefined, todayIso: string = todayIsoDate()): boolean {
  const val = (raw ?? "").trim();
  if (!val) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const [y, m, d] = val.split("-").map(Number);
  if (!y || !m || !d || y < 1900) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() + 1 !== m ||
    dt.getUTCDate() !== d
  ) {
    return false;
  }
  return val <= todayIso;
}

export function isValidOptionalEmail(raw: string | null | undefined): boolean {
  const val = (raw ?? "").trim();
  if (!val) return true;
  return val.length <= 255 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val);
}

export function buildWalletMetadata(input: {
  name?: string;
  email?: string;
  mobileWithPlus?: string;
  dob?: string;
}): Record<string, string> {
  const out: Record<string, string> = {};
  const name = (input.name ?? "").trim().slice(0, 120);
  const email = (input.email ?? "").trim().toLowerCase().slice(0, 255);
  const mobile = (input.mobileWithPlus ?? "").trim().slice(0, 20);
  const dob = (input.dob ?? "").trim();
  if (name) out["full_name"] = name;
  if (email) out["wallet_email"] = email;
  if (mobile) out["wallet_mobile"] = mobile;
  if (dob) out["wallet_dob"] = dob;
  return out;
}
