// Untyped access to the generated client for generic module screens (table names come from config).
// Row access is still enforced by the database rules for the signed-in person.
import { supabase } from "@/integrations/supabase/client";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const db = supabase as unknown as { from: (table: string) => any; rpc: (fn: string, args?: Record<string, unknown>) => any; storage: typeof supabase.storage };

/** Readable text for a database or network error. */
export function errorMessage(e: unknown): string {
  if (!e) return "Something went wrong";
  if (typeof e === "string") return e;
  const m = (e as { message?: string }).message ?? String(e);
  if (/row-level security|permission denied/i.test(m)) return "You don't have permission to do this. Owners can see why and request access in Settings → Access & permissions; staff should ask the business owner.";
  return m.replace(/^.*?ERROR:\s*/, "");
}
