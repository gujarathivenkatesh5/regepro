import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { Link2, RefreshCw, Unplug, ExternalLink, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { listOwnerConnections, startOwnerOAuth, completeOwnerOAuth, selectOwnerAccount, disconnectOwnerAccount, refreshOwnerAccounts } from '@/lib/social/functions';
import { socialProvider, type SocialProvider } from '@/lib/social/providers';
import { connectionState, CONNECTION_MESSAGES } from '@/lib/social/connection-status';

function waitForConsent(popup:Window,origin:string,provider:SocialProvider):Promise<{state:string;code:string}> {
 return new Promise((resolve,reject)=>{
  const cleanup=()=>{window.removeEventListener('message',message);window.clearInterval(poll);window.clearTimeout(timeout);};
  const message=(event:MessageEvent)=>{if(event.source!==popup || event.origin!==origin || event.data?.type!=='ownerOAuthResult' || event.data?.provider!==provider)return;
   cleanup();if(typeof event.data?.code==='string' && typeof event.data?.state==='string')resolve({code:event.data.code,state:event.data.state});else reject(new Error('Authorization was declined or did not return a code.'));};
  window.addEventListener('message',message);const poll=window.setInterval(()=>{if(popup.closed){cleanup();reject(new Error('Authorization window closed.'));}},500);
  const timeout=window.setTimeout(()=>{cleanup();popup.close();reject(new Error('Authorization expired. Try again.'));},600_000);
 });
}
export function OwnerConnections({businessId}:{businessId:string}) {
 const qc=useQueryClient();
 const list=useServerFn(listOwnerConnections);const start=useServerFn(startOwnerOAuth);const complete=useServerFn(completeOwnerOAuth);const select=useServerFn(selectOwnerAccount);const disconnect=useServerFn(disconnectOwnerAccount);const refresh=useServerFn(refreshOwnerAccounts);
 const [busy,setBusy]=useState<string|null>(null);
 const query=useQuery({queryKey:['owner-social-connections',businessId],queryFn:()=>list({data:{businessId}})});
 async function connect(provider:SocialProvider){const popup=window.open('about:blank',`owner-oauth-${provider}`,'width=620,height=760');if(!popup){toast.error('Allow popups to connect your account.');return;}setBusy(provider);
  try{const result=await start({data:{businessId,provider}});const waiting=waitForConsent(popup,result.callbackOrigin,provider);popup.location.href=result.authorizationUrl;const code=await waiting;await complete({data:{businessId,provider,...code}});await query.refetch();if(provider==='google_profile')await qc.invalidateQueries({queryKey:['google-status',businessId]});toast.success('Account authorized. Select its Page, channel, board or location.');}
  catch(error){popup.close();toast.error(error instanceof Error ? error.message:'Could not connect account.');}finally{setBusy(null);}
 }
 async function action(provider:SocialProvider,kind:'refresh'|'disconnect'|'select',accountId=''){
  if(kind==='disconnect' && !window.confirm('Disconnect this account from this business? Remove app access in the provider settings if you also want to revoke its provider grant.'))return;
  setBusy(provider);try{if(kind==='refresh')await refresh({data:{businessId,provider}});else if(kind==='disconnect')await disconnect({data:{businessId,provider}});else await select({data:{businessId,provider,accountId}});await query.refetch();if(provider==='google_profile')await qc.invalidateQueries({queryKey:['google-status',businessId]});toast.success(kind==='disconnect' ? 'Disconnected from this business. Provider app access can be removed in its settings.' : kind==='refresh' ? 'Account list refreshed.':'Account selection saved.');}catch(error){toast.error(error instanceof Error ? error.message:'Account action failed.');}finally{setBusy(null);}
 }
 if(query.isPending)return <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin"/>Loading connected accounts…</p>;
 if(query.error)return <div className="space-y-2"><p role="alert" className="text-sm text-destructive">{query.error.message}</p><Button variant="outline" onClick={()=>void query.refetch()}><RefreshCw/>Retry</Button></div>;
 return <section className="min-w-0 space-y-4"><h2 className="text-lg font-semibold">Connected accounts</h2>
 <ul className="grid min-w-0 gap-3 md:grid-cols-2">{query.data.providers.map(provider=>{
  const connection=query.data.connections.find(c=>c.provider===provider.provider);const loading=busy===provider.provider;const expired=!!connection?.expiresAt && Date.parse(connection.expiresAt)<=Date.now();const state=connectionState({transport:provider.transport,appReady:provider.ready,requiredScopes:socialProvider(provider.provider).scopes,connection:connection ? {expiresAt:connection.expiresAt,status:connection.status,error:connection.error,scopes:connection.scopes,selectedAccount:connection.selectedAccount,assetCount:connection.assets.length}:null});
  return <li key={provider.provider} className="min-w-0 space-y-3 rounded-md border border-border p-4">
   <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-medium">{provider.name}</h3><Badge variant={connection && !expired ? 'secondary':'outline'}>{connection ? expired ? 'Access expired':connection.selectedAccount ? 'Account selected':'Authorized — select account':provider.ready ? 'Ready to connect':'Awaiting Master Admin setup'}</Badge></div>
   <p className={state==='ready' ? 'text-sm text-muted-foreground':'text-sm'}>{CONNECTION_MESSAGES[state]}</p>{!provider.ready && !connection && <p className="text-xs text-muted-foreground">{provider.approval}</p>}
   {connection && <><p className="break-words text-sm">{connection.name}</p>{connection.lastSuccess && <p className="text-xs text-muted-foreground">Last checked {new Date(connection.lastSuccess).toLocaleString()}</p>}{connection.error && <p role="alert" className="text-sm text-destructive">{connection.error}</p>}
   <Select value={connection.selectedAccount || '__none'} onValueChange={id=>void action(provider.provider,'select',id)} disabled={loading || expired}><SelectTrigger aria-label={`${provider.name} account`} className="w-full"><SelectValue placeholder="Select account"/></SelectTrigger><SelectContent><SelectItem value="__none" disabled>Select account</SelectItem>{connection.assets.map(asset=><SelectItem key={asset.id} value={asset.id}>{asset.name} · {asset.kind}</SelectItem>)}</SelectContent></Select>
   {connection.assets.length===0 && <p className="text-sm text-muted-foreground">No eligible Pages, channels, boards or Google locations were returned.</p>}
   <details className="text-xs"><summary className="cursor-pointer">Granted permissions</summary><ul className="mt-2 space-y-1 break-all">{connection.scopes.map(scope=><li key={scope}>{scope}</li>)}</ul></details></>}
   <div className="flex flex-wrap gap-2">{provider.ready && <Button size="sm" disabled={!!busy} onClick={()=>void connect(provider.provider)}>{loading ? <Loader2 className="animate-spin"/>:<Link2/>}{connection ? 'Reconnect':'Connect'}</Button>}{connection && <><Button size="sm" variant="outline" disabled={!!busy} onClick={()=>void action(provider.provider,'refresh')}><RefreshCw/>Refresh</Button><Button size="sm" variant="ghost" disabled={!!busy} onClick={()=>void action(provider.provider,'disconnect')}><Unplug/>Disconnect</Button></>}<Button size="sm" variant="ghost" asChild><a href={provider.docs} target="_blank" rel="noreferrer"><ExternalLink/>Provider requirements</a></Button></div>
  </li>;
 })}</ul></section>;
}
