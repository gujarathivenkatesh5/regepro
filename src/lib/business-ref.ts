// Turns the one official Business ID (BIZ-XXXXXXXX) that people see and type into the hidden internal key
// that server functions and foreign keys use. Older internal numbers still resolve for backwards compatibility.
import { supabase } from "@/integrations/supabase/client";
import { BID_RE } from "@/lib/bid";
import { isBusinessId } from "@/lib/business-id";

/** Uppercases and keeps only characters a Business ID can contain ("biz-btvt2ptp " → "BIZ-BTVT2PTP"). */
export function normalizeBusinessRefInput(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 12);
}

export function isCompleteBusinessRef(value: string): boolean {
  return BID_RE.test(value) || isBusinessId(value);
}

/** Internal key for a typed Business ID, or null when nothing matches. Uses the signed-in user's own access. */
export async function resolveBusinessRef(value: string): Promise<string | null> {
  const v = normalizeBusinessRefInput(value.trim());
  if (!v) return null;
  if (BID_RE.test(v)) {
    const { data, error } = await supabase.from("businesses").select("id").eq("bid", v).maybeSingle();
    if (error) throw error;
    return data?.id ?? null;
  }
  return isBusinessId(v) ? v : null;
}

/** id → Business ID (BIZ code) for display, read with the signed-in user's own access. */
export async function fetchBusinessIdLabels(ids: string[]): Promise<Record<string, string>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return {};
  const { data, error } = await supabase.from("businesses").select("id, bid").in("id", unique);
  if (error) throw error;
  return Object.fromEntries((data ?? []).map((r) => [r.id, r.bid]));
}
