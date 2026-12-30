import { ConfirmIdInput } from "@/components/common/ConfirmIdInput";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, Loader2, ShieldCheck, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { closeOutBusinessLoyalty, forcePurgeBusiness } from "@/lib/data-management.functions";
import { Checkbox } from "@/components/ui/checkbox";
import { ALWAYS_KEPT, forceDeleteBlockReason, retentionDaysLeft, summariseDependencies, type DependencyReport } from "@/lib/deletion-rules";
import { errorMessage } from "@/lib/db";

type Props = { business: { id: string; name: string; publicId?: string | null; deletedAt?: string | null }; onClose: () => void; onDone?: () => void };

/** "Force delete permanently now": works for active businesses and inside the recovery window. Only a legal hold blocks it. */
export function ForceDeleteBusinessDialog({ business, onClose, onDone }: Props) {
  const qc = useQueryClient();
  const run = useServerFn(forcePurgeBusiness);
  const [typed, setTyped] = useState("");
  const [reason, setReason] = useState("");
  const runCloseOut = useServerFn(closeOutBusinessLoyalty);
  const [closeReason, setCloseReason] = useState("");
  const [settled, setSettled] = useState(false);
  const report = useQuery({
    queryKey: ["business-dependencies", business.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("business_dependency_report", { _business_id: business.id });
      if (error) throw error;
      return summariseDependencies((data ?? {}) as DependencyReport);
    },
    refetchInterval: 15_000,
  });
  const hold = useQuery({
    queryKey: ["legal-hold", "business", business.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("has_legal_hold", { _entity_type: "business", _entity_id: business.id });
      if (error) throw error;
      return data === true;
    },
  });
  const daysLeft = business.deletedAt ? retentionDaysLeft(business.deletedAt, new Date()) : null;
  const protectedRows = report.data?.protectedRows ?? [];
  const blocked = protectedRows.length ? "Customers still hold loyalty items, so this business can only be archived." : forceDeleteBlockReason({ legalHold: hold.data === true, reason, typed, expected: business.id });
  const mut = useMutation({
    mutationFn: () => run({ data: { businessId: business.id, confirm: typed.trim(), reason: reason.trim() } }),
    onSuccess: (r) => {
      for (const key of ["recovery-center", "admin-businesses", "deleted-businesses", "data-management"]) void qc.invalidateQueries({ queryKey: [key] });
      const notice = `Reference ${r.reference}. ${r.qrRetired} QR code(s) retired, ${r.aiKeysRevoked + r.credentialsRevoked} credential(s) revoked, ${r.aiLogsCleared} AI log(s) cleared, ${r.filesRemoved} file(s) confirmed removed.`;
      if (r.verified && r.hrAndReceiptCleanupVerified && r.designAssetsCleanupVerified) {
        toast.success(`Business deletion verified — HR, receipts, and Design Studio files checked. ${notice} Backup copies follow the configured retention schedule.`);
      } else {
        toast.warning(`Deletion was processed, but completion could not be fully verified. ${notice} Do not repeat deletion; check the deletion record and remaining files first.`);
      }
      if (r.filesLeft) toast.error(`${r.filesLeft} known file(s) could not be removed.`);
      if (!r.hrAndReceiptCleanupVerified) toast.warning("HR and receipt cleanup is incomplete or could not be checked.");
      if (!r.designAssetsCleanupVerified) toast.warning("Design Studio files could not be fully verified or erased. Check the design-assets bucket for this business ID.");
      onDone?.();
      onClose();
    },
    onError: (e) => { toast.error(errorMessage(e)); void report.refetch(); },
  });
  const closeOut = useMutation({
    mutationFn: () => runCloseOut({ data: { businessId: business.id, confirm: typed.trim(), reason: closeReason.trim() } }),
    onSuccess: (r) => {
      toast.success(`Closed out ${r.stampCards} stamp card(s), ${r.balanceCards} balance card(s), ${r.visitPacks} visit pack(s), ${r.vouchers} voucher(s) and ${r.pointsEntries} points entr${r.pointsEntries === 1 ? "y" : "ies"}. Full copies are kept in closed-out records.`);
      setSettled(false);
      void report.refetch();
    },
    onError: (e) => { toast.error(errorMessage(e)); void report.refetch(); },
  });
  const closeBlocked = !business.deletedAt ? "Move the business to Deleted items first." : closeReason.trim().length < 3 ? "Give a reason." : !settled ? "Confirm the customers' benefits are settled." : typed.trim() !== business.id ? "Type the business ID below." : null;
  const s = report.data;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Force delete {business.name || `#${business.id}`} permanently now?</DialogTitle>
          <DialogDescription>
            This skips the recovery window{daysLeft ? ` (${daysLeft} days left)` : ""} and cannot be undone. Reviews, staff, customers, files, settings, API keys, integrations and AI activity are removed.
          </DialogDescription>
        </DialogHeader>
        {hold.data && (
          <p className="flex gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"><AlertTriangle className="size-4 shrink-0" /> This business is on a legal hold. Release it in Data Management before deleting.</p>
        )}
        {report.isLoading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Checking linked records…</p>
        ) : report.error ? (
          <p className="text-sm text-destructive">Could not load linked records: {errorMessage(report.error)}</p>
        ) : s ? (
          <div className="min-w-0 max-w-full space-y-2 rounded-xl border p-3 text-sm">
            {protectedRows.length > 0 && (
              <p role="alert" className="flex gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-2 text-destructive"><AlertTriangle className="size-4 shrink-0" /> Permanent deletion is blocked: customers still hold {protectedRows.map((r) => `${r.count} ${r.label.toLowerCase()}`).join(", ")}. Deleting would wipe their balances and history. Keep it archived in Deleted items, or close out the customer items below once they are settled.</p>
            )}
            {protectedRows.length > 0 && (
              <div className="min-w-0 max-w-full space-y-2 rounded-lg border p-2">
                <p className="font-medium">Close out customer loyalty items</p>
                <p className="text-xs text-muted-foreground">Use this only after each customer's balance or benefit has been settled (refunded, honoured or agreed). A full copy of every card, balance, customer name and phone, transaction history and wallet pass ID is kept permanently in closed-out records that only the main admin can read. Then the cards stop working and permanent deletion can go ahead.</p>
                {!business.deletedAt ? (
                  <p className="text-xs text-destructive">Move the business to Deleted items first, then open Force delete from Deleted items.</p>
                ) : (
                  <>
                    <Label htmlFor="closeout-reason">How were the customers settled?</Label>
                    <Textarea id="closeout-reason" rows={2} maxLength={500} value={closeReason} onChange={(e) => setCloseReason(e.target.value)} placeholder="e.g. Gift card balance refunded in cash on 14 Dec" />
                    <label className="flex items-start gap-2 text-xs"><Checkbox checked={settled} onCheckedChange={(v) => setSettled(v === true)} aria-label="Customer benefits are settled" /> I confirm these customers' balances and benefits have been settled. Their cards will stop working.</label>
                    <Button type="button" variant="outline" size="sm" className="min-w-0 w-full max-w-full py-2" disabled={!!closeBlocked || closeOut.isPending} title={closeBlocked ?? undefined} onClick={() => closeOut.mutate()}>
                      {closeOut.isPending ? <Loader2 className="animate-spin" /> : <ShieldCheck />} Close out customer loyalty items
                    </Button>
                    {closeBlocked && <p className="text-xs text-muted-foreground">{closeBlocked}</p>}
                  </>
                )}
              </div>
            )}
            <ul aria-label="Linked records" className="grid max-h-64 grid-cols-1 gap-x-4 gap-y-1 overflow-y-auto sm:grid-cols-2">
              {s.all.map((r) => <li key={r.key} className="flex justify-between gap-2"><span className={r.count ? "text-muted-foreground" : "text-muted-foreground/60"}>{r.label}</span><span className={r.count ? "font-medium" : "text-muted-foreground/60"}>{r.count}</span></li>)}
            </ul>
            {s.financial.length > 0 && (
              <p className="flex gap-2 text-xs"><AlertTriangle className="size-4 shrink-0 text-destructive" /> It has money records ({s.financial.map((r) => r.label.toLowerCase()).join(", ")}). Export anything needed for tax before deleting.</p>
            )}
            <p className="flex gap-2 text-xs text-muted-foreground"><ShieldCheck className="size-4 shrink-0" /> Always kept: {ALWAYS_KEPT.join(", ").toLowerCase()}. Printed QR codes become retired codes. ID {business.id}{business.publicId ? ` and ${business.publicId}` : ""} are never reused.</p>
          </div>
        ) : null}
        <div className="min-w-0 max-w-full space-y-1.5">
          <Label htmlFor="force-reason">Reason (kept in the deletion record)</Label>
          <Textarea id="force-reason" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Owner asked for immediate erasure" />
        </div>
        <ConfirmIdInput id="force-confirm" expected={business.id} value={typed} onChange={setTyped} label="To confirm, enter the business ID:" />
        <DialogFooter>
          <Button type="button" variant="ghost" className="min-w-0 max-w-full" onClick={onClose}>Cancel</Button>
          <Button type="button" variant="destructive" className="min-w-0 max-w-full" disabled={!!blocked || !report.data || !!report.error || hold.data === undefined || !!hold.error || hold.isLoading || mut.isPending} title={blocked ?? undefined} onClick={() => mut.mutate()}>
            {mut.isPending ? <Loader2 className="animate-spin" /> : <Trash2 />} Force delete permanently now
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
