import { describe, expect, it } from "vitest";
import { queueRefreshInterval } from "@/lib/queue-refresh";

describe("queue refresh cadence", () => {
  it("retains five-second updates for serving or waiting customers", () => {
    expect(queueRefreshInterval([{ now: "A01", waiting: 0 }], false)).toBe(5000);
    expect(queueRefreshInterval([{ now: null, waiting: 1 }], false)).toBe(5000);
  });
  it("reduces idle and failed requests to once per thirty seconds", () => {
    expect(queueRefreshInterval([], false)).toBe(30000);
    expect(queueRefreshInterval([{ now: null, waiting: 0 }], false)).toBe(30000);
    expect(queueRefreshInterval([{ now: "A01", waiting: 1 }], true)).toBe(30000);
  });
});