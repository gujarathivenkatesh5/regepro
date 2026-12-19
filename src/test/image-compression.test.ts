import { describe, expect, it } from "vitest";
import { imageDimensions, imageInputProblem, IMAGE_LIMITS } from "@/lib/image-compression";

describe("future image limits", () => {
  it("keeps logos at 512px and designs at 1600px without distorting proportions", () => {
    expect(imageDimensions(2048, 1024, IMAGE_LIMITS.logo.side)).toEqual({ width: 512, height: 256 });
    expect(imageDimensions(3200, 1600, IMAGE_LIMITS.design.side)).toEqual({ width: 1600, height: 800 });
  });
  it("never enlarges small images", () => {
    expect(imageDimensions(100, 50, 512)).toEqual({ width: 100, height: 50 });
  });
  it("rejects invalid and excessive decoded dimensions", () => {
    expect(() => imageDimensions(0, 20, 512)).toThrow();
    expect(() => imageDimensions(10000, 10000, 512)).toThrow();
  });
  it("preserves supported logo types but rejects non-images and oversized inputs", () => {
    expect(imageInputProblem({ type: "image/svg+xml", size: 100 }, "logo")).toBeNull();
    expect(imageInputProblem({ type: "text/plain", size: 100 }, "logo")).not.toBeNull();
    expect(imageInputProblem({ type: "image/png", size: 5 * 1024 * 1024 + 1 }, "logo")).not.toBeNull();
    expect(imageInputProblem({ type: "image/png", size: 0 }, "design")).not.toBeNull();
  });
});