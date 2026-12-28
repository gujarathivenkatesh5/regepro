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
export type ProviderFieldLabels = {
  idLabel: string;
  idPlaceholder: string;
  secretLabel: string;
  secretPlaceholder: string;
  callbackLabel: string;
  supportsApiVersion?: boolean;
};

export const OAUTH_PROVIDER_FIELDS: Record<SocialProvider, ProviderFieldLabels> = {
  google_profile: {
    idLabel: "Google OAuth Client ID",
    idPlaceholder: "123456789-xxxx.apps.googleusercontent.com",
    secretLabel: "Google Client Secret",
    secretPlaceholder: "GOCSPX-...",
    callbackLabel: "Authorized redirect URI (add in Google Cloud Console)",
  },
  youtube: {
    idLabel: "Google OAuth Client ID",
    idPlaceholder: "123456789-xxxx.apps.googleusercontent.com",
    secretLabel: "Google Client Secret",
    secretPlaceholder: "GOCSPX-...",
    callbackLabel: "Authorized redirect URI (add in Google Cloud Console)",
  },
  meta: {
    idLabel: "Meta App ID",
    idPlaceholder: "15-digit App ID from Meta Developers",
    secretLabel: "Meta App Secret",
    secretPlaceholder: "32-character App Secret",
    callbackLabel: "Valid OAuth Redirect URI (Facebook Login settings)",
    supportsApiVersion: true,
  },
  instagram: {
    idLabel: "Instagram App ID",
    idPlaceholder: "App ID from Instagram API with Instagram Login",
    secretLabel: "Instagram App Secret",
    secretPlaceholder: "Instagram App Secret",
    callbackLabel: "OAuth Redirect URI (Instagram Business Login)",
  },
  threads: {
    idLabel: "Threads App ID",
    idPlaceholder: "Threads App ID from Meta Developers",
    secretLabel: "Threads App Secret",
    secretPlaceholder: "Threads App Secret",
    callbackLabel: "Redirect Callback URL (Threads use case settings)",
  },
  linkedin: {
    idLabel: "LinkedIn Client ID",
    idPlaceholder: "From LinkedIn Developers → Auth tab",
    secretLabel: "Primary Client Secret",
    secretPlaceholder: "From LinkedIn Developers → Auth tab",
    callbackLabel: "Authorized Redirect URL (OAuth 2.0 settings)",
  },
  tiktok: {
    idLabel: "TikTok Client Key",
    idPlaceholder: "From TikTok Developer Portal → Manage apps",
    secretLabel: "TikTok Client Secret",
    secretPlaceholder: "From TikTok Developer Portal → Manage apps",
    callbackLabel: "Redirect URI (Login Kit settings)",
  },
  x: {
    idLabel: "X OAuth 2.0 Client ID",
    idPlaceholder: "From X Developer Portal → User authentication settings",
    secretLabel: "X OAuth 2.0 Client Secret",
    secretPlaceholder: "From X Developer Portal → Keys and tokens",
    callbackLabel: "Callback URI / Redirect URL (OAuth 2.0)",
  },
  pinterest: {
    idLabel: "Pinterest App ID",
    idPlaceholder: "Numeric App ID from Pinterest Developers",
    secretLabel: "Pinterest App Secret Key",
    secretPlaceholder: "App Secret Key",
    callbackLabel: "Redirect link (Pinterest App settings)",
  },
  whatsapp: {
    idLabel: "Meta App ID",
    idPlaceholder: "Meta App ID with WhatsApp product enabled",
    secretLabel: "Meta App Secret",
    secretPlaceholder: "32-character App Secret",
    callbackLabel: "Embedded Signup / OAuth Redirect URI",
    supportsApiVersion: true,
  },
};

export function socialProvider(id: SocialProvider): ProviderDefinition {
 const provider = SOCIAL_PROVIDERS.find(p => p.id === id);
 if (!provider) throw new Error('Unknown social provider');
 return provider;
}
export type OAuthAppConfig = { enabled?: boolean; approved?: boolean; apiVersion?: string };
export function oauthAppReadiness(
  id: SocialProvider,
  app: {
    client_id: string;
    secrets_ciphertext: string | null;
    secrets_iv: string | null;
    redirect_uri: string;
    revoked_at: string | null;
    oauth_config: OAuthAppConfig;
  } | null,
): { ready: boolean; missing: string[] } {
  const missing: string[] = [];
  if (socialProvider(id).transport !== 'direct') missing.push('Direct owner-scoped adapter');
  if (!app || app.revoked_at) {
    return {
      ready: false,
      missing: [...missing, 'OAuth Client ID', 'Client Secret', 'Enable owner consent', 'Required provider approval obtained'],
    };
  }
  if (!app.client_id.trim()) missing.push('OAuth Client ID');
  if (!app.secrets_ciphertext || !app.secrets_iv) missing.push('Client Secret');
  if (!validCallback(app.redirect_uri, id)) missing.push('Valid published callback URI');
  if (app.oauth_config?.enabled !== true) missing.push('Enable owner consent switch');
  if (app.oauth_config?.approved !== true) missing.push('Required provider approval obtained switch');
  return { ready: missing.length === 0, missing };
}
export function providerReady(id: SocialProvider, app: {client_id: string; secrets_ciphertext: string | null; secrets_iv: string | null; redirect_uri: string; revoked_at: string | null; oauth_config: OAuthAppConfig} | null): boolean {
 return oauthAppReadiness(id, app).ready;
}
/** Resolves the effective request origin, honoring X-Forwarded-Proto/Host behind Nginx on VPS. */
export function requestOrigin(request: Request): string {
 const url = new URL(request.url);
 const protoHeader = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
 const hostHeader = (request.headers.get('x-forwarded-host') ?? request.headers.get('host'))?.split(',')[0]?.trim();
 const proto = protoHeader === 'https' || protoHeader === 'http' ? `${protoHeader}:` : url.protocol;
 if (hostHeader && /^[a-z0-9.-]+(:\d{1,5})?$/i.test(hostHeader)) return `${proto}//${hostHeader}`.toLowerCase();
 return url.origin.toLowerCase();
}
export function validCallback(value: string, provider: SocialProvider): boolean {
 try { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password && ['reviewgeniepro.in','www.reviewgeniepro.in','rudraads.lovable.app'].includes(u.hostname) && u.pathname === `/api/public/oauth/${provider}/return` && !u.search && !u.hash; } catch { return false; }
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
