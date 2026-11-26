import { describe, expect, it } from "vitest";
import { cleanupRequestError, isProtectedAiLog, retentionDaysValid } from "@/lib/log-rules";
import { forceDeleteBlockReason } from "@/lib/deletion-rules";

const now = new Date("2026-11-25T15:00:00Z");

describe("AI log cleanup", () => {
  it("protects successful requests from the current month", () => {
    expect(isProtectedAiLog({ ok: true, is_test: false, created_at: "2026-11-03T10:00:00Z" }, now)).toBe(true);
  });
  it("allows clearing successful requests from a closed month", () => {
    expect(isProtectedAiLog({ ok: true, is_test: false, created_at: "2026-10-31T23:59:00Z" }, now)).toBe(false);
  });
  it("allows clearing failed requests from this month", () => {
    expect(isProtectedAiLog({ ok: false, created_at: "2026-11-20T10:00:00Z" }, now)).toBe(false);
  });
  it("allows clearing test requests from this month", () => {
    expect(isProtectedAiLog({ ok: true, is_test: true, created_at: "2026-11-20T10:00:00Z" }, now)).toBe(false);
  });
  it("needs a reason", () => {
    expect(cleanupRequestError({ mode: "expired", reason: " " })).toBe("Give a short reason for the cleanup.");
  });
  it("needs rows for a selected cleanup", () => {
    expect(cleanupRequestError({ mode: "selected", ids: [], reason: "old tests" })).toBe("Select at least one log row.");
  });
  it("needs a valid date range for range cleanups", () => {
    expect(cleanupRequestError({ mode: "failed", from: "2026-11-10", to: "2026-11-01", reason: "noise" })).toBe("Choose a valid date range.");
    expect(cleanupRequestError({ mode: "failed", from: "2026-11-01", to: "2026-11-10", reason: "noise" })).toBeNull();
  });
  it("keeps retention between 7 and 3650 days", () => {
    expect(retentionDaysValid(6)).toBe(false);
    expect(retentionDaysValid(7)).toBe(true);
    expect(retentionDaysValid(3650)).toBe(true);
    expect(retentionDaysValid(3651)).toBe(false);
  });
});

describe("Force delete", () => {
  it("is not blocked by the recovery window", () => {
    expect(forceDeleteBlockReason({ legalHold: false, reason: "Owner asked", typed: "123456", expected: "123456" })).toBeNull();
  });
  it("is blocked by a legal hold", () => {
    expect(forceDeleteBlockReason({ legalHold: true, reason: "Owner asked", typed: "123456", expected: "123456" })).toMatch(/legal hold/);
  });
  it("needs the typed ID", () => {
    expect(forceDeleteBlockReason({ legalHold: false, reason: "Owner asked", typed: "12345", expected: "123456" })).toBe("Type 123456 to confirm.");
  });
});
