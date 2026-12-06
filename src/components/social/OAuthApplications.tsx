import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { Save, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { listOAuthApplications,saveOAuthApplication } from '@/lib/social/functions';
type AppRow=Awaited<ReturnType<typeof listOAuthApplications>>[number];
export function OAuthApplications(){const list=useServerFn(listOAuthApplications);const query=useQuery({queryKey:['oauth-applications'],queryFn:()=>list()});
 if(query.isPending)return <p role="status">Loading developer applications…</p>;
 if(query.error)return <div><p role="alert" className="text-destructive">{query.error.message}</p><Button onClick={()=>void query.refetch()}><RefreshCw/>Retry</Button></div>;
 return <section className="space-y-4"><h2 className="text-lg font-semibold">Platform developer applications</h2><ul className="grid min-w-0 gap-4 md:grid-cols-2">{query.data.map(app=><Application key={app.provider} app={app} changed={()=>void query.refetch()}/>)}</ul></section>;
}
function Application({app,changed}:{app:AppRow;changed:()=>void}){const save=useServerFn(saveOAuthApplication);const [clientId,setClientId]=useState(app.clientId);const [secret,setSecret]=useState('');const [enabled,setEnabled]=useState(app.enabled);const [approved,setApproved]=useState(app.approved);const [version,setVersion]=useState(app.apiVersion);const [busy,setBusy]=useState(false);
 async function submit(){setBusy(true);try{await save({data:{provider:app.provider,clientId,clientSecret:secret,redirectUri:app.redirectUri,enabled,approved,apiVersion:version}});setSecret('');changed();toast.success('Developer application saved. No customer account was connected.');}catch(error){toast.error(error instanceof Error ? error.message:'Could not save application.');}finally{setBusy(false);}}
 return <li className="min-w-0 space-y-3 rounded-md border border-border p-4"><h3 className="font-medium">{app.name}</h3><p className="text-sm text-muted-foreground">{app.approval}</p>{app.transport==='managed' ? <p className="text-sm">Configure this provider in workspace App User Connectors; its owner-consent client is not linked yet.</p> : <>
 <div className="space-y-1"><Label htmlFor={`${app.provider}-client`}>Application ID</Label><Input id={`${app.provider}-client`} value={clientId} onChange={e=>setClientId(e.target.value)} maxLength={300}/></div>
 <div className="space-y-1"><Label htmlFor={`${app.provider}-secret`}>Application secret</Label><Input id={`${app.provider}-secret`} type="password" autoComplete="new-password" value={secret} onChange={e=>setSecret(e.target.value)} placeholder={app.hasSecret ? 'Saved securely — leave blank to keep':'Enter application secret'} maxLength={4000}/></div>
 <div className="space-y-1"><Label htmlFor={`${app.provider}-callback`}>Registered callback</Label><Input id={`${app.provider}-callback`} value={app.redirectUri} readOnly className="text-xs"/></div>
 {app.provider==='meta' && <div className="space-y-1"><Label htmlFor="meta-version">Graph API version</Label><Input id="meta-version" value={version} onChange={e=>setVersion(e.target.value)}/></div>}
 <label className="flex items-center gap-2 text-sm"><Switch checked={enabled} onCheckedChange={setEnabled}/>Enable owner consent</label><label className="flex items-center gap-2 text-sm"><Switch checked={approved} onCheckedChange={setApproved}/>Required provider approval obtained</label>
 <Button size="sm" disabled={busy || !clientId.trim()} onClick={()=>void submit()}><Save/>Save application</Button></>}</li>;
}
