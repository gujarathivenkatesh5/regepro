// Business API keys: shown once, stored only as a SHA-256 hash (tests: src/test/api-keys.test.ts).
export const API_SCOPES = ["read", "leads.write"] as const;
export type ApiScope = (typeof API_SCOPES)[number];

export function newApiKey(): { key: string; prefix: string } {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const body = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const key = `bgo_${body}`;
  return { key, prefix: key.slice(0, 10) };
}
export async function hashKey(key: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export function bearerKey(header: string | null): string | null {
  const m = header?.match(/^Bearer\s+(bgo_[A-Za-z0-9_-]{20,64})$/);
  return m ? m[1]! : null;
}
export async function signWebhook(secret: string, body: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const s = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(body));
  return [...new Uint8Array(s)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
