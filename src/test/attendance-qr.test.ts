import { describe, expect, it } from "vitest";
import { attendanceCodeFrom, codeToShow, needsMoreCodes, scanMessage, terminalState, QR_SLOT_SECONDS } from "@/lib/attendance-qr";

const code = (slot: number) => ({ slot, code: `RGPA1.${"a".repeat(32)}.${slot}.${"B".repeat(24)}` });
const at = (slot: number, seconds: number) => (slot * QR_SLOT_SECONDS + seconds) * 1000;

describe("live attendance QR", () => {
  it("the code changes every 15 seconds", () => {
    const codes = [100, 101, 102, 103, 104].map(code);
    expect(codeToShow(codes, at(100, 0))).toEqual({ code: codes[0]!.code, secondsLeft: 15, remaining: 4 });
    expect(codeToShow(codes, at(100, 14.2))?.secondsLeft).toBe(1);
    expect(codeToShow(codes, at(101, 0))?.code).toBe(codes[1]!.code);
  });
  it("shows nothing rather than an old code once the batch has run out", () => {
    expect(codeToShow([100, 101].map(code), at(102, 1))).toBeNull();
  });
  it("asks for more codes before the last one is on screen", () => {
    const codes = [100, 101, 102, 103, 104].map(code);
    expect(needsMoreCodes(codes, at(100, 5))).toBe(false);
    expect(needsMoreCodes(codes, at(103, 0))).toBe(true);
    expect(needsMoreCodes([], at(100, 0))).toBe(true);
  });
  it("only accepts attendance codes from the camera", () => {
    expect(attendanceCodeFrom(` ${code(5).code} `)).toBe(code(5).code);
    expect(attendanceCodeFrom("https://reviewgeniepro.in/stamp-card/ABCD1234")).toBeNull();
    expect(attendanceCodeFrom("RGPA1.short.5.sig")).toBeNull();
  });
  it("explains each refusal in plain words", () => {
    expect(scanMessage("expired")).toMatch(/already changed/);
    expect(scanMessage("same_code")).toMatch(/next code/);
    expect(scanMessage("something_new")).toMatch(/Try again/);
  });
  it("describes a terminal's state for the owner", () => {
    const now = Date.parse("2026-12-20T09:00:00Z");
    expect(terminalState({ is_active: true, archived_at: null, last_seen_at: "2026-12-20T08:55:00Z" }, now)).toBe("showing");
    expect(terminalState({ is_active: true, archived_at: null, last_seen_at: "2026-12-20T08:00:00Z" }, now)).toBe("idle");
    expect(terminalState({ is_active: false, archived_at: null, last_seen_at: null }, now)).toBe("off");
    expect(terminalState({ is_active: false, archived_at: "2026-12-01T00:00:00Z", last_seen_at: null }, now)).toBe("archived");
  });
});
