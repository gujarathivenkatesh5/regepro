// Pure rules for the admin-only Physical Products & Smart Connect centre (printed QR + NFC).
// The database enforces the same rules (smart_codes_guard, nfc_chips_guard, record_nfc_encoding).

export const SMART_CODE_RE = /^[A-HJ-NP-Z2-9]{8}$/;

export type SmartStatus = "inactive" | "active" | "disabled" | "lost" | "damaged" | "replaced";
export type DestinationKind = "none" | "review" | "card" | "landing" | "appreciation" | "offer" | "custom";
export type ResolveState = "not_found" | "inactive" | "scheduled" | "expired" | "disabled" | "unavailable" | "retired" | "active";
export type ChipStatus = "pending" | "encoded" | "verified" | "failed" | "locked";

export const SMART_STATUS_LABELS: Record<SmartStatus, string> = {
  inactive: "Printed · not active",
  active: "Active",
  disabled: "Disabled",
  lost: "Lost",
  damaged: "Damaged",
  replaced: "Replaced",
};

export const DESTINATION_LABELS: Record<DestinationKind, string> = {
  none: "No destination yet",
  review: "Review page",
  card: "Digital business card",
  landing: "Landing page",
  appreciation: "Staff appreciation page",
  offer: "Promotional voucher / coupon page",
  custom: "Other web link",
};

export const PRODUCT_FORMATS = [
  { key: "nfc_card", label: "NFC card" },
  { key: "nfc_sticker", label: "NFC sticker / tag" },
  { key: "nfc_keychain", label: "NFC keychain" },
  { key: "nfc_tabletop", label: "NFC tabletop / counter display" },
  { key: "nfc_wristband", label: "NFC wristband" },
  { key: "nfc_coin", label: "NFC coin / disc" },
  { key: "nfc_product_tag", label: "NFC product / staff tag" },
  { key: "qr_card", label: "Printed QR card" },
  { key: "qr_sticker", label: "QR sticker" },
  { key: "qr_poster", label: "QR poster" },
  { key: "qr_table_card", label: "QR table card" },
  { key: "combo_card", label: "Combined NFC + QR card" },
  { key: "other", label: "Other" },
] as const;
export type ProductFormat = (typeof PRODUCT_FORMATS)[number]["key"];

export const ORDER_STATUSES = ["ordered", "in_production", "encoded", "printed", "dispatched", "delivered", "cancelled", "replacement"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  ordered: "Ordered",
  in_production: "In production",
  encoded: "Encoded",
  printed: "Printed",
  dispatched: "Dispatched",
  delivered: "Delivered",
  cancelled: "Cancelled",
  replacement: "Replacement",
};

export function normaliseSmartCode(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const c = v.trim().toUpperCase();
  return SMART_CODE_RE.test(c) ? c : null;
}

/** The permanent link printed on a QR or stored on an NFC smart chip. Never changes after printing. */
export function smartLink(baseUrl: string, code: string, via: "qr" | "nfc" = "qr"): string {
  const base = baseUrl.replace(/\/+$/, "");
  return via === "nfc" ? `${base}/s/${code}?via=nfc` : `${base}/s/${code}`;
}

export function isValidBaseUrl(v: string): boolean {
  return /^https:\/\/[a-z0-9.-]+(:[0-9]+)?$/.test(v);
}

export function isSafeHttpsUrl(v: string): boolean {
  if (!v.startsWith("https://") || v.length > 500) return false;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && !!u.hostname;
  } catch {
    return false;
  }
}

export type ResolvedTarget = {
  destination_kind: string | null;
  business_id: string | null;
  landing_slug: string | null;
  staff_code: string | null;
  custom_url: string | null;
};

/**
 * Where an active code sends the visitor. Returns null when the destination is incomplete.
 * The review link carries `src=sc-<code>` for attribution only (never to pre-select staff).
 */
export function destinationFor(code: string, t: ResolvedTarget): string | null {
  const id = t.business_id ?? "";
  const src = `sc-${code.toLowerCase()}`;
  switch (t.destination_kind) {
    case "review":
      return id ? `/r/${id}?src=${src}` : null;
    case "card":
      return id ? `/card/${id}?src=${src}` : null;
    case "landing":
      return id && t.landing_slug ? `/p/${id}/${t.landing_slug}?src=${src}` : null;
    case "appreciation":
      return t.staff_code ? `/appreciate/${t.staff_code}?src=${src}` : null;
    case "offer":
      return t.landing_slug ? `/offer/${encodeURIComponent(t.landing_slug)}?src=${src}` : null;
    case "custom":
      return t.custom_url && isSafeHttpsUrl(t.custom_url) ? t.custom_url : null;
    default:
      return null;
  }
}

export type ActivationDraft = {
  destination_kind: DestinationKind;
  business_id: string | null;
  landing_slug: string;
  staff_id: string | null;
  custom_url: string;
  activate_at: string | null;
  expires_at: string | null;
};

/** Why a code cannot be activated yet (null = ready). Mirrors smart_codes_guard. */
export function activationProblem(d: ActivationDraft): string | null {
  if (d.destination_kind === "none") return "Choose a destination before activating";
  if (d.destination_kind !== "custom" && !d.business_id) return "Assign a business before activating";
  if (d.destination_kind === "landing" && !d.landing_slug) return "Choose a landing page";
  if (d.destination_kind === "offer" && !d.landing_slug) return "Choose a promotional offer";
  if (d.destination_kind === "appreciation" && !d.staff_id) return "Choose a staff member for the appreciation page";
  if (d.destination_kind === "custom" && !isSafeHttpsUrl(d.custom_url)) return "Enter a full https:// web link";
  if (d.activate_at && d.expires_at && new Date(d.expires_at) <= new Date(d.activate_at)) return "The expiry must be after the start date";
  return null;
}

/** What a visitor sees right now for a code (mirrors resolve_smart_code, used for admin previews). */
export function liveState(status: SmartStatus, activateAt: string | null, expiresAt: string | null, now = new Date()): ResolveState {
  if (status === "disabled" || status === "lost" || status === "damaged" || status === "replaced") return "disabled";
  if (status === "inactive") return "inactive";
  if (activateAt && new Date(activateAt) > now) return "scheduled";
  if (expiresAt && new Date(expiresAt) <= now) return "expired";
  return "active";
}

export const RESOLVE_MESSAGES: Record<Exclude<ResolveState, "active">, { title: string; text: string }> = {
  not_found: { title: "Code not recognised", text: "This code doesn't exist. Please check the printed code or ask the business for help." },
  inactive: { title: "Not activated yet", text: "This code has been printed but isn't switched on yet. Please try again later or ask the business." },
  scheduled: { title: "Coming soon", text: "This code will start working soon. Please try again later." },
  expired: { title: "This code has expired", text: "The offer or campaign behind this code has ended." },
  disabled: { title: "Code switched off", text: "This code is no longer in use. Please ask the business for a new one." },
  unavailable: { title: "Temporarily unavailable", text: "This business page is not available right now." },
  retired: { title: "This code has been retired", text: "This printed code is permanently out of use and won't open any page. Please ask the business for their current code." },
};

// ---------- Inventory lifecycle (archive / delete / restore / retire / remove forever) ----------
export type InventoryView = "active" | "archived" | "deleted" | "retired";
export type LifecycleAction = "mark_printed" | "archive" | "soft_delete" | "restore" | "retire" | "purge" | "revoke" | "restore_revoked";

export const INVENTORY_VIEW_LABELS: Record<InventoryView, string> = {
  active: "Active inventory",
  archived: "Archived",
  deleted: "Deleted QR Codes",
  retired: "Retired",
};

export const LIFECYCLE_LABELS: Record<LifecycleAction, { label: string; done: string; explain: string }> = {
  mark_printed: { label: "Mark as printed", done: "marked as printed", explain: "Records that these codes exist on paper, so later removals warn you." },
  archive: { label: "Archive", done: "archived", explain: "Hidden from active inventory and switched off. History is kept and you can restore them any time." },
  soft_delete: { label: "Delete QR codes", done: "moved to Deleted QR Codes", explain: "Switched off and moved to Deleted QR Codes. History and previous settings are kept for restoration." },
  restore: { label: "Restore", done: "restored", explain: "Back in active inventory with the same ID, business, destination and previous status." },
  retire: { label: "Retire", done: "retired", explain: "Permanently out of use. Scans show a \"retired\" page. They can never be reassigned or switched on again." },
  purge: { label: "Remove forever", done: "removed forever", explain: "Deletes the codes and their history. Their IDs stay reserved so they are never reused, and scans show a \"retired\" page." },
  revoke: { label: "Revoke", done: "revoked", explain: "Switched off and moved to Revoked & Retired Records — they disappear from active inventory, batches, selectors and counts. A reason is required. History is kept and an authorised admin can restore them." },
  restore_revoked: { label: "Restore revoked", done: "restored", explain: "Back in active inventory with the same ID, switched off until you check and activate them again." },
};

/** Revoking always needs a written reason (at least 3 characters). */
export function needsReason(action: LifecycleAction): boolean {
  return action === "revoke";
}

/** Which bulk lifecycle actions make sense in each inventory view. The database re-checks every code. */
export function actionsForView(view: InventoryView): LifecycleAction[] {
  switch (view) {
    case "active": return ["mark_printed", "archive", "revoke", "soft_delete", "retire"];
    case "archived": return ["restore", "revoke", "soft_delete", "retire"];
    case "deleted": return ["restore", "retire", "purge"];
    case "retired": return [];
  }
}

/** Actions that need a typed confirmation because they cannot be undone. */
export function needsTypedConfirm(action: LifecycleAction): boolean {
  return action === "retire" || action === "purge";
}

export type CodePreview = { total: number; printed: number; assigned: number; active: number; with_visits: number; nfc_linked: number; archived: number; deleted: number; retired: number; batches: number };

/** Warnings shown before a removal: printed, active, assigned or scanned codes are never removed silently. */
export function lifecycleWarnings(action: LifecycleAction, p: CodePreview): string[] {
  if (action === "mark_printed" || action === "restore" || action === "restore_revoked") return [];
  const w: string[] = [];
  if (p.printed) w.push(`${p.printed} already printed — the printed copies will stop working`);
  if (p.active) w.push(`${p.active} active right now — people scanning them will see a "switched off" page`);
  if (p.assigned) w.push(`${p.assigned} assigned to a business`);
  if (p.with_visits) w.push(`${p.with_visits} have recorded visits${action === "purge" ? " — their visit history will be deleted" : ""}`);
  if (action === "purge" && p.nfc_linked) w.push(`${p.nfc_linked} linked to an NFC chip — these will be skipped`);
  return w;
}

export function chunk<T>(items: T[], size: number): T[][] {
  if (!Number.isInteger(size) || size < 1) throw new Error("Invalid chunk size");
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export function sumPreviews(list: CodePreview[]): CodePreview {
  const keys: (keyof CodePreview)[] = ["total", "printed", "assigned", "active", "with_visits", "nfc_linked", "archived", "deleted", "retired", "batches"];
  const out = Object.fromEntries(keys.map((k) => [k, 0])) as CodePreview;
  for (const p of list) for (const k of keys) out[k] += Number(p[k] ?? 0);
  return out;
}

// ---------- NFC ----------
export const CHIP_STATUS_LABELS: Record<ChipStatus, string> = {
  pending: "Pending encoding",
  encoded: "Encoded",
  verified: "Verified",
  failed: "Failed",
  locked: "Locked",
};

/** Label shown in lists: combines encoding status with assignment and rewritability. */
export function chipDisplayStatus(c: { status: ChipStatus; writable: boolean; business_id: string | null }): string[] {
  const out: string[] = [CHIP_STATUS_LABELS[c.status]];
  if (!c.business_id) out.push("Unassigned");
  if (c.writable && (c.status === "encoded" || c.status === "verified")) out.push("Rewritable");
  return out;
}

export function canWriteChip(c: { status: ChipStatus; writable?: boolean }): boolean {
  return c.status !== "locked" && c.writable !== false;
}

export function canSoftLockChip(c: { status: ChipStatus; writable?: boolean }): boolean {
  return c.status !== "locked" && c.writable !== false;
}

export function canUnlockChip(c: { status: ChipStatus; writable?: boolean }): boolean {
  return c.status !== "locked" && c.writable === false;
}

export function canEraseChip(c: { status: ChipStatus; writable?: boolean }): boolean {
  return c.status !== "locked" && c.writable !== false;
}

export function canLockChip(c: { status: ChipStatus }): boolean {
  return c.status === "verified";
}

export type NfcPayloadKind = "url" | "text" | "phone" | "whatsapp" | "email" | "sms" | "vcard";

/** Builds a clean NDEF record array for any common mobile NFC payload (URL, text, tel, WhatsApp, email, SMS, vCard). */
export function buildNdefPayload(input: {
  kind: NfcPayloadKind;
  value: string;
  label?: string;
  name?: string;
  phone?: string;
  email?: string;
  org?: string;
  website?: string;
}): Array<{ recordType: "url" | "text" | "mime"; mediaType?: string; data: string }> {
  const v = input.value.trim();
  const label = (input.label ?? "").trim();
  const records: Array<{ recordType: "url" | "text" | "mime"; mediaType?: string; data: string }> = [];

  if (input.kind === "text") {
    if (!v) throw new Error("Enter the text message to write.");
    return [{ recordType: "text", data: v }];
  }
  if (input.kind === "phone") {
    const clean = v.replace(/[^\d+]/g, "");
    if (clean.replace(/\D/g, "").length < 6) throw new Error("Enter a valid phone number.");
    records.push({ recordType: "url", data: `tel:${clean}` });
  } else if (input.kind === "whatsapp") {
    const digits = v.replace(/\D/g, "");
    if (digits.length < 8) throw new Error("Enter a valid WhatsApp number with country code.");
    const msg = label ? `?text=${encodeURIComponent(label)}` : "";
    return [{ recordType: "url", data: `https://wa.me/${digits}${msg}` }];
  } else if (input.kind === "email") {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new Error("Enter a valid email address.");
    const subj = label ? `?subject=${encodeURIComponent(label)}` : "";
    return [{ recordType: "url", data: `mailto:${v}${subj}` }];
  } else if (input.kind === "sms") {
    const clean = v.replace(/[^\d+]/g, "");
    if (clean.replace(/\D/g, "").length < 6) throw new Error("Enter a valid mobile number.");
    const body = label ? `?body=${encodeURIComponent(label)}` : "";
    return [{ recordType: "url", data: `sms:${clean}${body}` }];
  } else if (input.kind === "vcard") {
    const name = (input.name ?? v).trim();
    if (!name) throw new Error("Enter a contact name for the vCard.");
    const lines = [
      "BEGIN:VCARD",
      "VERSION:3.0",
      `FN:${name}`,
      ...(input.org?.trim() ? [`ORG:${input.org.trim()}`] : []),
      ...(input.phone?.trim() ? [`TEL:${input.phone.trim()}`] : []),
      ...(input.email?.trim() ? [`EMAIL:${input.email.trim()}`] : []),
      ...(input.website?.trim() ? [`URL:${input.website.trim()}`] : []),
      "END:VCARD",
    ];
    return [{ recordType: "mime", mediaType: "text/vcard", data: lines.join("\n") }];
  } else {
    if (!isSafeHttpsUrl(v)) throw new Error("Enter a valid https:// URL.");
    records.push({ recordType: "url", data: v });
  }
  if (label) records.push({ recordType: "text", data: label });
  return records;
}

/** First URL record from a Web NFC read, decoded. */
export function urlFromNdefRecords(records: { recordType: string; data?: DataView | null }[]): string | null {
  for (const r of records) {
    if ((r.recordType === "url" || r.recordType === "absolute-url") && r.data) {
      return new TextDecoder().decode(r.data);
    }
  }
  return null;
}

/** Decode all NDEF records (URL / text / mime) for the Mobile NFC tag inspector. */
export function decodeNdefRecords(records: { recordType: string; data?: DataView | null }[]): Array<{ type: string; value: string }> {
  const decoder = new TextDecoder();
  return records.map((r) => {
    if (!r.data) return { type: r.recordType, value: "" };
    try {
      return { type: r.recordType, value: decoder.decode(r.data) };
    } catch {
      return { type: r.recordType, value: "" };
    }
  });
}

export type MobileNfcSupport = {
  supported: boolean;
  reason: "ready" | "insecure_context" | "ios_restricted" | "unsupported_browser";
  headline: string;
  guidance: string;
};

/** Classifies Web NFC availability honestly so Android Chrome, iOS Safari, and Desktop users get exact guidance. */
export function detectMobileNfcSupport(env: {
  hasNdefReader: boolean;
  isSecureContext: boolean;
  userAgent: string;
}): MobileNfcSupport {
  if (env.hasNdefReader && env.isSecureContext) {
    return {
      supported: true,
      reason: "ready",
      headline: "Mobile NFC ready",
      guidance: "Tap Write, Read, Batch Write, or Lock to program NFC cards and tags directly with this device.",
    };
  }
  if (!env.isSecureContext) {
    return {
      supported: false,
      reason: "insecure_context",
      headline: "HTTPS required for Web NFC",
      guidance: "Open this dashboard on https://reviewgeniepro.in in Chrome on an Android phone with NFC turned on.",
    };
  }
  if (/iPhone|iPad|iPod/i.test(env.userAgent)) {
    return {
      supported: false,
      reason: "ios_restricted",
      headline: "iOS browsers block direct NFC writing",
      guidance: "Use Chrome on an Android phone for direct writing, or copy/export the links below into the NFC Tools iOS app and record the result here.",
    };
  }
  return {
    supported: false,
    reason: "unsupported_browser",
    headline: "Use Android Chrome or an external writer",
    guidance: "Web NFC works in Chrome on Android phones. On desktop or other browsers, copy links or export CSV for a USB/mobile NFC writer and log results here.",
  };
}

// ---------- Stock & analytics ----------
export function isLowStock(p: { stock_on_hand: number; low_stock_at: number }): boolean {
  return p.stock_on_hand <= p.low_stock_at;
}

export function orderTotal(quantity: number, unitPrice: number): number {
  return Math.round(quantity * unitPrice * 100) / 100;
}

export function validQuantity(value: number, max: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= max;
}

export function validMoney(value: string): boolean {
  return value.trim() !== "" && Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 99999999.99;
}

export function matchingCodes<T extends { code: string; label: string; campaign: string }>(codes: T[], search: string): T[] {
  const text = search.trim().toLowerCase();
  return text ? codes.filter((code) => [code.code, code.label, code.campaign].some((value) => value.toLowerCase().includes(text))) : codes;
}

export type NfcLogAction = "write" | "verify" | "lock" | "erase" | "soft_lock" | "unlock" | "clone";

export function externalEncodingProblem(action: NfcLogAction, status: ChipStatus, success: boolean, url: string): string | null {
  if (status === "locked" && action !== "verify") {
    return "This chip is permanently hardware-locked (OTP fuse burned) and cannot be unlocked, erased, or rewritten.";
  }
  if (action === "lock" && success && !canLockChip({ status })) {
    return "Read back and verify the chip before permanently locking";
  }
  if (success && (action === "write" || action === "verify") && !isSafeHttpsUrl(url)) {
    return "Paste the https:// link actually read from the chip";
  }
  return null;
}

export type ScanRow = { via: "qr" | "nfc"; resolved: boolean };
/** Counts recorded link opens. NFC numbers are visits to the stored link, not physical taps. */
export function scanSummary(rows: ScanRow[]) {
  const s = { qrVisits: 0, nfcVisits: 0, unresolved: 0 };
  for (const r of rows) {
    if (!r.resolved) s.unresolved++;
    else if (r.via === "nfc") s.nfcVisits++;
    else s.qrVisits++;
  }
  return s;
}

// ---------- Batch lifecycle (the batch record itself, separate from its QR codes) ----------
export type BatchAction = "delete" | "delete_unclaimed" | "archive" | "unarchive" | "pause" | "resume";
export type BatchResult = { result: "deleted" | "archived" | "restored" | "paused" | "resumed" | "edited"; codesKept?: number; codesDeleted?: number; codesChanged?: number; recordRemoved?: boolean };

/** Which delete choices to offer for a batch, given its live codes and how many are live/assigned (protected). */
export function batchDeleteOptions(live: number, protectedCodes: number): { batchOnly: true; withUnclaimed: boolean; blockedReason: string } {
  if (live === 0) return { batchOnly: true, withUnclaimed: false, blockedReason: "" };
  if (protectedCodes > 0) return { batchOnly: true, withUnclaimed: false, blockedReason: `${protectedCodes} QR code${protectedCodes === 1 ? " is" : "s are"} active or assigned to a business, so the codes cannot be deleted with this batch.` };
  return { batchOnly: true, withUnclaimed: true, blockedReason: "" };
}

/** Admin-facing message for a finished batch action. Never a QR-code action message. */
export function batchResultMessage(r: BatchResult): string {
  if (r.result === "archived") return "Batch archived successfully.";
  if (r.result === "restored") return "Batch restored successfully.";
  if (r.result === "edited") return "Batch updated successfully.";
  if (r.result === "paused") return `Batch paused. ${r.codesChanged ?? 0} live QR code${r.codesChanged === 1 ? " was" : "s were"} switched off.`;
  if (r.result === "resumed") return `Batch resumed. ${r.codesChanged ?? 0} QR code${r.codesChanged === 1 ? " was" : "s were"} switched back on.`;
  if (r.codesDeleted) return `Batch deleted successfully. ${r.codesDeleted} unclaimed QR code${r.codesDeleted === 1 ? "" : "s"} moved to Deleted QR Codes.`;
  if (r.codesKept) return `Batch deleted successfully. ${r.codesKept} QR code${r.codesKept === 1 ? " was" : "s were"} kept with their IDs, destinations and owners.`;
  return "Batch deleted successfully.";
}
