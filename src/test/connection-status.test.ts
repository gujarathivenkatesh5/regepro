import { describe, expect, it } from 'vitest';
import { connectionState } from '@/lib/social/connection-status';
const conn = { expiresAt: null, status: 'active', error: null, scopes: ['a'], selectedAccount: 'p1', assetCount: 1 };
const base = { transport: 'direct' as const, appReady: true, requiredScopes: ['a'], now: 1000 };
describe('connectionState', () => {
  it('admin setup missing', () => expect(connectionState({ ...base, appReady: false, connection: null })).toBe('not_configured'));
  it('provider not supported yet', () => expect(connectionState({ ...base, transport: 'unavailable', connection: null })).toBe('approval_pending'));
  it('owner not connected', () => expect(connectionState({ ...base, connection: null })).toBe('not_connected'));
  it('expired', () => expect(connectionState({ ...base, connection: { ...conn, expiresAt: new Date(500).toISOString() } })).toBe('expired'));
  it('missing scope', () => expect(connectionState({ ...base, connection: { ...conn, scopes: [] } })).toBe('permission_missing'));
  it('api error keeps connection', () => expect(connectionState({ ...base, connection: { ...conn, error: 'x' } })).toBe('api_unavailable'));
  it('no accounts', () => expect(connectionState({ ...base, connection: { ...conn, assetCount: 0 } })).toBe('no_accounts'));
  it('needs selection', () => expect(connectionState({ ...base, connection: { ...conn, selectedAccount: null } })).toBe('select_account'));
  it('ready', () => expect(connectionState({ ...base, connection: conn })).toBe('ready'));
});
