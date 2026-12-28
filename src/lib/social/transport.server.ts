import type { SocialProvider, SocialAsset } from './providers';
import { socialProvider, pkceChallenge } from './providers';
import { googleApiUrl, googleAccessHint, locationAssets, type GoogleLocationRow } from './google-hosts';
const isGoogle = (p: SocialProvider) => p === 'youtube' || p === 'google_profile';
const usesPkce = (p: SocialProvider) => isGoogle(p) || p === 'x' || p === 'tiktok';
const usesBasicAuth = (p: SocialProvider) => p === 'pinterest' || p === 'x';
const spaceScoped = (p: SocialProvider) => isGoogle(p) || p === 'linkedin' || p === 'x';
export type TokenBag = { access_token: string; refresh_token?: string; expires_in?: number; scope?: string; page_tokens?: Record<string,string> };
export function authEndpoints(provider: SocialProvider, version='v25.0') {
 if (provider === 'google_profile') return { authorize:'https://accounts.google.com/o/oauth2/v2/auth', token:'https://oauth2.googleapis.com/token', api:'https://mybusinessaccountmanagement.googleapis.com' };
 if (provider === 'youtube') return { authorize:'https://accounts.google.com/o/oauth2/v2/auth', token:'https://oauth2.googleapis.com/token', api:'https://www.googleapis.com/youtube/v3' };
 if ((provider === 'meta' || provider === 'whatsapp') && /^v\d{2}\.0$/.test(version)) return { authorize:`https://www.facebook.com/${version}/dialog/oauth`, token:`https://graph.facebook.com/${version}/oauth/access_token`, api:`https://graph.facebook.com/${version}` };
 if (provider === 'instagram') return { authorize:'https://www.instagram.com/oauth/authorize', token:'https://api.instagram.com/oauth/access_token', api:'https://graph.instagram.com' };
 if (provider === 'threads') return { authorize:'https://threads.net/oauth/authorize', token:'https://graph.threads.net/oauth/access_token', api:'https://graph.threads.net/v1.0' };
 if (provider === 'linkedin') return { authorize:'https://www.linkedin.com/oauth/v2/authorization', token:'https://www.linkedin.com/oauth/v2/accessToken', api:'https://api.linkedin.com/v2' };
 if (provider === 'tiktok') return { authorize:'https://www.tiktok.com/v2/auth/authorize/', token:'https://open.tiktokapis.com/v2/oauth/token/', api:'https://open.tiktokapis.com/v2' };
 if (provider === 'x') return { authorize:'https://x.com/i/oauth2/authorize', token:'https://api.x.com/2/oauth2/token', api:'https://api.x.com/2' };
 if (provider === 'pinterest') return { authorize:'https://www.pinterest.com/oauth/', token:'https://api.pinterest.com/v5/oauth/token', api:'https://api.pinterest.com/v5' };
 throw new Error('This provider does not yet have an owner-scoped transport.');
}
export async function authorizationUrl(provider: SocialProvider, app: {client_id: string;redirect_uri: string}, state: string, verifier: string, version: string) {
 const url = new URL(authEndpoints(provider,version).authorize);
 const idParam = provider === 'tiktok' ? 'client_key' : 'client_id';
 url.search = new URLSearchParams({[idParam]:app.client_id,redirect_uri:app.redirect_uri,response_type:'code',scope:socialProvider(provider).scopes.join(spaceScoped(provider) ? ' ' : ','),state}).toString();
 if (isGoogle(provider)) { url.searchParams.set('include_granted_scopes','true'); url.searchParams.set('access_type','offline'); url.searchParams.set('prompt','consent'); }
 if (usesPkce(provider)) { url.searchParams.set('code_challenge',await pkceChallenge(verifier)); url.searchParams.set('code_challenge_method','S256'); }
 return url.toString();
}
async function safeJson(response: Response, secrets: string[] = []): Promise<Record<string,unknown>> {
 const raw = await response.text(); let body: Record<string,unknown> = {};
 try { body = JSON.parse(raw) as Record<string,unknown>; } catch { if(response.ok) throw new Error('Provider returned an unreadable response.'); }
 if(!response.ok || body['error']) {
  // Never log raw provider responses: they may contain credential material.
  const error = body['error']; const message = typeof error === 'object' && error ? (error as Record<string,unknown>)['message'] : body['error_description'];
  let safe = typeof message === 'string' ? message : 'Provider access failed. Check approval and granted permissions.';
  for(const secret of secrets) if(secret) safe = safe.split(secret).join('[redacted]');
  safe = safe.replace(/(access_token|refresh_token|client_secret|code)\s*[=:]\s*[^\s&,]+/gi,'$1=[redacted]');
  throw Object.assign(new Error(`Provider request failed (${response.status}): ${safe.slice(0,300)}`), { status: response.status });
 }
 return body;
}
export async function exchangeToken(provider: SocialProvider, app: {client_id:string;redirect_uri:string}, secret: string, code: string, verifier: string, version:string): Promise<TokenBag> {
 const body = new URLSearchParams({grant_type:'authorization_code',code,redirect_uri:app.redirect_uri});
 const headers: Record<string,string> = {'Content-Type':'application/x-www-form-urlencoded'};
 if(usesBasicAuth(provider)) headers['Authorization'] = `Basic ${btoa(`${app.client_id}:${secret}`)}`;
 else if(provider === 'tiktok') { body.set('client_key',app.client_id); body.set('client_secret',secret); }
 else { body.set('client_id',app.client_id); body.set('client_secret',secret); }
 if(usesPkce(provider)) body.set('code_verifier',verifier);
 const result = await safeJson(await fetch(authEndpoints(provider,version).token,{method:'POST',headers,body,signal:AbortSignal.timeout(20_000)}),[secret,code]);
 if(typeof result['access_token'] !== 'string' || !result['access_token']) throw new Error('Provider returned no access token.');
 return {access_token:result['access_token'], ...(typeof result['refresh_token'] === 'string' ? {refresh_token:result['refresh_token']} : {}), ...(typeof result['expires_in'] === 'number' ? {expires_in:result['expires_in']} : {}), ...(typeof result['scope'] === 'string' ? {scope:result['scope']} : {})};
}
export async function refreshToken(provider: SocialProvider, app: {client_id:string}, secret:string, bag:TokenBag, version:string): Promise<TokenBag> {
 if(!bag.refresh_token || provider === 'meta' || provider === 'whatsapp' || provider === 'instagram' || provider === 'threads') throw new Error('Reconnect this account to renew access.');
 const body = new URLSearchParams({grant_type:'refresh_token',refresh_token:bag.refresh_token});
 const headers:Record<string,string> = {'Content-Type':'application/x-www-form-urlencoded'};
 if(usesBasicAuth(provider)) headers['Authorization'] = `Basic ${btoa(`${app.client_id}:${secret}`)}`;
 else if(provider === 'tiktok') { body.set('client_key',app.client_id); body.set('client_secret',secret); }
 else {body.set('client_id',app.client_id);body.set('client_secret',secret);}
 const response = await safeJson(await fetch(authEndpoints(provider,version).token,{method:'POST',headers,body,signal:AbortSignal.timeout(20_000)}),[secret,bag.refresh_token]);
 if(typeof response['access_token'] !== 'string') throw new Error('Reconnect this account to renew access.');
 return {...bag,access_token:response['access_token'],...(typeof response['refresh_token'] === 'string' ? {refresh_token:response['refresh_token']} : {}),...(typeof response['expires_in'] === 'number' ? {expires_in:response['expires_in']} : {})};
}
export async function discoverAssets(provider: SocialProvider, bag:TokenBag, version:string): Promise<SocialAsset[]> {
 const base = authEndpoints(provider,version).api;
 const get = async (path:string) => safeJson(await fetch(`${base}${path}`,{headers:{Authorization:`Bearer ${bag.access_token}`},signal:AbortSignal.timeout(20_000)}),[bag.access_token]);
 const out:SocialAsset[]=[];
 if(provider === 'google_profile') return discoverGoogleLocations(bag);
 if(provider === 'youtube') {
  let page=''; for(let i=0;i<20;i++) { const result = await get(`/channels?part=snippet&mine=true&maxResults=50${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`);
   for(const item of Array.isArray(result['items']) ? result['items'] : []) { const row=item as Record<string,unknown>; const snippet=row['snippet'] as Record<string,unknown> | undefined; if(typeof row['id']==='string') out.push({id:row['id'],name:String(snippet?.['title'] ?? row['id']),kind:'channel'}); }
   page=typeof result['nextPageToken']==='string' ? result['nextPageToken'] : ''; if(!page)return out;
  }
 } else if(provider === 'meta') {
  let after=''; const tokens:Record<string,string>={};
  for(let i=0;i<20;i++) { const result=await get(`/me/accounts?fields=id,name,access_token,tasks,instagram_business_account{id,username}&limit=100${after ? `&after=${encodeURIComponent(after)}` : ''}`);
   for(const item of Array.isArray(result['data']) ? result['data'] : []) { const row=item as Record<string,unknown>; if(typeof row['id']!=='string')continue; out.push({id:row['id'],name:String(row['name'] ?? row['id']),kind:'page'}); if(typeof row['access_token']==='string')tokens[row['id']]=row['access_token']; const ig=row['instagram_business_account'] as Record<string,unknown> | undefined; if(typeof ig?.['id']==='string')out.push({id:ig['id'],name:String(ig['username'] ?? ig['id']),kind:'instagram',parentId:row['id']}); }
   const paging=result['paging'] as {next?:string;cursors?:{after?:string}}|undefined;
   if(!paging?.next){bag.page_tokens=tokens;return out;} after=paging.cursors?.after ?? ''; if(!after)throw new Error('Provider pagination was incomplete.');
  }
 } else if(provider === 'pinterest') {
  let bookmark=''; for(let i=0;i<20;i++){const result=await get(`/boards?page_size=100${bookmark ? `&bookmark=${encodeURIComponent(bookmark)}` : ''}`);
   for(const item of Array.isArray(result['items']) ? result['items'] : []){const row=item as Record<string,unknown>;if(typeof row['id']==='string')out.push({id:row['id'],name:String(row['name'] ?? row['id']),kind:'board'});}
   bookmark=typeof result['bookmark']==='string' ? result['bookmark'] : ''; if(!bookmark)return out;
  }
 } else if(provider === 'linkedin') {
  const me = await get('/userinfo');
  const sub = typeof me['sub'] === 'string' ? me['sub'] : '';
  if(sub) out.push({id:sub,name:String(me['name'] ?? sub),kind:'profile'});
  return out;
 } else if(provider === 'tiktok') {
  const res = await get('/user/info/?fields=open_id,display_name');
  const data = res['data'] as { user?: { open_id?: unknown; display_name?: unknown } } | undefined;
  const openId = typeof data?.user?.open_id === 'string' ? data.user.open_id : '';
  if(openId) out.push({id:openId,name:String(data?.user?.display_name ?? openId),kind:'account'});
  return out;
 } else if(provider === 'x') {
  const res = await get('/users/me');
  const user = res['data'] as { id?: unknown; name?: unknown; username?: unknown } | undefined;
  const id = typeof user?.id === 'string' ? user.id : '';
  if(id) out.push({id,name:String(user?.name ?? user?.username ?? id),kind:'account'});
  return out;
 } else if(provider === 'instagram') {
  const me = await get('/me?fields=user_id,username');
  const id = typeof me['user_id'] === 'string' ? me['user_id'] : typeof me['id'] === 'string' ? me['id'] : '';
  if(id) out.push({id,name:String(me['username'] ?? id),kind:'instagram'});
  return out;
 } else if(provider === 'threads') {
  const me = await get('/me?fields=id,username');
  const id = typeof me['id'] === 'string' ? me['id'] : '';
  if(id) out.push({id,name:String(me['username'] ?? id),kind:'threads'});
  return out;
 } else if(provider === 'whatsapp') {
  const res = await get('/me/businesses?fields=id,name,owned_whatsapp_business_accounts{id,name}');
  for(const biz of Array.isArray(res['data']) ? res['data'] : []) {
   const b = biz as { id?: unknown; owned_whatsapp_business_accounts?: { data?: { id?: unknown; name?: unknown }[] } };
   const bizId = typeof b.id === 'string' ? b.id : undefined;
   for(const w of b.owned_whatsapp_business_accounts?.data ?? []) {
    if(typeof w.id === 'string') out.push({id:w.id,name:String(w.name ?? w.id),kind:'whatsapp_business',...(bizId ? {parentId:bizId} : {})});
   }
  }
  return out;
 }
 throw new Error('Account discovery exceeded its safe page limit; no partial account list was saved.');
}

/** Calls a Business Profile API with the business's own Google token; adds a plain hint for approval/setup errors. */
export async function ownerGoogleFetch<T>(accessToken: string, path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
 const response = await fetch(googleApiUrl(path), { method: init.method ?? 'GET', headers: { Authorization: `Bearer ${accessToken}`, ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}), signal: AbortSignal.timeout(20_000) });
 try { return await safeJson(response, [accessToken]) as T; }
 catch (error) {
  const message = error instanceof Error ? error.message : '';
  const status = (error as { status?: number } | null)?.status ?? response.status;
  const hint = googleAccessHint(status, message);
  throw Object.assign(new Error(hint ? `${hint} (${message.slice(0, 200)})` : message), { status });
 }
}
async function discoverGoogleLocations(bag: TokenBag): Promise<SocialAsset[]> {
 const out: SocialAsset[] = []; const seen = new Set<string>(); let accPage = '';
 for (let i = 0; i < 10; i++) {
  const acc = await ownerGoogleFetch<{ accounts?: { name?: unknown }[]; nextPageToken?: unknown }>(bag.access_token, `/account_management/v1/accounts?pageSize=20${accPage ? `&pageToken=${encodeURIComponent(accPage)}` : ''}`);
  for (const account of acc.accounts ?? []) {
   if (typeof account.name !== 'string') continue;
   let locPage = ''; let finished = false;
   for (let j = 0; j < 20; j++) {
    const loc = await ownerGoogleFetch<{ locations?: GoogleLocationRow[]; nextPageToken?: unknown }>(bag.access_token, `/business_information/v1/${account.name}/locations?readMask=name,title,storefrontAddress&pageSize=100${locPage ? `&pageToken=${encodeURIComponent(locPage)}` : ''}`);
    out.push(...locationAssets(account, loc.locations ?? [], seen));
    locPage = typeof loc.nextPageToken === 'string' ? loc.nextPageToken : '';
    if (!locPage) { finished = true; break; }
   }
   if (!finished) throw new Error('Account discovery exceeded its safe page limit; no partial account list was saved.');
  }
  accPage = typeof acc.nextPageToken === 'string' ? acc.nextPageToken : '';
  if (!accPage) return out;
 }
 throw new Error('Account discovery exceeded its safe page limit; no partial account list was saved.');
}
