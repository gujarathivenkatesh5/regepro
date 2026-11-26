import { describe, expect, it } from "vitest";
import { cleanServiceEmoji } from "@/lib/service-emoji";

describe("service icon cleaning", () => {
  it("keeps normal short icons unchanged", () => {
    expect(cleanServiceEmoji("🍕")).toBe("🍕");
    expect(cleanServiceEmoji("👨‍🍳")).toBe("👨‍🍳");
  });
  it("keeps only the first emoji when the icon is longer than 8 characters", () => {
    expect(cleanServiceEmoji("🍗 Chicken Biryani")).toBe("🍗");
    expect(cleanServiceEmoji("🍕🍔🍟🌭🥪")).toBe("🍕");
  });
  it("falls back to a star when there is no emoji or nothing at all", () => {
    expect(cleanServiceEmoji("Chicken biryani")).toBe("⭐");
    expect(cleanServiceEmoji("")).toBe("⭐");
    expect(cleanServiceEmoji(undefined)).toBe("⭐");
  });
});
