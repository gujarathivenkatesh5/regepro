// Pure, zero-side-effect helpers for ReviewGeniePro's additive sales-growth tools:
// 1) Public /demo interactive QR + review preview + editable ROI estimator
// 2) Shareable Monthly Win Card data formatter (real verified numbers only)
// 3) "First Review in 10 Minutes" launch checklist calculator

export type DemoIndustryPreset = {
  id: string;
  label: string;
  sampleName: string;
  sampleLocation: string;
  tags: readonly string[];
  stampReward: string;
  defaultWalkIns: number;
  defaultAvgBill: number;
  defaultRepeatLiftPct: number;
  defaultReviewRatePct: number;
};

export const DEMO_INDUSTRY_PRESETS: readonly DemoIndustryPreset[] = [
  {
    id: "salon",
    label: "Salon & Spa",
    sampleName: "Glow Studio Salon",
    sampleLocation: "Main Market Road",
    tags: ["Friendly staff", "Clean ambience", "On-time appointment", "Great styling"],
    stampReward: "1 free hair spa after 5 visits",
    defaultWalkIns: 240,
    defaultAvgBill: 900,
    defaultRepeatLiftPct: 8,
    defaultReviewRatePct: 12,
  },
  {
    id: "clinic",
    label: "Clinic & Dental",
    sampleName: "CareFirst Dental Clinic",
    sampleLocation: "City Centre",
    tags: ["Patient listening", "Clear explanation", "Hygienic clinic", "Short wait time"],
    stampReward: "Complimentary dental check-up after 4 visits",
    defaultWalkIns: 180,
    defaultAvgBill: 1200,
    defaultRepeatLiftPct: 7,
    defaultReviewRatePct: 14,
  },
  {
    id: "restaurant",
    label: "Restaurant & Cafe",
    sampleName: "Spice Courtyard Kitchen",
    sampleLocation: "Park Street",
    tags: ["Fresh food", "Fast service", "Warm hospitality", "Value for money"],
    stampReward: "Free dessert or coffee on 6th visit",
    defaultWalkIns: 650,
    defaultAvgBill: 650,
    defaultRepeatLiftPct: 10,
    defaultReviewRatePct: 9,
  },
  {
    id: "studio",
    label: "Photography Studio",
    sampleName: "BrightFrame Studio",
    sampleLocation: "MG Road",
    tags: ["Comfortable shoot", "Creative ideas", "Timely delivery", "Sharp photo quality"],
    stampReward: "Complimentary framed print on 2nd booking",
    defaultWalkIns: 60,
    defaultAvgBill: 6500,
    defaultRepeatLiftPct: 6,
    defaultReviewRatePct: 22,
  },
  {
    id: "retail",
    label: "Retail & Jewellery",
    sampleName: "Shree Heritage Jewellers",
    sampleLocation: "High Street",
    tags: ["Wide collection", "Transparent pricing", "Helpful team", "Trustworthy service"],
    stampReward: "Special member voucher on 3rd visit",
    defaultWalkIns: 320,
    defaultAvgBill: 2500,
    defaultRepeatLiftPct: 6,
    defaultReviewRatePct: 10,
  },
  {
    id: "hotel",
    label: "Hotel & Homestay",
    sampleName: "Meadow View Suites",
    sampleLocation: "Lake Road",
    tags: ["Spotless rooms", "Helpful front desk", "Smooth check-in", "Great location"],
    stampReward: "Late checkout perk on repeat stay",
    defaultWalkIns: 140,
    defaultAvgBill: 3800,
    defaultRepeatLiftPct: 7,
    defaultReviewRatePct: 16,
  },
  {
    id: "gym",
    label: "Gym & Fitness",
    sampleName: "Pulse Fit Club",
    sampleLocation: "Station Road",
    tags: ["Supportive coaches", "Clean equipment", "Flexible timings", "Motivating vibe"],
    stampReward: "1 free PT session at 10 check-ins",
    defaultWalkIns: 200,
    defaultAvgBill: 1800,
    defaultRepeatLiftPct: 9,
    defaultReviewRatePct: 11,
  },
  {
    id: "service",
    label: "Local Service & Repair",
    sampleName: "QuickCare Service Hub",
    sampleLocation: "Ring Road",
    tags: ["Quick turnaround", "Clear estimate", "Genuine parts", "Polite technician"],
    stampReward: "Free inspection on 3rd service",
    defaultWalkIns: 150,
    defaultAvgBill: 1400,
    defaultRepeatLiftPct: 8,
    defaultReviewRatePct: 13,
  },
] as const;

export function sanitizeDemoBusinessName(raw: string, fallback: string): string {
  const cleaned = raw.replace(/\s+/g, " ").trim().slice(0, 80);
  return cleaned || fallback;
}

/** Builds an illustrative sample review draft strictly from the visitor's chosen tags (no invented claims). */
export function buildDemoDraftPreview(opts: {
  businessName: string;
  rating: number;
  selectedTags: readonly string[];
}): string {
  const name = sanitizeDemoBusinessName(opts.businessName, "this business");
  const stars = Math.min(5, Math.max(1, Math.round(opts.rating || 5)));
  const picks = opts.selectedTags
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 4);

  const joinPicks = (items: string[]): string => {
    if (items.length === 0) return "";
    if (items.length === 1) return items[0]!;
    if (items.length === 2) return `${items[0]} and ${items[1]}`;
    return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
  };

  if (stars >= 4) {
    return picks.length > 0
      ? `Had a great experience at ${name}. Really appreciated the ${joinPicks(picks)}. Happy to recommend them and visit again.`
      : `Had a pleasant experience at ${name}. Everything went smoothly and I would be happy to visit again.`;
  }
  if (stars === 3) {
    return picks.length > 0
      ? `Visited ${name} recently. The ${joinPicks(picks)} stood out, though there is still room to make the experience even smoother next time.`
      : `Visited ${name} recently. Overall an okay experience with a few things that could be improved.`;
  }
  return `Visited ${name} recently and the experience did not meet my expectations. Sharing honest feedback so the team can improve.`;
}

export type EditableRoiInput = {
  monthlyWalkIns: number;
  avgBill: number;
  repeatLiftPct: number;
  reviewRatePct: number;
};

export type EditableRoiResult = {
  estimatedMonthlyReviews: number;
  estimatedAnnualReviews: number;
  estimatedExtraVisits: number;
  estimatedMonthlyRevenue: number;
  estimatedAnnualRevenue: number;
};

const clampFinite = (n: number, min: number, max: number): number => {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
};

/** Pure editable estimate calculator — never guarantees outcomes; bounds absurd inputs cleanly. */
export function calculateEditableRoi(input: EditableRoiInput): EditableRoiResult {
  const walkIns = Math.round(clampFinite(input.monthlyWalkIns, 0, 100_000));
  const avgBill = clampFinite(input.avgBill, 0, 1_000_000);
  const repeatLiftPct = clampFinite(input.repeatLiftPct, 0, 50);
  const reviewRatePct = clampFinite(input.reviewRatePct, 0, 60);

  const estimatedMonthlyReviews = Math.round((walkIns * reviewRatePct) / 100);
  const estimatedExtraVisits = Math.round((walkIns * repeatLiftPct) / 100);
  const estimatedMonthlyRevenue = Math.round(estimatedExtraVisits * avgBill);

  return {
    estimatedMonthlyReviews,
    estimatedAnnualReviews: estimatedMonthlyReviews * 12,
    estimatedExtraVisits,
    estimatedMonthlyRevenue,
    estimatedAnnualRevenue: estimatedMonthlyRevenue * 12,
  };
}

export type WinCardMetric = {
  label: string;
  value: string;
};

export type WinCardData = {
  businessName: string;
  periodLabel: string;
  headline: string;
  metrics: WinCardMetric[];
  footerNote: string;
};

/** Formats verified business stats into a shareable Win Card payload (omits zero/null metrics — never invents data). */
export function buildWinCardData(input: {
  businessName: string;
  periodLabel?: string;
  totalReviews: number;
  avgRating: number | null;
  monthDrafts: number;
  activeCards: number;
  totalPraises: number;
  topStaffName: string | null;
  showBranding: boolean;
}): WinCardData {
  const name = sanitizeDemoBusinessName(input.businessName, "Our Business");
  const period =
    input.periodLabel?.trim() ||
    new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const metrics: WinCardMetric[] = [];

  if (Number.isFinite(input.avgRating) && input.avgRating !== null && input.avgRating > 0 && input.totalReviews > 0) {
    metrics.push({ label: "Avg rating", value: `${input.avgRating.toFixed(1)}★` });
  }
  if (input.totalReviews > 0) {
    metrics.push({ label: "Customer reviews", value: input.totalReviews.toLocaleString() });
  }
  if (input.monthDrafts > 0) {
    metrics.push({ label: "Review drafts this month", value: input.monthDrafts.toLocaleString() });
  }
  if (input.activeCards > 0) {
    metrics.push({ label: "Loyalty cards", value: input.activeCards.toLocaleString() });
  }
  if (input.totalPraises > 0) {
    metrics.push({ label: "Staff praises", value: input.totalPraises.toLocaleString() });
  }
  if (input.topStaffName?.trim()) {
    metrics.push({ label: "Top appreciated", value: input.topStaffName.trim().slice(0, 28) });
  }

  return {
    businessName: name,
    periodLabel: period,
    headline:
      metrics.length > 0
        ? "Thank you to our wonderful customers!"
        : "Now welcoming your honest feedback!",
    metrics: metrics.slice(0, 4),
    footerNote: input.showBranding ? "Powered by ReviewGeniePro · reviewgeniepro.in" : name,
  };
}

export type LaunchStep = {
  id: "google_link" | "profile_brand" | "qr_invites" | "growth_live";
  title: string;
  description: string;
  ctaLabel: string;
  tab: string;
  done: boolean;
};

/** Computes the 4-step "First Review in 10 Minutes" activation checklist from real workspace data. */
export function computeLaunchSteps(input: {
  hasGoogleLink: boolean;
  profilePercent: number;
  hasLogo: boolean;
  totalDraftsOrReviews: number;
  activeCards: number;
}): { steps: LaunchStep[]; doneCount: number; percent: number } {
  const steps: LaunchStep[] = [
    {
      id: "google_link",
      title: "Connect Google review link",
      description: "Let every QR scan and customer tap jump straight to Google.",
      ctaLabel: "Add link",
      tab: "setup",
      done: input.hasGoogleLink,
    },
    {
      id: "profile_brand",
      title: "Complete profile & logo",
      description: "Reach 70%+ profile details so AI drafts & cards match your brand.",
      ctaLabel: "Edit profile",
      tab: "profile",
      done: input.hasLogo || input.profilePercent >= 70,
    },
    {
      id: "qr_invites",
      title: "Share your QR stand or invite",
      description: "Download a print-ready stand or send your first WhatsApp invite.",
      ctaLabel: "Open QR & invites",
      tab: "qr",
      done: input.totalDraftsOrReviews > 0,
    },
    {
      id: "growth_live",
      title: "Launch loyalty or review replies",
      description: "Turn one-time reviewers into repeat visitors with stamps or replies.",
      ctaLabel: "Open loyalty",
      tab: "loyalty",
      done: input.activeCards > 0,
    },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  return { steps, doneCount, percent: Math.round((doneCount / steps.length) * 100) };
}
