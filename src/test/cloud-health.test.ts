import { describe, expect, it } from "vitest";
import { signInServiceDown } from "@/lib/account-rules";
import { answerSuggestsOutage, classifyFailure, failureInputFrom, isCloudSaved, isOutage, probeDelayMs, watchedRequest } from "@/lib/cloud-health";

describe("cloud failure classification", () => {
  it("treats a paused or unreachable backend as an outage", () => {
    expect(classifyFailure({ status: 530 })).toBe("cloud_unavailable");
    expect(classifyFailure({ status: 503 })).toBe("cloud_unavailable");
    expect(classifyFailure({ name: "TypeError", message: "Failed to fetch" })).toBe("cloud_unavailable");
    expect(classifyFailure({ online: false, status: 403 })).toBe("offline");
  });
  it("never treats ordinary refusals as an outage", () => {
    expect(classifyFailure({ status: 400 })).toBe("none");
    expect(classifyFailure({ status: 401, message: "Invalid login credentials" })).toBe("none");
    expect(classifyFailure({ status: 403 })).toBe("none");
    expect(classifyFailure({ status: 429 })).toBe("none");
    expect(classifyFailure({ code: "42501", message: "permission denied" })).toBe("none");
    expect(classifyFailure({ code: "23505", message: "duplicate key" })).toBe("none");
    expect(classifyFailure({ code: "PGRST116" })).toBe("none");
    expect(classifyFailure({ message: "Not enough points" })).toBe("none");
  });
  it("needs two slow answers in a row before calling it an outage", () => {
    const kind = classifyFailure({ name: "AbortError", message: "The operation was aborted" });
    expect(kind).toBe("timeout");
    expect(isOutage(kind, 1)).toBe(false);
    expect(isOutage(kind, 2)).toBe(true);
    expect(isOutage("none", 9)).toBe(false);
  });
  it("reads thrown values safely", () => {
    expect(failureInputFrom({ status: 530, message: "x" })).toEqual({ status: 530, message: "x" });
    expect(failureInputFrom(null, true)).toEqual({ online: true });
  });
  it("spaces reconnect checks out to five minutes", () => {
    expect(probeDelayMs(0)).toBe(15_000);
    expect(probeDelayMs(2)).toBe(60_000);
    expect(probeDelayMs(50)).toBe(300_000);
  });
  it("shows a cloud save only for a confirmed sync", () => {
    expect(isCloudSaved("synced")).toBe(true);
    expect(isCloudSaved("saved_locally")).toBe(false);
    expect(isCloudSaved("sync_pending")).toBe(false);
    expect(isCloudSaved("sync_failed")).toBe(false);
  });
  it("watches backend and server calls, but not the health check or other sites", () => {
    const backend = "https://db.example.cloud/";
    const origin = "https://app.example";
    expect(watchedRequest("https://db.example.cloud/rest/v1/customers", backend, origin)).toBe("backend");
    expect(watchedRequest("https://db.example.cloud/auth/v1/health", backend, origin)).toBe(null);
    expect(watchedRequest("https://app.example/_serverFn/abc", backend, origin)).toBe("server");
    expect(watchedRequest("/_serverFn/abc", backend, origin)).toBe("server");
    expect(watchedRequest("https://fonts.googleapis.com/css2", backend, origin)).toBe(null);
    expect(watchedRequest("https://app.example/pricing", backend, origin)).toBe(null);
  });
  it("asks for a health check only on answers that look like an outage", () => {
    expect(answerSuggestsOutage("backend", 530)).toBe(true);
    expect(answerSuggestsOutage("backend", 500)).toBe(false);
    expect(answerSuggestsOutage("backend", 401)).toBe(false);
    expect(answerSuggestsOutage("backend", 200)).toBe(false);
    expect(answerSuggestsOutage("server", 500)).toBe(true);
    expect(answerSuggestsOutage("server", 403)).toBe(false);
    expect(answerSuggestsOutage(null, 530)).toBe(false);
  });
  it("never calls a service failure a wrong password", () => {
    expect(signInServiceDown({ status: 400, name: "AuthApiError" })).toBe(false);
    expect(signInServiceDown({ status: 530, name: "AuthApiError" })).toBe(true);
    expect(signInServiceDown({ status: 0, name: "AuthRetryableFetchError" })).toBe(true);
    expect(signInServiceDown({ name: "AuthUnknownError" })).toBe(true);
    expect(signInServiceDown(null)).toBe(false);
    expect(classifyFailure({ message: "The sign-in service is temporarily unavailable." })).toBe("cloud_unavailable");
  });
});
