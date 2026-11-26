// A business carries three identifiers. Only `businesses.id` is the Business ID;
// the other two are permanent aliases that resolve to the same row and are never regenerated.
export type BusinessIdentifierKind = "business_id" | "link_code" | "record_ref";

export const BUSINESS_IDENTIFIERS: Record<BusinessIdentifierKind, { label: string; hint: string }> = {
  business_id: { label: "Business ID", hint: "The main ID. Sign-in, AI keys, reports, billing and deletion all use it." },
  link_code: { label: "QR / link code", hint: "Printed on QR codes and review links. Opens this same business." },
  record_ref: { label: "Record reference", hint: "Used in search and direct record links. Opens this same business." },
};

export type BusinessIdentifierRow = { kind: BusinessIdentifierKind; label: string; hint: string; value: string; primary: boolean };

/** Rows in display order: the Business ID first, then the aliases that exist. */
export function businessIdentifierRows(ids: { id: string; bid?: string | null; recordRef?: string | null }): BusinessIdentifierRow[] {
  const rows: BusinessIdentifierRow[] = [{ kind: "business_id", ...BUSINESS_IDENTIFIERS.business_id, value: ids.id, primary: true }];
  if (ids.bid) rows.push({ kind: "link_code", ...BUSINESS_IDENTIFIERS.link_code, value: ids.bid, primary: false });
  if (ids.recordRef) rows.push({ kind: "record_ref", ...BUSINESS_IDENTIFIERS.record_ref, value: formatRecordRef(ids.recordRef), primary: false });
  return rows;
}

/** BUSHCHSXKR → BUS-HCHSXKR (display only). */
export function formatRecordRef(ref: string): string {
  const n = ref.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return n.length > 3 ? `${n.slice(0, 3)}-${n.slice(3)}` : n;
}
