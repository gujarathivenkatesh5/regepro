// One status engine for every owner-owned integration: separate checks, one plain message.
export type ConnectionCheck = {
  transport: 'direct' | 'managed' | 'unavailable';
  appReady: boolean;
  connection: null | { expiresAt: string | null; status: string; error: string | null; scopes: string[]; selectedAccount: string | null; assetCount: number };
  requiredScopes: string[];
  now?: number;
};
export type ConnectionState = 'not_configured' | 'approval_pending' | 'not_connected' | 'expired' | 'permission_missing' | 'api_unavailable' | 'no_accounts' | 'select_account' | 'ready';
export const CONNECTION_MESSAGES: Record<ConnectionState, string> = {
  not_configured: 'This integration is not configured by the platform administrator yet.',
  approval_pending: 'This feature requires additional platform API approval before accounts can be connected.',
  not_connected: 'Connect your own account to enable this integration.',
  expired: 'Your authorization has expired. Reconnect your account.',
  permission_missing: 'Your account is connected, but the required permission has not been granted.',
  api_unavailable: 'The platform API is temporarily unavailable. Your connected account has not been disconnected.',
  no_accounts: 'The selected account is no longer accessible. Check your platform permissions or select another account.',
  select_account: 'Your account is connected. Select the Page, channel, board or location to use for this business.',
  ready: 'Connected and ready.',
};
export function connectionState(c: ConnectionCheck): ConnectionState {
  const now = c.now ?? Date.now();
  const k = c.connection;
  if (!k) return c.transport === 'unavailable' ? 'approval_pending' : c.appReady ? 'not_connected' : 'not_configured';
  if (k.expiresAt && Date.parse(k.expiresAt) <= now) return 'expired';
  if (c.requiredScopes.some((s) => !k.scopes.includes(s))) return 'permission_missing';
  if (k.error) return 'api_unavailable';
  if (k.assetCount === 0) return 'no_accounts';
  if (!k.selectedAccount) return 'select_account';
  return 'ready';
}
