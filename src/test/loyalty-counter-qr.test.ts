import { describe, expect, it } from "vitest";
import {
  cleanCounterPhoneKey,
  counterCodeToShow,
  counterTerminalState,
  needsMoreCounterCodes,
  parseCounterScanCode,
  timeBucket,
} from "@/lib/loyalty-counter-qr";

describe("loyalty counter live QR rules", () => {
  it("computes rotating time buckets and picks the active code", () => {
    const step = 30;
    const b = timeBucket(1_700_000_010_000, step);
    const codes = [
      { code: "c1", startsAt: b * 30_000, endsAt: (b + 1) * 30_000 },
      { code: "c2", startsAt: (b + 1) * 30_000, endsAt: (b + 2) * 30_000 },
    ];
    const shown = counterCodeToShow(codes, b * 30_000 + 12_000);
    expect(shown?.code).toBe("c1");
    expect(shown?.secondsLeft).toBe(18);
    expect(shown?.progressPct).toBeCloseTo(60, 0);
    expect(needsMoreCounterCodes(codes, b * 30_000 + 40_000)).toBe(true);
    expect(needsMoreCounterCodes(codes, b * 30_000)).toBe(false);
  });

  it("validates scan code structure cleanly", () => {
    const valid = "11111111-2222-3333-4444-555555555555.56666667.0123456789abcdef";
    expect(parseCounterScanCode(valid)).toEqual({
      terminalId: "11111111-2222-3333-4444-555555555555",
      bucket: 56666667,
      sig: "0123456789abcdef",
    });
    expect(parseCounterScanCode("bad-code")).toBeNull();
    expect(parseCounterScanCode("11111111-2222-3333-4444-555555555555.0.0123456789abcdef")).toBeNull();
  });

  it("normalizes Indian and international phone numbers to last 10 digits and terminal state", () => {
    expect(cleanCounterPhoneKey("+91 98765 43210")).toBe("9876543210");
    expect(cleanCounterPhoneKey("98765-43210")).toBe("9876543210");
    expect(cleanCounterPhoneKey("+1 (415) 555-2671")).toBe("4155552671");
    expect(cleanCounterPhoneKey("+44 20 7946 0958")).toBe("2079460958");
    expect(counterTerminalState({ is_active: true, archived_at: null })).toBe("active");
    expect(counterTerminalState({ is_active: false, archived_at: null })).toBe("paused");
    expect(counterTerminalState({ is_active: true, archived_at: "2026-01-01T00:00:00Z" })).toBe("archived");
  });
});
