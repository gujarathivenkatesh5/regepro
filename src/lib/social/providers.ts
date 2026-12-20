export const SOCIAL_PROVIDER_IDS = ['google_profile', 'meta', 'instagram', 'threads', 'linkedin', 'youtube', 'tiktok', 'x', 'pinterest', 'whatsapp'] as const;
export type SocialProvider = typeof SOCIAL_PROVIDER_IDS[number];
export type ProviderDefinition = { id: SocialProvider; name: string; transport: 'direct' | 'managed' | 'unavailable'; scopes: string[]; approval: string; docs: string };
export const SOCIAL_PROVIDERS: ProviderDefinition[] = [
 { id: 'google_profile', name: 'Google Business Profile', transport: 'direct', scopes: ['https://www.googleapis.com/auth/business.manage'], approval: 'Google web application client with the Business Profile APIs enabled, approved Business Profile API quota and OAuth consent verification for customer access. Shared platform accounts are not accepted.', docs: 'https://developers.google.com/my-business/content/prereqs' },
 { id: 'meta', name: 'Facebook Pages & linked Instagram', transport: 'direct', scopes: ['pages_show_list','pages_read_engagement'], approval: 'Meta business app, approved Page permissions and Advanced Access for customer businesses.', docs: 'https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business' },
 { id: 'instagram', name: 'Instagram Login', transport: 'direct', scopes: ['instagram_business_basic'], approval: 'Meta app configured with Instagram API with Instagram Login and approved professional-account permissions.', docs: 'https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login' },
 { id: 'threads', name: 'Threads', transport: 'direct', scopes: ['threads_basic'], approval: 'Meta app with Threads API product enabled and approved threads_basic permission.', docs: 'https://developers.facebook.com/docs/threads' },
 { id: 'linkedin', name: 'LinkedIn', transport: 'direct', scopes: ['openid','profile'], approval: 'LinkedIn Developer App with "Sign In with LinkedIn using OpenID Connect" enabled; organization posting requires separate Community Management approval.', docs: 'https://www.linkedin.com/developers/apps' },
 { id: 'youtube', name: 'YouTube', transport: 'direct', scopes: ['https://www.googleapis.com/auth/youtube.readonly'], approval: 'Google web application client, YouTube Data API and OAuth consent verification for customer access.', docs: 'https://developers.google.com/youtube/data/guides/auth/server-side-web-apps' },
 { id: 'tiktok', name: 'TikTok', transport: 'direct', scopes: ['user.info.basic','video.list'], approval: 'TikTok Developer App with Login Kit and Display API enabled. Direct Post requires separate TikTok audit approval.', docs: 'https://developers.tiktok.com/apps/' },
 { id: 'x', name: 'X', transport: 'direct', scopes: ['users.read','tweet.read','offline.access'], approval: 'X Developer App with OAuth 2.0 User Authentication enabled and an eligible X API plan.', docs: 'https://developer.x.com/en/portal/dashboard' },
 { id: 'pinterest', name: 'Pinterest', transport: 'direct', scopes: ['user_accounts:read','boards:read'], approval: 'Pinterest developer application and approved access for customer accounts.', docs: 'https://developers.pinterest.com/docs/getting-started/set-up-authentication-and-authorization/' },
 { id: 'whatsapp', name: 'WhatsApp Business', transport: 'direct', scopes: ['whatsapp_business_management','whatsapp_business_messaging'], approval: 'Meta Developer App with WhatsApp Business API product, approved messaging permissions, and signed webhooks.', docs: 'https://developers.facebook.com/docs/whatsapp/embedded-signup' },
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
 try { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password && ['reviewgeniepro.app','www.reviewgeniepro.app','reviewgeniepro.in','www.reviewgeniepro.in','rudraads.lovable.app'].includes(u.hostname) && u.pathname === `/api/public/oauth/${provider}/return` && !u.search && !u.hash; } catch { return false; }
}
/** Providers whose OAuth grants carry a refresh token renewed automatically on use. */
export function autoRenews(id: SocialProvider): boolean {
  return (
    id === 'google_profile' ||
    id === 'youtube' ||
    id === 'linkedin' ||
    id === 'tiktok' ||
    id === 'x'
  );
}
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
