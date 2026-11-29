/** Master Admin QR control: activated-business protection is a warning, never a block. The database re-checks everything. */
export type MasterQrSource = "bulk" | "smart" | "review" | "bulk_batch" | "smart_batch";
export type MasterQrAction = "unlink" | "reassign" | "restore" | "delete";

export const MASTER_ACTION_LABELS: Record<MasterQrAction, { label: string; effect: string }> = {
  unlink: { label: "Unlink from business", effect: "Detaches the QR from its business and returns it to unassigned inventory. The printed code stops opening that business." },
  reassign: { label: "Reassign to another business", effect: "Moves the QR to the business you choose. The printed code will open the new business." },
  restore: { label: "Restore", effect: "Brings back deleted, revoked or retired QR codes with their previous settings where possible." },
  delete: { label: "Delete permanently", effect: "Removes the QR from every list for good. Its ID is reserved forever so a printed copy never opens another business. Scan history, leads and audit history are kept." },
};

/** Review QR codes always belong to a business, so they can't be unlinked. Permanent delete is Master Admin only. */
export function masterActionsFor(source: MasterQrSource, isMaster: boolean): MasterQrAction[] {
  const all: MasterQrAction[] = source === "review" ? ["reassign", "restore", "delete"] : ["unlink", "reassign", "restore", "delete"];
  return isMaster ? all : all.filter((a) => a !== "delete");
}

/** The warning text shown before a protected action; null when nothing linked is affected. */
export function protectionWarning(linkedCount: number, action: MasterQrAction): string | null {
  if (linkedCount <= 0 && action !== "delete") return null;
  const linked = linkedCount > 0 ? `${linkedCount} selected record${linkedCount === 1 ? " is" : "s are"} linked to an activated business. ` : "";
  return `${linked}Changing or deleting it may affect business access, QR assignments, subscriptions or historical relationships.`;
}

export type MasterResult = { id: string; label: string | null; outcome: "processed" | "failed" | "skipped"; reason: string; warning?: string };
export type MasterOutcome = { processed: number; failed: number; skipped: number; results: MasterResult[] };

export function parseMasterOutcome(raw: unknown): MasterOutcome {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const list = Array.isArray(o["results"]) ? (o["results"] as Record<string, unknown>[]) : [];
  const results: MasterResult[] = list.map((r) => ({
    id: String(r["id"] ?? ""),
    label: r["label"] == null ? null : String(r["label"]),
    outcome: r["outcome"] === "processed" || r["outcome"] === "skipped" ? r["outcome"] : "failed",
    reason: String(r["reason"] ?? ""),
    ...(r["warning"] ? { warning: String(r["warning"]) } : {}),
  }));
  const count = (k: MasterResult["outcome"]) => results.filter((r) => r.outcome === k).length;
  return { processed: count("processed"), failed: count("failed"), skipped: count("skipped"), results };
}
