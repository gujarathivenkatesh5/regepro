import { describe, expect, it } from "vitest";
import type { Session } from "@supabase/supabase-js";
import { decideAuthGate, hasPersistedSupabaseSession, isRetryableAuthError } from "@/lib/auth-guard";

const fakeSession = {
  access_token: "a.b.c",
  refresh_token: "ref",
  user: { id: "u1", email: "owner@example.com" },
} as unknown as Session;

function memoryStorage(entries: Record<string, string>) {
  const keys = Object.keys(entries);
  return {
    length: keys.length,
    key: (i: number) => keys[i] ?? null,
    getItem: (k: string) => entries[k] ?? null,
  };
}

describe("auth-guard", () => {
  it("classifies transient network, timeout, 429, and 5xx errors as retryable", () => {
    expect(isRetryableAuthError({ name: "AuthRetryableFetchError", status: 0, message: "Failed to fetch" })).toBe(true);
    expect(isRetryableAuthError({ status: 503, message: "Service Unavailable" })).toBe(true);
    expect(isRetryableAuthError({ status: 429, message: "Too Many Requests" })).toBe(true);
    expect(isRetryableAuthError({ name: "LockAcquireTimeoutError", message: "Lock timed out" })).toBe(true);
    expect(isRetryableAuthError({ status: 400, message: "Invalid Refresh Token: Already Used" })).toBe(false);
    expect(isRetryableAuthError({ status: 401, message: "Invalid JWT" })).toBe(false);
    expect(isRetryableAuthError(null)).toBe(false);
  });

  it("detects persisted supabase auth session keys in storage", () => {
    expect(hasPersistedSupabaseSession(memoryStorage({}))).toBe(false);
    expect(
      hasPersistedSupabaseSession(
        memoryStorage({ "sb-reviewgeniepro-auth-token": JSON.stringify({ access_token: "x", refresh_token: "y" }) }),
      ),
    ).toBe(true);
    expect(hasPersistedSupabaseSession(memoryStorage({ "sb-reviewgeniepro-auth-token": "not-json" }))).toBe(false);
  });

  it("allows valid session, retries on transient errors with stored session, and redirects otherwise", () => {
    expect(decideAuthGate({ session: fakeSession, error: null, hasStoredSession: true, online: true })).toEqual({
      kind: "allow",
      user: fakeSession.user,
    });
    expect(
      decideAuthGate({
        session: null,
        error: { name: "AuthRetryableFetchError", status: 503, message: "Service Unavailable" },
        hasStoredSession: true,
        online: true,
      }).kind,
    ).toBe("retry");
    expect(decideAuthGate({ session: null, error: null, hasStoredSession: true, online: false }).kind).toBe("retry");
    expect(
      decideAuthGate({
        session: null,
        error: { status: 400, message: "Invalid Refresh Token: Already Used" },
        hasStoredSession: true,
        online: true,
      }).kind,
    ).toBe("redirect");
    expect(decideAuthGate({ session: null, error: null, hasStoredSession: false, online: true }).kind).toBe("redirect");
  });
});
