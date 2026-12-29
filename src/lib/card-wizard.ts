// Loyalty card creation wizard: the eight card types, stamp-card defaults and per-step checks.
// Publishing goes through `publish_loyalty_draft` (drizzle/migrations/0198_loyalty_card_wizard_drafts.sql), whose
// column defaults mirror STAMP_DEFAULTS. Tests: src/test/card-wizard.test.ts — change both together.

export type CardTypeId = "stamp" | "points" | "prepaid" | "membership" | "visit_pack" | "coupon" | "gift" | "rewards" | "cashback" | "custom";
/** ready = wizard creates it; existing = set up in Points settings; live = managed under Balance cards or Vouchers; soon = not built yet. */
export type CardAvailability = "ready" | "existing" | "live" | "soon";

export const CARD_TYPES: { id: CardTypeId; name: string; blurb: string; example: string; availability: CardAvailability }[] = [
  { id: "stamp", name: "Stamp Card", blurb: "One stamp per visit. A full card earns a reward.", example: "Buy 10 coffees, get 1 free", availability: "ready" },
  { id: "points", name: "Points Card", blurb: "Customers earn points on every paid bill.", example: "1 point for every ₹100", availability: "existing" },
  { id: "prepaid", name: "Prepaid Balance Card", blurb: "Customers load money and spend it over time.", example: "Pay ₹2,000, spend at every visit", availability: "live" },
  { id: "membership", name: "Membership Card", blurb: "Member tiers with their own benefits.", example: "Gold members get 10% off", availability: "live" },
  { id: "visit_pack", name: "Visit Pack", blurb: "Sell a set number of visits; one is used each time.", example: "5 haircuts pack", availability: "ready" },
  { id: "coupon", name: "Coupon Card", blurb: "A discount with a unique code.", example: "₹100 off your next visit", availability: "live" },
  { id: "gift", name: "Gift Card", blurb: "A value someone buys for a friend.", example: "₹500 gift card", availability: "live" },
  { id: "rewards", name: "Rewards Card", blurb: "Several rewards to choose from.", example: "Free dessert or free drink", availability: "live" },
  { id: "cashback", name: "Cashback Balance Card", blurb: "Return a share of each bill as spendable credit.", example: "5% cashback on every order", availability: "live" },
  { id: "custom", name: "Custom Balance Card", blurb: "Track any custom credit, pass, or unit balance.", example: "Monthly studio credits", availability: "live" },
];

export type StampDraft = {
  name: string;
  reward: string;
  stamps_required: number;
  cooldown_minutes: number;
  referral_enabled: boolean;
  referrer_bonus_stamps: number;
  friend_bonus_stamps: number;
  referral_monthly_limit: number;
  color: string;
  terms: string;
  /** Visit pack only. `reward` holds what each visit covers. */
  pack_visits: number;
  pack_price: number;
  /** 0 = never expires. */
  pack_valid_days: number;
  visits_per_redeem: number;
};
export type CardDraft = StampDraft;

/** Sensible defaults so an owner can publish after typing only a name and reward. */
export const STAMP_DEFAULTS: StampDraft = {
  name: "",
  reward: "",
  stamps_required: 10,
  cooldown_minutes: 60,
  referral_enabled: false,
  referrer_bonus_stamps: 1,
  friend_bonus_stamps: 1,
  referral_monthly_limit: 10,
  color: "#5574FF",
  terms: "",
  pack_visits: 5,
  pack_price: 0,
  pack_valid_days: 180,
  visits_per_redeem: 1,
};
export const CARD_DEFAULTS: CardDraft = STAMP_DEFAULTS;

export const STAMP_STEPS = [
  { id: "basics", title: "Name & reward", optional: false },
  { id: "rules", title: "Stamp rules", optional: false },
  { id: "share", title: "Share with a friend", optional: true },
  { id: "design", title: "Look & terms", optional: true },
  { id: "review", title: "Review & publish", optional: false },
] as const;

export const VISIT_PACK_STEPS = [
  { id: "basics", title: "Name & service", optional: false },
  { id: "pack", title: "Visits, price & validity", optional: false },
  { id: "design", title: "Look & terms", optional: true },
  { id: "review", title: "Review & publish", optional: false },
] as const;

export type WizardStep = { id: string; title: string; optional: boolean };
export type WizardType = "stamp" | "visit_pack";
export const WIZARD_STEPS: Record<WizardType, readonly WizardStep[]> = { stamp: STAMP_STEPS, visit_pack: VISIT_PACK_STEPS };
export const isWizardType = (t: string): t is WizardType => t === "stamp" || t === "visit_pack";

export type WizardLimits = {
  max_stamps_required: number;
  min_cooldown_minutes: number;
  referrals_enabled: boolean;
  max_referrer_bonus: number;
  max_friend_bonus: number;
  max_referrals_per_month: number;
};

export const OPEN_LIMITS: WizardLimits = { max_stamps_required: 50, min_cooldown_minutes: 0, referrals_enabled: true, max_referrer_bonus: 10, max_friend_bonus: 10, max_referrals_per_month: 100 };

const whole = (v: number, lo: number, hi: number) => Number.isInteger(v) && v >= lo && v <= hi;

/** Problems that stop the owner leaving a step. Each message names the field in plain words. */
export function stampStepProblems(step: number, d: StampDraft, l: WizardLimits = OPEN_LIMITS): string[] {
  const out: string[] = [];
  const all = step >= STAMP_STEPS.length - 1;
  if (step === 0 || all) {
    if (!d.name.trim()) out.push("Give the card a name.");
    else if (d.name.trim().length > 80) out.push("Keep the card name to 80 characters.");
    if (!d.reward.trim()) out.push("Say what the customer gets for a full card.");
    else if (d.reward.trim().length > 120) out.push("Keep the reward to 120 characters.");
  }
  if (step === 1 || all) {
    const max = Math.min(50, l.max_stamps_required);
    if (!whole(d.stamps_required, 2, max)) out.push(`Stamps needed must be a whole number from 2 to ${max}.`);
    const min = Math.max(0, l.min_cooldown_minutes);
    if (!whole(d.cooldown_minutes, min, 10080)) out.push(`Minutes between stamps must be from ${min} to 10080.`);
  }
  if ((step === 2 || all) && d.referral_enabled) {
    if (!whole(d.referrer_bonus_stamps, 0, l.max_referrer_bonus)) out.push(`Bonus stamps for the sharer must be from 0 to ${l.max_referrer_bonus}.`);
    if (!whole(d.friend_bonus_stamps, 0, l.max_friend_bonus)) out.push(`Bonus stamps for the friend must be from 0 to ${l.max_friend_bonus}.`);
    if (!whole(d.referral_monthly_limit, 0, l.max_referrals_per_month)) out.push(`Friends per customer in 30 days must be from 0 to ${l.max_referrals_per_month}.`);
  }
  if (step === 3 || all) {
    if (!/^#[0-9a-fA-F]{6}$/.test(d.color)) out.push("Pick a card colour.");
    if (d.terms.length > 300) out.push("Keep the terms to 300 characters.");
  }
  return out;
}

/** Problems on a visit-pack step. `reward` is what each visit covers. */
export function visitPackStepProblems(step: number, d: CardDraft): string[] {
  const out: string[] = [];
  const all = step >= VISIT_PACK_STEPS.length - 1;
  if (step === 0 || all) {
    if (!d.name.trim()) out.push("Give the pack a name.");
    else if (d.name.trim().length > 80) out.push("Keep the pack name to 80 characters.");
    if (!d.reward.trim()) out.push("Say what each visit covers, for example \"Haircut\".");
    else if (d.reward.trim().length > 120) out.push("Keep the service to 120 characters.");
  }
  if (step === 1 || all) {
    if (!whole(d.pack_visits, 1, 500)) out.push("Visits in the pack must be a whole number from 1 to 500.");
    if (!Number.isFinite(d.pack_price) || d.pack_price <= 0 || d.pack_price > 10_000_000) out.push("Enter the pack price.");
    if (!whole(d.pack_valid_days, 0, 3650)) out.push("Valid for must be 0 (never expires) to 3650 days.");
    if (!whole(d.visits_per_redeem, 1, 20) || d.visits_per_redeem > d.pack_visits) out.push("Visits used each time must be from 1 to 20 and not more than the pack.");
  }
  if (step === 2 || all) {
    if (!/^#[0-9a-fA-F]{6}$/.test(d.color)) out.push("Pick a card colour.");
    if (d.terms.length > 300) out.push("Keep the terms to 300 characters.");
  }
  return out;
}

export function cardStepProblems(type: WizardType, step: number, d: CardDraft, l: WizardLimits = OPEN_LIMITS): string[] {
  return type === "visit_pack" ? visitPackStepProblems(step, d) : stampStepProblems(step, d, l);
}

/** Reads a saved draft back, filling anything missing or malformed with the defaults. */
export function readStampDraft(raw: unknown): StampDraft {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const str = (k: keyof StampDraft) => (typeof r[k] === "string" ? (r[k] as string) : (STAMP_DEFAULTS[k] as string));
  const num = (k: keyof StampDraft) => (typeof r[k] === "number" && Number.isFinite(r[k]) ? (r[k] as number) : (STAMP_DEFAULTS[k] as number));
  return {
    name: str("name"),
    reward: str("reward"),
    stamps_required: num("stamps_required"),
    cooldown_minutes: num("cooldown_minutes"),
    referral_enabled: typeof r["referral_enabled"] === "boolean" ? (r["referral_enabled"] as boolean) : STAMP_DEFAULTS.referral_enabled,
    referrer_bonus_stamps: num("referrer_bonus_stamps"),
    friend_bonus_stamps: num("friend_bonus_stamps"),
    referral_monthly_limit: num("referral_monthly_limit"),
    color: str("color"),
    terms: str("terms"),
    pack_visits: num("pack_visits"),
    pack_price: num("pack_price"),
    pack_valid_days: num("pack_valid_days"),
    visits_per_redeem: num("visits_per_redeem"),
  };
}
export const readCardDraft = readStampDraft;

/** Plain-words summary lines for the review step. */
export function stampSummary(d: StampDraft, l: WizardLimits = OPEN_LIMITS): string[] {
  const lines = [
    `${d.stamps_required} stamps earn: ${d.reward.trim() || "—"}`,
    d.cooldown_minutes > 0 ? `One stamp per visit, at least ${d.cooldown_minutes} minutes apart` : "No waiting time between stamps",
  ];
  if (!d.referral_enabled) lines.push("Share with a friend: off");
  else if (!l.referrals_enabled) lines.push("Share with a friend: on here, but switched off by ReviewGeniePro for now");
  else lines.push(`Share with a friend: sharer gets ${d.referrer_bonus_stamps}, friend gets ${d.friend_bonus_stamps} bonus stamp(s), up to ${d.referral_monthly_limit} friends a month`);
  lines.push("No expiry · Customers join by QR code or link · Open for stamps straight away");
  return lines;
}

export function visitPackSummary(d: CardDraft, money: (n: number) => string = (n) => `₹${n}`): string[] {
  return [
    `${d.pack_visits} visits of ${d.reward.trim() || "—"} for ${money(d.pack_price)}`,
    d.pack_valid_days > 0 ? `Valid for ${d.pack_valid_days} days from the day it's sold` : "Never expires",
    `${d.visits_per_redeem} visit${d.visits_per_redeem > 1 ? "s" : ""} used each time`,
    "Sold at the counter · Customer gets a private pack link with visits left · Visits can be undone or the pack refunded",
  ];
}

export function cardSummary(type: WizardType, d: CardDraft, l: WizardLimits = OPEN_LIMITS): string[] {
  return type === "visit_pack" ? visitPackSummary(d) : stampSummary(d, l);
}
