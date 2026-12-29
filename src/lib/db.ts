// Untyped access to the generated client for generic module screens (table names come from config).
// Row access is still enforced by the database rules for the signed-in person.
import { supabase } from "@/integrations/supabase/client";
import { sanitizeErrorText } from "@/lib/db-errors";

export { sanitizeErrorText };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const db = supabase as unknown as { from: (table: string) => any; rpc: (fn: string, args?: Record<string, unknown>) => any; storage: typeof supabase.storage };

/** Readable text for a database, server, or network error. Strips raw HTML gateway pages (Nginx/Cloudflare 502/503/504/413/414). */
export function errorMessage(e: unknown): string {
  if (!e) return "Something went wrong";
  if (typeof e === "string") {
    return sanitizeErrorText(e);
  }
  const m = (e as { message?: string }).message ?? String(e);
  return sanitizeErrorText(m);
}
