export const SOCIAL_PROVIDER_IDS = ['google_profile', 'meta', 'instagram', 'threads', 'linkedin', 'youtube', 'tiktok', 'x', 'pinterest', 'whatsapp'] as const;
export type SocialProvider = typeof SOCIAL_PROVIDER_IDS[number];
export type ProviderDefinition = { id: SocialProvider; name: string; transport: 'direct' | 'managed' | 'unavailable'; scopes: string[]; approval: string; docs: string };
export const SOCIAL_PROVIDERS: ProviderDefinition[] = [
 { id: 'google_profile', name: 'Google Business Profile', transport: 'direct', scopes: ['https://www.googleapis.com/auth/business.manage'], approval: 'Google web application client with the Business Profile APIs enabled, approved Business Profile API quota and OAuth consent verification for customer access. Shared platform accounts are not accepted.', docs: 'https://developers.google.com/my-business/content/prereqs' },
 { id: 'meta', name: 'Facebook Pages & linked Instagram', transport: 'direct', scopes: ['pages_show_list','pages_read_engagement'], approval: 'Meta business app, approved Page permissions and Advanced Access for customer businesses.', docs: 'https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business' },
 { id: 'instagram', name: 'Instagram Login', transport: 'unavailable', scopes: [], approval: 'Separate Instagram Login adapter and approved professional-account permissions required.', docs: 'https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login' },
 { id: 'threads', name: 'Threads', transport: 'unavailable', scopes: [], approval: 'Threads application and publishing adapter required.', docs: 'https://developers.facebook.com/docs/threads' },
 { id: 'linkedin', name: 'LinkedIn', transport: 'managed', scopes: ['openid','profile'], approval: 'Configure a LinkedIn App User Connector client; organization features require separate approved products.', docs: 'https://www.linkedin.com/developers/apps' },
 { id: 'youtube', name: 'YouTube', transport: 'direct', scopes: ['https://www.googleapis.com/auth/youtube.readonly'], approval: 'Google web application client, YouTube Data API and OAuth consent verification for customer access.', docs: 'https://developers.google.com/youtube/data/guides/auth/server-side-web-apps' },
 { id: 'tiktok', name: 'TikTok', transport: 'managed', scopes: ['user.info.basic','video.list'], approval: 'Configure a TikTok App User Connector client. Direct Post requires additional approval and a posting adapter.', docs: 'https://developers.tiktok.com/apps/' },
 { id: 'x', name: 'X', transport: 'managed', scopes: ['users.read','tweet.read','offline.access'], approval: 'Configure an X App User Connector client and eligible API subscription.', docs: 'https://developer.x.com/en/portal/dashboard' },
 { id: 'pinterest', name: 'Pinterest', transport: 'direct', scopes: ['user_accounts:read','boards:read'], approval: 'Pinterest developer application and approved access for customer accounts.', docs: 'https://developers.pinterest.com/docs/getting-started/set-up-authentication-and-authorization/' },
 { id: 'whatsapp', name: 'WhatsApp Business', transport: 'unavailable', scopes: [], approval: 'Meta Embedded Signup, messaging approvals, recipient consent and signed webhook adapter required.', docs: 'https://developers.facebook.com/docs/whatsapp/embedded-signup' },
];
export function socialProvider(id: SocialProvider): ProviderDefinition {
 const provider = SOCIAL_PROVIDERS.find(p => p.id === id);
 if (!provider) throw new Error('Unknown social provider');
 return provider;
}
export type OAuthAppConfig = { enabled?: boolean; approved?: boolean; apiVersion?: string };
export function providerReady(id: SocialProvider, app: {client_id: string; secrets_ciphertext: string | null; secrets_iv: string | null; redirect_uri: string; revoked_at: string | null; oauth_config: OAuthAppConfig} | null): boolean {
 return socialProvider(id).transport === 'direct' && !!app && !app.revoked_at && !!app.client_id && !!app.secrets_ciphertext && !!app.secrets_iv && validCallback(app.redirect_uri,id) && app.oauth_config.enabled === true && app.oauth_config.approved === true;
}
export function validCallback(value: string, provider: SocialProvider): boolean {
 try { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password && ['reviewgeniepro.in','www.reviewgeniepro.in','rudraads.lovable.app'].includes(u.hostname) && u.pathname === `/api/public/oauth/${provider}/return` && !u.search && !u.hash; } catch { return false; }
}
/** Google grants carry an offline refresh token, so a short-lived access token is renewed on use, not "expired". */
export function autoRenews(id: SocialProvider): boolean { return id === 'google_profile' || id === 'youtube'; }
export function canUseOwnerConnection(isMaster: boolean, permitted: boolean): boolean { return !isMaster && permitted; }
export async function oauthHash(value: string): Promise<string> {
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),v=>v.toString(16).padStart(2,'0')).join('');
}
export function randomOAuthValue(): string { return Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join(''); }
export async function pkceChallenge(verifier: string): Promise<string> {
 const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)));
 return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
export type SocialAsset = { id: string; name: string; kind: string; parentId?: string };
