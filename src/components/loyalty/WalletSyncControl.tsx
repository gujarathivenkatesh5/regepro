import { useQuery, useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ownerWalletStatus,retryOwnerWallet } from "@/lib/owner-wallet.functions";
import { emitLiveSync } from "@/lib/live-sync";
export function WalletSyncControl({code,kind}:{code:string;kind:"card"|"pack"|"voucher"|"account"}){
 const load=useServerFn(ownerWalletStatus),retry=useServerFn(retryOwnerWallet);
 const q=useQuery({queryKey:["owner-wallet-status",kind,code],queryFn:()=>load({data:{code,kind}})});
 const m=useMutation({mutationFn:()=>retry({data:{code,kind}}),onSuccess:r=>{(r.ok?toast.success:toast.error)(r.message);emitLiveSync({domains:["loyalty","notifications"]});void q.refetch();},onError:()=>toast.error("Couldn't retry this pass. Check your loyalty permissions.")});
 return <div className="grid gap-2 rounded-xl border border-border p-3 text-sm"><p className="font-medium">Google Wallet synchronization</p>
 {q.data?<p className="text-muted-foreground">{!q.data.exists?"No Wallet pass requested yet.":q.data.failed?`Update failed · ${q.data.attempts} attempts. The recorded balance is safe.`:q.data.pending?"Update queued.":q.data.lastSynced?`Last sent ${new Date(q.data.lastSynced).toLocaleString()}.`:"Pass requested; the customer may not have saved it yet."}</p>:q.error?<p className="text-destructive">Couldn't load Wallet status.</p>:<p>Loading status…</p>}
 <Button size="sm" variant="outline" className="justify-self-start" disabled={m.isPending||!q.data?.exists} onClick={()=>m.mutate()}>{m.isPending?"Updating…":"Resynchronize Wallet pass"}</Button></div>;
}
