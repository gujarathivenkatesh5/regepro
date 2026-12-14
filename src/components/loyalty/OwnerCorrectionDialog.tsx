import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { correctStampCard } from "@/lib/loyalty-corrections.functions";
import { correctionReasonProblem, correctionMessage, applyAdjustment } from "@/lib/loyalty-corrections";
import { WalletSyncControl } from "./WalletSyncControl";
import { pushWalletCard } from "@/lib/wallet.functions";
export function OwnerCorrectionDialog({ businessId, code, name, stamps, rewards, required, onClose, onSaved }: { businessId: string; code: string; name: string; stamps: number; rewards: number; required: number; onClose: () => void; onSaved: () => void }) {
  const qc = useQueryClient();
  const correct = useServerFn(correctStampCard), push = useServerFn(pushWalletCard);
  const [s, setS] = useState("-1"), [r, setR] = useState("0"), [reason, setReason] = useState("");
  const [requestId] = useState(() => crypto.randomUUID());
  const preview = applyAdjustment({ stamps, rewardsAvailable: rewards, stampsRequired: required }, Number(s), Number(r));
  const mutation = useMutation({ mutationFn: () => correct({ data: { code, stamps: Number(s), rewards: Number(r), reason, requestId } }), onSuccess: async () => {
    void qc.invalidateQueries({ queryKey: ["stamp-cards", businessId] });
    void qc.invalidateQueries({ queryKey: ["loyalty-corrections", businessId] });
    const result = await push({ data: { code } }).catch(() => ({ ok: false }));
    toast.success(result.ok ? "Correction saved" : "Correction saved. Wallet update is queued.");
    onSaved(); onClose();
  }, onError: (e) => toast.error(correctionMessage(e)) });
  return <Dialog open onOpenChange={(open) => !open && !mutation.isPending && onClose()}><DialogContent>
    <DialogHeader><DialogTitle>Correct stamps or rewards</DialogTitle><DialogDescription>{name} · {stamps} stamps · {rewards} rewards ready. History is kept; enter a negative number to remove an incorrect amount.</DialogDescription></DialogHeader>
    <div className="grid gap-3"><div className="grid grid-cols-2 gap-3">
      <div className="grid gap-1"><Label htmlFor="correct-stamps">Stamp change</Label><Input id="correct-stamps" type="number" min={-50} max={50} value={s} disabled={mutation.isPending} onChange={(e) => setS(e.target.value)} /></div>
      <div className="grid gap-1"><Label htmlFor="correct-rewards">Reward change</Label><Input id="correct-rewards" type="number" min={-10} max={10} value={r} disabled={mutation.isPending} onChange={(e) => setR(e.target.value)} /></div>
    </div><div className="grid gap-1"><Label htmlFor="correct-reason">Correction reason</Label><Input id="correct-reason" maxLength={300} value={reason} disabled={mutation.isPending} onChange={(e) => setReason(e.target.value)} /></div>
    <p className="text-sm text-muted-foreground">{preview.ok ? `After correction: ${preview.stamps} stamps and ${preview.rewardsAvailable} rewards ready.` : preview.problem}</p>
    </div><WalletSyncControl kind="card" code={code} /><DialogFooter><Button variant="ghost" disabled={mutation.isPending} onClick={onClose}>Cancel</Button><Button disabled={mutation.isPending || !preview.ok || !!correctionReasonProblem(reason)} onClick={() => mutation.mutate()}>{mutation.isPending ? "Saving…" : "Save correction"}</Button></DialogFooter>
  </DialogContent></Dialog>;
}
