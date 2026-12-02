export interface HealthRules {
  healthyMin: number;
  attentionMin: number;
  atRiskMin: number;
  inactivityDays: number;
  lowUsageAiThreshold: number;
}

export interface AlertRules {
  failedPaymentsThreshold: number;
  pendingApprovalsThreshold: number;
  expiringDays: number;
  aiErrorRatePct: number;
  inactivityDays: number;
  channels: string[];
}

export const DEFAULT_HEALTH_RULES: HealthRules = {
  healthyMin: 75,
  attentionMin: 45,
  atRiskMin: 20,
  inactivityDays: 30,
  lowUsageAiThreshold: 3,
};

export const DEFAULT_ALERT_RULES: AlertRules = {
  failedPaymentsThreshold: 1,
  pendingApprovalsThreshold: 1,
  expiringDays: 7,
  aiErrorRatePct: 20,
  inactivityDays: 30,
  channels: ["in_app"],
};

export type HealthBand = "healthy" | "needs_attention" | "at_risk" | "inactive";

export interface BusinessHealthInput {
  accountStatus: string;
  subscriptionStatus: string | null;
  setupCompleted: boolean;
  hasLocation: boolean;
  daysSinceActivity: number | null;
  failedPayments: number;
  pendingPayments: number;
  aiCalls30d: number;
}

export function scoreBusinessHealth(
  input: BusinessHealthInput,
  rules: HealthRules = DEFAULT_HEALTH_RULES,
): { score: number; band: HealthBand; reasons: string[] } {
  if (input.accountStatus === "suspended" || input.accountStatus === "archived") {
    return { score: 0, band: "inactive", reasons: [`Account is ${input.accountStatus}`] };
  }

  let score = 100;
  const reasons: string[] = [];

  if (input.accountStatus === "pending") {
    score -= 25;
    reasons.push("Pending approval");
  }
  if (input.subscriptionStatus === "expired" || input.subscriptionStatus === "cancelled") {
    score -= 35;
    reasons.push(`Subscription ${input.subscriptionStatus}`);
  }
  if (!input.setupCompleted) {
    score -= 15;
    reasons.push("Incomplete profile setup");
  }
  if (!input.hasLocation) {
    score -= 10;
    reasons.push("Missing location details");
  }
  if (input.failedPayments > 0) {
    score -= 25;
    reasons.push(`${input.failedPayments} failed payment(s)`);
  } else if (input.pendingPayments > 0) {
    score -= 10;
    reasons.push(`${input.pendingPayments} pending payment(s)`);
  }
  if (input.daysSinceActivity !== null && input.daysSinceActivity > rules.inactivityDays) {
    score -= 25;
    reasons.push(`Inactive for ${input.daysSinceActivity}d`);
  }
  if (input.aiCalls30d < rules.lowUsageAiThreshold) {
    score -= 5;
    reasons.push("Low AI usage");
  }

  score = Math.max(0, Math.min(100, score));
  let band: HealthBand = "inactive";
  if (score >= rules.healthyMin) band = "healthy";
  else if (score >= rules.attentionMin) band = "needs_attention";
  else if (score >= rules.atRiskMin) band = "at_risk";

  return { score, band, reasons };
}

export interface AdminAlertItem {
  id: string;
  category: string;
  severity: "critical" | "warning" | "info";
  title: string;
  detail: string;
  count: number;
}

export function evaluateAdminAlerts(
  metrics: {
    failedPayments: number;
    pendingApprovals: number;
    expiringSubscriptions: number;
    aiErrorRatePct: number;
    inactiveBusinesses: number;
  },
  rules: AlertRules = DEFAULT_ALERT_RULES,
): AdminAlertItem[] {
  const alerts: AdminAlertItem[] = [];
  if (metrics.failedPayments >= rules.failedPaymentsThreshold) {
    alerts.push({
      id: "failed-payments",
      category: "Payments",
      severity: "critical",
      title: "Failed payments detected",
      detail: `${metrics.failedPayments} failed transaction(s) in the selected window.`,
      count: metrics.failedPayments,
    });
  }
  if (metrics.pendingApprovals >= rules.pendingApprovalsThreshold) {
    alerts.push({
      id: "pending-approvals",
      category: "Approvals",
      severity: "warning",
      title: "Pending approvals waiting",
      detail: `${metrics.pendingApprovals} account(s) awaiting Master Admin review.`,
      count: metrics.pendingApprovals,
    });
  }
  if (metrics.expiringSubscriptions > 0) {
    alerts.push({
      id: "expiring-subs",
      category: "Subscriptions",
      severity: "warning",
      title: "Upcoming subscription expirations",
      detail: `${metrics.expiringSubscriptions} subscription(s) expiring within ${rules.expiringDays} days.`,
      count: metrics.expiringSubscriptions,
    });
  }
  if (metrics.aiErrorRatePct >= rules.aiErrorRatePct) {
    alerts.push({
      id: "ai-errors",
      category: "AI Platform",
      severity: "critical",
      title: "Elevated AI error rate",
      detail: `${metrics.aiErrorRatePct.toFixed(1)}% of recent AI calls failed.`,
      count: Math.round(metrics.aiErrorRatePct),
    });
  }
  if (metrics.inactiveBusinesses > 0) {
    alerts.push({
      id: "inactive-businesses",
      category: "Business Health",
      severity: "info",
      title: "Inactive businesses",
      detail: `${metrics.inactiveBusinesses} active business(es) have no recent activity (${rules.inactivityDays}+ days).`,
      count: metrics.inactiveBusinesses,
    });
  }
  return alerts;
}

export function pctDelta(current: number, previous: number): { pct: number | null; direction: "up" | "down" | "flat" } {
  if (previous === 0) {
    if (current === 0) return { pct: 0, direction: "flat" };
    return { pct: 100, direction: "up" };
  }
  const pct = Math.round(((current - previous) / Math.abs(previous)) * 100);
  return { pct, direction: pct > 0 ? "up" : pct < 0 ? "down" : "flat" };
}

export function buildBiCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const esc = (v: string | number | null | undefined) => {
    let t = String(v ?? "");
    // Neutralise spreadsheet formulas in text cells (numbers stay numeric).
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(t)) t = `'${t}`;
    return `"${t.replace(/"/g, '""')}"`;
  };
  return [headers.map(esc).join(","), ...rows.map((r) => r.map(esc).join(","))].join("\n");
}