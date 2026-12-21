import {afterEach,describe,expect,it,vi} from 'vitest';
import {canUseOwnerConnection,providerReady,validCallback,oauthHash,pkceChallenge,SOCIAL_PROVIDERS,OAUTH_PROVIDER_FIELDS} from '@/lib/social/providers';
import {CREDENTIAL_PROVIDERS,PROVIDER_FORM_SPECS} from '@/lib/dev-shortcuts';
import {authorizationUrl,discoverAssets,exchangeToken} from '@/lib/social/transport.server';
import {gbpFetch,googleConnected} from '@/lib/google.server';
afterEach(()=>vi.unstubAllGlobals());
describe('business-owner OAuth rules',()=>{
 it('Master Admin cannot authorize customer accounts',()=>{expect(canUseOwnerConnection(true,true)).toBe(false);});
 it('account administrators require business permission',()=>{expect(canUseOwnerConnection(false,false)).toBe(false);expect(canUseOwnerConnection(false,true)).toBe(true);});
 it('unconfigured providers cannot be ready for owner consent',()=>{for(const p of SOCIAL_PROVIDERS)expect(providerReady(p.id,null)).toBe(false);});
 it('configured apps still need enabled state and approval',()=>{const app={client_id:'test-client',secrets_ciphertext:'encrypted',secrets_iv:'iv',redirect_uri:'https://reviewgeniepro.in/api/public/oauth/youtube/return',revoked_at:null,oauth_config:{enabled:true,approved:false}};expect(providerReady('youtube',app)).toBe(false);expect(providerReady('youtube',{...app,oauth_config:{enabled:true,approved:true}})).toBe(true);expect(providerReady('youtube',{...app,oauth_config:{enabled:false,approved:true}})).toBe(false);});
 it('callback cannot be redirected to another origin or provider',()=>{expect(validCallback('https://attacker.example/api/public/oauth/youtube/return','youtube')).toBe(false);expect(validCallback('https://reviewgeniepro.in/api/public/oauth/meta/return','youtube')).toBe(false);expect(validCallback('https://reviewgeniepro.in/api/public/oauth/youtube/return?next=https://attacker.example','youtube')).toBe(false);});
 it('Google shared credentials never reach the network',async()=>{const fetch=vi.fn();vi.stubGlobal('fetch',fetch);expect(googleConnected()).toBe(false);await expect(gbpFetch('/my_business/v4/accounts/1/locations/2/reviews')).rejects.toThrow('Business-owned Google authorization');expect(fetch).not.toHaveBeenCalled();});
 it('uses hashed state and the standard S256 PKCE challenge',async()=>{expect(await oauthHash('state')).toHaveLength(64);expect(await pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');const url=new URL(await authorizationUrl('youtube',{client_id:'client',redirect_uri:'https://reviewgeniepro.in/api/public/oauth/youtube/return'},'state','verifier','v25.0'));expect(url.searchParams.get('state')).toBe('state');expect(url.searchParams.get('code_challenge_method')).toBe('S256');expect(url.searchParams.get('access_type')).toBe('offline');});
 it('keeps Meta page tokens out of account projections',async()=>{vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(JSON.stringify({data:[{id:'page-1',name:'Test Page',access_token:'synthetic-page-token'}]}),{status:200})));const bag={access_token:'synthetic-test-token'};const assets=await discoverAssets('meta',bag,'v25.0');expect(assets).toEqual([{id:'page-1',name:'Test Page',kind:'page'}]);expect(JSON.stringify(assets)).not.toContain('synthetic-page-token');});
 it('follows Pinterest bookmarks instead of dropping later boards',async()=>{const fetch=vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({items:[{id:'1',name:'First'}],bookmark:'next'}))).mockResolvedValueOnce(new Response(JSON.stringify({items:[{id:'2',name:'Second'}]})));vi.stubGlobal('fetch',fetch);expect(await discoverAssets('pinterest',{access_token:'synthetic-test-token'},'v25.0')).toHaveLength(2);expect(String(fetch.mock.calls[1]?.[0])).toContain('bookmark=next');});
 it('does not retry ambiguous token exchanges',async()=>{const fetch=vi.fn().mockRejectedValue(new Error('Unknown outcome'));vi.stubGlobal('fetch',fetch);await expect(exchangeToken('youtube',{client_id:'test-client',redirect_uri:'https://reviewgeniepro.in/api/public/oauth/youtube/return'},'synthetic-secret','one-use-code','verifier','v25.0')).rejects.toThrow('Unknown outcome');expect(fetch).toHaveBeenCalledTimes(1);});
 it('enables direct owner-scoped transport for all 10 social providers',()=>{expect(SOCIAL_PROVIDERS).toHaveLength(10);for(const p of SOCIAL_PROVIDERS){expect(p.transport).toBe('direct');expect(p.scopes.length).toBeGreaterThan(0);}});
 it('builds official authorization URLs for LinkedIn, TikTok, X, Instagram, Threads, and WhatsApp',async()=>{
  const li=new URL(await authorizationUrl('linkedin',{client_id:'li-id',redirect_uri:'https://reviewgeniepro.in/api/public/oauth/linkedin/return'},'s1','v1','v25.0'));
  expect(li.hostname).toBe('www.linkedin.com');expect(li.searchParams.get('scope')).toBe('openid profile');
  const tt=new URL(await authorizationUrl('tiktok',{client_id:'tt-key',redirect_uri:'https://reviewgeniepro.in/api/public/oauth/tiktok/return'},'s2','v2','v25.0'));
  expect(tt.hostname).toBe('www.tiktok.com');expect(tt.searchParams.get('client_key')).toBe('tt-key');expect(tt.searchParams.get('code_challenge_method')).toBe('S256');
  const x=new URL(await authorizationUrl('x',{client_id:'x-id',redirect_uri:'https://reviewgeniepro.in/api/public/oauth/x/return'},'s3','v3','v25.0'));
  expect(x.hostname).toBe('x.com');expect(x.searchParams.get('code_challenge_method')).toBe('S256');
  const ig=new URL(await authorizationUrl('instagram',{client_id:'ig-id',redirect_uri:'https://reviewgeniepro.in/api/public/oauth/instagram/return'},'s4','v4','v25.0'));
  expect(ig.hostname).toBe('www.instagram.com');
  const th=new URL(await authorizationUrl('threads',{client_id:'th-id',redirect_uri:'https://reviewgeniepro.in/api/public/oauth/threads/return'},'s5','v5','v25.0'));
  expect(th.hostname).toBe('threads.net');
  const wa=new URL(await authorizationUrl('whatsapp',{client_id:'wa-id',redirect_uri:'https://reviewgeniepro.in/api/public/oauth/whatsapp/return'},'s6','v6','v25.0'));
  expect(wa.hostname).toBe('www.facebook.com');expect(wa.searchParams.get('scope')).toContain('whatsapp_business_management');
 });
 it('discovers assets for LinkedIn, TikTok, X, Instagram, Threads, and WhatsApp',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({sub:'li-1',name:'Acme'}),{status:200}))
   .mockResolvedValueOnce(new Response(JSON.stringify({data:{user:{open_id:'tt-1',display_name:'Acme TT'}}}),{status:200}))
   .mockResolvedValueOnce(new Response(JSON.stringify({data:{id:'x-1',name:'Acme X',username:'acmex'}}),{status:200}))
   .mockResolvedValueOnce(new Response(JSON.stringify({user_id:'ig-1',username:'acmeig'}),{status:200}))
   .mockResolvedValueOnce(new Response(JSON.stringify({id:'th-1',username:'acmeth'}),{status:200}))
   .mockResolvedValueOnce(new Response(JSON.stringify({data:[{id:'biz-1',owned_whatsapp_business_accounts:{data:[{id:'waba-1',name:'Acme WA'}]}}]}),{status:200})));
  expect(await discoverAssets('linkedin',{access_token:'t'},'v25.0')).toEqual([{id:'li-1',name:'Acme',kind:'profile'}]);
  expect(await discoverAssets('tiktok',{access_token:'t'},'v25.0')).toEqual([{id:'tt-1',name:'Acme TT',kind:'account'}]);
  expect(await discoverAssets('x',{access_token:'t'},'v25.0')).toEqual([{id:'x-1',name:'Acme X',kind:'account'}]);
  expect(await discoverAssets('instagram',{access_token:'t'},'v25.0')).toEqual([{id:'ig-1',name:'acmeig',kind:'instagram'}]);
  expect(await discoverAssets('threads',{access_token:'t'},'v25.0')).toEqual([{id:'th-1',name:'acmeth',kind:'threads'}]);
  expect(await discoverAssets('whatsapp',{access_token:'t'},'v25.0')).toEqual([{id:'waba-1',name:'Acme WA',kind:'whatsapp_business',parentId:'biz-1'}]);
 });
 it('defines approved per-provider input fields for every credential and OAuth provider',()=>{
  for(const p of SOCIAL_PROVIDERS){
   const f=OAUTH_PROVIDER_FIELDS[p.id];
   expect(f.idLabel.length).toBeGreaterThan(0);
   expect(f.secretLabel.length).toBeGreaterThan(0);
   expect(f.callbackLabel.length).toBeGreaterThan(0);
  }
  expect(OAUTH_PROVIDER_FIELDS.tiktok.idLabel).toContain('Client Key');
  expect(OAUTH_PROVIDER_FIELDS.meta.supportsApiVersion).toBe(true);
  expect(OAUTH_PROVIDER_FIELDS.whatsapp.supportsApiVersion).toBe(true);
  for(const p of CREDENTIAL_PROVIDERS){
   const spec=PROVIDER_FORM_SPECS[p.id];
   expect(spec,p.id).toBeDefined();
   expect(spec!.secrets.length + spec!.fields.length).toBeGreaterThan(0);
  }
  expect(PROVIDER_FORM_SPECS['google_places']!.secrets.map(s=>s.key)).toEqual(['api_key']);
  expect(PROVIDER_FORM_SPECS['stripe']!.fields.map(f=>f.key)).toContain('client_id');
  expect(PROVIDER_FORM_SPECS['whatsapp']!.fields.map(f=>f.key)).toContain('account_id');
  expect(PROVIDER_FORM_SPECS['whatsapp']!.fields.map(f=>f.key)).toContain('project_id');
 });
});
