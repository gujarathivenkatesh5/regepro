import { describe, expect, it } from "vitest";
import { oauthCallbackMessage, oauthErrorMessage } from "@/lib/auth-errors";

describe("OAuth sign-in errors", () => {
  it("explains cancellation without treating it as a system failure", () => {
    expect(oauthErrorMessage(new Error("Sign in was cancelled"), "google")).toBe("Google sign-in was cancelled. You can try again when you're ready.");
  });

  it("explains a blocked sign-in window", () => {
    expect(oauthErrorMessage(new Error("Popup was blocked"), "google")).toContain("Allow pop-ups");
  });

  it("identifies an unaccepted return address without exposing configuration", () => {
    const message = oauthErrorMessage(new Error("redirect_uri_mismatch: secret callback config"), "google");
    expect(message).toContain("return address was not accepted");
    expect(message).not.toContain("secret callback config");
  });

  it("identifies a disabled provider", () => {
    expect(oauthErrorMessage(new Error("Unsupported provider"), "google")).toBe("Google sign-in is not enabled right now. Please use another sign-in method.");
  });

  it("offers a fresh attempt for an expired or invalid session", () => {
    expect(oauthErrorMessage(new Error("State is invalid"), "lovable")).toBe("Your Lovable sign-in session expired or was invalid. Please start again.");
  });

  it("identifies an incomplete token response", () => {
    expect(oauthErrorMessage(new Error("No tokens received"), "google")).toContain("did not return a complete sign-in session");
  });

  it("does not claim success when the session was not saved", () => {
    expect(oauthErrorMessage(new Error("Sign-in session was not saved"), "google")).toContain("could not save your sign-in session");
  });

  it("explains when a preview needs a full browser tab", () => {
    expect(oauthErrorMessage(new Error("This flow is not supported in Preview mode"), "google")).toContain("full browser tab");
  });

  it("explains a timeout", () => {
    expect(oauthErrorMessage(new Error("Sign-in timed out waiting for the sign-in window"), "google")).toContain("timed out");
  });

  it("asks the visitor to wait after rate limiting", () => {
    expect(oauthErrorMessage(new Error("Provider error 429"), "google")).toContain("wait a minute");
  });

  it.each(["fetch failed", "Failed to fetch", "Provider error 530", "server_error"])("reports service unavailability for %s", (failure) => {
    expect(oauthErrorMessage(new Error(failure), "google")).toBe("The sign-in service is temporarily unavailable. Please try again after the service is restored.");
  });

  it("never exposes an unknown provider message or token-like detail", () => {
    const message = oauthErrorMessage(new Error("private access_token=abc123"), "google");
    expect(message).toBe("Google sign-in could not be completed. Please try again or use another sign-in method.");
    expect(message).not.toContain("abc123");
  });
});

describe("OAuth callback errors", () => {
  it("reads a cancellation from the callback query", () => {
    expect(oauthCallbackMessage("?error=access_denied&provider=google", "")).toContain("Google sign-in was cancelled");
  });

  it("reads a service failure from the callback hash", () => {
    expect(oauthCallbackMessage("", "#error=server_error&error_description=backend+offline&provider=lovable")).toBe("The sign-in service is temporarily unavailable. Please try again after the service is restored.");
  });

  it("uses a provider-neutral message when the callback does not identify the provider", () => {
    expect(oauthCallbackMessage("?error=access_denied", "")).toContain("Account sign-in was cancelled");
  });

  it("leaves a successful token hash alone", () => {
    expect(oauthCallbackMessage("", "#access_token=private&refresh_token=private")).toBeNull();
  });

  it("does not display raw callback descriptions", () => {
    const message = oauthCallbackMessage("?error=private_failure&error_description=secret+server+detail", "");
    expect(message).not.toContain("secret");
    expect(message).toContain("could not be completed");
  });
});
