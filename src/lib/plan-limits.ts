// Plan usage shown to owners. The server enforces the same limits; this only describes them.

export type LimitState = { used: number; max: number | null; reached: boolean; percent: number; label: string };

/** `max` null means unlimited. */
export function limitState(used: number, max: number | null): LimitState {
  const safeUsed = Math.max(0, Math.floor(used));
  if (max === null) return { used: safeUsed, max, reached: false, percent: 0, label: `${safeUsed} (unlimited)` };
  const reached = safeUsed >= max;
  const percent = max === 0 ? 100 : Math.min(100, Math.round((safeUsed / max) * 100));
  return { used: safeUsed, max, reached, percent, label: `${safeUsed} of ${max}` };
}

/** Whether a QR colour is dark enough on a white background for phones to scan reliably. */
export function qrColourScannable(hex: string): boolean {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return false;
  const n = parseInt(m[1]!, 16);
  const channel = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const lum = 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
  const contrast = 1.05 / (lum + 0.05);
  return contrast >= 4.5;
}

const ACTIONS: Record<string, string> = {
  "branch.created": "Branch added",
  "branch.updated": "Branch updated",
  "branch.deleted": "Branch removed",
  "department.created": "Department added",
  "department.updated": "Department updated",
  "department.deleted": "Department removed",
  "member.created": "Person given access",
  "member.updated": "Access changed",
  "member.deleted": "Access removed",
  "plan.created": "Plan set",
  "plan.updated": "Plan changed",
  "plan.deleted": "Plan reset",
  "business.created": "Business created",
  "business.deleted": "Business deleted",
  "business.status_changed": "Account status changed",
  "business.subscription_changed": "Subscription changed",
};

export function activityLabel(action: string): string {
  return ACTIONS[action] ?? action.replace(/[._]/g, " ");
}
