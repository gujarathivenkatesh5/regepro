// Shared wallet sync service: loads a stamp card from the database (source of truth), issues pass records,
// and pushes changes to Google Wallet. Apple devices fetch the newest pass through the PassKit web service.
import { effectiveWalletState, walletRetryAt } from "./wallet-retry";
import { BRAND } from "./brand";
import { googleLoyaltyClass, googleLoyaltyObject, googlePackClass, googlePackObject, googleVoucherClass, googleVoucherObject, type WalletCard, type WalletPack, type WalletVoucher } from "./wallet-pass";
import { googleConfig, type GoogleConfig } from "./wallet-config.server";
import { updateLoyaltyObject } from "./google-wallet.server";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = { from: (t: string) => any };

export const siteOrigin = () => (process.env["APP_ORIGIN"]?.trim() || BRAND.website).replace(/\/$/, "");
export const cardUrl = (code: string) => `${siteOrigin()}/stamp-card/${code}`;
export const packUrl = (code: string) => `${siteOrigin()}/visit-pack/${code}`;
export const voucherUrl = (code: string) => `${siteOrigin()}/my-voucher/${code}`;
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
    if (existing.status !== "active") throw new Error("pass_inactive");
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
  const pass = await sa.from("wallet_passes").select("status").eq("card_id", cardId).eq("platform", "google").maybeSingle();
  if (pass.error) throw new Error("Couldn't read Wallet status.");
  if (!pass.data) return "not_saved";
  obj.state = effectiveWalletState(obj.state, pass.data.status);
  const r = await updateLoyaltyObject(g, obj);
  if (r === "updated") { const saved = await sa.from("wallet_passes").update({ last_synced_at: new Date().toISOString() }).eq("card_id", cardId).eq("platform", "google"); if (saved.error) throw new Error("Could not record Wallet update."); }
  return r;
}

/** Short entry for Master Admin → Apple & Google Wallet. Never contains keys or customer details. */
export async function logWallet(sa: Admin, kind: "test" | "pass_created" | "sync" | "error", ok: boolean, message: string) {
  try { await sa.from("wallet_integration_log").insert({ kind, ok, message: message.slice(0, 300) }); } catch { /* logging must never block the customer */ }
}

export async function loadWalletPack(sa: Admin, by: { code: string } | { id: string }): Promise<WalletPack | null> {
  const q = sa.from("loyalty_visit_packs").select("id, code, name, visits_total, visits_used, status, expires_at, program_id, loyalty_programs(name, reward, color), businesses(name, deleted_at)");
  const { data, error } = await ("code" in by ? q.eq("code", by.code.toUpperCase()) : q.eq("id", by.id)).maybeSingle();
  if (error || !data) return null;
  const p = data.loyalty_programs as { name: string; reward: string; color: string } | null;
  const b = data.businesses as { name: string; deleted_at: string | null } | null;
  if (!p || !b || b.deleted_at) return null;
  return {
    id: data.id, code: data.code, first_name: String(data.name ?? "").trim().split(/\s+/)[0] ?? "", visits_total: data.visits_total, visits_used: data.visits_used,
    status: data.status, expires_at: data.expires_at, program_id: data.program_id, program_name: p.name, service: p.reward, color: p.color, business_name: b.name,
  };
}

/** One Google pass record per pack, so later changes are queued for it. Returns whether it was new. */
export async function ensurePackPass(sa: Admin, pack: WalletPack, objectId: string): Promise<boolean> {
  const { data: existing } = await sa.from("visit_pack_wallet_passes").select("status").eq("pack_id", pack.id).eq("platform", "google").maybeSingle();
  if (existing) {
    if (existing.status !== "active") throw new Error("pass_inactive");
    return false;
  }
  const { error } = await sa.from("visit_pack_wallet_passes").upsert({ pack_id: pack.id, platform: "google", object_id: objectId }, { onConflict: "pack_id,platform" });
  if (error) throw new Error("Couldn't record the wallet pass.");
  return true;
}

export async function syncGooglePack(sa: Admin, g: GoogleConfig, packId: string): Promise<"updated" | "not_saved" | "missing"> {
  const pack = await loadWalletPack(sa, { id: packId });
  if (!pack) return "missing";
  const pass = await sa.from("visit_pack_wallet_passes").select("status").eq("pack_id", packId).eq("platform", "google").maybeSingle();
  if (pass.error) throw new Error("Couldn't read Wallet status."); if (!pass.data) return "not_saved";
  const obj = googlePackObject(pack, { issuerId: g.issuerId, packUrl: packUrl(pack.code) });
  obj.state = effectiveWalletState(obj.state, pass.data.status);
  const r = await updateLoyaltyObject(g, obj);
  if (r === "updated") { const saved = await sa.from("visit_pack_wallet_passes").update({ last_synced_at: new Date().toISOString() }).eq("pack_id", packId).eq("platform", "google"); if (saved.error) throw new Error("Could not record Wallet update."); }
  return r;
}

export async function loadWalletVoucher(sa: Admin, by: { code: string } | { id: string }): Promise<WalletVoucher | null> {
  const q = sa.from("customer_vouchers").select("id, code, name, title, kind, discount_type, value, reward, min_order, used_count, max_uses, status, valid_from, expires_at, business_id, businesses(name, deleted_at)");
  const { data, error } = await ("code" in by ? q.eq("code", by.code.toUpperCase()) : q.eq("id", by.id)).maybeSingle();
  if (error || !data) return null;
  const b = data.businesses as { name: string; deleted_at: string | null } | null;
  if (!b || b.deleted_at) return null;
  const offer = data.kind === "reward" ? String(data.reward) : data.discount_type === "percent" ? `${Number(data.value)}% off` : `₹${Number(data.value)} off`;
  return {
    id: data.id, code: data.code, first_name: String(data.name ?? "").trim().split(/\s+/)[0] ?? "", title: data.title, offer, min_order: Number(data.min_order),
    used_count: data.used_count, max_uses: data.max_uses, status: data.status, valid_from: data.valid_from, expires_at: data.expires_at,
    business_id: data.business_id, business_name: b.name,
  };
}

/** One Google pass record per voucher (no duplicates), so later changes are queued for it. Returns whether it was new. */
export async function ensureVoucherPass(sa: Admin, v: WalletVoucher, objectId: string): Promise<boolean> {
  const { data: existing } = await sa.from("customer_voucher_wallet_passes").select("status").eq("voucher_id", v.id).eq("platform", "google").maybeSingle();
  if (existing) {
    if (existing.status !== "active") throw new Error("pass_inactive");
    return false;
  }
  const { error } = await sa.from("customer_voucher_wallet_passes").upsert({ voucher_id: v.id, platform: "google", object_id: objectId }, { onConflict: "voucher_id,platform" });
  if (error) throw new Error("Couldn't record the wallet pass.");
  return true;
}

export async function syncGoogleVoucher(sa: Admin, g: GoogleConfig, voucherId: string): Promise<"updated" | "not_saved" | "missing"> {
  const v = await loadWalletVoucher(sa, { id: voucherId });
  if (!v) return "missing";
  const pass = await sa.from("customer_voucher_wallet_passes").select("status").eq("voucher_id", voucherId).eq("platform", "google").maybeSingle();
  if (pass.error) throw new Error("Couldn't read Wallet status."); if (!pass.data) return "not_saved";
  const obj = googleVoucherObject(v, { issuerId: g.issuerId, voucherUrl: voucherUrl(v.code) });
  obj.state = effectiveWalletState(obj.state, pass.data.status);
  const r = await updateLoyaltyObject(g, obj);
  if (r === "updated") { const saved = await sa.from("customer_voucher_wallet_passes").update({ last_synced_at: new Date().toISOString() }).eq("voucher_id", voucherId).eq("platform", "google"); if (saved.error) throw new Error("Could not record Wallet update."); }
  return r;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : "Update failed").slice(0, 300);

/** Drains queued Google updates for stamp cards, visit packs and personal vouchers (oldest first). Failed items stay queued with their error and an attempt count. */
export async function drainWalletQueue(sa: Admin, limit = 50) {
  const g = googleConfig();
  if (!g) return { processed: 0, skipped: "google_not_configured" as const };
  const { syncGoogleAccount } = await import("./wallet-accounts.server");
  const queues = [
    { table: "wallet_sync_queue", key: "card_id", sync: (id: string) => syncGoogleCard(sa, g, id) },
    { table: "visit_pack_wallet_queue", key: "pack_id", sync: (id: string) => syncGooglePack(sa, g, id) },
    { table: "customer_voucher_wallet_queue", key: "voucher_id", sync: (id: string) => syncGoogleVoucher(sa, g, id) },
    { table: "loyalty_account_wallet_queue", key: "account_id", sync: (id: string) => syncGoogleAccount(sa as never, g, id) },
  ];
  let processed = 0, failed = 0, skipped = 0;
  const bound = Math.max(1, Math.min(50, limit));
  // Fair per-queue budget so a backlog in one queue never starves the other three.
  const perQueueLimit = Math.max(1, Math.ceil(bound / queues.length));
  for (const q of queues) {
    const { data, error } = await sa.from(q.table).select(`${q.key},queued_at,attempts`).lt("attempts", 10).lte("next_attempt_at", new Date().toISOString()).order("queued_at").limit(perQueueLimit);
    if (error) throw new Error("Couldn't read Wallet update queue.");
    for (const r of (data ?? []) as Record<string, unknown>[]) {
      const id = String(r[q.key]); const queuedAt = String(r["queued_at"]); const attempts = Number(r["attempts"] ?? 0);
      try {
        const outcome = await q.sync(id);
        const removed = await sa.from(q.table).delete().eq(q.key, id).eq("queued_at", queuedAt);
        if (removed.error) throw new Error("Couldn't record Wallet completion.");
        if (outcome === "updated") processed++; else skipped++;
      } catch (e) {
        failed++;
        const saved = await sa.from(q.table).update({ attempts: attempts + 1, last_error: errText(e), next_attempt_at: walletRetryAt(attempts + 1) }).eq(q.key, id).eq("queued_at", queuedAt);
        if (saved.error) throw new Error("Couldn't record Wallet retry.");
      }
    }
  }
  if (processed + failed > 0) await logWallet(sa, failed ? "error" : "sync", failed === 0, `Google Wallet updates: ${processed} sent, ${failed} failed${skipped ? `, ${skipped} skipped` : ""}.`);
  return { processed, failed, ...(skipped ? { skipped_count: skipped } : {}) };
}

export { googleLoyaltyClass, googleLoyaltyObject, googlePackClass, googlePackObject, googleVoucherClass, googleVoucherObject };
