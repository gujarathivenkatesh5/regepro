import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { saveLoyaltySourceRules } from "@/lib/loyalty-accounts.functions";
import { sourceRulesFor, sourceScale, sourceActionMessage } from "@/lib/loyalty-source";
import type { AccountProgram } from "@/lib/loyalty-accounts";

export function SourceRulesDialog({ businessId, program, currency, onClose, onSaved }: { businessId: string; program: AccountProgram; currency: string; onClose: () => void; onSaved: () => void | Promise<void> }) {
 const initial = sourceRulesFor(program.card_type, program.source_rules);
 const [enabled, setEnabled] = useState(!!initial);
 const [rate, setRate] = useState(String(initial && "points_per_unit" in initial ? initial.points_per_unit : 1));
 const [minimum, setMinimum] = useState(String(initial && "min_top_up_minor" in initial ? initial.min_top_up_minor / sourceScale(currency) : 10));
 const [bonus, setBonus] = useState(String(initial && "bonus_percent" in initial ? initial.bonus_percent : 10));
 const [rewards, setRewards] = useState(initial && "rewards" in initial ? initial.rewards.map(r => ({ title: r.title, points: String(r.points) })) : [{ title: "", points: "100" }]);
 const save = useServerFn(saveLoyaltySourceRules);
 const rules = program.card_type === "points" ? { points_per_unit: Number(rate), rewards: rewards.map(r => ({ title: r.title, points: Number(r.points) })) } : { min_top_up_minor: Math.round(Number(minimum) * sourceScale(currency)), bonus_percent: Number(bonus) };
 const parsed = sourceRulesFor(program.card_type, rules);
 const m = useMutation({ mutationFn: () => {
  if (enabled && !parsed) throw new Error("Check the rate, top-up amount and reward costs. Rewards need unique whole-point costs and a name.");
  return save({ data: { businessId, programId: program.id, rules: enabled ? parsed : null } });
 }, onSuccess: async () => { await onSaved(); toast.success("Loyalty rules saved; existing balances kept"); onClose(); }, onError: e => toast.error(sourceActionMessage(e)) });
 return <Dialog open onOpenChange={o => !o && !m.isPending && onClose()}><DialogContent className="max-h-[90dvh] overflow-y-auto"><DialogHeader><DialogTitle>Purchase & top-up rules</DialogTitle><DialogDescription>{program.name}. These rules calculate new awards only. Existing balances, manual corrections and transaction history stay unchanged. No payment is collected.</DialogDescription></DialogHeader>
 <label className="flex items-center justify-between gap-3 text-sm">Enable calculated loyalty actions<Switch aria-label="Enable calculated loyalty actions" checked={enabled} onCheckedChange={setEnabled}/></label>
 {enabled && <div className="grid gap-4">{program.card_type === "points" ? <>
 <div className="grid gap-1"><Label htmlFor="source-rate">Points per {currency} 1 spent</Label><Input id="source-rate" type="number" min={1} max={1000} step={1} value={rate} onChange={e => setRate(e.target.value)}/><p className="text-xs text-muted-foreground">The total is rounded down to whole points. Existing per-transaction platform limits still apply.</p></div>
 <h3 className="text-sm font-medium">Reward catalogue</h3>{rewards.map((r, i) => <div key={i} className="grid gap-2 rounded-xl border border-border p-3"><Label htmlFor={`source-reward-${i}`}>Reward {i + 1} name</Label><Input id={`source-reward-${i}`} maxLength={60} value={r.title} onChange={e => setRewards(rewards.map((v, j) => j === i ? { ...v, title: e.target.value } : v))}/><Label htmlFor={`source-cost-${i}`}>Reward {i + 1} points</Label><Input id={`source-cost-${i}`} type="number" min={1} max={1000000} step={1} value={r.points} onChange={e => setRewards(rewards.map((v, j) => j === i ? { ...v, points: e.target.value } : v))}/><Button variant="ghost" size="sm" disabled={rewards.length === 1} onClick={() => setRewards(rewards.filter((_, j) => j !== i))}>Remove reward {i + 1}</Button></div>)}<Button variant="outline" disabled={rewards.length >= 12} onClick={() => setRewards([...rewards, { title: "", points: "" }])}>Add reward</Button>
 </> : <><div className="grid gap-1"><Label htmlFor="source-minimum">Minimum top-up ({currency})</Label><Input id="source-minimum" type="number" min={1 / sourceScale(currency)} step={1 / sourceScale(currency)} value={minimum} onChange={e => setMinimum(e.target.value)}/></div><div className="grid gap-1"><Label htmlFor="source-bonus">Top-up bonus (%)</Label><Input id="source-bonus" type="number" min={0} max={100} step={1} value={bonus} onChange={e => setBonus(e.target.value)}/><p className="text-xs text-muted-foreground">The bonus rounds down to the smallest currency unit before it is added.</p></div></>}</div>}
 <DialogFooter><Button variant="ghost" disabled={m.isPending} onClick={onClose}>Cancel</Button><Button disabled={m.isPending || (enabled && !parsed)} onClick={() => m.mutate()}>{m.isPending ? "Saving…" : "Save loyalty rules"}</Button></DialogFooter></DialogContent></Dialog>;
}
