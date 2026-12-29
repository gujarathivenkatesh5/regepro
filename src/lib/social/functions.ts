import { createServerFn } from '@tanstack/react-start';
import { getRequest } from '@tanstack/react-start/server';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { BUSINESS_ID_RE } from '@/lib/business-id';
import { requirePermission } from '@/lib/perm.server';
import { SOCIAL_PROVIDER_IDS, SOCIAL_PROVIDERS, socialProvider, oauthAppReadiness, providerReady, requestOrigin, validCallback, oauthHash, randomOAuthValue, canUseOwnerConnection, autoRenews, type OAuthAppConfig, type SocialAsset, type SocialProvider } from './providers';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/integrations/supabase/types';
type Context = {supabase: SupabaseClient<Database>;userId:string};
const providerSchema=z.enum(SOCIAL_PROVIDER_IDS);
const input=z.object({businessId:z.string().regex(BUSINESS_ID_RE),provider:providerSchema});
async function ownerGate(context:Context,businessId:string) {
 const {data:master,error}=await context.supabase.rpc('has_role',{_user_id:context.userId,_role:'admin'});
 if(error)throw new Error('Could not check account access.');
 await requirePermission(context.supabase,businessId,'integrations.manage');
 if(!canUseOwnerConnection(!!master,true))throw new Error('Master Admin configures developer applications only. Sign in as the business account administrator to authorize an account.');
}
async function adminGate(context:Context) {
 const {data:master,error}=await context.supabase.rpc('has_role',{_user_id:context.userId,_role:'admin'});
 if(error || !master)throw new Error('Only Master Admin can configure platform developer applications.');
}
async function vault(){return (await import('@/integrations/supabase/client.server')).supabaseAdmin;}
async function getApp(provider:string) {
 const db=await vault();const {data,error}=await db.from('integration_credentials').select('*').eq('provider',`oauth_app_${provider}`).eq('scope','platform').is('revoked_at',null).maybeSingle();
 if(error)throw new Error('Could not load provider configuration.'); return data;
}
async function event(db:Awaited<ReturnType<typeof vault>>,id:string,userId:string,action:string,detail:NonNullable<Json>) {
 const result=await db.from('integration_credential_events').insert({credential_id:id,actor_id:userId,action,detail});
 if(result.error)throw new Error('The operation was saved, but its activity record failed. Refresh before trying again.');
}
export const listOAuthApplications=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).handler(async({context})=>{
 await adminGate(context);const db=await vault();const {data,error}=await db.from('integration_credentials').select('id,provider,client_id,redirect_uri,oauth_config,secrets_ciphertext,secrets_iv,revoked_at').like('provider','oauth_app_%').eq('scope','platform').is('revoked_at',null);
 if(error)throw new Error('Could not load developer applications.');
 return SOCIAL_PROVIDERS.map(provider=>{const row=data?.find(r=>r.provider===`oauth_app_${provider.id}`);const config=(row?.oauth_config ?? {}) as OAuthAppConfig;const readiness=oauthAppReadiness(provider.id,row ? {...row,oauth_config:config} : null);
 return {provider:provider.id,name:provider.name,transport:provider.transport,approval:provider.approval,docs:provider.docs,clientId:row?.client_id ?? '',redirectUri:row?.redirect_uri ?? `https://reviewgeniepro.in/api/public/oauth/${provider.id}/return`,hasSecret:!!row?.secrets_ciphertext,enabled:config.enabled===true,approved:config.approved===true,apiVersion:config.apiVersion ?? 'v25.0',ready:readiness.ready,missing:readiness.missing};});
});
export const saveOAuthApplication=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((value:unknown)=>z.object({provider:providerSchema,clientId:z.string().trim().min(1).max(300),clientSecret:z.string().trim().max(4000),redirectUri:z.string().max(500),enabled:z.boolean(),approved:z.boolean(),apiVersion:z.string().regex(/^v\d{2}\.0$/).default('v25.0')}).parse(value)).handler(async({data,context})=>{
 await adminGate(context);if(!validCallback(data.redirectUri,data.provider))throw new Error('Use the exact published callback address shown for this provider.');
 const db=await vault();const current=await getApp(data.provider);const {sealSecrets}=await import('@/lib/integration-credentials.server');
 if(!current && !data.clientSecret)throw new Error('Enter the developer application secret.');
 if(current && current.client_id!==data.clientId && !data.clientSecret)throw new Error('Enter the matching secret when changing the application ID.');
 const encrypted=data.clientSecret ? await sealSecrets({client_secret:data.clientSecret}) : null;
 const payload={provider:`oauth_app_${data.provider}`,scope:'platform',client_id:data.clientId,label:`${socialProvider(data.provider).name} OAuth application`.slice(0,120),redirect_uri:data.redirectUri,scopes:socialProvider(data.provider).scopes,oauth_config:{enabled:data.enabled,approved:data.approved,apiVersion:data.apiVersion},updated_at:new Date().toISOString(),...(encrypted ? {secrets_ciphertext:encrypted.ciphertext,secrets_iv:encrypted.iv,secret_hints:{}} : {})};
 const result=current ? await db.from('integration_credentials').update(payload).eq('id',current.id).select('id').single() : await db.from('integration_credentials').insert({...payload,created_by:context.userId}).select('id').single();
 if(result.error || !result.data)throw new Error('Could not save the developer application.');
 await event(db,result.data.id,context.userId,current ? 'updated':'created',{kind:'oauth_application',provider:data.provider});
 const savedReadiness=oauthAppReadiness(data.provider,{client_id:data.clientId,secrets_ciphertext:encrypted ? encrypted.ciphertext : current?.secrets_ciphertext ?? null,secrets_iv:encrypted ? encrypted.iv : current?.secrets_iv ?? null,redirect_uri:data.redirectUri,revoked_at:null,oauth_config:{enabled:data.enabled,approved:data.approved,apiVersion:data.apiVersion}});
 return {ok:true,ready:savedReadiness.ready,missing:savedReadiness.missing};
});
export const listOwnerConnections=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((value:unknown)=>z.object({businessId:z.string().regex(BUSINESS_ID_RE)}).parse(value)).handler(async({data,context})=>{
 await ownerGate(context,data.businessId);const db=await vault();const {data:rows,error}=await db.from('integration_credentials').select('id,provider,label,account_id,oauth_config,token_expires_at,status,last_success_at,last_error,scopes').eq('business_id',data.businessId).eq('scope','business').like('provider','owner_oauth_%').is('revoked_at',null);
 if(error)throw new Error('Could not load connected accounts.');
 const apps=await Promise.all(SOCIAL_PROVIDERS.map(async provider=>{const app=await getApp(provider.id);return {provider:provider.id,name:provider.name,transport:provider.transport,approval:provider.approval,docs:provider.docs,ready:providerReady(provider.id,app ? {...app,oauth_config:app.oauth_config as OAuthAppConfig} : null)};}));
 return {providers:apps,connections:(rows ?? []).map(row=>({id:row.id,provider:row.provider.replace('owner_oauth_',''),name:row.label,selectedAccount:row.account_id,assets:((row.oauth_config as {assets?:SocialAsset[]}).assets ?? []),expiresAt:autoRenews(row.provider.replace('owner_oauth_','') as SocialProvider) && row.status!=='error' ? null : row.token_expires_at,status:row.status,lastSuccess:row.last_success_at,error:row.last_error,scopes:row.scopes}))};
});
export const startOwnerOAuth=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((value:unknown)=>input.parse(value)).handler(async({data,context})=>{
 await ownerGate(context,data.businessId);const app=await getApp(data.provider);if(!app || !providerReady(data.provider,{...app,oauth_config:app.oauth_config as OAuthAppConfig}))throw new Error('This provider needs a configured, approved developer application and an owner-scoped adapter.');
 const request=getRequest();const origin=requestOrigin(request);const expectedOrigin=new URL(app.redirect_uri).origin.toLowerCase();
 if(origin!==expectedOrigin)throw new Error(`Open ${expectedOrigin} (matching the configured callback address) before connecting.`);
 const state=randomOAuthValue();const verifier=randomOAuthValue();const {sealSecrets}=await import('@/lib/integration-credentials.server');const sealed=await sealSecrets({api_key:verifier});
 if(!sealed.ciphertext || !sealed.iv)throw new Error('Could not secure authorization state.');
 const db=await vault();const {count,error:countError}=await db.from('business_oauth_sessions').select('id',{count:'exact',head:true}).eq('user_id',context.userId).eq('business_id',data.businessId).gt('expires_at',new Date().toISOString()).is('consumed_at',null);
 if(countError)throw new Error('Could not check pending authorizations.');if((count ?? 0)>=5)throw new Error('Finish an existing authorization or wait ten minutes before starting another.');
 const result=await db.from('business_oauth_sessions').insert({business_id:data.businessId,user_id:context.userId,provider:data.provider,state_hash:await oauthHash(state),verifier_ciphertext:sealed.ciphertext,verifier_iv:sealed.iv,app_id:app.id,app_updated_at:app.updated_at});
 if(result.error)throw new Error('Could not start authorization.');
 const {authorizationUrl}=await import('./transport.server');return {authorizationUrl:await authorizationUrl(data.provider,app,state,verifier,(app.oauth_config as OAuthAppConfig).apiVersion ?? 'v25.0'),callbackOrigin:new URL(app.redirect_uri).origin};
});
export const completeOwnerOAuth=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((value:unknown)=>input.extend({state:z.string().regex(/^[a-f0-9]{64}$/),code:z.string().min(1).max(4000)}).parse(value)).handler(async({data,context})=>{
 await ownerGate(context,data.businessId);const db=await vault();const app=await getApp(data.provider);
 if(!app || !providerReady(data.provider,{...app,oauth_config:app.oauth_config as OAuthAppConfig}))throw new Error('The provider configuration changed. Start a new authorization.');
 const now=new Date().toISOString();const result=await db.from('business_oauth_sessions').update({consumed_at:now}).eq('user_id',context.userId).eq('business_id',data.businessId).eq('provider',data.provider).eq('state_hash',await oauthHash(data.state)).eq('app_id',app.id).eq('app_updated_at',app.updated_at).is('consumed_at',null).gt('expires_at',now).select('verifier_ciphertext,verifier_iv').maybeSingle();
 if(result.error || !result.data)throw new Error('Authorization expired, was already used, or belongs to a different account. Start again.');
 const {openSecrets,sealSecrets}=await import('@/lib/integration-credentials.server');const verifier=(await openSecrets(result.data.verifier_ciphertext,result.data.verifier_iv)).api_key;const secret=(await openSecrets(app.secrets_ciphertext,app.secrets_iv)).client_secret;
 if(!verifier || !secret)throw new Error('Authorization configuration is incomplete.');
 const {exchangeToken,discoverAssets}=await import('./transport.server');const version=(app.oauth_config as OAuthAppConfig).apiVersion ?? 'v25.0';
 const bag=await exchangeToken(data.provider,app,secret,data.code,verifier,version);const assets=await discoverAssets(data.provider,bag,version);
 // The grant is always encrypted, including any Page-specific tokens. No token enters a response or activity record.
 const sealed=await sealSecrets({access_token:JSON.stringify(bag)});
 const {data:existing,error:existingError}=await db.from('integration_credentials').select('id,created_by').eq('business_id',data.businessId).eq('provider',`owner_oauth_${data.provider}`).is('revoked_at',null).maybeSingle();
 if(existingError)throw new Error('Could not check existing authorization.');
 if(existing && existing.created_by!==context.userId)throw new Error('Only the administrator who connected this account may replace its authorization.');
 const payload={provider:`owner_oauth_${data.provider}`,scope:'business',business_id:data.businessId,label:socialProvider(data.provider).name,client_id:app.client_id,account_id:'',secrets_ciphertext:sealed.ciphertext,secrets_iv:sealed.iv,secret_hints:{},status:'ok',last_error:'',scopes:bag.scope ? bag.scope.split(/[ ,]+/).filter(Boolean) : socialProvider(data.provider).scopes,token_expires_at:bag.expires_in ? new Date(Date.now()+bag.expires_in*1000).toISOString():null,oauth_config:{assets,appId:app.id,apiVersion:version} as unknown as NonNullable<Json>,updated_at:now,last_success_at:now,oauth_refresh_lease_until:null};
 const saved=existing ? await db.from('integration_credentials').update(payload).eq('id',existing.id).eq('created_by',context.userId).select('id').single() : await db.from('integration_credentials').insert({...payload,created_by:context.userId}).select('id').single();
 if(saved.error || !saved.data)throw new Error('Authorization completed, but saving it failed. Start a new authorization; do not resend this code.');
 await event(db,saved.data.id,context.userId,existing ? 'rotated':'created',{kind:'owner_oauth',provider:data.provider,business:data.businessId});return {ok:true,assets};
});
export const selectOwnerAccount=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((value:unknown)=>input.extend({accountId:z.string().min(1).max(200)}).parse(value)).handler(async({data,context})=>{
 await ownerGate(context,data.businessId);const db=await vault();const {data:row,error}=await db.from('integration_credentials').select('id,oauth_config,created_by').eq('business_id',data.businessId).eq('provider',`owner_oauth_${data.provider}`).is('revoked_at',null).maybeSingle();
 if(error || !row || row.created_by!==context.userId)throw new Error('This authorization belongs to another account administrator.');
 const assets=(row.oauth_config as {assets?:SocialAsset[]}).assets ?? [];const asset=assets.find(a=>a.id===data.accountId);if(!asset)throw new Error('Select an account returned by your own authorization.');
 const saved=await db.from('integration_credentials').update({account_id:asset.id,label:asset.name.slice(0,120)}).eq('id',row.id).eq('business_id',data.businessId).eq('created_by',context.userId);
 if(saved.error)throw new Error('Could not save account selection.');await event(db,row.id,context.userId,'updated',{kind:'selected_account',account:asset.id});return {ok:true};
});
export const disconnectOwnerAccount=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((value:unknown)=>input.parse(value)).handler(async({data,context})=>{
 await ownerGate(context,data.businessId);const db=await vault();const {data:row,error}=await db.from('integration_credentials').select('id,created_by').eq('business_id',data.businessId).eq('provider',`owner_oauth_${data.provider}`).is('revoked_at',null).maybeSingle();
 if(error || !row || row.created_by!==context.userId)throw new Error('Only the administrator who connected this account can disconnect it.');
 const saved=await db.from('integration_credentials').update({status:'revoked',revoked_at:new Date().toISOString(),secrets_ciphertext:null,secrets_iv:null,oauth_config:{},account_id:'',oauth_refresh_lease_until:null}).eq('id',row.id).eq('business_id',data.businessId).eq('created_by',context.userId);
 if(saved.error)throw new Error('Could not disconnect this account.');await event(db,row.id,context.userId,'revoked',{kind:'local_disconnect',business:data.businessId});return {ok:true,providerRevoked:false};
});
export const refreshOwnerAccounts=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((value:unknown)=>input.parse(value)).handler(async({data,context})=>{
 await ownerGate(context,data.businessId);const db=await vault();const app=await getApp(data.provider);
 if(!app || !providerReady(data.provider,{...app,oauth_config:app.oauth_config as OAuthAppConfig}))throw new Error('Provider access is currently disabled or awaiting configuration.');
 const now=new Date().toISOString();const lease=new Date(Date.now()+120_000).toISOString();
 const locked=await db.from('integration_credentials').update({oauth_refresh_lease_until:lease}).eq('business_id',data.businessId).eq('provider',`owner_oauth_${data.provider}`).eq('created_by',context.userId).is('revoked_at',null).or(`oauth_refresh_lease_until.is.null,oauth_refresh_lease_until.lt.${now}`).select('*').maybeSingle();
 if(locked.error || !locked.data)throw new Error('Account is unavailable or already refreshing. Wait before refreshing again.');const row=locked.data;
 try {
  if(row.client_id!==app.client_id || (row.oauth_config as {appId?:string}).appId!==app.id)throw new Error('The developer application changed. Reconnect this account.');
  const {openSecrets,sealSecrets}=await import('@/lib/integration-credentials.server');const stored=(await openSecrets(row.secrets_ciphertext,row.secrets_iv)).access_token;const secret=(await openSecrets(app.secrets_ciphertext,app.secrets_iv)).client_secret;
  if(!stored || !secret)throw new Error('Reconnect this account.');
  let bag=JSON.parse(stored) as import('./transport.server').TokenBag;
  const {refreshToken,discoverAssets}=await import('./transport.server');const version=(app.oauth_config as OAuthAppConfig).apiVersion ?? 'v25.0';
  if(row.token_expires_at && Date.parse(row.token_expires_at)<Date.now()+120_000) {
   bag=await refreshToken(data.provider,app,secret,bag,version);
   const sealed=await sealSecrets({access_token:JSON.stringify(bag)});
   const saved=await db.from('integration_credentials').update({secrets_ciphertext:sealed.ciphertext,secrets_iv:sealed.iv,token_expires_at:bag.expires_in ? new Date(Date.now()+bag.expires_in*1000).toISOString():null}).eq('id',row.id).eq('oauth_refresh_lease_until',lease);
   if(saved.error)throw new Error('Renewed access could not be saved. Reconnect before trying again.');
  }
  const prevAssets=((row.oauth_config as {assets?:SocialAsset[]}).assets ?? []);
  let assets=prevAssets;let discoverWarning='';
  try {
   const discovered=await discoverAssets(data.provider,bag,version);
   assets=discovered.length>0 || !prevAssets.length ? discovered : prevAssets;
  } catch (discoverErr) {
   const status=(discoverErr as {status?:number} | null)?.status;
   const msg=discoverErr instanceof Error ? discoverErr.message : '';
   if(status===401 || status===403 || /invalid_grant|unauthorized|revoked/i.test(msg)) throw discoverErr;
   discoverWarning='Could not refresh the full account list right now; kept your saved account.';
  }
  const sealed=await sealSecrets({access_token:JSON.stringify(bag)});
  const updated=await db.from('integration_credentials').update({secrets_ciphertext:sealed.ciphertext,secrets_iv:sealed.iv,oauth_config:{assets,appId:app.id,apiVersion:version} as unknown as NonNullable<Json>,account_id:row.account_id || '',status:'ok',last_error:discoverWarning,last_success_at:new Date().toISOString(),oauth_refresh_lease_until:null}).eq('id',row.id).eq('oauth_refresh_lease_until',lease).select('id').maybeSingle();
  if(updated.error || !updated.data)throw new Error('Account changed while refreshing. Reload its current status.');
  await event(db,row.id,context.userId,'tested',{kind:'owner_account_refresh',provider:data.provider});return {ok:true};
 }catch(error){await db.from('integration_credentials').update({oauth_refresh_lease_until:null,last_error:'Account refresh failed. Check provider access or reconnect.'}).eq('id',row.id).eq('oauth_refresh_lease_until',lease);throw error;}
});
