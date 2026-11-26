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
import { forcePurgeBusiness } from "@/lib/data-management.functions";
import { ALWAYS_KEPT, forceDeleteBlockReason, retentionDaysLeft, summariseDependencies, type DependencyReport } from "@/lib/deletion-rules";
import { errorMessage } from "@/lib/db";

type Props = { business: { id: string; name: string; publicId?: string | null; deletedAt?: string | null }; onClose: () => void; onDone?: () => void };

/** "Force delete permanently now": works for active businesses and inside the recovery window. Only a legal hold blocks it. */
export function ForceDeleteBusinessDialog({ business, onClose, onDone }: Props) {
  const qc = useQueryClient();
  const run = useServerFn(forcePurgeBusiness);
  const [typed, setTyped] = useState("");
  const [reason, setReason] = useState("");
  const report = useQuery({
    queryKey: ["business-dependencies", business.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("business_dependency_report", { _business_id: business.id });
      if (error) throw error;
      return summariseDependencies((data ?? {}) as DependencyReport);
    },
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
  const blocked = forceDeleteBlockReason({ legalHold: hold.data === true, reason, typed, expected: business.id });
  const mut = useMutation({
    mutationFn: () => run({ data: { businessId: business.id, confirm: typed.trim(), reason: reason.trim() } }),
    onSuccess: (r) => {
      for (const key of ["recovery-center", "admin-businesses", "deleted-businesses", "data-management"]) void qc.invalidateQueries({ queryKey: [key] });
      toast.success(`Deleted permanently${r.verified ? " and verified" : ""}. Reference ${r.reference}. ${r.qrRetired} QR code(s) retired, ${r.aiKeysRevoked + r.credentialsRevoked} credential(s) revoked, ${r.aiLogsCleared} AI log(s) cleared, ${r.filesRemoved} file(s) removed.`);
      if (r.filesLeft) toast.error(`${r.filesLeft} file(s) could not be removed from storage. Try again from storage cleanup or contact support.`);
      if (!r.verified) toast.error("The business still appears in the database. Deletion was not verified.");
      onDone?.();
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const s = report.data;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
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
          <div className="space-y-2 rounded-xl border p-3 text-sm">
            <ul className="grid grid-cols-2 gap-x-4 gap-y-1">
              {s.rows.map((r) => <li key={r.key} className="flex justify-between gap-2"><span className="text-muted-foreground">{r.label}</span><span className="font-medium">{r.count}</span></li>)}
              {!s.rows.length && <li className="text-muted-foreground">No linked records.</li>}
            </ul>
            {s.financial.length > 0 && (
              <p className="flex gap-2 text-xs"><AlertTriangle className="size-4 shrink-0 text-destructive" /> It has money records ({s.financial.map((r) => r.label.toLowerCase()).join(", ")}). Export anything needed for tax before deleting.</p>
            )}
            <p className="flex gap-2 text-xs text-muted-foreground"><ShieldCheck className="size-4 shrink-0" /> Always kept: {ALWAYS_KEPT.join(", ").toLowerCase()}. Printed QR codes become retired codes. ID {business.id}{business.publicId ? ` and ${business.publicId}` : ""} are never reused.</p>
          </div>
        ) : null}
        <div className="space-y-1.5">
          <Label htmlFor="force-reason">Reason (kept in the deletion record)</Label>
          <Textarea id="force-reason" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Owner asked for immediate erasure" />
        </div>
        <ConfirmIdInput id="force-confirm" expected={business.id} value={typed} onChange={setTyped} label="To confirm, enter the business ID:" />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="destructive" disabled={!!blocked || hold.isLoading || mut.isPending} title={blocked ?? undefined} onClick={() => mut.mutate()}>
            {mut.isPending ? <Loader2 className="animate-spin" /> : <Trash2 />} Force delete permanently now
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
