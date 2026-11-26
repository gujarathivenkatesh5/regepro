import { describe, expect, it } from "vitest";
import { readAllPages } from "@/lib/complete-read";

describe("complete record reads", () => {
  it("includes rows beyond the old 3,000 ceiling even with a smaller API page ceiling", async () => {
    const records = Array.from({ length: 3101 }, (_, id) => ({ id }));
    const rows = await readAllPages(async (from, to) => ({ data: records.slice(from, Math.min(to + 1, from + 137)), error: null }));
    expect(rows.length).toBe(3101);
    expect(rows.at(-1)?.id).toBe(3100);
  });
  it("rejects a failed supporting read rather than replacing it with an empty dataset", async () => {
    await expect(readAllPages(async () => ({ data: null, error: { message: "Read failed" } }))).rejects.toThrow("Read failed");
  });
});