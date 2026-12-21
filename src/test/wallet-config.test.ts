import { afterEach, describe, expect, it } from "vitest";
import { appleConfig, googleConfig, walletSecretStatus } from "@/lib/wallet-config.server";

const KEYS = [
  "APPLE_WALLET_PASS_TYPE_ID",
  "APPLE_WALLET_TEAM_ID",
  "APPLE_WALLET_P12_BASE64",
  "APPLE_WALLET_P12_PASSWORD",
  "APPLE_WALLET_WWDR_PEM",
  "APPLE_APNS_HOST",
  "GOOGLE_WALLET_ISSUER_ID",
  "GOOGLE_WALLET_SERVICE_ACCOUNT",
] as const;

const saved: Record<string, string | undefined> = {};
for (const k of KEYS) saved[k] = process.env[k];

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("wallet-config.server credential parsing", () => {
  const sampleJson = JSON.stringify({
    client_email: "wallet-sa@demo-project.iam.gserviceaccount.com",
    private_key: "-----BEGIN PRIVATE KEY-----\\nABC123\\n-----END PRIVATE KEY-----\\n",
  });

  it("parses raw JSON, quoted JSON, and base64-encoded GOOGLE_WALLET_SERVICE_ACCOUNT", () => {
    process.env["GOOGLE_WALLET_ISSUER_ID"] = "3388000000012345678";

    process.env["GOOGLE_WALLET_SERVICE_ACCOUNT"] = sampleJson;
    const raw = googleConfig();
    expect(raw?.issuerId).toBe("3388000000012345678");
    expect(raw?.clientEmail).toBe("wallet-sa@demo-project.iam.gserviceaccount.com");
    expect(raw?.privateKey).toContain("\nABC123\n");

    process.env["GOOGLE_WALLET_SERVICE_ACCOUNT"] = `'${sampleJson}'`;
    expect(googleConfig()?.clientEmail).toBe("wallet-sa@demo-project.iam.gserviceaccount.com");

    process.env["GOOGLE_WALLET_SERVICE_ACCOUNT"] = Buffer.from(sampleJson, "utf8").toString("base64");
    expect(googleConfig()?.clientEmail).toBe("wallet-sa@demo-project.iam.gserviceaccount.com");
    expect(walletSecretStatus().google.serviceAccountReadable).toBe(true);
  });

  it("rejects malformed or incomplete Google credentials safely", () => {
    process.env["GOOGLE_WALLET_ISSUER_ID"] = "3388000000012345678";
    process.env["GOOGLE_WALLET_SERVICE_ACCOUNT"] = "not-json-or-base64";
    expect(googleConfig()).toBeNull();
    expect(walletSecretStatus().google.serviceAccountReadable).toBe(false);

    process.env["GOOGLE_WALLET_SERVICE_ACCOUNT"] = JSON.stringify({ client_email: "a@b.com" });
    expect(googleConfig()).toBeNull();
  });

  it("reports Apple config & APNs host defaults cleanly", () => {
    for (const k of KEYS) delete process.env[k];
    expect(appleConfig()).toBeNull();
    const st = walletSecretStatus();
    expect(st.apnsHost).toBe("https://api.push.apple.com");
    expect(st.apple.APPLE_WALLET_PASS_TYPE_ID).toBe(false);

    process.env["APPLE_WALLET_PASS_TYPE_ID"] = "pass.in.reviewgeniepro.loyalty";
    process.env["APPLE_WALLET_TEAM_ID"] = "ABCDE12345";
    process.env["APPLE_WALLET_P12_BASE64"] = "ZmFrZQ==";
    process.env["APPLE_WALLET_WWDR_PEM"] = "-----BEGIN CERTIFICATE-----\nX\n-----END CERTIFICATE-----";
    expect(appleConfig()?.passTypeId).toBe("pass.in.reviewgeniepro.loyalty");
  });
});
