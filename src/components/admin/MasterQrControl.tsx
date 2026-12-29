import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { useIsAdmin, usePlatformAccess, useSession } from "@/hooks/use-auth";
import { masterQrActionServer } from "@/lib/master-qr.functions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BusinessIdInput } from "@/components/ids/BusinessIdInput";
import { MASTER_ACTION_LABELS, masterActionsFor, protectionWarning, type MasterOutcome, type MasterQrAction, type MasterQrSource } from "@/lib/master-qr";

/**
 * Master Admin control for any QR record or batch. Activated-business protection shows as a warning
 * (Cancel / Continue anyway), never a block. Shown to the Master Admin and to admins with the override permission.
 */
export function MasterQrControl({ source, ids, linkedCount = 0, label = "Master Admin control", size = "sm", onDone }: {
  source: MasterQrSource; ids: string[]; linkedCount?: number; label?: string; size?: "sm" | "default"; onDone?: () => void;
}) {
  const { session } = useSession();
  const uid = session?.user.id;
  const isMaster = useIsAdmin(uid).data === true;
  const access = usePlatformAccess(uid).data;
  const canOverride = isMaster || !!access?.permissions?.includes("bulk.activated.override");
  const qc = useQueryClient();
  const runAction = useServerFn(masterQrActionServer);
  const [open, setOpen] = useState(false);
  const [action, setAction] = useState<MasterQrAction | null>(null);
  const [business, setBusiness] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<MasterOutcome | null>(null);
  if (!canOverride || ids.length === 0) return null;
  const actions = masterActionsFor(source, isMaster);
  const warning = action ? protectionWarning(linkedCount, action) : null;
  const isBatch = source.endsWith("_batch");

  function close() { setOpen(false); setAction(null); setBusiness(""); setReason(""); setOutcome(null); }
  async function run() {
    if (!action) return;
    if (action === "reassign" && !business) { toast.error("Enter the Business ID to reassign to"); return; }
    setBusy(true);
    try {
      const o = await runAction({
        data: {
          source,
          ids,
          action,
          reason: reason.trim(),
          ...(action === "reassign" ? { businessId: business } : {}),
        },
      });
      setOutcome(o);
      if (o.failed === 0 && o.skipped === 0) toast.success(`${MASTER_ACTION_LABELS[action].label}: ${o.processed} done`);
      else toast.warning(`${o.processed} done · ${o.failed} failed · ${o.skipped} skipped`);
      await qc.invalidateQueries();
      onDone?.();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Action failed"); }
    finally { setBusy(false); }
  }

  return (
    <>
      <Button size={size} variant="outline" onClick={() => setOpen(true)}><ShieldAlert /> {label}</Button>
      <Dialog open={open} onOpenChange={(v) => { if (!v) close(); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{label}</DialogTitle>
            <DialogDescription>{isBatch ? `${ids.length} batch${ids.length === 1 ? "" : "es"} — applies to every QR code inside.` : `${ids.length} QR record${ids.length === 1 ? "" : "s"} selected.`}</DialogDescription>
          </DialogHeader>
          {!outcome ? (
            <div className="grid gap-3">
              <div className="grid gap-1.5">
                {actions.map((a) => (
                  <button key={a} type="button" onClick={() => setAction(a)} className={`rounded-lg border p-2 text-left text-sm ${action === a ? "border-primary bg-primary/10" : "border-border"}`}>
                    <span className="font-medium">{MASTER_ACTION_LABELS[a].label}</span>
                    <span className="block text-xs text-muted-foreground">{MASTER_ACTION_LABELS[a].effect}</span>
                  </button>
                ))}
              </div>
              {action === "reassign" && <div className="grid gap-1"><Label htmlFor="master-qr-biz">Business ID to reassign to</Label><BusinessIdInput id="master-qr-biz" value={business} onResolve={setBusiness} /></div>}
              {action && <div className="grid gap-1"><Label htmlFor="master-qr-reason">Reason (optional)</Label><Textarea id="master-qr-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Recorded in the audit log" /></div>}
              {warning && (
                <div className="grid gap-1 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm" role="alert">
                  <p className="flex items-center gap-2 font-semibold text-destructive"><AlertTriangle className="size-4" /> Activated Business – Warning</p>
                  <p>{warning}</p>
                </div>
              )}
            </div>
          ) : (
            <div className="grid gap-2 text-sm">
              <p className="font-medium">{outcome.processed} done · {outcome.failed} failed · {outcome.skipped} skipped</p>
              <ul className="max-h-60 overflow-y-auto rounded-lg border border-border">
                {outcome.results.map((r) => (
                  <li key={r.id} className="border-b border-border p-2 last:border-0">
                    <span className="font-mono text-xs">{r.label ?? r.id}</span> — {r.outcome === "processed" ? "Done" : r.outcome === "skipped" ? "Skipped" : "Failed"}
                    {r.reason && <span className="block text-xs text-destructive">{r.reason}</span>}
                    {r.warning && <span className="block text-xs text-muted-foreground">{r.warning}</span>}
                  </li>
                ))}
                {outcome.results.length === 0 && <li className="p-2 text-muted-foreground">No QR codes were found to process.</li>}
              </ul>
            </div>
          )}
          <DialogFooter>
            {!outcome ? <>
              <Button variant="ghost" onClick={close}>Cancel</Button>
              <Button variant={action === "delete" ? "destructive" : "hero"} disabled={!action || busy} onClick={() => void run()}>{busy ? "Working…" : warning ? "Continue anyway" : "Continue"}</Button>
            </> : <Button onClick={close}>Close</Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
