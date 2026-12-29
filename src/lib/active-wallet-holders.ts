// Pure helper for determining active wallet holders from CRM customers and the 6 wallet tables.
// Excludes frozen/on-hold, non-active/revoked/refunded, and expired wallet items, and deduplicates
// spin/challenge phone_key matches to a single canonical customer per phone number.

export interface WalletCustomerBase {
  id: string;
  name: string;
  phone: string | null;
}

export interface WalletCardRef {
  code?: string | null;
  customer_id: string | null;
  phone_key?: string | null;
  frozen_at?: string | null;
}

export interface WalletStatusRef {
  code?: string | null;
  customer_id: string | null;
  phone_key?: string | null;
  status: string;
  frozen_at?: string | null;
  expires_at?: string | null;
}

export interface WalletPhoneRef {
  code?: string | null;
  phone_key: string;
  frozen?: boolean | null;
}

export interface WalletGiftRef {
  card_code?: string | null;
  phone_key?: string | null;
  redeemed_at?: string | null;
  expires_at?: string | null;
}

export type WithActiveWallet<T extends WalletCustomerBase> = T & {
  hasActiveWallet: boolean;
  activeWalletCount: number;
};

export function normalizeWalletPhoneKey(phone: string | null | undefined): string {
  const digits = (phone ?? "").replace(/\D/g, "");
  // Match 6+ digit keys stored by StampPass and Counter QR while normalizing 10+ digits to last 10.
  return digits.length >= 10 ? digits.slice(-10) : digits.length >= 6 ? digits : "";
}

export function isWalletExpired(expiresAt: string | null | undefined, nowMs: number): boolean {
  if (!expiresAt) return false;
  const ms = Date.parse(expiresAt);
  return Number.isFinite(ms) && ms < nowMs;
}

export function computeActiveWalletCounts<T extends WalletCustomerBase>(input: {
  customers: T[];
  cards: WalletCardRef[];
  packs: WalletStatusRef[];
  vouchers: WalletStatusRef[];
  accounts: WalletStatusRef[];
  spinCards: WalletPhoneRef[];
  challengeCards: WalletPhoneRef[];
  gifts?: WalletGiftRef[];
  nowMs?: number;
}): {
  customersWithWallet: WithActiveWallet<T>[];
  activeWalletCustomerIds: Set<string>;
  activeWalletHolderCount: number;
  orphanedContactCount: number;
} {
  const nowMs = input.nowMs ?? Date.now();
  const knownCustomerIds = new Set(input.customers.map((c) => c.id));
  const countByCust = new Map<string, number>();
  // Track active spin, challenge, gift, and phone-only (unlinked customer_id) items by normalized phone key.
  const phoneCardCounts = new Map<string, number>();
  const bump = (cid: string | null | undefined, phoneKey?: string | null) => {
    if (cid && knownCustomerIds.has(cid)) {
      countByCust.set(cid, (countByCust.get(cid) ?? 0) + 1);
      return;
    }
    const pk = normalizeWalletPhoneKey(phoneKey);
    if (pk) phoneCardCounts.set(pk, (phoneCardCounts.get(pk) ?? 0) + 1);
  };

  // Map card codes to their owner so loyalty_gifts (which stores card_code, not phone_key)
  // resolves to the exact same customer across every card type.
  const codeToOwner = new Map<string, { customer_id: string | null; phone_key: string }>();
  const registerCode = (
    code: string | null | undefined,
    customerId: string | null | undefined,
    phoneKey?: string | null,
  ) => {
    const clean = (code ?? "").trim().toUpperCase();
    if (!clean) return;
    codeToOwner.set(clean, {
      customer_id: customerId ?? null,
      phone_key: normalizeWalletPhoneKey(phoneKey),
    });
  };
  const birthdayCodeToCustomer = new Map<string, string>();
  for (const c of input.customers) {
    const prefix = c.id.replace(/-/g, "").slice(0, 6).toUpperCase();
    if (prefix.length === 6) birthdayCodeToCustomer.set(`BD-${prefix}`, c.id);
  }

  for (const r of input.cards) {
    registerCode(r.code, r.customer_id, r.phone_key);
    if (r.frozen_at) continue;
    bump(r.customer_id, r.phone_key);
  }
  for (const r of input.packs) {
    registerCode(r.code, r.customer_id, r.phone_key);
    if (r.status !== "active" || r.frozen_at || isWalletExpired(r.expires_at, nowMs)) continue;
    bump(r.customer_id, r.phone_key);
  }
  for (const r of input.vouchers) {
    registerCode(r.code, r.customer_id, r.phone_key);
    if (r.status !== "active" || r.frozen_at || isWalletExpired(r.expires_at, nowMs)) continue;
    bump(r.customer_id, r.phone_key);
  }
  for (const r of input.accounts) {
    registerCode(r.code, r.customer_id);
    if (r.status !== "active" || r.frozen_at || isWalletExpired(r.expires_at, nowMs)) continue;
    bump(r.customer_id);
  }

  for (const r of input.spinCards) {
    registerCode(r.code, null, r.phone_key);
    if (r.frozen) continue;
    const pk = normalizeWalletPhoneKey(r.phone_key);
    if (pk) phoneCardCounts.set(pk, (phoneCardCounts.get(pk) ?? 0) + 1);
  }
  for (const r of input.challengeCards) {
    registerCode(r.code, null, r.phone_key);
    if (r.frozen) continue;
    const pk = normalizeWalletPhoneKey(r.phone_key);
    if (pk) phoneCardCounts.set(pk, (phoneCardCounts.get(pk) ?? 0) + 1);
  }
  for (const r of input.gifts ?? []) {
    if (r.redeemed_at || isWalletExpired(r.expires_at, nowMs)) continue;
    const pk = normalizeWalletPhoneKey(r.phone_key);
    if (pk) {
      phoneCardCounts.set(pk, (phoneCardCounts.get(pk) ?? 0) + 1);
      continue;
    }
    const code = (r.card_code ?? "").trim().toUpperCase();
    if (!code) continue;
    const owner = codeToOwner.get(code);
    if (owner) {
      bump(owner.customer_id, owner.phone_key);
      continue;
    }
    const bdayCustomerId = birthdayCodeToCustomer.get(code);
    if (bdayCustomerId) bump(bdayCustomerId);
  }

  // Pick at most ONE canonical customer row per phone number so duplicate CRM rows never
  // inflate wallet counts or show deleted-wallet duplicate entries as active holders.
  const canonicalByPhone = new Map<string, string>();
  for (const c of input.customers) {
    const pk = normalizeWalletPhoneKey(c.phone);
    if (!pk || !phoneCardCounts.has(pk)) continue;
    const existingId = canonicalByPhone.get(pk);
    if (!existingId) {
      canonicalByPhone.set(pk, c.id);
    } else if ((countByCust.get(c.id) ?? 0) > (countByCust.get(existingId) ?? 0)) {
      canonicalByPhone.set(pk, c.id);
    }
  }
  for (const [pk, cid] of canonicalByPhone.entries()) {
    const add = phoneCardCounts.get(pk) ?? 0;
    if (add > 0) countByCust.set(cid, (countByCust.get(cid) ?? 0) + add);
  }

  const activeWalletCustomerIds = new Set<string>();
  const customersWithWallet = input.customers.map((c) => {
    const count = countByCust.get(c.id) ?? 0;
    const hasActiveWallet = count > 0;
    if (hasActiveWallet) activeWalletCustomerIds.add(c.id);
    return { ...c, hasActiveWallet, activeWalletCount: count };
  });

  return {
    customersWithWallet,
    activeWalletCustomerIds,
    activeWalletHolderCount: activeWalletCustomerIds.size,
    orphanedContactCount: input.customers.length - activeWalletCustomerIds.size,
  };
}
