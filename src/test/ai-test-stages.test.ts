import { describe, expect, it } from "vitest";
import { modelTestStages } from "@/lib/ai-test-stages";
describe("honest model-test diagnostics", () => {
  it("does not claim discovery was tested by a generation request", () => {
    expect(modelTestStages(true, null, "unsupported")).toEqual({ auth: "ok", discovery: "untested", modelAccess: "ok", generation: "ok" });
  });
  it("does not claim authentication succeeded after a network timeout", () => {
    expect(modelTestStages(false, "timeout", "pending")).toEqual({ auth: "untested", discovery: "untested", modelAccess: "untested", generation: "failed" });
  });
  it("keeps actual authentication and discovery failures distinct", () => {
    expect(modelTestStages(false, "auth", "failed")).toEqual({ auth: "failed", discovery: "failed", modelAccess: "untested", generation: "failed" });
  });
});