// AES-GCM encryption for admin-entered AI provider keys. The key is derived from the
// AI_KEYS_SECRET project secret; ciphertext + iv are stored, the plain key never is.
const enc = new TextEncoder();
const dec = new TextDecoder();

function b64(bytes: Uint8Array): string { let s = ""; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); }
function unb64(s: string): Uint8Array { const bin = atob(s); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }

async function keyFrom(secret: string): Promise<CryptoKey> {
  if (!secret || secret.length < 32) throw new Error("Encryption secret is missing");
  const hash = await crypto.subtle.digest("SHA-256", enc.encode(`ai-provider-keys:${secret}`));
  return crypto.subtle.importKey("raw", hash, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encryptSecret(plain: string, secret: string): Promise<{ ciphertext: string; iv: string; last4: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await keyFrom(secret), enc.encode(plain)));
  return { ciphertext: b64(ct), iv: b64(iv), last4: plain.slice(-4) };
}

export async function decryptSecret(ciphertext: string, iv: string, secret: string): Promise<string> {
  try {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) as BufferSource }, await keyFrom(secret), unb64(ciphertext) as BufferSource);
    return dec.decode(pt);
  } catch (err) {
    if (err instanceof Error && err.message === "Encryption secret is missing") throw err;
    throw new Error(
      "Could not decrypt this saved key with the current AI_KEYS_SECRET. If this database was restored from another environment/backup, set the original AI_KEYS_SECRET in your env and restart — or re-save the key here.",
    );
  }
}

/** Current month key used for per-key monthly limits, e.g. "2026-11". */
export function monthKey(d: Date = new Date()): string { return d.toISOString().slice(0, 7); }

/** Picks usable keys in priority order: active, last test not failed, under this month's limit. */
export function usableKeys<T extends { active: boolean; priority: number; monthly_limit: number | null; used_month: string; used_count: number; last_test_ok: boolean | null }>(keys: T[], month: string): T[] {
  return keys
    .filter((k) => k.active && k.last_test_ok === true && (k.monthly_limit == null || k.used_month !== month || k.used_count < k.monthly_limit))
    .sort((a, b) => a.priority - b.priority);
}
