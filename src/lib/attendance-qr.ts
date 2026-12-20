// Live attendance QR: pure helpers for the display screen and the staff scanner.
// Codes are created and checked only by the database (attendance_display / attendance_qr_scan);
// nothing here can make or validate one. Tests: src/test/attendance-qr.test.ts.

export const QR_SLOT_SECONDS = 15;
export type DisplayCode = { slot: number; code: string };

const CODE_RE = /^RGPA1\.[0-9a-f]{32}\.[0-9]{1,12}\.[A-Za-z0-9_-]{24}$/;

/** The attendance code inside whatever the camera read, or null when it is some other QR. */
export function attendanceCodeFrom(raw: string): string | null {
  const text = raw.trim();
  return CODE_RE.test(text) ? text : null;
}

/** Which code to show at `nowMs` (server time) and how many seconds it has left. Null when the batch has run out. */
export function codeToShow(codes: readonly DisplayCode[], nowMs: number): { code: string; secondsLeft: number; remaining: number } | null {
  const slot = Math.floor(nowMs / 1000 / QR_SLOT_SECONDS);
  const i = codes.findIndex((c) => c.slot === slot);
  const hit = codes[i];
  if (!hit) return null;
  const endMs = (slot + 1) * QR_SLOT_SECONDS * 1000;
  return { code: hit.code, secondsLeft: Math.max(1, Math.ceil((endMs - nowMs) / 1000)), remaining: codes.length - i - 1 };
}

/** Fetch a new batch while at least one unused code is still in hand, so one slow request never blanks the screen. */
export function needsMoreCodes(codes: readonly DisplayCode[], nowMs: number): boolean {
  const shown = codeToShow(codes, nowMs);
  return !shown || shown.remaining < 2;
}

const SCAN_MESSAGE: Record<string, string> = {
  invalid: "This isn't a valid attendance QR for your workplace.",
  expired: "That code has already changed. Scan the code showing on the screen now.",
  terminal_off: "This attendance screen is switched off. Ask your manager.",
  too_many: "Too many failed scans. Wait five minutes and try again.",
  already_in: "You have already checked in today.",
  already_out: "You have already checked out today.",
  not_in: "You haven't checked in yet.",
  same_code: "Wait for the next code before checking out.",
};
export function scanMessage(reason: string): string {
  return SCAN_MESSAGE[reason] ?? "The scan couldn't be saved. Try again.";
}

const TERMINAL_ERROR: Record<string, string> = {
  terminal_not_found: "This terminal wasn't found, or you don't have the right to manage attendance terminals.",
  terminal_name_invalid: "Give the terminal a name of 1 to 60 characters.",
  terminal_location_invalid: "Choose one of this business's locations.",
  terminal_limit: "You can have up to 50 terminals. Archive one you no longer use.",
  terminal_archived: "This terminal is archived. Restore it first.",
};
export function terminalError(message: string): string {
  const key = Object.keys(TERMINAL_ERROR).find((k) => message.includes(k));
  return key ? TERMINAL_ERROR[key]! : "That couldn't be saved. Try again.";
}

export type TerminalRow = { is_active: boolean; archived_at: string | null; last_seen_at: string | null };
/** Owner-facing state. "Showing" means the display asked for codes in the last ten minutes. */
export function terminalState(t: TerminalRow, nowMs: number): "archived" | "off" | "showing" | "idle" {
  if (t.archived_at) return "archived";
  if (!t.is_active) return "off";
  return t.last_seen_at && nowMs - new Date(t.last_seen_at).getTime() < 10 * 60 * 1000 ? "showing" : "idle";
}
export const TERMINAL_STATE_LABEL = { archived: "Archived", off: "Switched off", showing: "On a screen now", idle: "Ready, not on a screen" } as const;
