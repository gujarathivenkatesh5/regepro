import { describe, expect, it } from "vitest";
import { bearerKey, hashKey, newApiKey, signWebhook } from "@/lib/api-keys";

describe("business API keys", () => {
  it("makes unique keys with a visible prefix", () => {
    const a = newApiKey(); const b = newApiKey();
    expect(a.key).toMatch(/^bgo_[A-Za-z0-9_-]{32}$/);
    expect(a.key).not.toBe(b.key);
    expect(a.prefix).toBe(a.key.slice(0, 10));
  });
  it("stores a stable hash, never the key", async () => {
    expect(await hashKey("bgo_abc")).toBe(await hashKey("bgo_abc"));
    expect(await hashKey("bgo_abc")).toHaveLength(64);
  });
  it("only accepts our key format in the Authorization header", () => {
    expect(bearerKey("Bearer bgo_abcdefghijklmnopqrstuvwxyz")).toBe("bgo_abcdefghijklmnopqrstuvwxyz");
    expect(bearerKey("Bearer sk_live_123")).toBeNull();
    expect(bearerKey(null)).toBeNull();
  });
  it("signs webhooks with HMAC-SHA256", async () => {
    expect(await signWebhook("key", "The quick brown fox jumps over the lazy dog")).toBe("f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8");
  });
});
