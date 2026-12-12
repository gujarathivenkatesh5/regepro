// Google Wallet REST adapter: service-account JWTs (RS256 via WebCrypto), Save-to-Wallet links and object updates.
import type { GoogleConfig } from "./wallet-config.server";

const b64url = (bytes: Uint8Array | string) => {
  const s = typeof bytes === "string" ? btoa(unescape(encodeURIComponent(bytes))) : btoa(String.fromCharCode(...bytes));
  return s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

async function importKey(pem: string) {
  const body = pem.replace(/\\n/g, "\n").replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
}

export async function signJwt(payload: Record<string, unknown>, privateKeyPem: string): Promise<string> {
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const body = b64url(JSON.stringify(payload));
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", await importKey(privateKeyPem), new TextEncoder().encode(`${head}.${body}`)));
  return `${head}.${body}.${b64url(sig)}`;
}

/** "Add to Google Wallet" link; Google creates the class and object on save. */
export async function saveUrl(c: GoogleConfig, origin: string, loyaltyClass: object, loyaltyObject: object): Promise<string> {
  const jwt = await signJwt({
    iss: c.clientEmail, aud: "google", typ: "savetowallet", iat: Math.floor(Date.now() / 1000), origins: [origin],
    payload: { loyaltyClasses: [loyaltyClass], loyaltyObjects: [loyaltyObject] },
  }, c.privateKey);
  return `https://pay.google.com/gp/v/save/${jwt}`;
}

let cached: { token: string; exp: number; email: string } | null = null;
export async function accessToken(c: GoogleConfig): Promise<string> {
  if (cached && cached.email === c.clientEmail && cached.exp > Date.now() + 60_000) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const assertion = await signJwt({ iss: c.clientEmail, scope: "https://www.googleapis.com/auth/wallet_object.issuer", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }, c.privateKey);
  const res = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }) });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!res.ok || !j.access_token) throw new Error(`Google sign-in for the wallet service account failed (${res.status}${j.error_description ? `: ${j.error_description}` : ""}).`);
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000, email: c.clientEmail };
  return j.access_token;
}

const API = "https://walletobjects.googleapis.com/walletobjects/v1";

/** Updates a saved loyalty object. "not_saved" means the customer hasn't added it to Google Wallet yet. */
export async function updateLoyaltyObject(c: GoogleConfig, obj: { id: string } & Record<string, unknown>): Promise<"updated" | "not_saved"> {
  const token = await accessToken(c);
  const res = await fetch(`${API}/loyaltyObject/${encodeURIComponent(obj.id)}`, { method: "PUT", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(obj) });
  if (res.status === 404) return "not_saved";
  if (!res.ok) throw new Error(`Google Wallet update failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  return "updated";
}

/** Master Admin check: the service account can sign in and read the issuer account. */
export async function testIssuer(c: GoogleConfig): Promise<{ ok: boolean; message: string }> {
  try {
    const token = await accessToken(c);
    const res = await fetch(`${API}/issuer/${encodeURIComponent(c.issuerId)}`, { headers: { authorization: `Bearer ${token}` } });
    if (res.ok) { const j = (await res.json()) as { name?: string }; return { ok: true, message: `Connected to issuer "${j.name ?? c.issuerId}".` }; }
    return { ok: false, message: res.status === 403 || res.status === 404 ? "Signed in, but this service account has no access to that Issuer ID. Add it as a user in the Google Pay & Wallet Console." : `Google returned ${res.status}.` };
  } catch (e) { return { ok: false, message: e instanceof Error ? e.message : "Couldn't reach Google." }; }
}
