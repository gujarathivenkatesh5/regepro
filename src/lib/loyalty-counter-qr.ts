// Pure rules for Loyalty Counter Live Rotating QR terminals (tested in loyalty-counter-qr.test.ts).

export type CounterDisplayCode = {
  code: string;
  startsAt: number;
  endsAt: number;
};

export type CounterTerminalState = "active" | "paused" | "archived";

export const COUNTER_STATE_LABEL: Record<CounterTerminalState, string> = {
  active: "Live",
  paused: "Paused",
  archived: "Archived",
};

export const COUNTER_KIND_LABEL = {
  stamp: "Stamp card (+1 stamp)",
  spin: "Spin-to-Win (+1 visit)",
  challenge: "Challenge streak (check-in)",
} as const;

export type CounterProgramKind = keyof typeof COUNTER_KIND_LABEL;

export const COUNTER_DISPLAY_KEY_RE = /^[A-Za-z0-9_-]{32,80}$/;
export const COUNTER_SCAN_CODE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.\d+\.[0-9a-f]{16}$/;

export function counterTerminalState(t: {
  is_active: boolean;
  archived_at: string | null;
}): CounterTerminalState {
  if (t.archived_at) return "archived";
  return t.is_active ? "active" : "paused";
}

export function timeBucket(nowMs: number, rotationSeconds: number): number {
  const stepMs = Math.max(15, rotationSeconds) * 1000;
  return Math.floor(nowMs / stepMs);
}

export function counterCodeToShow(
  codes: CounterDisplayCode[],
  serverNowMs: number,
): (CounterDisplayCode & { secondsLeft: number; progressPct: number }) | null {
  const match = codes.find((c) => serverNowMs >= c.startsAt && serverNowMs < c.endsAt);
  if (!match) return null;
  const duration = Math.max(1000, match.endsAt - match.startsAt);
  const remaining = Math.max(0, match.endsAt - serverNowMs);
  return {
    ...match,
    secondsLeft: Math.ceil(remaining / 1000),
    progressPct: Math.min(100, Math.max(0, (remaining / duration) * 100)),
  };
}

export function needsMoreCounterCodes(codes: CounterDisplayCode[], serverNowMs: number): boolean {
  const last = codes[codes.length - 1];
  if (!last) return true;
  return last.endsAt - serverNowMs < 25_000;
}

export function cleanCounterPhoneKey(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  return digits.length > 10 && digits.startsWith("91") ? digits.slice(2) : digits;
}

export function parseCounterScanCode(
  code: string,
): { terminalId: string; bucket: number; sig: string } | null {
  const trimmed = code.trim();
  if (!COUNTER_SCAN_CODE_RE.test(trimmed)) return null;
  const parts = trimmed.split(".");
  if (parts.length !== 3) return null;
  const [terminalId, bucketStr, sig] = parts;
  const bucket = Number(bucketStr);
  if (!terminalId || !sig || !Number.isSafeInteger(bucket) || bucket <= 0) return null;
  return { terminalId, bucket, sig };
}
