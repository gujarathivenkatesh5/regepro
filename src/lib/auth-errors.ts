export type OAuthProvider = "google" | "lovable";

function providerLabel(provider: OAuthProvider | null) {
  if (provider === "google") return "Google";
  if (provider === "lovable") return "Lovable";
  return "Account";
}

function errorText(error: unknown) {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "";
}

/** Maps provider failures to safe, actionable copy without exposing tokens or server configuration. */
export function oauthErrorMessage(error: unknown, provider: OAuthProvider | null): string {
  const label = providerLabel(provider);
  const message = errorText(error).toLowerCase();

  if (/access_denied|cancelled|canceled|popup.*closed|closed.*popup/.test(message)) {
    return `${label} sign-in was cancelled. You can try again when you're ready.`;
  }
  if (/popup was blocked|popup.*blocked|blocked.*popup/.test(message)) {
    return `Your browser blocked the ${label} sign-in window. Allow pop-ups for this site, then try again.`;
  }
  if (/redirect_uri_mismatch|redirect_uri|redirect url|redirect.*not.*allowed/.test(message)) {
    return `The ${label} sign-in return address was not accepted. Open ReviewGeniePro from its normal website address and try again.`;
  }
  if (/unsupported provider|provider.*not.*enabled|provider.*disabled|oauth.*not.*configured/.test(message)) {
    return `${label} sign-in is not enabled right now. Please use another sign-in method.`;
  }
  if (/legacy_flow|not supported in preview/.test(message)) {
    return `Open ReviewGeniePro in a full browser tab, then try ${label} sign-in again.`;
  }
  if (/state is invalid|invalid_grant|otp_expired|auth session missing|session.*expired|code.*expired|pkce/.test(message)) {
    return `Your ${label} sign-in session expired or was invalid. Please start again.`;
  }
  if (/no tokens received|missing.*token|token.*missing/.test(message)) {
    return `${label} did not return a complete sign-in session. Please try again.`;
  }
  if (/session was not saved|session.*not.*saved/.test(message)) {
    return `${label} authenticated, but ReviewGeniePro could not save your sign-in session. Please try again.`;
  }
  if (/timed out|timeout/.test(message)) {
    return `${label} sign-in timed out. Finish in the sign-in window if it is still open, or try again.`;
  }
  if (/too many|rate.?limit|\b429\b/.test(message)) {
    return "Too many sign-in attempts. Please wait a minute and try again.";
  }
  if (/\b5\d\d\b|fetch failed|failed to fetch|networkerror|network request failed|service.*unavailable|server_error|temporarily_unavailable/.test(message)) {
    return "The sign-in service is temporarily unavailable. Please try again after the service is restored.";
  }
  return `${label} sign-in could not be completed. Please try again or use another sign-in method.`;
}

/** Reads OAuth failures returned in either the URL query or hash; successful token hashes are left untouched. */
export function oauthCallbackMessage(search: string, hash: string): string | null {
  const paramsList = [search.replace(/^\?/, ""), hash.replace(/^#/, "")]
    .filter(Boolean)
    .map((raw) => new URLSearchParams(raw));
  const requestedProvider = paramsList.map((params) => params.get("provider")).find((value) => value === "google" || value === "lovable");
  const provider: OAuthProvider | null = requestedProvider === "google" || requestedProvider === "lovable" ? requestedProvider : null;

  for (const params of paramsList) {
    const code = params.get("error_code") ?? params.get("error");
    const description = params.get("error_description") ?? "";
    if (code || description) return oauthErrorMessage([code, description].filter(Boolean).join(" "), provider);
  }
  return null;
}
