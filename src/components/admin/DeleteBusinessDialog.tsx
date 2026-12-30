import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Archive, Ban, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { RETENTION_DAYS, summariseDependencies, type DependencyReport } from "@/lib/deletion-rules";
import { ForceDeleteBusinessDialog } from "@/components/admin/ForceDeleteBusinessDialog";

type Props = { business: { id: string; name: string; account_status: string }; onClose: () => void };

/** Shows everything linked to the business, then lets the admin suspend, archive or move it to Deleted items. */
export function DeleteBusinessDialog({ business, onClose }: Props) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const [forcing, setForcing] = useState(false);
  const report = useQuery({
    queryKey: ["business-dependencies", business.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("business_dependency_report", { _business_id: business.id });
      if (error) throw error;
      return summariseDependencies((data ?? {}) as DependencyReport);
    },
  });

  const done = (msg: string) => {
    qc.invalidateQueries({ queryKey: ["admin-businesses"] });
    qc.invalidateQueries({ queryKey: ["recovery-center"] });
    toast.success(msg);
    onClose();
  };

  const setStatus = useMutation({
    mutationFn: async (status: "suspended" | "archived") => {
      const { error } = await supabase.from("businesses").update({ account_status: status }).eq("id", business.id);
      if (error) throw error;
      return status;
    },
    onSuccess: (s) => done(s === "suspended" ? "Business suspended" : "Business archived"),
    onError: (e) => toast.error(e.message),
  });

  const softDelete = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("soft_delete_business", { _business_id: business.id, _reason: reason });
      if (error) throw error;
    },
    onSuccess: () => done("Moved to Deleted items — you can restore it from there"),
    onError: (e) => toast.error(e.message),
  });

  if (forcing) return <ForceDeleteBusinessDialog business={{ id: business.id, name: business.name }} onClose={() => setForcing(false)} onDone={onClose} />;
  const busy = setStatus.isPending || softDelete.isPending;
  const s = report.data;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Remove {business.name || `business #${business.id}`}?</DialogTitle>
          <DialogDescription>Choose how. Only the last option deletes data straight away.</DialogDescription>
        </DialogHeader>

        <div className="min-w-0 max-w-full rounded-xl border p-3 text-sm">
          <p className="font-medium">Linked to this business</p>
          {report.isLoading ? (
            <p className="mt-2 flex items-center gap-2 text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Checking…</p>
          ) : report.error ? (
            <p className="mt-2 text-destructive">Could not load the report: {report.error.message}</p>
          ) : s && s.rows.length ? (
            <ul className="mt-2 grid max-h-56 grid-cols-1 gap-x-4 gap-y-1 overflow-y-auto sm:grid-cols-2">
              {s.rows.map((r) => (
                <li key={r.key} className="flex justify-between gap-2"><span className="text-muted-foreground">{r.label}</span><span className="font-medium">{r.count}</span></li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-muted-foreground">No linked records.</p>
          )}
          {s && s.printed.length > 0 && (
            <p className="mt-3 flex gap-2 text-xs"><AlertTriangle className="size-4 shrink-0 text-destructive" /> Printed QR codes or NFC chips are assigned. They will show a "not available" page and are never given to another business.</p>
          )}
        </div>

        <div className="min-w-0 max-w-full space-y-1.5">
          <Label htmlFor="del-reason">Reason (kept with the record)</Label>
          <Textarea id="del-reason" maxLength={300} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Customer closed the shop" />
        </div>

        <div className="min-w-0 max-w-full space-y-2 text-sm">
          <Button
            type="button"
            variant="glass"
            className="h-auto min-h-10 w-full items-start justify-start py-2.5 text-left [&_svg]:mt-0.5"
            disabled={busy || business.account_status === "suspended"}
            onClick={() => setStatus.mutate("suspended")}
          >
            <Ban /> <span className="min-w-0 flex-1 whitespace-normal break-words">Suspend — pause everything, keep it in the list</span>
          </Button>
          <Button
            type="button"
            variant="glass"
            className="h-auto min-h-10 w-full items-start justify-start py-2.5 text-left [&_svg]:mt-0.5"
            disabled={busy || business.account_status === "archived"}
            onClick={() => setStatus.mutate("archived")}
          >
            <Archive /> <span className="min-w-0 flex-1 whitespace-normal break-words">Archive — keep history, stop daily use</span>
          </Button>
          <Button
            type="button"
            variant="destructive"
            className="h-auto min-h-10 w-full items-start justify-start py-2.5 text-left [&_svg]:mt-0.5"
            disabled={busy}
            onClick={() => softDelete.mutate()}
          >
            {softDelete.isPending ? <Loader2 className="animate-spin" /> : <Trash2 />} <span className="min-w-0 flex-1 whitespace-normal break-words">Move to Deleted items — restore within {RETENTION_DAYS} days</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-auto min-h-10 w-full items-start justify-start border-destructive/50 py-2.5 text-left text-destructive [&_svg]:mt-0.5"
            disabled={busy}
            onClick={() => setForcing(true)}
          >
            <Trash2 /> <span className="min-w-0 flex-1 whitespace-normal break-words">Force delete permanently now — skip the {RETENTION_DAYS}-day window</span>
          </Button>
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" className="min-w-0 max-w-full" onClick={onClose}>Cancel</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
