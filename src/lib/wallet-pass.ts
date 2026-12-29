// Pure builders for Apple Wallet pass.json and Google Wallet loyalty class/object for a stamp card.
// The database stays the source of truth; these only describe what the native pass shows.

export type WalletLocation = { latitude: number; longitude: number; relevantText?: string };

export type WalletCard = {
  id: string; code: string; first_name: string; stamps: number; stamps_required: number;
  rewards_available: number; rewards_redeemed: number; program_id: string; program_name: string;
  reward: string; color: string; business_name: string; frozen: boolean; active: boolean;
  countryCode?: string; locale?: string;
  locations?: WalletLocation[];
};

const MAX_WALLET_LOCATIONS = 10;

function sanitizeWalletLocations(locs?: WalletLocation[]): WalletLocation[] {
  if (!locs?.length) return [];
  const out: WalletLocation[] = [];
  for (const loc of locs) {
    if (
      Number.isFinite(loc.latitude) &&
      Number.isFinite(loc.longitude) &&
      loc.latitude >= -90 &&
      loc.latitude <= 90 &&
      loc.longitude >= -180 &&
      loc.longitude <= 180
    ) {
      const relevantText = loc.relevantText?.trim();
      out.push({
        latitude: loc.latitude,
        longitude: loc.longitude,
        ...(relevantText ? { relevantText: relevantText.slice(0, 120) } : {}),
      });
    }
    if (out.length >= MAX_WALLET_LOCATIONS) break;
  }
  return out;
}

function googleLatLongPoints(locs?: WalletLocation[]) {
  return sanitizeWalletLocations(locs).map((loc) => ({
    kind: "walletobjects#latLongPoint" as const,
    latitude: loc.latitude,
    longitude: loc.longitude,
  }));
}

const HEX = /^#?([0-9a-f]{6})$/i;
export function hexColor(c: string | null | undefined, fallback = "#5574FF"): string {
  const m = HEX.exec((c ?? "").trim());
  return m ? `#${m[1]!.toUpperCase()}` : fallback;
}
export function rgb(hex: string): string {
  const h = hexColor(hex).slice(1);
  return `rgb(${parseInt(h.slice(0, 2), 16)}, ${parseInt(h.slice(2, 4), 16)}, ${parseInt(h.slice(4, 6), 16)})`;
}
/** Readable text colour on the card background. */
export function textOn(hex: string): string {
  const h = hexColor(hex).slice(1);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.6 ? "#101827" : "#FFFFFF";
}

export function cardStatus(c: WalletCard): string {
  if (c.frozen) return "On hold — stamps and rewards are paused";
  if (!c.active) return "Programme paused by the business";
  if (c.rewards_available > 0) return `${c.rewards_available} reward${c.rewards_available > 1 ? "s" : ""} ready — show this card at the counter`;
  const left = Math.max(0, c.stamps_required - c.stamps);
  return `${left} more stamp${left === 1 ? "" : "s"} to your reward`;
}

/** Google Wallet object/class IDs: issuer prefix plus only letters, digits, dot, underscore, hyphen. */
export function googleClassId(issuerId: string, programId: string) { return `${issuerId}.rgp_prog_${programId.replace(/[^A-Za-z0-9]/g, "")}`; }
export function googleObjectId(issuerId: string, cardId: string) { return `${issuerId}.rgp_card_${cardId.replace(/[^A-Za-z0-9]/g, "")}`; }

export function applePassJson(c: WalletCard, o: { passTypeId: string; teamId: string; serial: string; authToken: string; webServiceURL: string; cardUrl: string; locations?: WalletLocation[] }) {
  const bg = hexColor(c.color);
  const fg = textOn(bg);
  const locations = sanitizeWalletLocations(o.locations ?? c.locations);
  return {
    formatVersion: 1,
    passTypeIdentifier: o.passTypeId,
    teamIdentifier: o.teamId,
    serialNumber: o.serial,
    authenticationToken: o.authToken,
    webServiceURL: o.webServiceURL,
    organizationName: c.business_name.slice(0, 64) || "ReviewGeniePro",
    description: `${c.program_name} — ${c.business_name}`.slice(0, 120),
    logoText: c.business_name.slice(0, 28),
    backgroundColor: rgb(bg),
    foregroundColor: rgb(fg),
    labelColor: rgb(fg),
    sharingProhibited: true,
    ...(locations.length > 0 ? { locations } : {}),
    barcodes: [{ format: "PKBarcodeFormatQR", message: c.code, messageEncoding: "iso-8859-1", altText: c.code }],
    storeCard: {
      headerFields: [{ key: "stamps", label: "STAMPS", value: `${c.stamps}/${c.stamps_required}`, changeMessage: "Your card now has %@ stamps" }],
      primaryFields: [{ key: "reward", label: c.program_name.slice(0, 40), value: c.reward.slice(0, 60) }],
      secondaryFields: [
        { key: "member", label: "MEMBER", value: c.first_name.slice(0, 30) },
        { key: "ready", label: "REWARDS READY", value: c.rewards_available, changeMessage: "Rewards ready: %@" },
      ],
      auxiliaryFields: [{ key: "status", label: "STATUS", value: cardStatus(c), changeMessage: "%@" }],
      backFields: [
        { key: "how", label: "How it works", value: `Show this card at ${c.business_name} to collect a stamp. Collect ${c.stamps_required} stamps to get: ${c.reward}.` },
        { key: "used", label: "Rewards used", value: String(c.rewards_redeemed) },
        { key: "code", label: "Card code", value: c.code },
        { key: "link", label: "Open your card", value: o.cardUrl },
        { key: "terms", label: "Terms", value: "Stamps have no cash value and cannot be transferred. The business may change or end this programme. This pass updates automatically; pull down on the back of the pass to refresh." },
      ],
    },
  };
}

export function googleLoyaltyClass(c: WalletCard, o: { issuerId: string; issuerName: string; logoUrl: string; countryCode?: string; locations?: WalletLocation[] }) {
  const locations = googleLatLongPoints(o.locations ?? c.locations);
  return {
    id: googleClassId(o.issuerId, c.program_id),
    issuerName: c.business_name.slice(0, 40) || o.issuerName,
    programName: c.program_name.slice(0, 40),
    programLogo: { sourceUri: { uri: o.logoUrl }, contentDescription: { defaultValue: { language: "en", value: c.business_name } } },
    hexBackgroundColor: hexColor(c.color),
    reviewStatus: "UNDER_REVIEW",
    countryCode: (o.countryCode || c.countryCode || "IN").toUpperCase(),
    ...(locations.length > 0 ? { locations } : {}),
  };
}

export function googleLoyaltyObject(c: WalletCard, o: { issuerId: string; cardUrl: string; locations?: WalletLocation[] }) {
  const locations = googleLatLongPoints(o.locations ?? c.locations);
  return {
    id: googleObjectId(o.issuerId, c.id),
    classId: googleClassId(o.issuerId, c.program_id),
    state: c.frozen || !c.active ? "INACTIVE" : "ACTIVE",
    accountId: c.code,
    accountName: c.first_name.slice(0, 30),
    loyaltyPoints: { label: "Stamps", balance: { string: `${c.stamps}/${c.stamps_required}` } },
    secondaryLoyaltyPoints: { label: "Rewards ready", balance: { int: c.rewards_available } },
    barcode: { type: "QR_CODE", value: c.code, alternateText: c.code },
    textModulesData: [
      { id: "reward", header: "Reward", body: c.reward.slice(0, 200) },
      { id: "status", header: "Status", body: cardStatus(c) },
    ],
    linksModuleData: { uris: [{ id: "card", uri: o.cardUrl, description: "Open your card" }] },
    ...(locations.length > 0 ? { locations } : {}),
  };
}

// ---- Visit packs (Google Wallet). The pack's own state decides what the pass shows. ----
export type WalletPack = {
  id: string; code: string; first_name: string; visits_total: number; visits_used: number; status: string; expires_at: string | null;
  program_id: string; program_name: string; service: string; color: string; business_name: string;
  countryCode?: string; locale?: string;
};
export type WalletPackState = "active" | "used_up" | "expired" | "refunded";

/** Mirrors packState in src/lib/visit-packs.ts (kept local so this file stays dependency-free). */
export function walletPackState(p: WalletPack, now: number = Date.now()): WalletPackState {
  if (p.status === "refunded") return "refunded";
  if (p.expires_at && new Date(p.expires_at).getTime() <= now) return "expired";
  if (p.visits_used >= p.visits_total) return "used_up";
  return "active";
}

export function packStatusText(p: WalletPack, now: number = Date.now()): string {
  const st = walletPackState(p, now);
  if (st === "refunded") return "Refunded — this pack can no longer be used";
  if (st === "expired") return "Expired";
  if (st === "used_up") return "All visits used";
  const left = Math.max(0, p.visits_total - p.visits_used);
  return `${left} visit${left === 1 ? "" : "s"} left — show this pass at the counter`;
}

/** Google object state: refunded → INACTIVE, used up → COMPLETED, expired → EXPIRED. */
export function googlePackState(p: WalletPack, now: number = Date.now()): "ACTIVE" | "COMPLETED" | "EXPIRED" | "INACTIVE" {
  const st = walletPackState(p, now);
  return st === "refunded" ? "INACTIVE" : st === "used_up" ? "COMPLETED" : st === "expired" ? "EXPIRED" : "ACTIVE";
}

export function googlePackClassId(issuerId: string, programId: string) { return `${issuerId}.rgp_pack_prog_${programId.replace(/[^A-Za-z0-9]/g, "")}`; }
export function googlePackObjectId(issuerId: string, packId: string) { return `${issuerId}.rgp_pack_${packId.replace(/[^A-Za-z0-9]/g, "")}`; }

export function googlePackClass(p: WalletPack, o: { issuerId: string; issuerName: string; logoUrl: string; countryCode?: string }) {
  return {
    id: googlePackClassId(o.issuerId, p.program_id),
    issuerName: p.business_name.slice(0, 40) || o.issuerName,
    programName: p.program_name.slice(0, 40),
    programLogo: { sourceUri: { uri: o.logoUrl }, contentDescription: { defaultValue: { language: "en", value: p.business_name } } },
    hexBackgroundColor: hexColor(p.color),
    reviewStatus: "UNDER_REVIEW",
    countryCode: (o.countryCode || p.countryCode || "IN").toUpperCase(),
  };
}

export function googlePackObject(p: WalletPack, o: { issuerId: string; packUrl: string; now?: number; locale?: string }) {
  const left = Math.max(0, p.visits_total - p.visits_used);
  const loc = o.locale || p.locale || "en-IN";
  return {
    id: googlePackObjectId(o.issuerId, p.id),
    classId: googlePackClassId(o.issuerId, p.program_id),
    state: googlePackState(p, o.now),
    accountId: p.code,
    accountName: p.first_name.slice(0, 30),
    loyaltyPoints: { label: "Visits left", balance: { string: `${left}/${p.visits_total}` } },
    barcode: { type: "QR_CODE", value: p.code, alternateText: p.code },
    // Google shows the pass as expired on its own once this passes, even if nothing else changes.
    ...(p.expires_at ? { validTimeInterval: { end: { date: new Date(p.expires_at).toISOString() } } } : {}),
    textModulesData: [
      { id: "service", header: "Includes", body: p.service.slice(0, 200) },
      { id: "status", header: "Status", body: packStatusText(p, o.now) },
      { id: "valid", header: "Valid until", body: p.expires_at ? new Date(p.expires_at).toLocaleDateString(loc, { day: "numeric", month: "short", year: "numeric" }) : "No expiry" },
    ],
    linksModuleData: { uris: [{ id: "pack", uri: o.packUrl, description: "Open your visit pack" }] },
  };
}

// ---- Personal vouchers (Google Wallet). The voucher's own state decides what the pass shows. ----
export type WalletVoucher = {
  id: string; code: string; first_name: string; title: string; offer: string; min_order: number; used_count: number; max_uses: number;
  status: string; valid_from: string | null; expires_at: string | null; business_id: string; business_name: string;
  countryCode?: string; locale?: string; currency?: string;
};

/** Mirrors voucherState in src/lib/customer-vouchers.ts (kept local so this file stays dependency-free). */
export function walletVoucherState(v: WalletVoucher, now: number = Date.now()): "active" | "scheduled" | "used_up" | "expired" | "revoked" {
  if (v.status === "revoked") return "revoked";
  if (v.expires_at && new Date(v.expires_at).getTime() <= now) return "expired";
  if (v.used_count >= v.max_uses) return "used_up";
  if (v.valid_from && new Date(v.valid_from).getTime() > now) return "scheduled";
  return "active";
}

export function googleVoucherState(v: WalletVoucher, now: number = Date.now()): "ACTIVE" | "COMPLETED" | "EXPIRED" | "INACTIVE" {
  const st = walletVoucherState(v, now);
  return st === "revoked" ? "INACTIVE" : st === "used_up" ? "COMPLETED" : st === "expired" ? "EXPIRED" : "ACTIVE";
}

export function voucherStatusText(v: WalletVoucher, now: number = Date.now()): string {
  const st = walletVoucherState(v, now);
  if (st === "revoked") return "Cancelled by the business";
  if (st === "expired") return "Expired";
  if (st === "used_up") return "Used";
  if (st === "scheduled") return "Not valid yet";
  const left = Math.max(0, v.max_uses - v.used_count);
  return v.max_uses > 1 ? `${left} use${left === 1 ? "" : "s"} left — show this pass at the counter` : "Ready — show this pass at the counter";
}

export function googleVoucherClassId(issuerId: string, businessId: string) { return `${issuerId}.rgp_vouch_biz_${businessId.replace(/[^A-Za-z0-9]/g, "")}`; }
export function googleVoucherObjectId(issuerId: string, voucherId: string) { return `${issuerId}.rgp_vouch_${voucherId.replace(/[^A-Za-z0-9]/g, "")}`; }

export function googleVoucherClass(v: WalletVoucher, o: { issuerId: string; issuerName: string; logoUrl: string; countryCode?: string }) {
  return {
    id: googleVoucherClassId(o.issuerId, v.business_id),
    issuerName: v.business_name.slice(0, 40) || o.issuerName,
    programName: "Vouchers",
    programLogo: { sourceUri: { uri: o.logoUrl }, contentDescription: { defaultValue: { language: "en", value: v.business_name } } },
    hexBackgroundColor: "#101827",
    reviewStatus: "UNDER_REVIEW",
    countryCode: (o.countryCode || v.countryCode || "IN").toUpperCase(),
  };
}

export function googleVoucherObject(v: WalletVoucher, o: { issuerId: string; voucherUrl: string; now?: number; locale?: string; currency?: string }) {
  const now = o.now ?? Date.now();
  const loc = o.locale || v.locale || "en-IN";
  const cur = (o.currency || v.currency || "").toUpperCase();
  const startFuture = Boolean(v.valid_from && new Date(v.valid_from).getTime() > now);
  const validTimeInterval =
    v.expires_at || startFuture
      ? {
          ...(v.valid_from ? { start: { date: new Date(v.valid_from).toISOString() } } : {}),
          ...(v.expires_at ? { end: { date: new Date(v.expires_at).toISOString() } } : {}),
        }
      : undefined;
  const minBody = cur
    ? new Intl.NumberFormat(loc, { style: "currency", currency: cur, maximumFractionDigits: 2 }).format(v.min_order)
    : String(v.min_order);
  return {
    id: googleVoucherObjectId(o.issuerId, v.id),
    classId: googleVoucherClassId(o.issuerId, v.business_id),
    state: googleVoucherState(v, now),
    accountId: v.code,
    accountName: v.first_name.slice(0, 30),
    loyaltyPoints: { label: v.title.slice(0, 20), balance: { string: v.offer.slice(0, 40) } },
    barcode: { type: "QR_CODE", value: v.code, alternateText: v.code },
    ...(validTimeInterval ? { validTimeInterval } : {}),
    textModulesData: [
      { id: "offer", header: v.title.slice(0, 40), body: v.offer.slice(0, 200) },
      { id: "status", header: "Status", body: voucherStatusText(v, now) },
      ...(v.min_order > 0 ? [{ id: "min", header: "Minimum order", body: minBody }] : []),
      { id: "valid", header: "Valid until", body: v.expires_at ? new Date(v.expires_at).toLocaleDateString(loc, { day: "numeric", month: "short", year: "numeric" }) : "No expiry" },
    ],
    linksModuleData: { uris: [{ id: "voucher", uri: o.voucherUrl, description: "Open your voucher" }] },
  };
}
