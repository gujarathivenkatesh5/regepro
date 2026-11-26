/**
 * AI log cleanup rules, mirrored by the `clear_ai_logs` database function (which is the real check).
 * Tests: src/test/log-rules.test.ts.
 */
export const AI_LOG_CLEANUP_MODES = [
  { id: "selected", label: "Selected rows", needsRange: false },
  { id: "range", label: "Everything in a date range", needsRange: true },
  { id: "failed", label: "Failed requests in a date range", needsRange: true },
  { id: "test", label: "Test requests in a date range", needsRange: true },
  { id: "expired", label: "Older than the retention period", needsRange: false },
] as const;
export type AiLogCleanupMode = (typeof AI_LOG_CLEANUP_MODES)[number]["id"];

export const DEFAULT_AI_LOG_RETENTION_DAYS = 90;
export const MIN_AI_LOG_RETENTION_DAYS = 7;
export const MAX_AI_LOG_RETENTION_DAYS = 3650;

/** Start of the current calendar month (UTC) — the open usage/billing period. */
export function billingMonthStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/**
 * Successful, non-test requests in the current month count towards plan usage limits and billing,
 * so they cannot be cleared until the month closes.
 */
export function isProtectedAiLog(row: { ok: boolean; is_test?: boolean | null; created_at: string }, now: Date): boolean {
  return row.ok && !row.is_test && Date.parse(row.created_at) >= billingMonthStart(now).getTime();
}

export function cleanupRequestError(req: { mode: AiLogCleanupMode; from?: string; to?: string; ids?: number[]; reason: string }): string | null {
  if (req.reason.trim().length < 3) return "Give a short reason for the cleanup.";
  if (req.mode === "selected") {
    if (!req.ids?.length) return "Select at least one log row.";
    if (req.ids.length > 5000) return "Select 5000 rows or fewer at a time.";
  }
  const mode = AI_LOG_CLEANUP_MODES.find((m) => m.id === req.mode);
  if (mode?.needsRange && (!req.from || !req.to || req.to < req.from)) return "Choose a valid date range.";
  return null;
}

export function retentionDaysValid(days: number): boolean {
  return Number.isInteger(days) && days >= MIN_AI_LOG_RETENTION_DAYS && days <= MAX_AI_LOG_RETENTION_DAYS;
}
