// Pure rules for ReviewGeniePro's Complete Loyalty, Retention, Proximity Marketing & Footfall Growth Engine.
// Zero DB/framework dependencies — covered by src/test/footfall-rules.test.ts.

export const RADIUS_PRESETS = [100, 250, 500, 1000, 2000, 5000] as const;

export const FOOTFALL_TEMPLATES = [
  {
    key: "nearby_customer",
    name: "Nearby Customer Campaign",
    objective: "footfall",
    offer: "Special in-store benefit today",
    message:
      "Welcome! You are near {{business_name}} ({{branch_name}}). Visit today and enjoy {{offer}}.",
  },
  {
    key: "come_visit_today",
    name: "Come Visit Today",
    objective: "footfall",
    offer: "Today-only loyalty bonus",
    message: "Hi {{customer_name}}, drop by {{business_name}} today and claim {{offer}}!",
  },
  {
    key: "weekend_footfall",
    name: "Weekend Footfall",
    objective: "footfall",
    offer: "Double stamps this weekend",
    message: "Weekend treat at {{business_name}}! Visit us Sat–Sun for {{offer}}.",
  },
  {
    key: "festival_shopping",
    name: "Festival Shopping",
    objective: "seasonal",
    offer: "Festive bonus reward",
    message: "Celebrate with {{business_name}}! Enjoy {{offer}} in-store until {{expiry_date}}.",
  },
  {
    key: "happy_hours",
    name: "Happy Hours",
    objective: "off_peak",
    offer: "2× points during happy hours",
    message: "Happy hours are live at {{branch_name}}! Visit now to enjoy {{offer}}.",
  },
  {
    key: "lunch_time",
    name: "Lunch-Time Campaign",
    objective: "off_peak",
    offer: "Quick lunch perk",
    message: "Hungry? Visit {{business_name}} between 12–3 PM for {{offer}}.",
  },
  {
    key: "evening_shopping",
    name: "Evening Shopping",
    objective: "off_peak",
    offer: "Evening member bonus",
    message: "Drop in this evening at {{business_name}} and unlock {{offer}}.",
  },
  {
    key: "slow_day",
    name: "Slow-Day Footfall",
    objective: "off_peak",
    offer: "Mid-week bonus stamp",
    message: "Make your weekday brighter at {{business_name}} — {{offer}} today only!",
  },
  {
    key: "new_branch_launch",
    name: "New Branch Launch",
    objective: "launch",
    offer: "Opening-week gift",
    message: "Our new {{branch_name}} location is open! Visit us for {{offer}}.",
  },
  {
    key: "new_product_launch",
    name: "New Product Launch",
    objective: "launch",
    offer: "First-try member perk",
    message: "Something new just landed at {{business_name}}. Try it in-store with {{offer}}!",
  },
  {
    key: "customer_appreciation",
    name: "Customer Appreciation",
    objective: "retention",
    offer: "Thank-you surprise",
    message:
      "Thank you for being a loyal member of {{business_name}}, {{customer_name}}! Enjoy {{offer}}.",
  },
  {
    key: "bring_a_friend",
    name: "Bring a Friend",
    objective: "referral",
    offer: "Bonus stamps for both",
    message: "Bring a friend to {{business_name}} and both of you earn {{offer}}!",
  },
  {
    key: "repeat_visit_challenge",
    name: "Repeat Visit Challenge",
    objective: "retention",
    offer: "Complete your streak reward",
    message: "You're close to your next reward at {{business_name}}! Check in soon for {{offer}}.",
  },
  {
    key: "lapsed_recovery",
    name: "Lapsed Customer Recovery",
    objective: "win_back",
    offer: "Welcome-back reward",
    message: "We miss seeing you at {{business_name}}! Visit this week and enjoy {{offer}}.",
  },
  {
    key: "birthday_visit",
    name: "Birthday Visit",
    objective: "occasion",
    offer: "Birthday treat",
    message:
      "Happy Birthday {{customer_name}}! Show your loyalty card at {{business_name}} for {{offer}}.",
  },
  {
    key: "vip_exclusive",
    name: "VIP Exclusive Visit",
    objective: "vip",
    offer: "VIP early access",
    message: "As a VIP member of {{business_name}}, you're invited to enjoy {{offer}}.",
  },
  {
    key: "appointment_booking",
    name: "Appointment Booking",
    objective: "booking",
    offer: "Priority slot benefit",
    message: "Your trusted team at {{business_name}} is ready for you. Book now for {{offer}}.",
  },
  {
    key: "limited_time_offer",
    name: "Limited-Time In-Store Offer",
    objective: "urgency",
    offer: "48-hour member deal",
    message:
      "Hurry {{customer_name}}! Only a short time left to claim {{offer}} at {{branch_name}}.",
  },
] as const;

export const DEFAULT_OCCASIONS = [
  {
    name: "New Year's Day",
    kind: "festival",
    month: 1,
    day: 1,
    message_template:
      "Happy New Year {{customer_name}}! Start the year with {{reward_offer}} at {{business_name}}.",
    reward_offer: "Bonus welcome stamp",
  },
  {
    name: "Makara Sankranti / Pongal",
    kind: "festival",
    month: 1,
    day: 14,
    message_template:
      "Warm harvest wishes from {{business_name}}! Enjoy {{reward_offer}} in-store.",
    reward_offer: "Festive treat",
  },
  {
    name: "Republic Day",
    kind: "festival",
    month: 1,
    day: 26,
    message_template: "Happy Republic Day from {{business_name}}! Visit us for {{reward_offer}}.",
    reward_offer: "Holiday loyalty perk",
  },
  {
    name: "Holi",
    kind: "festival",
    month: 3,
    day: 14,
    message_template:
      "Happy Holi {{customer_name}}! Add colour to your visit with {{reward_offer}} at {{business_name}}.",
    reward_offer: "Festive bonus points",
  },
  {
    name: "Ugadi / Gudi Padwa",
    kind: "festival",
    month: 3,
    day: 30,
    message_template:
      "Wishing you prosperity this Ugadi from {{business_name}}! Enjoy {{reward_offer}}.",
    reward_offer: "Special seasonal offer",
  },
  {
    name: "Independence Day",
    kind: "festival",
    month: 8,
    day: 15,
    message_template:
      "Happy Independence Day from {{business_name}}! Visit us for {{reward_offer}}.",
    reward_offer: "In-store privilege",
  },
  {
    name: "Raksha Bandhan",
    kind: "festival",
    month: 8,
    day: 19,
    message_template: "Celebrate bonds with {{business_name}}! Claim {{reward_offer}} with family.",
    reward_offer: "Family combo bonus",
  },
  {
    name: "Onam",
    kind: "festival",
    month: 9,
    day: 5,
    message_template: "Happy Onam from {{business_name}}! Enjoy {{reward_offer}} on your visit.",
    reward_offer: "Festive reward",
  },
  {
    name: "Navratri / Dussehra",
    kind: "festival",
    month: 10,
    day: 12,
    message_template: "Warm Dussehra wishes from {{business_name}}! Visit us for {{reward_offer}}.",
    reward_offer: "Festive double points",
  },
  {
    name: "Diwali",
    kind: "festival",
    month: 11,
    day: 1,
    message_template:
      "Happy Diwali {{customer_name}}! Celebrate lights & joy at {{business_name}} with {{reward_offer}}.",
    reward_offer: "Diwali gift bonus",
  },
  {
    name: "Christmas",
    kind: "festival",
    month: 12,
    day: 25,
    message_template:
      "Merry Christmas from {{business_name}}! Enjoy {{reward_offer}} on your holiday visit.",
    reward_offer: "Holiday surprise",
  },
] as const;

/** Validates a WGS-84 coordinate pair; rejects null, blank strings, NaN, and out-of-range values. */
export function hasValidCoords(
  lat: number | string | null | undefined,
  lng: number | string | null | undefined,
): boolean {
  if (lat === null || lat === undefined || lng === null || lng === undefined) return false;
  if (typeof lat === "string" && lat.trim() === "") return false;
  if (typeof lng === "string" && lng.trim() === "") return false;
  const nLat = Number(lat);
  const nLng = Number(lng);
  return (
    Number.isFinite(nLat) &&
    Number.isFinite(nLng) &&
    nLat >= -90 &&
    nLat <= 90 &&
    nLng >= -180 &&
    nLng <= 180
  );
}

/** Parses a numeric coordinate input string within [min, max]; returns null for blank or invalid input. */
export function parseCoord(raw: string, min: number, max: number): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

/** Great-circle distance in metres between two WGS-84 coordinates. */
export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export type GeofenceDecision =
  | "eligible"
  | "suppressed_no_consent"
  | "suppressed_no_location"
  | "suppressed_quiet_hours"
  | "suppressed_freq_cap"
  | "suppressed_duplicate"
  | "suppressed_inactive";

/**
 * Privacy-first geofence event gate.
 * NEVER triggers a notification unless consent, location permission, campaign schedule,
 * radius, quiet hours, duplicate check, and frequency cap ALL pass.
 */
export function evaluateGeofenceEntry(opts: {
  proximityEnabled: boolean;
  campaignActive: boolean;
  distanceMeters: number;
  radiusMeters: number;
  locationPermission: boolean;
  proximityConsent: boolean;
  isQuietHour: boolean;
  isDuplicate: boolean;
  alertsSentLast7Days: number;
  maxAlertsPerWeek: number;
}): GeofenceDecision {
  if (!opts.proximityEnabled || !opts.campaignActive) return "suppressed_inactive";
  if (opts.distanceMeters > opts.radiusMeters) return "suppressed_inactive";
  if (!opts.locationPermission) return "suppressed_no_location";
  if (!opts.proximityConsent) return "suppressed_no_consent";
  if (opts.isDuplicate) return "suppressed_duplicate";
  if (opts.isQuietHour) return "suppressed_quiet_hours";
  if (opts.alertsSentLast7Days >= opts.maxAlertsPerWeek) return "suppressed_freq_cap";
  return "eligible";
}

export function renderTemplate(
  template: string,
  vars: Record<string, string | number | null | undefined>,
): string {
  return template.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (_, key: string) => {
    const val = vars[key.toLowerCase()];
    return val == null ? "" : String(val);
  });
}

export type SegmentRules = {
  minVisits?: number;
  inactiveDays?: number;
  optedInOnly?: boolean;
  branchId?: string;
};

export function matchesSegment(
  customer: {
    visits: number;
    daysSinceLastVisit: number | null;
    optedIn: boolean;
    branchIds?: string[];
  },
  rules: SegmentRules,
): boolean {
  if (rules.optedInOnly && !customer.optedIn) return false;
  if (rules.minVisits != null && customer.visits < rules.minVisits) return false;
  if (rules.inactiveDays != null) {
    if (customer.daysSinceLastVisit == null || customer.daysSinceLastVisit < rules.inactiveDays)
      return false;
  }
  if (rules.branchId && !(customer.branchIds ?? []).includes(rules.branchId)) return false;
  return true;
}

export type FootfallRecommendation = {
  id: string;
  templateKey: string;
  title: string;
  reason: string;
  metric: string;
};

/** Generates honest, data-grounded growth recommendations (never fabricates metrics). */
export function buildFootfallRecommendations(stats: {
  totalMembers: number;
  inactive30d: number;
  visitsLast7d: number;
  visitsPrev7d: number;
  rewardsIssued: number;
  rewardsRedeemed: number;
  upcomingBirthdays7d: number;
  activeCampaigns: number;
}): FootfallRecommendation[] {
  const out: FootfallRecommendation[] = [];
  if (stats.inactive30d > 0) {
    out.push({
      id: "reactivate",
      templateKey: "lapsed_recovery",
      title: "Launch a Lapsed Customer Recovery campaign",
      reason: `${stats.inactive30d} customer(s) have not recorded a verified visit in 30+ days.`,
      metric: `${stats.inactive30d} inactive`,
    });
  }
  if (stats.visitsPrev7d > 0 && stats.visitsLast7d < stats.visitsPrev7d) {
    out.push({
      id: "slow_week",
      templateKey: "slow_day",
      title: "Boost mid-week store visits",
      reason: `Verified visits dipped from ${stats.visitsPrev7d} to ${stats.visitsLast7d} week-over-week.`,
      metric: `${stats.visitsLast7d} vs ${stats.visitsPrev7d}`,
    });
  }
  if (stats.rewardsIssued >= 3 && stats.rewardsRedeemed / stats.rewardsIssued < 0.35) {
    out.push({
      id: "low_redemption",
      templateKey: "repeat_visit_challenge",
      title: "Remind members to redeem unlocked rewards",
      reason: `Only ${stats.rewardsRedeemed} of ${stats.rewardsIssued} issued rewards have been redeemed.`,
      metric: `${Math.round((stats.rewardsRedeemed / stats.rewardsIssued) * 100)}% redeemed`,
    });
  }
  if (stats.upcomingBirthdays7d > 0) {
    out.push({
      id: "birthdays",
      templateKey: "birthday_visit",
      title: "Send Birthday Visit wishes",
      reason: `${stats.upcomingBirthdays7d} opted-in customer(s) have birthdays in the next 7 days.`,
      metric: `${stats.upcomingBirthdays7d} upcoming`,
    });
  }
  if (stats.totalMembers > 0 && stats.activeCampaigns === 0) {
    out.push({
      id: "first_campaign",
      templateKey: "come_visit_today",
      title: "Activate your first footfall campaign",
      reason: `You have ${stats.totalMembers} customer(s) ready for consented in-store offers.`,
      metric: "0 active",
    });
  }
  return out;
}
