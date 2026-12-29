// Server-only: decrypts saved integration credentials, picks the right Google Places key for a business
// (business → its agency → platform), runs real provider tests and Google Places lookups.
// Secrets are never logged and never leave this module except through the audited reveal action.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { decryptSecret, encryptSecret } from "./ai-crypto";
import type { SecretField } from "./dev-shortcuts";

type Admin = SupabaseClient<Database>;
export type SecretBag = Partial<Record<SecretField, string | undefined>>;

function secretKey(): string {
  const s = process.env["AI_KEYS_SECRET"];
  if (!s) throw new Error("Encryption secret is not set: add the AI_KEYS_SECRET backend secret in Project Settings → Secrets.");
  return s;
}

export async function sealSecrets(bag: SecretBag): Promise<{ ciphertext: string | null; iv: string | null; hints: Record<string, string> }> {
  const clean: SecretBag = {};
  const hints: Record<string, string> = {};
  for (const [k, v] of Object.entries(bag)) {
    if (typeof v === "string" && v.trim()) { clean[k as SecretField] = v.trim(); hints[k] = v.trim().slice(-4); }
  }
  if (Object.keys(clean).length === 0) return { ciphertext: null, iv: null, hints };
  const sealed = await encryptSecret(JSON.stringify(clean), secretKey());
  return { ciphertext: sealed.ciphertext, iv: sealed.iv, hints };
}

export async function openSecrets(ciphertext: string | null, iv: string | null): Promise<SecretBag> {
  if (!ciphertext || !iv) return {};
  const raw = await decryptSecret(ciphertext, iv, secretKey());
  const parsed = JSON.parse(raw) as unknown;
  return parsed && typeof parsed === "object" ? (parsed as SecretBag) : {};
}

type CredRow = { id: string; provider: string; endpoint: string; secrets_ciphertext: string | null; secrets_iv: string | null; status: string; revoked_at: string | null; token_expires_at: string | null; quota_limit: number | null; usage_count: number };

/** First usable Google Places key for a business: its own, then a linked agency's, then the platform's. */
export async function pickPlacesCredential(admin: Admin, businessId: string): Promise<{ id: string; key: string; scope: string } | null> {
  const cols = "id, provider, endpoint, secrets_ciphertext, secrets_iv, status, revoked_at, token_expires_at, quota_limit, usage_count, scope, business_id, group_id";
  const { data: links, error: linksErr } = await admin
    .from("business_group_members")
    .select("group_id")
    .eq("business_id", businessId)
    .eq("status", "active");
  if (linksErr) throw new Error(`Couldn't load agency links for Google Places key lookup: ${linksErr.message}`);
  const groupIds = (links ?? []).map((l) => l.group_id as string);
  const pools: { scope: string; rows: (CredRow & { scope: string })[] }[] = [];
  const own = await admin
    .from("integration_credentials")
    .select(cols)
    .eq("provider", "google_places")
    .eq("scope", "business")
    .eq("business_id", businessId);
  if (own.error) throw new Error(`Couldn't load business Google Places credentials: ${own.error.message}`);
  pools.push({ scope: "business", rows: (own.data ?? []) as never });
  if (groupIds.length) {
    const ag = await admin
      .from("integration_credentials")
      .select(cols)
      .eq("provider", "google_places")
      .eq("scope", "agency")
      .in("group_id", groupIds);
    if (ag.error) throw new Error(`Couldn't load agency Google Places credentials: ${ag.error.message}`);
    pools.push({ scope: "agency", rows: (ag.data ?? []) as never });
  }
  const pf = await admin
    .from("integration_credentials")
    .select(cols)
    .eq("provider", "google_places")
    .eq("scope", "platform");
  if (pf.error) throw new Error(`Couldn't load platform Google Places credentials: ${pf.error.message}`);
  pools.push({ scope: "platform", rows: (pf.data ?? []) as never });
  for (const pool of pools) {
    const usable = pool.rows
      .filter((r) => !r.revoked_at && r.status !== "revoked" && r.status !== "failed" && (r.quota_limit == null || r.usage_count < r.quota_limit))
      .sort((a, b) => (a.status === "ok" ? 0 : 1) - (b.status === "ok" ? 0 : 1));
    for (const r of usable) {
      const bag = await openSecrets(r.secrets_ciphertext, r.secrets_iv);
      if (bag.api_key) return { id: r.id, key: bag.api_key, scope: pool.scope };
    }
  }
  return null;
}

export async function recordUse(admin: Admin, credentialId: string, ok: boolean, error = ""): Promise<void> {
  const { data, error: readErr } = await admin
    .from("integration_credentials")
    .select("usage_count")
    .eq("id", credentialId)
    .maybeSingle();
  if (readErr) {
    console.error("[integration-credentials] recordUse read failed:", readErr.message);
    return;
  }
  const { error: updErr } = await admin
    .from("integration_credentials")
    .update({
      usage_count: (data?.usage_count ?? 0) + 1,
      ...(ok ? { last_success_at: new Date().toISOString(), last_error: "" } : { last_error: error.slice(0, 500) }),
    })
    .eq("id", credentialId);
  if (updErr) {
    console.error("[integration-credentials] recordUse update failed:", updErr.message);
  }
}

export type GooglePlace = { placeId: string; name: string; address: string; lat: number | null; lng: number | null; mapsUrl: string };
type RawPlace = { id?: string; displayName?: { text?: string }; formattedAddress?: string; location?: { latitude?: number; longitude?: number }; googleMapsUri?: string };
const FIELDS = "id,displayName,formattedAddress,location,googleMapsUri";

function mapPlace(p: RawPlace): GooglePlace | null {
  if (!p.id) return null;
  return { placeId: p.id, name: p.displayName?.text ?? "", address: p.formattedAddress ?? "", lat: p.location?.latitude ?? null, lng: p.location?.longitude ?? null, mapsUrl: p.googleMapsUri ?? "" };
}

async function googleError(res: Response): Promise<string> {
  const t = await res.text();
  try { return (JSON.parse(t) as { error?: { message?: string } }).error?.message?.slice(0, 300) ?? `Google returned ${res.status}`; } catch { return `Google returned ${res.status}`; }
}

export async function placesTextSearch(key: string, text: string): Promise<GooglePlace[]> {
  const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": FIELDS.split(",").map((f) => `places.${f}`).join(",") },
    body: JSON.stringify({ textQuery: text.slice(0, 300), maxResultCount: 8 }),
  });
  if (!res.ok) throw new Error(await googleError(res));
  const j = (await res.json()) as { places?: RawPlace[] };
  return (j.places ?? []).map(mapPlace).filter((p): p is GooglePlace => p !== null);
}

export async function placesNearby(key: string, lat: number, lng: number): Promise<GooglePlace[]> {
  const res = await fetch("https://places.googleapis.com/v1/places:searchNearby", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": FIELDS.split(",").map((f) => `places.${f}`).join(",") },
    body: JSON.stringify({ maxResultCount: 8, rankPreference: "DISTANCE", locationRestriction: { circle: { center: { latitude: lat, longitude: lng }, radius: 150 } } }),
  });
  if (!res.ok) throw new Error(await googleError(res));
  const j = (await res.json()) as { places?: RawPlace[] };
  return (j.places ?? []).map(mapPlace).filter((p): p is GooglePlace => p !== null);
}

/** Place Details: { place } on success, { notFound } when Google says the ID is invalid, throws on other failures. */
export async function placeDetails(key: string, placeId: string): Promise<{ place: GooglePlace } | { notFound: string }> {
  const res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`, { headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": FIELDS } });
  if (res.status === 404 || res.status === 400) return { notFound: await googleError(res) };
  if (!res.ok) throw new Error(await googleError(res));
  const p = mapPlace((await res.json()) as RawPlace);
  if (!p) return { notFound: "Google returned no place" };
  return { place: p };
}

/** Real connection test. Returns tested=false when the provider has no automatic test (status is then left alone). */
export async function testProvider(row: CredRow, bag: SecretBag): Promise<{ tested: boolean; ok: boolean; message: string }> {
  if (row.provider === "google_places") {
    if (!bag.api_key) return { tested: true, ok: false, message: "No API key saved" };
    // Google's documented sample Place ID (Google Sydney); a details call proves the key and Places API work.
    try {
      const r = await placeDetails(bag.api_key, "ChIJN1t_tDeuEmsRUsoyG83frY4");
      return "place" in r ? { tested: true, ok: true, message: "Google Places API answered successfully" } : { tested: true, ok: false, message: r.notFound };
    } catch (e) { return { tested: true, ok: false, message: (e as Error).message }; }
  }
  // Custom providers point at an address the user typed, so the server never sends requests there.
  if (row.provider === "custom") return { tested: false, ok: false, message: "Custom addresses are not tested automatically — status stays “Not tested”." };
  return { tested: false, ok: false, message: "This provider has no automatic connection test yet — status stays “Not tested”." };
}
