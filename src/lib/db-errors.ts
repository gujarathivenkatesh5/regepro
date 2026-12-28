// Turns database errors into plain messages for business users; raw details stay in the console.
type DbError = { code?: string | null; message?: string | null } | null | undefined;

export function friendlyDbError(error: DbError, fallback = "Something went wrong. Please try again."): string {
  if (!error) return fallback;
  const msg = error.message ?? "";
  if (typeof console !== "undefined") console.warn("[db]", error.code, msg);
  if (/<html[\s>]|<!doctype html|<title>[^<]*(502|503|504|413|414)|<(?:h1|center|body)[^>]*>[^<]*(?:502|503|504|413|414|bad gateway|gateway time-?out|request-uri too large)/i.test(msg)) {
    if (/502|bad gateway/i.test(msg)) return "The server returned a temporary gateway error (502). Please try again in a moment.";
    if (/504|gateway time-?out/i.test(msg)) return "The server timed out (504). Please try again in a moment.";
    if (/503|service unavailable/i.test(msg)) return "The service is temporarily unavailable (503). Please try again in a moment.";
    if (/414|uri too large/i.test(msg)) return "That selection was too large for a single request. Please refresh and retry.";
    if (/413|too large/i.test(msg)) return "The uploaded payload is too large for the server.";
    return fallback;
  }
  const gate = /row-level security policy "feature gate ([a-z_]+)"/.exec(msg);
  if (gate) return "This feature isn't included in your current plan. Upgrade your plan or ask the admin to turn it on.";
  if (error.code === "42501" || /row-level security|permission denied/i.test(msg)) return "You don't have permission to do this for this business.";
  if (error.code === "23505") return "That name or web address is already in use. Please choose another.";
  if (error.code === "23503") return "This item is linked to something that no longer exists. Refresh the page and try again.";
  if (error.code === "23514") return "Some details are not in the allowed format. Please check and try again.";
  return fallback;
}
