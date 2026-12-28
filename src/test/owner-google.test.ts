import { afterEach, describe, expect, it, vi } from 'vitest';
import { googleApiUrl, googleAccessHint, locationAssets, splitLocationRef } from '@/lib/social/google-hosts';
import { authorizationUrl, discoverAssets, exchangeToken } from '@/lib/social/transport.server';
import { autoRenews, oauthAppReadiness, providerReady, requestOrigin, socialProvider } from '@/lib/social/providers';

afterEach(() => vi.unstubAllGlobals());
const callback = 'https://reviewgeniepro.in/api/public/oauth/google_profile/return';

describe('business-owned Google Business Profile', () => {
  it('can be connected once Master Admin configures and approves the Google application', () => {
    expect(socialProvider('google_profile').transport).toBe('direct');
    const app = { client_id: 'client', secrets_ciphertext: 'sealed', secrets_iv: 'iv', redirect_uri: callback, revoked_at: null, oauth_config: { enabled: true, approved: true } };
    expect(providerReady('google_profile', app)).toBe(true);
    expect(providerReady('google_profile', { ...app, oauth_config: { enabled: true, approved: false } })).toBe(false);
    expect(providerReady('google_profile', null)).toBe(false);
  });

  it('asks Google for business listing access, offline renewal and PKCE', async () => {
    const url = new URL(await authorizationUrl('google_profile', { client_id: 'client', redirect_uri: callback }, 'state', 'verifier-value', 'v25.0'));
    expect(url.origin).toBe('https://accounts.google.com');
    expect(url.searchParams.get('scope')).toBe('https://www.googleapis.com/auth/business.manage');
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('redirect_uri')).toBe(callback);
  });

  it('sends the PKCE verifier when exchanging the code', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ access_token: 'synthetic', refresh_token: 'r', expires_in: 3600 })));
    vi.stubGlobal('fetch', fetch);
    await exchangeToken('google_profile', { client_id: 'client', redirect_uri: callback }, 'secret', 'code', 'verifier-value', 'v25.0');
    expect(String(fetch.mock.calls[0]![1].body)).toContain('code_verifier=verifier-value');
  });

  it('maps service paths only to Google Business Profile hosts', () => {
    expect(googleApiUrl('/account_management/v1/accounts')).toBe('https://mybusinessaccountmanagement.googleapis.com/v1/accounts');
    expect(googleApiUrl('/my_business/v4/accounts/1/locations/2/reviews')).toBe('https://mybusiness.googleapis.com/v4/accounts/1/locations/2/reviews');
    expect(() => googleApiUrl('/unknown/v1/x')).toThrow();
    expect(() => googleApiUrl('https://evil.example/v1/x')).toThrow();
    expect(() => googleApiUrl('/my_business/v4/../../x')).toThrow();
  });

  it('lists every location across pages and accounts without duplicates', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ accounts: [{ name: 'accounts/1' }] })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ locations: [{ name: 'locations/10', title: 'Main', storefrontAddress: { addressLines: ['1 Road'], locality: 'Kurnool' } }], nextPageToken: 'p2' })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ locations: [{ name: 'locations/11', title: 'Branch' }, { name: 'locations/10', title: 'Main' }] })));
    vi.stubGlobal('fetch', fetch);
    const assets = await discoverAssets('google_profile', { access_token: 'synthetic' }, 'v25.0');
    expect(assets.map((a) => a.id)).toEqual(['accounts/1/locations/10', 'accounts/1/locations/11']);
    expect(assets[0]!.name).toBe('Main — 1 Road, Kurnool');
    expect(String(fetch.mock.calls[2]![0])).toContain('pageToken=p2');
  });

  it('explains approval problems instead of a generic failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { message: "Quota exceeded for quota metric 'Requests'" } }), { status: 429 })));
    await expect(discoverAssets('google_profile', { access_token: 'synthetic' }, 'v25.0')).rejects.toThrow(/Business Profile API quota/);
    expect(googleAccessHint(403, 'API has not been used in project 1')).toMatch(/enable/);
    expect(googleAccessHint(500, 'boom')).toBeNull();
  });

  it('keeps only well-formed location references', () => {
    expect(splitLocationRef('accounts/1/locations/2')).toEqual({ account: 'accounts/1', location: 'locations/2' });
    expect(splitLocationRef('locations/2')).toBeNull();
    expect(locationAssets({ name: 'accounts/1' }, [{ name: 'bad/../x' }])).toEqual([]);
  });

  it('Google connections renew automatically instead of showing expired', () => {
    expect(autoRenews('google_profile')).toBe(true);
    expect(autoRenews('meta')).toBe(false);
  });

  it('reports exact missing setup items for Google OAuth readiness', () => {
    const empty = oauthAppReadiness('google_profile', null);
    expect(empty.ready).toBe(false);
    expect(empty.missing).toContain('OAuth Client ID');
    expect(empty.missing).toContain('Client Secret');
    const partial = oauthAppReadiness('google_profile', {
      client_id: 'client',
      secrets_ciphertext: 'sealed',
      secrets_iv: 'iv',
      redirect_uri: callback,
      revoked_at: null,
      oauth_config: { enabled: true, approved: false },
    });
    expect(partial.ready).toBe(false);
    expect(partial.missing).toEqual(['Required provider approval obtained switch']);
    const full = oauthAppReadiness('google_profile', {
      client_id: 'client',
      secrets_ciphertext: 'sealed',
      secrets_iv: 'iv',
      redirect_uri: callback,
      revoked_at: null,
      oauth_config: { enabled: true, approved: true },
    });
    expect(full).toEqual({ ready: true, missing: [] });
  });

  it('resolves HTTPS origin behind reverse-proxy forwarded headers', () => {
    const req = new Request('http://127.0.0.1:3000/api/fn', {
      headers: { 'x-forwarded-proto': 'https', host: 'reviewgeniepro.in' },
    });
    expect(requestOrigin(req)).toBe('https://reviewgeniepro.in');
    const raw = new Request('https://www.reviewgeniepro.in/api/fn');
    expect(requestOrigin(raw)).toBe('https://www.reviewgeniepro.in');
  });
});
