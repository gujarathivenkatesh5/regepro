// Pure API error classification, secret redaction, retry safety, and quota threshold rules.
// Tests: src/test/api-diagnostics.test.ts.

export const API_ERROR_CATEGORIES = [
  "auth",
  "invalid_credentials",
  "oauth_failure",
  "token_refresh_failure",
  "permission_scope",
  "invalid_endpoint",
  "rate_limit",
  "quota_exceeded",
  "network_failure",
  "timeout",
  "invalid_payload",
  "invalid_response",
  "provider_unavailable",
  "webhook_failure",
  "config_db_error",
] as const;

export type ApiErrorCategory = (typeof API_ERROR_CATEGORIES)[number];

export const ERROR_CATEGORY_META: Record<
  ApiErrorCategory,
  { label: string; action: string; transient: boolean }
> = {
  auth: {
    label: "Authentication error",
    action: "Check API authentication headers and verify credentials are active.",
    transient: false,
  },
  invalid_credentials: {
    label: "Invalid or expired credentials",
    action: "Rotate or re-enter the API key/client secret and run Test connection.",
    transient: false,
  },
  oauth_failure: {
    label: "OAuth authorization failure",
    action: "Re-authorize the OAuth connection and confirm redirect URI matches exactly.",
    transient: false,
  },
  token_refresh_failure: {
    label: "Token refresh failure",
    action: "Disconnect and reconnect the account to obtain a fresh refresh token.",
    transient: false,
  },
  permission_scope: {
    label: "Permission / scope error",
    action: "Grant the required API scopes or enable the API in the provider console.",
    transient: false,
  },
  invalid_endpoint: {
    label: "Invalid API endpoint",
    action: "Verify the configured base URL / endpoint path matches provider docs.",
    transient: false,
  },
  rate_limit: {
    label: "Rate-limit exceeded",
    action: "Reduce burst concurrency or retry with exponential backoff.",
    transient: true,
  },
  quota_exceeded: {
    label: "Quota exceeded",
    action: "Increase provider quota or update your configured API usage limit.",
    transient: false,
  },
  network_failure: {
    label: "Network / connection failure",
    action: "Check DNS/firewall connectivity to the provider and retry.",
    transient: true,
  },
  timeout: {
    label: "Request timeout",
    action: "Verify provider latency and check idempotency before replaying.",
    transient: false,
  },
  invalid_payload: {
    label: "Invalid request payload",
    action: "Validate required fields and payload schema before resending.",
    transient: false,
  },
  invalid_response: {
    label: "Invalid response format",
    action: "Inspect provider API version compatibility and response parsing.",
    transient: false,
  },
  provider_unavailable: {
    label: "Provider unavailable",
    action: "Provider returned 5xx or is down; retry after backoff once healthy.",
    transient: true,
  },
  webhook_failure: {
    label: "Webhook delivery failure",
    action: "Confirm target HTTPS endpoint responds 2xx and signature secret matches.",
    transient: true,
  },
  config_db_error: {
    label: "Configuration / DB error",
    action: "Review saved integration settings and database logs.",
    transient: false,
  },
};

/** Redacts API keys, Bearer tokens, Basic auth headers, and secret query parameters from text. */
export function redactSecrets(input: string): string {
  return String(input ?? "")
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer [REDACTED]")
    .replace(/Basic\s+[A-Za-z0-9+/=]{8,}/gi, "Basic [REDACTED]")
    .replace(/\b(sk|pk|rk|AIza|ghp|xox[baprs])[-_A-Za-z0-9]{12,}/g, "[REDACTED_KEY]")
    .replace(
      /((?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|secret)=)[^&\s"']+/gi,
      "$1[REDACTED]",
    )
    .slice(0, 2000);
}

/** Classifies any HTTP status code and error message into one of the 15 canonical categories. */
export function classifyApiError(
  statusCode: number | null | undefined,
  rawMessage: string,
): { category: ApiErrorCategory; action: string; message: string } {
  const safe = redactSecrets(rawMessage || "Request failed");
  const m = safe.toLowerCase();

  let category: ApiErrorCategory = "config_db_error";
  if (m.includes("webhook")) category = "webhook_failure";
  else if (m.includes("refresh") && m.includes("token")) category = "token_refresh_failure";
  else if (m.includes("oauth") || m.includes("redirect_uri")) category = "oauth_failure";
  else if (
    m.includes("timeout") ||
    m.includes("timed out") ||
    m.includes("aborted") ||
    statusCode === 408 ||
    statusCode === 504
  )
    category = "timeout";
  else if (statusCode === 429 || m.includes("rate limit") || m.includes("too many requests"))
    category = "rate_limit";
  else if (m.includes("quota") || m.includes("billing") || m.includes("insufficient_quota"))
    category = "quota_exceeded";
  else if (
    statusCode === 403 ||
    m.includes("scope") ||
    m.includes("permission") ||
    m.includes("service_disabled")
  )
    category = "permission_scope";
  else if (
    statusCode === 401 ||
    m.includes("invalid api key") ||
    m.includes("expired") ||
    m.includes("unauthorized")
  )
    category = "invalid_credentials";
  else if (
    statusCode === 404 ||
    m.includes("not found") ||
    m.includes("invalid url") ||
    m.includes("invalid endpoint")
  )
    category = "invalid_endpoint";
  else if (
    statusCode === 400 ||
    statusCode === 422 ||
    m.includes("invalid payload") ||
    m.includes("validation")
  )
    category = "invalid_payload";
  else if (m.includes("json") || m.includes("unexpected token") || m.includes("invalid response"))
    category = "invalid_response";
  else if (
    m.includes("econnrefused") ||
    m.includes("enotfound") ||
    m.includes("network") ||
    m.includes("fetch failed")
  )
    category = "network_failure";
  else if (statusCode != null && statusCode >= 500) category = "provider_unavailable";
  else if (m.includes("auth")) category = "auth";

  return {
    category,
    action: ERROR_CATEGORY_META[category].action,
    message: safe,
  };
}

/** Strict safety check: never auto-retry non-idempotent operations or ambiguous timeouts. */
export function canSafelyRetry(
  category: ApiErrorCategory,
  isIdempotent: boolean,
  attemptCount: number,
  maxAttempts: number,
): boolean {
  if (!isIdempotent) return false;
  if (attemptCount >= maxAttempts) return false;
  return ERROR_CATEGORY_META[category].transient;
}

export function quotaStatus(
  used: number,
  limit: number | null | undefined,
  warningPct = 80,
): "ok" | "warning" | "exceeded" | "unlimited" {
  if (limit == null || limit <= 0) return "unlimited";
  if (used >= limit) return "exceeded";
  if ((used / limit) * 100 >= warningPct) return "warning";
  return "ok";
}
