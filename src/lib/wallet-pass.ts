// Pure builders for Apple Wallet pass.json and Google Wallet loyalty class/object for a stamp card.
// The database stays the source of truth; these only describe what the native pass shows.

export type WalletCard = {
  id: string; code: string; first_name: string; stamps: number; stamps_required: number;
  rewards_available: number; rewards_redeemed: number; program_id: string; program_name: string;
  reward: string; color: string; business_name: string; frozen: boolean; active: boolean;
};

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

export function applePassJson(c: WalletCard, o: { passTypeId: string; teamId: string; serial: string; authToken: string; webServiceURL: string; cardUrl: string }) {
  const bg = hexColor(c.color);
  const fg = textOn(bg);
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

export function googleLoyaltyClass(c: WalletCard, o: { issuerId: string; issuerName: string; logoUrl: string }) {
  return {
    id: googleClassId(o.issuerId, c.program_id),
    issuerName: c.business_name.slice(0, 40) || o.issuerName,
    programName: c.program_name.slice(0, 40),
    programLogo: { sourceUri: { uri: o.logoUrl }, contentDescription: { defaultValue: { language: "en", value: c.business_name } } },
    hexBackgroundColor: hexColor(c.color),
    reviewStatus: "UNDER_REVIEW",
    countryCode: "IN",
  };
}

export function googleLoyaltyObject(c: WalletCard, o: { issuerId: string; cardUrl: string }) {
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
  };
}
