// Growth & Revenue rules: coupon eligibility (with AND/OR rules), checkout maths, referral and commission maths.
// Pure functions used by the server (never trusted from the browser). Tests: src/test/growth-revenue.test.ts.

export type Benefit = "percent" | "fixed" | "trial_days" | "free_months" | "wallet_credit" | "ai_credits";
export const CHECKOUT_BENEFITS: Benefit[] = ["percent", "fixed"];
export const BENEFIT_LABELS: Record<Benefit, string> = {
  percent: "% off", fixed: "₹ off", trial_days: "Extra trial days", free_months: "Free months", wallet_credit: "Wallet credit (₹)", ai_credits: "AI requests",
};

export type Coupon = {
  id: string; code: string; kind: string; benefit: Benefit; value: number; status: string;
  max_discount_paise: number | null; min_purchase_paise: number;
  plan_ids: string[]; intervals: number[]; org_types: string[]; business_ids: string[]; group_ids: string[]; countries: string[];
  starts_at: string | null; expires_at: string | null; total_limit: number | null; per_business_limit: number;
  customer_scope: "any" | "new" | "existing"; recurring: boolean; stackable: boolean; rules: RuleNode | null; used_count: number;
};

export type Facts = {
  businessId: string; orgType: "business" | "agency" | "enterprise"; groupIds: string[]; country: string;
  planId: string | null; months: number | null; amountPaise: number | null;
  paidPayments: number; referred: boolean; renewal: boolean;
  usedByBusiness: number; usedTotal: number;
};

export type RuleCond =
  | { field: "new_customer"; value: boolean }
  | { field: "referred"; value: boolean }
  | { field: "renewal"; value: boolean }
  | { field: "interval"; value: number }
  | { field: "plan"; value: string[] }
  | { field: "org_type"; value: string[] }
  | { field: "country"; value: string[] }
  | { field: "min_amount_paise"; value: number };
export type RuleNode = { op: "and" | "or"; items: (RuleNode | RuleCond)[] };

const isNode = (x: RuleNode | RuleCond): x is RuleNode => "op" in x;

export function evalRule(node: RuleNode | null | undefined, f: Facts, depth = 0): boolean {
  if (!node || !Array.isArray(node.items) || node.items.length === 0) return true;
  if (depth > 4) return false;
  const test = (x: RuleNode | RuleCond): boolean => {
    if (isNode(x)) return evalRule(x, f, depth + 1);
    switch (x.field) {
      case "new_customer": return (f.paidPayments === 0) === x.value;
      case "referred": return f.referred === x.value;
      case "renewal": return f.renewal === x.value;
      case "interval": return f.months === x.value;
      case "plan": return f.planId !== null && x.value.includes(f.planId);
      case "org_type": return x.value.includes(f.orgType);
      case "country": return x.value.map((c) => c.toLowerCase()).includes(f.country.toLowerCase());
      case "min_amount_paise": return (f.amountPaise ?? 0) >= x.value;
      default: return false;
    }
  };
  return node.op === "or" ? node.items.some(test) : node.items.every(test);
}

/** Parses an admin-entered rule tree; returns null for empty, throws on unknown fields. */
export function parseRules(raw: unknown): RuleNode | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const node = typeof raw === "string" ? JSON.parse(raw) as unknown : raw;
  const fields = new Set(["new_customer", "referred", "renewal", "interval", "plan", "org_type", "country", "min_amount_paise"]);
  const check = (n: unknown, d: number): RuleNode | RuleCond => {
    if (d > 4 || !n || typeof n !== "object") throw new Error("Rules are too deep or not valid");
    const o = n as Record<string, unknown>;
    if (o["op"] === "and" || o["op"] === "or") {
      if (!Array.isArray(o["items"])) throw new Error("A rule group needs items");
      return { op: o["op"], items: (o["items"] as unknown[]).map((i) => check(i, d + 1)) };
    }
    if (typeof o["field"] !== "string" || !fields.has(o["field"])) throw new Error(`Unknown rule field: ${String(o["field"])}`);
    return o as unknown as RuleCond;
  };
  const r = check(node, 0);
  if (!isNode(r)) return { op: "and", items: [r] };
  return r;
}

export type Eligibility = { ok: true } | { ok: false; reason: string };

/** Every server-side check for using a coupon. `forCheckout` limits benefits to price discounts. */
export function couponEligible(c: Coupon, f: Facts, forCheckout: boolean, now = new Date()): Eligibility {
  const no = (reason: string): Eligibility => ({ ok: false, reason });
  if (c.status !== "active") return no("This code is not active");
  if (c.starts_at && Date.parse(c.starts_at) > now.getTime()) return no("This code is not active yet");
  if (c.expires_at && Date.parse(c.expires_at) <= now.getTime()) return no("This code has expired");
  if (forCheckout !== CHECKOUT_BENEFITS.includes(c.benefit)) return no(forCheckout ? "This code isn't a price discount. Redeem it under Offers instead." : "This code is used at checkout");
  if (c.total_limit !== null && f.usedTotal >= c.total_limit) return no("This code has been fully used");
  if (f.usedByBusiness >= c.per_business_limit) return no("You have already used this code");
  if (c.org_types.length && !c.org_types.includes(f.orgType)) return no("This code is for a different type of account");
  if (c.business_ids.length && !c.business_ids.includes(f.businessId)) return no("This code is not for this business");
  if (c.group_ids.length && !c.group_ids.some((g) => f.groupIds.includes(g))) return no("This code is for members of a specific organization");
  if (c.countries.length && !c.countries.map((x) => x.toLowerCase()).includes(f.country.toLowerCase())) return no("This code is not available in your country");
  if (c.customer_scope === "new" && f.paidPayments > 0) return no("This code is for new customers only");
  if (c.customer_scope === "existing" && f.paidPayments === 0) return no("This code is for existing customers only");
  if (forCheckout) {
    if (c.plan_ids.length && (!f.planId || !c.plan_ids.includes(f.planId))) return no("This code doesn't apply to this plan");
    if (c.intervals.length && (!f.months || !c.intervals.includes(f.months))) return no(`This code applies only to ${c.intervals.includes(12) ? "annual" : "monthly"} payments`);
    if ((f.amountPaise ?? 0) < c.min_purchase_paise) return no(`Minimum purchase is ₹${(c.min_purchase_paise / 100).toLocaleString("en-IN")}`);
    if (!c.recurring && f.renewal && f.paidPayments > 0 && c.customer_scope !== "existing") { /* one-time codes still allowed once per business */ }
  }
  if (!evalRule(c.rules, f)) return no("This code's conditions aren't met");
  return { ok: true };
}

export function couponDiscountPaise(c: Pick<Coupon, "benefit" | "value" | "max_discount_paise">, amountPaise: number): number {
  let d = 0;
  if (c.benefit === "percent") d = Math.floor(amountPaise * Math.min(100, Math.max(0, c.value)) / 100);
  else if (c.benefit === "fixed") d = Math.round(c.value * 100);
  if (c.max_discount_paise !== null && c.max_discount_paise > 0) d = Math.min(d, c.max_discount_paise);
  return Math.max(0, Math.min(d, amountPaise));
}

/** Razorpay needs at least ₹1, so discounts and wallet never take an online charge below 100 paise. */
export const MIN_CHARGE_PAISE = 100;

export type Quote = { grossPaise: number; couponPaise: number; referralPaise: number; walletPaise: number; netPaise: number };

export function checkoutQuote(input: { grossPaise: number; couponPaise: number; referralPaise: number; walletBalancePaise: number; useWallet: boolean; couponStackable: boolean }): Quote {
  const gross = Math.max(0, Math.round(input.grossPaise));
  const room = Math.max(0, gross - MIN_CHARGE_PAISE);
  let coupon = Math.min(Math.max(0, input.couponPaise), room);
  let referral = Math.max(0, input.referralPaise);
  // A referral welcome discount and a coupon only combine when the coupon allows it; otherwise the larger one is used.
  if (coupon > 0 && referral > 0 && !input.couponStackable) {
    if (referral > coupon) coupon = 0; else referral = 0;
  }
  referral = Math.min(referral, room - coupon);
  const wallet = input.useWallet ? Math.min(Math.max(0, input.walletBalancePaise), room - coupon - referral) : 0;
  return { grossPaise: gross, couponPaise: coupon, referralPaise: referral, walletPaise: wallet, netPaise: gross - coupon - referral - wallet };
}

export type UnifiedQuote = Quote & {
  voucherPaise: number;
  autoDiscountPaise: number;
  minChargeApplied: boolean;
};

/**
 * Full server-side checkout pricing combining Master Admin auto-discounts, a coupon OR platform voucher,
 * referral welcome discount, and wallet credit. Razorpay never receives less than MIN_CHARGE_PAISE (₹1).
 */
export function unifiedCheckoutQuote(input: {
  grossPaise: number;
  autoDiscountPaise: number;
  autoDiscountStackable: boolean;
  couponPaise: number;
  voucherPaise: number;
  referralPaise: number;
  walletBalancePaise: number;
  useWallet: boolean;
  codeStackable: boolean;
}): UnifiedQuote {
  const gross = Math.max(0, Math.round(input.grossPaise));
  const room = Math.max(0, gross - MIN_CHARGE_PAISE);
  let auto = Math.min(Math.max(0, Math.round(input.autoDiscountPaise)), room);
  // Enter either a coupon or a platform voucher (never both at once).
  let coupon = Math.max(0, Math.round(input.couponPaise));
  let voucher = coupon > 0 ? 0 : Math.max(0, Math.round(input.voucherPaise));
  let code = coupon + voucher;

  if (auto > 0 && code > 0 && (!input.autoDiscountStackable || !input.codeStackable)) {
    if (code >= auto) {
      auto = 0;
    } else {
      coupon = 0;
      voucher = 0;
      code = 0;
    }
  }
  const codeRoom = Math.max(0, room - auto);
  if (coupon > 0) coupon = Math.min(coupon, codeRoom);
  if (voucher > 0) voucher = Math.min(voucher, codeRoom);
  code = coupon + voucher;

  let referral = Math.max(0, Math.round(input.referralPaise));
  if (code > 0 && referral > 0 && !input.codeStackable) {
    if (referral > code) {
      coupon = 0;
      voucher = 0;
      code = 0;
    } else {
      referral = 0;
    }
  }
  if (auto > 0 && referral > 0 && !input.autoDiscountStackable) {
    if (referral > auto) auto = 0;
    else referral = 0;
  }
  referral = Math.min(referral, Math.max(0, room - auto - code));
  const rawWallet = Math.max(0, Math.round(input.walletBalancePaise));
  const wallet = input.useWallet ? Math.min(rawWallet, Math.max(0, room - auto - code - referral)) : 0;
  const totalDeducted = auto + code + referral + wallet;
  const rawAttempted =
    Math.max(0, Math.round(input.autoDiscountPaise)) +
    Math.max(0, Math.round(input.couponPaise)) +
    Math.max(0, Math.round(input.voucherPaise)) +
    Math.max(0, Math.round(input.referralPaise)) +
    (input.useWallet ? rawWallet : 0);
  return {
    grossPaise: gross,
    autoDiscountPaise: auto,
    couponPaise: coupon,
    voucherPaise: voucher,
    referralPaise: referral,
    walletPaise: wallet,
    netPaise: gross - totalDeducted,
    minChargeApplied: gross >= MIN_CHARGE_PAISE && rawAttempted > room && totalDeducted === room,
  };
}

export function commissionPaise(type: "percent" | "fixed", value: number, netPaidPaise: number): number {
  if (type === "percent") return Math.max(0, Math.floor(netPaidPaise * Math.min(90, Math.max(0, value)) / 100));
  return Math.max(0, Math.round(value * 100));
}

export type Tier = { name: string; min_paid_paise: number; discount_percent: number };
export function tierFor(tiers: Tier[], paidPaise: number): Tier | null {
  let best: Tier | null = null;
  for (const t of [...tiers].sort((a, b) => a.min_paid_paise - b.min_paid_paise)) if (paidPaise >= t.min_paid_paise) best = t;
  return best;
}

/** Referral qualifies once: real paid payment, minimum value and period met, not already decided. */
export function referralQualifies(input: { status: string; amountPaise: number; months: number; minPaise: number; minMonths: number }): boolean {
  return input.status === "registered" && input.amountPaise >= input.minPaise && input.months >= input.minMonths;
}

export function normalizeCode(raw: string): string {
  return raw
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/[\u2010-\u2015]/g, "-")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
}
export const COUPON_CODE_RE = /^[A-Z0-9-]{4,40}$/;

/** CSV import rows: code,benefit,value[,expires_at YYYY-MM-DD][,total_limit] — returns valid rows and line errors. */
export function parseCouponCsv(text: string): { rows: { code: string; benefit: Benefit; value: number; expires_at: string | null; total_limit: number | null }[]; errors: string[] } {
  const rows: { code: string; benefit: Benefit; value: number; expires_at: string | null; total_limit: number | null }[] = [];
  const errors: string[] = [];
  const benefits = Object.keys(BENEFIT_LABELS);
  text.split(/\r?\n/).forEach((line, i) => {
    const t = line.trim();
    if (!t || (i === 0 && /^code\s*,/i.test(t))) return;
    const [code = "", benefit = "", value = "", exp = "", lim = ""] = t.split(",").map((x) => x.trim());
    const c = normalizeCode(code);
    if (!COUPON_CODE_RE.test(c)) return void errors.push(`Line ${i + 1}: code must be 4–40 letters, numbers or dashes`);
    if (!benefits.includes(benefit)) return void errors.push(`Line ${i + 1}: unknown benefit "${benefit}"`);
    const v = Number(value);
    if (!Number.isFinite(v) || v <= 0 || (benefit === "percent" && v > 100)) return void errors.push(`Line ${i + 1}: value is not valid`);
    if (exp && !/^\d{4}-\d{2}-\d{2}$/.test(exp)) return void errors.push(`Line ${i + 1}: expiry must be YYYY-MM-DD`);
    const l = lim ? Number(lim) : null;
    if (l !== null && (!Number.isInteger(l) || l < 1)) return void errors.push(`Line ${i + 1}: limit must be a whole number`);
    rows.push({ code: c, benefit: benefit as Benefit, value: v, expires_at: exp ? `${exp}T23:59:59+05:30` : null, total_limit: l });
  });
  return { rows, errors };
}
