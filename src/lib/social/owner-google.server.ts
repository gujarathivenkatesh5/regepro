// Server-only: the business's OWN Google Business Profile authorization (never a shared platform account).
// Loads the encrypted grant for one business, renews it under a short lease when needed and returns a
// fetcher bound to that business's token plus the location the owner selected.
import type { OAuthAppConfig } from './providers';
import { providerReady } from './providers';
import { splitLocationRef } from './google-hosts';
import type { TokenBag } from './transport.server';

export type OwnerGoogle = {
  locationRef: string | null;
  location: { account: string; location: string } | null;
  fetch: <T>(path: string, init?: { method?: string; body?: unknown }) => Promise<T>;
};

export class OwnerGoogleUnavailable extends Error {
  constructor(public readonly reason: 'not_configured' | 'not_connected' | 'expired', message: string) { super(message); }
}

export async function ownerGoogle(businessId: string): Promise<OwnerGoogle> {
  const { supabaseAdmin: db } = await import('@/integrations/supabase/client.server');
  const { data: app, error: appError } = await db.from('integration_credentials').select('*').eq('provider', 'oauth_app_google_profile').eq('scope', 'platform').is('revoked_at', null).maybeSingle();
  if (appError) throw new Error('Could not load the Google configuration.');
  if (!app || !providerReady('google_profile', { ...app, oauth_config: app.oauth_config as OAuthAppConfig })) {
    throw new OwnerGoogleUnavailable('not_configured', 'Google Business Profile has not been set up by the platform administrator yet.');
  }
  const { data: row, error } = await db.from('integration_credentials').select('*').eq('business_id', businessId).eq('scope', 'business').eq('provider', 'owner_oauth_google_profile').is('revoked_at', null).maybeSingle();
  if (error) throw new Error('Could not load this business\'s Google connection.');
  if (!row || !row.secrets_ciphertext || !row.secrets_iv) throw new OwnerGoogleUnavailable('not_connected', 'Connect your own Google account under Integrations & Social Media → Connected accounts.');
  if (row.client_id !== app.client_id || (row.oauth_config as { appId?: string }).appId !== app.id) {
    throw new OwnerGoogleUnavailable('expired', 'The platform\'s Google application changed. Reconnect your Google account.');
  }
  const { openSecrets, sealSecrets } = await import('@/lib/integration-credentials.server');
  const stored = (await openSecrets(row.secrets_ciphertext, row.secrets_iv)).access_token;
  if (!stored) throw new OwnerGoogleUnavailable('expired', 'Your Google access has expired. Reconnect your Google account.');
  let bag = JSON.parse(stored) as TokenBag;
  if (row.token_expires_at && Date.parse(row.token_expires_at) < Date.now() + 120_000) {
    const now = new Date().toISOString();
    const lease = new Date(Date.now() + 60_000).toISOString();
    const locked = await db.from('integration_credentials').update({ oauth_refresh_lease_until: lease }).eq('id', row.id).is('revoked_at', null).or(`oauth_refresh_lease_until.is.null,oauth_refresh_lease_until.lt.${now}`).select('id').maybeSingle();
    if (locked.error || !locked.data) throw new Error('Google access is being renewed. Try again in a minute.');
    try {
      const secret = (await openSecrets(app.secrets_ciphertext, app.secrets_iv)).client_secret;
      if (!secret) throw new Error('Google configuration is incomplete.');
      const { refreshToken } = await import('./transport.server');
      try { bag = await refreshToken('google_profile', app, secret, bag, (app.oauth_config as OAuthAppConfig).apiVersion ?? 'v25.0'); }
      catch (refreshErr) {
        const status = (refreshErr as { status?: number } | null)?.status;
        const msg = refreshErr instanceof Error ? refreshErr.message : '';
        const isRevoked = status === 400 || status === 401 || /invalid_grant|invalid_client|unauthorized_client|reconnect this account/i.test(msg);
        if (isRevoked) {
          await db.from('integration_credentials').update({ status: 'failed', last_error: 'Google access expired or was removed. Reconnect your Google account.', oauth_refresh_lease_until: null }).eq('id', row.id).eq('oauth_refresh_lease_until', lease);
          throw new OwnerGoogleUnavailable('expired', 'Your Google access has expired or was removed. Reconnect your Google account.');
        }
        await db.from('integration_credentials').update({ last_error: 'Temporary error renewing Google access. Please try again.', oauth_refresh_lease_until: null }).eq('id', row.id).eq('oauth_refresh_lease_until', lease);
        throw new Error('Google access could not be renewed right now due to a temporary error. Please try again shortly.');
      }
      const sealed = await sealSecrets({ access_token: JSON.stringify(bag) });
      const saved = await db.from('integration_credentials').update({ status: 'ok', last_error: '', secrets_ciphertext: sealed.ciphertext, secrets_iv: sealed.iv, token_expires_at: bag.expires_in ? new Date(Date.now() + bag.expires_in * 1000).toISOString() : null, oauth_refresh_lease_until: null }).eq('id', row.id).eq('oauth_refresh_lease_until', lease);
      if (saved.error) throw new Error('Renewed Google access could not be saved. Try again.');
    } catch (e) {
      await db.from('integration_credentials').update({ oauth_refresh_lease_until: null }).eq('id', row.id).eq('oauth_refresh_lease_until', lease);
      throw e;
    }
  }
  const { ownerGoogleFetch } = await import('./transport.server');
  const token = bag.access_token;
  const locationRef = row.account_id || null;
  return { locationRef, location: locationRef ? splitLocationRef(locationRef) : null, fetch: (path, init) => ownerGoogleFetch(token, path, init) };
}

/** Business IDs whose owner connected Google and picked a location (for the scheduled review sync). */
export async function ownerGoogleBusinesses(limit = 25): Promise<string[]> {
  const { supabaseAdmin: db } = await import('@/integrations/supabase/client.server');
  const { data, error } = await db.from('integration_credentials').select('business_id').eq('scope', 'business').eq('provider', 'owner_oauth_google_profile').is('revoked_at', null).neq('account_id', '').neq('status', 'failed').order('last_success_at', { ascending: true, nullsFirst: true }).limit(limit);
  if (error) throw new Error(`Could not list connected Google businesses: ${error.message}`);
  return (data ?? []).map((r) => r.business_id).filter((x): x is string => !!x);
}
