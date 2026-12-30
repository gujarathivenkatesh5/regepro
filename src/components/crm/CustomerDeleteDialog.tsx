import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { deleteBlocked, deleteError, deleteMessage, ITEM_ANCHOR, ITEM_LABEL, type DeletePreview } from "@/lib/customer-delete-policy";

/** Shows what deleting a customer does under the business's deletion rule; the database trigger enforces the same rule. */
export function CustomerDeleteDialog({
  businessId,
  customer,
  loyaltyHref,
  onClose,
  onDeleted,
}: {
  businessId: string;
  customer: { id: string; name: string };
  loyaltyHref?: string;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const inManage =
    typeof window !== "undefined" && window.location.pathname.startsWith("/manage/");
  const q = useQuery({
    queryKey: ["customer-delete-preview", businessId, customer.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("crm_customer_delete_preview", { _customer_id: customer.id });
      if (error) throw error;
      return data as unknown as DeletePreview;
    },
  });
  async function confirm() {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    try {
      const { error } = await supabase
        .from("customers")
        .delete()
        .eq("id", customer.id)
        .eq("business_id", businessId);
      if (error) {
        setFailure(deleteError(error));
        void q.refetch();
        return;
      }
      onDeleted();
    } catch (e) {
      setFailure(deleteError(e));
      void q.refetch();
    } finally {
      setBusy(false);
    }
  }
  const p = q.data;
  const blocked = p ? deleteBlocked(p) : true;
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{blocked && p ? `Can't delete ${customer.name} yet` : `Delete ${customer.name}?`}</DialogTitle>
          <DialogDescription>Their timeline is deleted too; enquiries and quotations are kept.</DialogDescription>
        </DialogHeader>
        {q.isLoading && <p className="text-sm text-muted-foreground">Checking loyalty cards…</p>}
        {q.error && <p role="alert" className="text-sm text-destructive">{deleteError(q.error)}</p>}
        {p && (
          <div className="grid min-w-0 max-w-full gap-3 text-sm">
            <p className={p.policy === "CASCADE_DELETE_ASSOCIATED_ACCOUNTS" || blocked ? "rounded-lg bg-destructive/10 p-3" : "rounded-lg bg-muted p-3"}>{deleteMessage(p)}</p>
            {p.active.length > 0 && (
              <div className="grid min-w-0 max-w-full gap-1">
                <p className="font-medium">Active loyalty items ({p.active.length})</p>
                <ul className="divide-y divide-border">
                  {p.active.map((i) => {
                    const kindLabel = ITEM_LABEL[i.kind] ?? i.kind;
                    const anchor = ITEM_ANCHOR[i.kind];
                    return (
                      <li key={`${i.kind}-${i.code}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-1.5">
                        <span className="min-w-0 truncate">{kindLabel} · {i.label} · {i.code}</span>
                        {loyaltyHref ? (
                          <a href={anchor ? `${loyaltyHref}#${anchor}` : loyaltyHref} className="text-primary underline" onClick={onClose}>Open</a>
                        ) : inManage && anchor ? (
                          <Link to="/manage/$businessId" params={{ businessId }} search={{ tab: "loyalty" }} hash={anchor} className="text-primary underline" onClick={onClose}>Open</Link>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        )}
        {failure && <p role="alert" className="text-sm text-destructive">{failure}</p>}
        <DialogFooter>
          <Button type="button" variant="ghost" className="min-w-0 max-w-full" disabled={busy} onClick={onClose}>Cancel</Button>
          {p && !blocked && <Button type="button" variant="destructive" className="min-w-0 max-w-full" disabled={busy} onClick={() => void confirm()}>{busy && <Loader2 className="animate-spin" />} Confirm delete</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
