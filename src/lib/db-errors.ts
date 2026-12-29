// Turns database errors into plain messages for business users; raw details stay in the console.
type DbError = { code?: string | null; message?: string | null } | null | undefined;

const HTML_ERROR_RE =
  /<html[\s>]|<!doctype html|<!--\s*a padding to disable|<title>[^<]*(500|502|503|504|52\d|413|414|429)|<(?:h1|center|body)[^>]*>[^<]*(?:500|502|503|504|52\d|413|414|bad gateway|gateway time-?out|service unavailable|request-uri too large|internal server error|cloudflare|nginx)/i;

/** Returns a short friendly message if `m` looks like a raw HTML gateway/proxy error page, else `null`. */
export function htmlGatewayError(m: string): string | null {
  if (!HTML_ERROR_RE.test(m)) return null;
  if (/502|bad gateway/i.test(m)) return "The server returned a temporary gateway error (502). Please retry in a moment.";
  if (/504|gateway time-?out/i.test(m)) return "The request timed out on the server (504). Please retry in a moment — long operations run in smaller batches.";
  if (/503|service unavailable/i.test(m)) return "The service is temporarily unavailable (503). Please retry shortly.";
  if (/429|too many requests/i.test(m)) return "Too many requests right now (429). Please wait a moment and try again.";
  if (/414|uri too large/i.test(m)) return "That selection was too large for one request. Please refresh and try again.";
  if (/413|too large/i.test(m)) return "The uploaded payload is too large for the server.";
  if (/500|internal server error/i.test(m)) return "The server hit a temporary internal error (500). Please try again shortly.";
  return "The server returned an unexpected error page. Please try again in a moment.";
}

/** Strips raw HTML gateway/proxy pages and normalizes permission/Postgres prefixes for UI display. */
export function sanitizeErrorText(m: string): string {
  const gateway = htmlGatewayError(m);
  if (gateway) return gateway;
  if (/row-level security|permission denied/i.test(m)) {
    return "You don't have permission to do this. Owners can see why and request access in Settings → Access & permissions; staff should ask the business owner.";
  }
  return m.replace(/^.*?ERROR:\s*/, "");
}

export function friendlyDbError(error: DbError, fallback = "Something went wrong. Please try again."): string {
  if (!error) return fallback;
  const msg = error.message ?? "";
  if (typeof console !== "undefined") console.warn("[db]", error.code, msg);
  const gateway = htmlGatewayError(msg);
  if (gateway) return gateway;
  const gate = /row-level security policy "feature gate ([a-z_]+)"/.exec(msg);
  if (gate) return "This feature isn't included in your current plan. Upgrade your plan or ask the admin to turn it on.";
  if (error.code === "42501" || /row-level security|permission denied/i.test(msg)) return "You don't have permission to do this for this business.";
  if (error.code === "23505") return "That name or web address is already in use. Please choose another.";
  if (error.code === "23503") return "This item is linked to something that no longer exists. Refresh the page and try again.";
  if (error.code === "23514") return "Some details are not in the allowed format. Please check and try again.";
  return fallback;
}
