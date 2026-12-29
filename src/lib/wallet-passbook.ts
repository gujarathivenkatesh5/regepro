// Pure helpers (and safe client-side localStorage persistence with no secrets)
// for multi-wallet account reminders, saved passbook entries (stamp/pack/voucher/loyalty balance),
// URL/code normalization, and filtering inside /wallet.

export type WalletAccountType = "mobile" | "email";

export interface RecentWalletAccount {
  id: string;
  type: WalletAccountType;
  identifier: string;
  maskedLabel: string;
  dialCode?: string;
  countryIso?: string;
  lastUsedAt: number;
}

export type PassKind = "stamp" | "pack" | "voucher" | "account" | "spin" | "challenge";

export interface SavedPassEntry {
  kind: Exclude<PassKind, "stamp">;
  code: string;
  title: string;
  businessName: string;
  subtitle: string;
  cardType?: string;
  savedAt: number;
}

const ACCOUNTS_KEY = "rgp.wallet.accounts.v1";
const PASSBOOK_PREFIX = "rgp.wallet.passes.v1.";
const MAX_ACCOUNTS = 6;
const MAX_PASSES = 40;

export function maskWalletIdentifier(type: WalletAccountType, identifier: string): string {
  const clean = identifier.trim();
  if (!clean) return "";
  if (type === "mobile") {
    const digits = clean.replace(/\D/g, "");
    if (digits.length <= 4) return `+${digits}`;
    return `+${digits.slice(0, 2)} ${"•".repeat(Math.max(2, digits.length - 6))}${digits.slice(-4)}`;
  }
  const at = clean.indexOf("@");
  if (at <= 1) return clean;
  const user = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  return `${user.slice(0, 2)}•••@${domain}`;
}

export function extractPassCodeAndKind(raw: string): { code: string; hintedKind?: PassKind } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const urlMatch = /\/(stamp-card|visit-pack|my-voucher|loyalty-card|spin|challenge)\/([A-Za-z0-9]{6,12})(?:[/?#]|$)/i.exec(trimmed);
  if (urlMatch) {
    const route = urlMatch[1]!.toLowerCase();
    const code = urlMatch[2]!.toUpperCase();
    const hintedKind: PassKind =
      route === "visit-pack"
        ? "pack"
        : route === "my-voucher"
          ? "voucher"
          : route === "loyalty-card"
            ? "account"
            : route === "spin"
              ? "spin"
              : route === "challenge"
                ? "challenge"
                : "stamp";
    return { code, hintedKind };
  }
  const walletMatch = /[?&]add=([A-Za-z0-9]{6,12})/i.exec(trimmed);
  if (walletMatch) {
    return { code: walletMatch[1]!.toUpperCase(), hintedKind: "stamp" };
  }
  const plain = trimmed.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  if (/^[A-Z0-9]{6,12}$/.test(plain)) {
    return { code: plain };
  }
  return null;
}

export function passRoutePath(kind: SavedPassEntry["kind"], code: string): string {
  const clean = encodeURIComponent(code.toUpperCase());
  if (kind === "pack") return `/visit-pack/${clean}`;
  if (kind === "voucher") return `/my-voucher/${clean}`;
  if (kind === "spin") return `/spin/${clean}`;
  if (kind === "challenge") return `/challenge/${clean}`;
  return `/loyalty-card/${clean}`;
}

export function readRecentWalletAccounts(storage?: Pick<Storage, "getItem"> | null): RecentWalletAccount[] {
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!store) return [];
  try {
    const raw = store.getItem(ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is RecentWalletAccount =>
          Boolean(x) &&
          typeof x === "object" &&
          typeof x.id === "string" &&
          (x.type === "mobile" || x.type === "email") &&
          typeof x.identifier === "string",
      )
      .slice(0, MAX_ACCOUNTS);
  } catch {
    return [];
  }
}

export function rememberWalletAccount(
  entry: Omit<RecentWalletAccount, "id" | "maskedLabel" | "lastUsedAt">,
  storage?: Pick<Storage, "getItem" | "setItem"> | null,
): RecentWalletAccount[] {
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  const identifier =
    entry.type === "mobile"
      ? entry.identifier.replace(/\D/g, "")
      : entry.identifier.trim().toLowerCase();
  if (!identifier) return readRecentWalletAccounts(store);
  const id = `${entry.type}:${identifier}`;
  const nextItem: RecentWalletAccount = {
    id,
    type: entry.type,
    identifier,
    maskedLabel: maskWalletIdentifier(entry.type, identifier),
    ...(entry.dialCode ? { dialCode: entry.dialCode } : {}),
    ...(entry.countryIso ? { countryIso: entry.countryIso } : {}),
    lastUsedAt: Date.now(),
  };
  const next = [nextItem, ...readRecentWalletAccounts(store).filter((x) => x.id !== id)].slice(
    0,
    MAX_ACCOUNTS,
  );
  if (store) {
    try {
      store.setItem(ACCOUNTS_KEY, JSON.stringify(next));
    } catch {
      /* ignore quota errors */
    }
  }
  return next;
}

export function removeRecentWalletAccount(
  id: string,
  storage?: Pick<Storage, "getItem" | "setItem"> | null,
): RecentWalletAccount[] {
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  const next = readRecentWalletAccounts(store).filter((x) => x.id !== id);
  if (store) {
    try {
      store.setItem(ACCOUNTS_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }
  return next;
}

export function readSavedPasses(
  userId: string | undefined,
  storage?: Pick<Storage, "getItem"> | null,
): SavedPassEntry[] {
  if (!userId) return [];
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!store) return [];
  try {
    const raw = store.getItem(`${PASSBOOK_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is SavedPassEntry =>
          Boolean(x) &&
          typeof x === "object" &&
          (x.kind === "pack" || x.kind === "voucher" || x.kind === "account" || x.kind === "spin" || x.kind === "challenge") &&
          typeof x.code === "string",
      )
      .slice(0, MAX_PASSES);
  } catch {
    return [];
  }
}

export function savePassEntry(
  userId: string | undefined,
  entry: Omit<SavedPassEntry, "savedAt">,
  storage?: Pick<Storage, "getItem" | "setItem"> | null,
): SavedPassEntry[] {
  if (!userId) return [];
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  const code = entry.code.trim().toUpperCase();
  const nextItem: SavedPassEntry = { ...entry, code, savedAt: Date.now() };
  const existing = readSavedPasses(userId, store).filter(
    (x) => !(x.kind === entry.kind && x.code === code),
  );
  const next = [nextItem, ...existing].slice(0, MAX_PASSES);
  if (store) {
    try {
      store.setItem(`${PASSBOOK_PREFIX}${userId}`, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }
  return next;
}

export function removeSavedPassEntry(
  userId: string | undefined,
  kind: SavedPassEntry["kind"],
  code: string,
  storage?: Pick<Storage, "getItem" | "setItem"> | null,
): SavedPassEntry[] {
  if (!userId) return [];
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  const upper = code.trim().toUpperCase();
  const next = readSavedPasses(userId, store).filter(
    (x) => !(x.kind === kind && x.code === upper),
  );
  if (store) {
    try {
      store.setItem(`${PASSBOOK_PREFIX}${userId}`, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }
  return next;
}

export type WalletStatusFilter = "all" | "reward_ready" | "active" | "paused";

export function filterWalletCards<
  T extends {
    code: string;
    business_name: string;
    program_name: string;
    reward: string;
    active: boolean;
    frozen?: boolean;
    rewards_available: number;
  },
>(
  cards: readonly T[],
  opts: { business?: string; status?: WalletStatusFilter; query?: string },
): T[] {
  const biz = opts.business?.trim() ?? "";
  const status = opts.status ?? "all";
  const q = (opts.query ?? "").trim().toLowerCase();
  return cards.filter((c) => {
    if (biz && biz !== "__all__" && c.business_name !== biz) return false;
    if (status === "reward_ready" && c.rewards_available <= 0) return false;
    if (status === "active" && (!c.active || c.frozen)) return false;
    if (status === "paused" && c.active && !c.frozen) return false;
    if (q) {
      const hay = `${c.business_name} ${c.program_name} ${c.reward} ${c.code}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}
