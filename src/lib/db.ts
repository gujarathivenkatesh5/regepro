// Untyped access to the generated client for generic module screens (table names come from config).
// Row access is still enforced by the database rules for the signed-in person.
import { supabase } from "@/integrations/supabase/client";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const db = supabase as unknown as { from: (table: string) => any; rpc: (fn: string, args?: Record<string, unknown>) => any; storage: typeof supabase.storage };

/** Readable text for a database or network error. */
export function errorMessage(e: unknown): string {
  if (!e) return "Something went wrong";
  if (typeof e === "string") {
    return sanitizeErrorText(e);
  }
  const m = (e as { message?: string }).message ?? String(e);
  return sanitizeErrorText(m);
}

function sanitizeErrorText(m: string): string {
  if (/<html[\s>]|<!doctype html|<title>[^<]*(502|503|504|413|414)|<(?:h1|center|body)[^>]*>[^<]*(?:502|503|504|413|414|bad gateway|gateway time-?out|request-uri too large)/i.test(m)) {
    if (/502|bad gateway/i.test(m)) return "The server returned a temporary gateway error (502). Please retry in a moment; large batches are automatically split.";
    if (/504|gateway time-?out/i.test(m)) return "The server timed out (504) while processing that request. Please retry in a moment.";
    if (/503|service unavailable/i.test(m)) return "The service is temporarily unavailable (503). Please retry shortly.";
    if (/414|uri too large/i.test(m)) return "That selection was too large for one request. Please refresh and try again.";
    if (/413|too large/i.test(m)) return "The uploaded payload is too large for the server.";
    return "The server returned an unexpected error page. Please try again in a moment.";
  }
  if (/row-level security|permission denied/i.test(m)) return "You don't have permission to do this. Owners can see why and request access in Settings → Access & permissions; staff should ask the business owner.";
  return m.replace(/^.*?ERROR:\s*/, "");
}
