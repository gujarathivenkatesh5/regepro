// Platform wallet credentials (Master Admin configures them once as secrets). Read only inside handlers.
export type AppleConfig = { passTypeId: string; teamId: string; p12Base64: string; p12Password: string; wwdrPem: string };
export type GoogleConfig = { issuerId: string; clientEmail: string; privateKey: string };

const env = (k: string) => (process.env[k] ?? "").trim();

export function appleConfig(): AppleConfig | null {
  const c = {
    passTypeId: env("APPLE_WALLET_PASS_TYPE_ID"),
    teamId: env("APPLE_WALLET_TEAM_ID"),
    p12Base64: env("APPLE_WALLET_P12_BASE64"),
    p12Password: process.env["APPLE_WALLET_P12_PASSWORD"] ?? "",
    wwdrPem: env("APPLE_WALLET_WWDR_PEM"),
  };
  return c.passTypeId && c.teamId && c.p12Base64 && c.wwdrPem ? c : null;
}

function parseServiceAccountJson(raw: string): { client_email?: string; private_key?: string } | null {
  const trimmed = raw.trim().replace(/^(['"])([\s\S]*)\1$/, "$2").trim();
  if (!trimmed) return null;
  const candidates = [trimmed];
  if (!trimmed.startsWith("{")) {
    try {
      const decoded = Buffer.from(trimmed.replace(/\s+/g, ""), "base64").toString("utf8").trim();
      if (decoded.startsWith("{")) candidates.push(decoded);
    } catch {
      // Not valid base64.
    }
  }
  for (const text of candidates) {
    try {
      const j = JSON.parse(text) as { client_email?: unknown; private_key?: unknown };
      if (typeof j.client_email === "string" && typeof j.private_key === "string") {
        return {
          client_email: j.client_email.trim(),
          private_key: j.private_key.replace(/\\n/g, "\n").trim(),
        };
      }
    } catch {
      // Try next candidate.
    }
  }
  return null;
}

export function googleConfig(): GoogleConfig | null {
  const issuerId = env("GOOGLE_WALLET_ISSUER_ID");
  const raw = env("GOOGLE_WALLET_SERVICE_ACCOUNT");
  if (!issuerId || !raw) return null;
  const j = parseServiceAccountJson(raw);
  return j?.client_email && j.private_key
    ? { issuerId, clientEmail: j.client_email, privateKey: j.private_key }
    : null;
}

/** Which secrets are present (names only, never values) for the Master Admin status screen. */
export function walletSecretStatus() {
  const has = (k: string) => env(k).length > 0;
  return {
    apple: {
      APPLE_WALLET_PASS_TYPE_ID: has("APPLE_WALLET_PASS_TYPE_ID"),
      APPLE_WALLET_TEAM_ID: has("APPLE_WALLET_TEAM_ID"),
      APPLE_WALLET_P12_BASE64: has("APPLE_WALLET_P12_BASE64"),
      APPLE_WALLET_P12_PASSWORD: has("APPLE_WALLET_P12_PASSWORD"),
      APPLE_WALLET_WWDR_PEM: has("APPLE_WALLET_WWDR_PEM"),
    },
    apnsHost: env("APPLE_APNS_HOST") || "https://api.push.apple.com",
    google: {
      GOOGLE_WALLET_ISSUER_ID: has("GOOGLE_WALLET_ISSUER_ID"),
      GOOGLE_WALLET_SERVICE_ACCOUNT: has("GOOGLE_WALLET_SERVICE_ACCOUNT"),
      serviceAccountReadable: has("GOOGLE_WALLET_SERVICE_ACCOUNT") ? !!googleConfig() : false,
    },
  };
}
