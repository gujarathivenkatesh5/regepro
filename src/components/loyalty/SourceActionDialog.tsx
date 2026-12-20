import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { SimpleSelect } from "@/components/manage/shared";
import { actLoyaltySource } from "@/lib/loyalty-accounts.functions";
import { sourceCredit, sourceRulesFor, sourceScale, sourceActionMessage } from "@/lib/loyalty-source";
import { accountError, type AccountProgram } from "@/lib/loyalty-accounts";

export function SourceActionDialog({ code, program, currency, action, onClose, onSaved }: { code: string; program: AccountProgram; currency: string; action: "purchase" | "top_up" | "reward"; onClose: () => void; onSaved: () => Promise<void> }) {
 const [requestId] = useState(() => crypto.randomUUID());
 const [amount, setAmount] = useState(""); const [reason, setReason] = useState(""); const [rewardIndex, setRewardIndex] = useState("0");
 const rules = sourceRulesFor(program.card_type, program.source_rules);
 const minor = Math.round(Number(amount) * sourceScale(currency));
 let preview: number | null = null; let problem = "";
 try { if (action !== "reward" && rules && (program.card_type === "points" || program.card_type === "prepaid")) preview = sourceCredit(program.card_type, rules, minor, currency); } catch (e) { problem = sourceActionMessage(e); }
 const rewards = rules && "rewards" in rules ? rules.rewards : [];
 const act = useServerFn(actLoyaltySource);
 const m = useMutation({ mutationFn: () => { if (!rules) throw new Error("source_rules_unavailable"); return act({ data: { code, expectedRules: rules, action, minor: action === "reward" ? null : minor, rewardIndex: action === "reward" ? Number(rewardIndex) : null, reason, requestId } }); }, onSuccess: async () => { await onSaved(); toast.success("Loyalty transaction recorded; history kept"); onClose(); }, onError: e => { const message = sourceActionMessage(e); toast.error(message === e.message ? accountError(e) : message); } });
 const title = action === "purchase" ? "Record purchase & earn points" : action === "top_up" ? "Record prepaid top-up" : "Redeem catalogue reward";
 return <Dialog open onOpenChange={o => !o && !m.isPending && onClose()}><DialogContent><DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>The server checks this business's saved rules and available balance. This records an agreed transaction; no payment is collected.</DialogDescription></DialogHeader><div className="grid gap-3">
 {action === "reward" ? <SimpleSelect id="source-selected-reward" label="Reward" value={rewardIndex} onChange={setRewardIndex} options={rewards.map((r, i) => ({ value: String(i), label: `${r.title} · ${r.points} points` }))}/> : <><Label htmlFor="source-paid-amount">{action === "purchase" ? "Purchase amount" : "Paid top-up amount"} ({currency})</Label><Input id="source-paid-amount" type="number" min={1 / sourceScale(currency)} step={1 / sourceScale(currency)} value={amount} onChange={e => setAmount(e.target.value)}/>{preview !== null && <p className="rounded-xl bg-muted p-3 text-sm">Calculated {action === "purchase" ? "points" : "balance credit"}: {preview}{action === "top_up" ? ` ${currency}` : ""}</p>}{problem && amount && <p role="alert" className="text-sm text-destructive">{problem}</p>}</>}
 <Label htmlFor="source-action-reason">Transaction reason</Label><Input id="source-action-reason" value={reason} maxLength={220} onChange={e => setReason(e.target.value)}/><p className="text-xs text-muted-foreground">A repeated confirmation of this same attempt cannot award twice. A different purchase needs a new window.</p></div><DialogFooter><Button variant="ghost" disabled={m.isPending} onClick={onClose}>Back</Button><Button disabled={m.isPending || !rules || reason.trim().length < 3 || (action !== "reward" && (preview === null || !!problem)) || (action === "reward" && !rewards[Number(rewardIndex)])} onClick={() => m.mutate()}>{m.isPending ? "Recording…" : "Confirm loyalty transaction"}</Button></DialogFooter></DialogContent></Dialog>;
}
