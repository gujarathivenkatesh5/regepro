// Pure SaaS White-Label Reseller rules, margin economics, domain validation, and pitch generator.
// Covered by src/test/reseller-rules.test.ts.

export const RESELLER_STAGES = [
  { id: "prospect", label: "Prospect" },
  { id: "pitched", label: "Pitched" },
  { id: "trial", label: "Trial" },
  { id: "won", label: "Won" },
  { id: "lost", label: "Lost" },
] as const;

export type ResellerStage = (typeof RESELLER_STAGES)[number]["id"];

export type ResellerEconomicsInput = {
  retailMonthlyPaise: number;
  wholesaleMonthlyPaise: number;
  activeClients: number;
  seatLimit: number;
};

export type ResellerEconomics = {
  grossMrrPaise: number;
  wholesaleCostPaise: number;
  netProfitMrrPaise: number;
  projectedArrPaise: number;
  unitProfitPaise: number;
  marginPercent: number;
  seatsUsed: number;
  seatsRemaining: number;
  utilizationPercent: number;
};

export function normalizeCustomDomain(
  raw: string,
): { ok: true; domain: string } | { ok: false; error: string } {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/:\d+$/, "");
  if (!cleaned) return { ok: true, domain: "" };
  if (cleaned.length > 253) return { ok: false, error: "Domain name is too long." };
  if (cleaned === "localhost" || /^\d{1,3}(\.\d{1,3}){3}$/.test(cleaned) || cleaned.includes(":")) {
    return {
      ok: false,
      error: "Use a real domain hostname like app.youragency.com (no IP or localhost).",
    };
  }
  if (
    !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(
      cleaned,
    )
  ) {
    return { ok: false, error: "Enter a valid hostname like app.youragency.com." };
  }
  if (cleaned.endsWith(".local") || cleaned.endsWith(".invalid")) {
    return { ok: false, error: "Internal .local / .invalid domains cannot be verified." };
  }
  return { ok: true, domain: cleaned };
}

export function domainVerificationRecords(
  domain: string,
  token: string,
  targetHost = "reviewgeniepro.app",
) {
  const clean = domain.trim().toLowerCase();
  return [
    {
      type: "TXT" as const,
      host: `_rgp-verify.${clean}`,
      value: token,
      purpose: "Proves ownership of this custom domain",
    },
    {
      type: "CNAME" as const,
      host: clean,
      value: targetHost,
      purpose: "Routes traffic to your ReviewGeniePro VPS server",
    },
  ];
}

export function calculateResellerEconomics(input: ResellerEconomicsInput): ResellerEconomics {
  const retail = Math.max(0, Math.round(input.retailMonthlyPaise));
  const wholesale = Math.max(0, Math.round(input.wholesaleMonthlyPaise));
  const active = Math.max(0, Math.floor(input.activeClients));
  const limit = Math.max(1, Math.floor(input.seatLimit));

  const grossMrrPaise = retail * active;
  const wholesaleCostPaise = wholesale * active;
  const netProfitMrrPaise = grossMrrPaise - wholesaleCostPaise;
  const unitProfitPaise = retail - wholesale;
  const marginPercent = retail > 0 ? Math.round(((retail - wholesale) / retail) * 1000) / 10 : 0;
  const seatsRemaining = Math.max(0, limit - active);
  const utilizationPercent = Math.min(100, Math.round((active / limit) * 100));

  return {
    grossMrrPaise,
    wholesaleCostPaise,
    netProfitMrrPaise,
    projectedArrPaise: netProfitMrrPaise * 12,
    unitProfitPaise,
    marginPercent,
    seatsUsed: active,
    seatsRemaining,
    utilizationPercent,
  };
}

export function pipelineSummary(leads: Array<{ stage: string; estimated_mrr_paise: number }>) {
  let openMrrPaise = 0;
  let wonMrrPaise = 0;
  const counts: Record<ResellerStage, number> = {
    prospect: 0,
    pitched: 0,
    trial: 0,
    won: 0,
    lost: 0,
  };
  for (const lead of leads) {
    const st = lead.stage as ResellerStage;
    if (st in counts) counts[st] += 1;
    const mrr = Math.max(0, Math.round(lead.estimated_mrr_paise ?? 0));
    if (st === "won") wonMrrPaise += mrr;
    else if (st === "prospect" || st === "pitched" || st === "trial") openMrrPaise += mrr;
  }
  const closed = counts.won + counts.lost;
  const winRatePercent = closed > 0 ? Math.round((counts.won / closed) * 100) : 0;
  return { counts, openMrrPaise, wonMrrPaise, totalLeads: leads.length, winRatePercent };
}

export function formatPaise(paise: number, currency = "INR"): string {
  const amount = paise / 100;
  try {
    return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${currency} ${Math.round(amount)}`;
  }
}

export function buildResellerPitch(input: {
  agencyName: string;
  businessName: string;
  city?: string;
  category?: string;
  monthlyPricePaise: number;
  currency?: string;
  contactName?: string;
}): { subject: string; body: string; whatsappText: string } {
  const agency = input.agencyName.trim() || "Our Growth Team";
  const biz = input.businessName.trim() || "your business";
  const greeting = input.contactName?.trim() ? `Hi ${input.contactName.trim()},` : "Hello,";
  const price = formatPaise(input.monthlyPricePaise, input.currency || "INR");
  const place = input.city?.trim() ? ` in ${input.city.trim()}` : "";
  const cat = input.category?.trim() ? ` (${input.category.trim()})` : "";

  const subject = `Grow ${biz}'s Google reviews & repeat customers with ${agency}`;
  const body = [
    greeting,
    "",
    `${agency} helps local businesses${place} like ${biz}${cat} turn happy walk-in customers into more Google reviews, repeat loyalty visits, and measurable staff praise—all from one simple QR code.`,
    "",
    "What's included in your branded growth plan:",
    "• Instant QR review page with AI-assisted draft helper & multilingual support",
    "• Private customer feedback inbox & AI reply co-pilot",
    "• Digital loyalty stamp cards, visit packs, vouchers & referral rewards",
    "• Staff-wise QR scorecards & real-time analytics dashboard",
    "",
    `Simple monthly plan: ${price}/month (no long-term lock-in).`,
    "",
    "Reply to this message and I will send you a live preview link customized for your business today.",
    "",
    `Best regards,`,
    agency,
  ].join("\n");

  const whatsappText = `${greeting} ${agency} can set up a branded QR review + digital loyalty stamp card system for ${biz}${place} for just ${price}/month. Includes AI review helper, private feedback inbox, staff QR scorecards & repeat-visit loyalty cards. Want a free live demo link today?`;

  return { subject, body, whatsappText };
}
