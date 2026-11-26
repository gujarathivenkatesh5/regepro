// A business has exactly ONE external identifier: the Business ID (`businesses.bid`, BIZ-XXXXXXXX).
// The internal row key (`businesses.id`) and record references stay hidden; they are never shown as IDs.
export type BusinessIdentifierRow = { label: string; value: string };

/** The one Business ID to display. Falls back to the internal key only for a row that has no BID yet. */
export function displayBusinessId(ids: { id: string; bid?: string | null | undefined }): string {
  return ids.bid || ids.id;
}

export function businessIdentifierRows(ids: { id: string; bid?: string | null | undefined }): BusinessIdentifierRow[] {
  return [{ label: "Business ID", value: displayBusinessId(ids) }];
}
