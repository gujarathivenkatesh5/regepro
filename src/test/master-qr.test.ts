import { describe, expect, it } from "vitest";
import { masterActionsFor, parseMasterOutcome, protectionWarning } from "@/lib/master-qr";

describe("Master Admin QR control", () => {
  it("gives the Master Admin permanent delete on every QR type", () => {
    for (const s of ["bulk", "smart", "review", "bulk_batch", "smart_batch"] as const) expect(masterActionsFor(s, true)).toContain("delete");
  });
  it("never offers permanent delete to other admins", () => {
    expect(masterActionsFor("bulk", false)).not.toContain("delete");
    expect(masterActionsFor("bulk", false)).toContain("reassign");
  });
  it("does not offer unlink for review QR codes", () => {
    expect(masterActionsFor("review", true)).not.toContain("unlink");
  });
  it("warns, rather than blocks, when an activated business is linked", () => {
    expect(protectionWarning(2, "unlink")).toMatch(/2 selected records are linked/);
    expect(protectionWarning(0, "unlink")).toBeNull();
    expect(protectionWarning(0, "delete")).not.toBeNull();
  });
  it("counts each record's real outcome", () => {
    const o = parseMasterOutcome({ results: [{ id: "a", outcome: "processed" }, { id: "b", outcome: "failed", reason: "x" }, { id: "c", outcome: "weird" }] });
    expect(o).toMatchObject({ processed: 1, failed: 2, skipped: 0 });
  });
});
