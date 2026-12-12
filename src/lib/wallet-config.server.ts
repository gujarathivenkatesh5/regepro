// Platform wallet credentials (Master Admin configures them once as secrets). Read only inside handlers.
export type AppleConfig = { passTypeId: string; teamId: string; p12Base64: string; p12Password: string; wwdrPem: string };
export type GoogleConfig = { issuerId: string; clientEmail: string; privateKey: string };

const env = (k: string) => (process.env[k] ?? "").trim();

export function appleConfig(): AppleConfig | null {
  const c = { passTypeId: env("APPLE_WALLET_PASS_TYPE_ID"), teamId: env("APPLE_WALLET_TEAM_ID"), p12Base64: env("APPLE_WALLET_P12_BASE64"), p12Password: process.env["APPLE_WALLET_P12_PASSWORD"] ?? "", wwdrPem: env("APPLE_WALLET_WWDR_PEM") };
  return c.passTypeId && c.teamId && c.p12Base64 && c.wwdrPem ? c : null;
}

export function googleConfig(): GoogleConfig | null {
  const issuerId = env("GOOGLE_WALLET_ISSUER_ID");
  const raw = env("GOOGLE_WALLET_SERVICE_ACCOUNT");
  if (!issuerId || !raw) return null;
  try {
    const j = JSON.parse(raw) as { client_email?: string; private_key?: string };
    return j.client_email && j.private_key ? { issuerId, clientEmail: j.client_email, privateKey: j.private_key } : null;
  } catch { return null; }
}

/** Which secrets are present (names only, never values) for the Master Admin status screen. */
export function walletSecretStatus() {
  const has = (k: string) => env(k).length > 0;
  return {
    apple: { APPLE_WALLET_PASS_TYPE_ID: has("APPLE_WALLET_PASS_TYPE_ID"), APPLE_WALLET_TEAM_ID: has("APPLE_WALLET_TEAM_ID"), APPLE_WALLET_P12_BASE64: has("APPLE_WALLET_P12_BASE64"), APPLE_WALLET_P12_PASSWORD: has("APPLE_WALLET_P12_PASSWORD"), APPLE_WALLET_WWDR_PEM: has("APPLE_WALLET_WWDR_PEM") },
    google: { GOOGLE_WALLET_ISSUER_ID: has("GOOGLE_WALLET_ISSUER_ID"), GOOGLE_WALLET_SERVICE_ACCOUNT: has("GOOGLE_WALLET_SERVICE_ACCOUNT"), serviceAccountReadable: has("GOOGLE_WALLET_SERVICE_ACCOUNT") ? !!googleConfig() : false },
  };
}
