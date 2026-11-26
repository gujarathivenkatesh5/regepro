// Remembers a referral code from a "?ref=CODE" link for 30 days so it can be attached when the visitor registers a business.
const KEY = "bgos.ref";
const DAYS = 30;
export const REF_CODE_RE = /^(REF|AFF|AGY|ENT|GRP)-[A-HJ-NP-Z2-9]{8}$/;

export function captureReferral(search: string, storage: Pick<Storage, "setItem">, now = Date.now()): string | null {
  const raw = new URLSearchParams(search).get("ref")?.trim().toUpperCase() ?? "";
  if (!REF_CODE_RE.test(raw)) return null;
  storage.setItem(KEY, JSON.stringify({ code: raw, at: now }));
  return raw;
}

export function storedReferral(storage: Pick<Storage, "getItem">, now = Date.now()): string | null {
  try {
    const v = JSON.parse(storage.getItem(KEY) ?? "null") as { code?: string; at?: number } | null;
    if (!v?.code || typeof v.at !== "number" || now - v.at > DAYS * 86_400_000 || !REF_CODE_RE.test(v.code)) return null;
    return v.code;
  } catch { return null; }
}

export function clearReferral(storage: Pick<Storage, "removeItem">) { storage.removeItem(KEY); }
