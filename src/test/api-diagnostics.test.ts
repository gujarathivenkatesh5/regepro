import { describe, expect, it } from "vitest";
import {
  API_ERROR_CATEGORIES,
  canSafelyRetry,
  classifyApiError,
  quotaStatus,
  redactSecrets,
} from "@/lib/api-diagnostics";

describe("API diagnostics, secret redaction, retry safety & quotas", () => {
  it("redacts bearer tokens, provider keys, and query secrets", () => {
    const raw =
      "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.abcdefg key=sk-live1234567890abcdef api_key=MYSECRETVALUE&ok=1";
    const out = redactSecrets(raw);
    expect(out).not.toContain("eyJhbGciOiJIUzI1NiJ9");
    expect(out).not.toContain("sk-live1234567890abcdef");
    expect(out).not.toContain("MYSECRETVALUE");
    expect(out).toContain("Bearer [REDACTED]");
    expect(out).toContain("[REDACTED_KEY]");
    expect(out).toContain("api_key=[REDACTED]");
  });

  it("classifies HTTP statuses and provider messages across key categories", () => {
    expect(API_ERROR_CATEGORIES.length).toBe(15);
    expect(classifyApiError(401, "Unauthorized").category).toBe("invalid_credentials");
    expect(classifyApiError(403, "Missing scope business.manage").category).toBe(
      "permission_scope",
    );
    expect(classifyApiError(429, "Too Many Requests").category).toBe("rate_limit");
    expect(classifyApiError(504, "Gateway timed out").category).toBe("timeout");
    expect(classifyApiError(503, "Upstream down").category).toBe("provider_unavailable");
    expect(classifyApiError(null, "fetch failed ECONNREFUSED").category).toBe("network_failure");
    expect(classifyApiError(400, "refresh token revoked").category).toBe("token_refresh_failure");
  });

  it("never retries non-idempotent requests or ambiguous timeouts", () => {
    expect(canSafelyRetry("rate_limit", true, 1, 3)).toBe(true);
    expect(canSafelyRetry("rate_limit", false, 0, 3)).toBe(false);
    expect(canSafelyRetry("timeout", true, 0, 3)).toBe(false);
    expect(canSafelyRetry("provider_unavailable", true, 3, 3)).toBe(false);
  });

  it("evaluates quota warning thresholds accurately", () => {
    expect(quotaStatus(50, null)).toBe("unlimited");
    expect(quotaStatus(50, 100, 80)).toBe("ok");
    expect(quotaStatus(80, 100, 80)).toBe("warning");
    expect(quotaStatus(100, 100, 80)).toBe("exceeded");
  });
});
