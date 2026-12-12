// Shared wallet sync service: loads a stamp card from the database (source of truth), issues pass records,
// and pushes changes to Google Wallet. Apple devices fetch the newest pass through the PassKit web service.
import { BRAND } from "./brand";
import { googleLoyaltyClass, googleLoyaltyObject, type WalletCard } from "./wallet-pass";
import { googleConfig, type GoogleConfig } from "./wallet-config.server";
import { updateLoyaltyObject } from "./google-wallet.server";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = { from: (t: string) => any };

export const siteOrigin = () => BRAND.website.replace(/\/$/, "");
export const cardUrl = (code: string) => `${siteOrigin()}/stamp-card/${code}`;
export const googleLogoUrl = () => `${siteOrigin()}/android-chrome-512x512.png`;

export async function loadWalletCard(sa: Admin, by: { code: string } | { id: string }): Promise<WalletCard | null> {
  const q = sa.from("loyalty_cards").select("id, code, name, stamps, rewards_available, rewards_redeemed, frozen_at, program_id, loyalty_programs(name, reward, stamps_required, color, active), businesses(name, deleted_at)");
  const { data, error } = await ("code" in by ? q.eq("code", by.code) : q.eq("id", by.id)).maybeSingle();
  if (error || !data) return null;
  const p = data.loyalty_programs as { name: string; reward: string; stamps_required: number; color: string; active: boolean } | null;
  const b = data.businesses as { name: string; deleted_at: string | null } | null;
  if (!p || !b || b.deleted_at) return null;
  return {
    id: data.id, code: data.code, first_name: String(data.name ?? "").trim().split(/\s+/)[0] ?? "", stamps: data.stamps, stamps_required: p.stamps_required,
    rewards_available: data.rewards_available, rewards_redeemed: data.rewards_redeemed, program_id: data.program_id, program_name: p.name, reward: p.reward,
    color: p.color, business_name: b.name, frozen: !!data.frozen_at, active: p.active,
  };
}

function randomToken(len = 32) {
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const b = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(b, (x) => a[x % a.length]).join("");
}

/** One pass record per card and platform; reused on re-download so devices keep the same serial. */
export async function ensurePass(sa: Admin, card: WalletCard, platform: "apple" | "google", objectId?: string) {
  const { data: existing } = await sa.from("wallet_passes").select("serial, auth_token, object_id, status, updated_at").eq("card_id", card.id).eq("platform", platform).maybeSingle();
  if (existing) {
    if (existing.status !== "active") await sa.from("wallet_passes").update({ status: "active", updated_at: new Date().toISOString() }).eq("card_id", card.id).eq("platform", platform);
    return existing as { serial: string; auth_token: string | null; object_id: string | null; updated_at: string };
  }
  const row = { card_id: card.id, platform, serial: `${platform === "apple" ? "a" : "g"}${card.id.replace(/-/g, "")}`, auth_token: platform === "apple" ? randomToken() : null, object_id: objectId ?? null };
  const { data, error } = await sa.from("wallet_passes").upsert(row, { onConflict: "card_id,platform" }).select("serial, auth_token, object_id, updated_at").single();
  if (error) throw new Error("Couldn't record the wallet pass.");
  return data as { serial: string; auth_token: string | null; object_id: string | null; updated_at: string };
}

export async function syncGoogleCard(sa: Admin, g: GoogleConfig, cardId: string): Promise<"updated" | "not_saved" | "missing"> {
  const card = await loadWalletCard(sa, { id: cardId });
  if (!card) return "missing";
  const obj = googleLoyaltyObject(card, { issuerId: g.issuerId, cardUrl: cardUrl(card.code) });
  const r = await updateLoyaltyObject(g, obj);
  await sa.from("wallet_passes").update({ last_synced_at: new Date().toISOString() }).eq("card_id", cardId).eq("platform", "google");
  return r;
}

/** Drains queued Google updates (oldest first). Failed items stay queued with their error and an attempt count. */
export async function drainWalletQueue(sa: Admin, limit = 50) {
  const g = googleConfig();
  if (!g) return { processed: 0, skipped: "google_not_configured" as const };
  const { data: rows } = await sa.from("wallet_sync_queue").select("card_id, queued_at, attempts").lt("attempts", 10).order("queued_at", { ascending: true }).limit(limit);
  let processed = 0, failed = 0;
  for (const r of (rows ?? []) as { card_id: string; queued_at: string; attempts: number }[]) {
    try {
      await syncGoogleCard(sa, g, r.card_id);
      // Only remove if nothing newer was queued while we worked.
      await sa.from("wallet_sync_queue").delete().eq("card_id", r.card_id).eq("queued_at", r.queued_at);
      processed++;
    } catch (e) {
      failed++;
      await sa.from("wallet_sync_queue").update({ attempts: r.attempts + 1, last_error: (e instanceof Error ? e.message : "Update failed").slice(0, 300) }).eq("card_id", r.card_id);
    }
  }
  return { processed, failed };
}

export { googleLoyaltyClass, googleLoyaltyObject };
