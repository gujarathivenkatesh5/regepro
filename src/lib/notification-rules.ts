export type NotificationRow = { id: string; kind: string; title: string; body: string; link: string; read_at: string | null; created_at: string; business_id: string | null };

export const NOTIFICATION_KINDS = [
  { kind: "access_request", label: "Access requests and decisions" },
  { kind: "ai_alert", label: "AI provider and model alerts" },
  { kind: "task", label: "Tasks given to me" },
  { kind: "leave", label: "Leave requests and decisions" },
  { kind: "approval", label: "Approvals" },
  { kind: "review", label: "New reviews" },
  { kind: "lead", label: "Leads assigned to me" },
  { kind: "booking", label: "Appointments" },
  { kind: "ticket", label: "Support tickets" },
  { kind: "order", label: "Shop orders" },
  { kind: "stock", label: "Low stock" },
  { kind: "loyalty_campaign", label: "Loyalty & footfall campaigns" },
  { kind: "web_push_test", label: "Web Push & notification tests" },
  { kind: "automation", label: "Automation alerts (incl. overdue invoices)" },
] as const;

export function unreadCount(rows: { read_at: string | null }[]): number {
  return rows.reduce((n, r) => n + (r.read_at ? 0 : 1), 0);
}

// Links are written by our own database triggers, but only same-site paths are ever followed.
export function notificationHref(link: string): string | null {
  const l = (link ?? "").trim();
  if (!l.startsWith("/") || l.startsWith("//") || l.includes("\\")) return null;
  return l;
}
