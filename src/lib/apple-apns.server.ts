// Apple Wallet APNs HTTP/2 silent push sender (PassKit empty JSON payload).
// Extracts PEM cert & private key from the configured .p12 using node-forge; never logs key material.
import http2 from "node:http2";
import forge from "node-forge";
import { appleConfig, type AppleConfig } from "./wallet-config.server";

const OID = {
  certBag: "1.2.840.113549.1.12.10.1.3",
  pkcs8ShroudedKeyBag: "1.2.840.113549.1.12.10.1.2",
  keyBag: "1.2.840.113549.1.12.10.1.1",
} as const;

const APNS_TOKEN_RE = /^[A-Fa-f0-9]{16,200}$/;
const DEFAULT_APNS_HOST = "https://api.push.apple.com";
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_ERRORS = 10;

export type ApnsPushResult = {
  configured: boolean;
  sent: number;
  failed: number;
  errors: string[];
};

function extractPemCredentials(c: AppleConfig): { cert: string; key: string } {
  const der = forge.util.decode64(c.p12Base64.replace(/\s+/g, ""));
  const p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(der), c.p12Password);
  const certObj = p12.getBags({ bagType: OID.certBag })[OID.certBag]?.[0]?.cert;
  const keyObj =
    p12.getBags({ bagType: OID.pkcs8ShroudedKeyBag })[OID.pkcs8ShroudedKeyBag]?.[0]?.key ??
    p12.getBags({ bagType: OID.keyBag })[OID.keyBag]?.[0]?.key;
  if (!certObj || !keyObj) {
    throw new Error("Apple pass certificate file is missing a certificate or private key.");
  }
  return {
    cert: forge.pki.certificateToPem(certObj),
    key: forge.pki.privateKeyToPem(keyObj),
  };
}

function sendSingleApns(
  client: http2.ClientHttp2Session,
  token: string,
  topic: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (res: { ok: true } | { ok: false; error: string }) => {
      if (!settled) {
        settled = true;
        resolve(res);
      }
    };

    const req = client.request({
      ":method": "POST",
      ":path": `/3/device/${encodeURIComponent(token)}`,
      "apns-topic": topic,
      "apns-push-type": "background",
      "content-type": "application/json",
    });

    let status = 0;
    let body = "";
    req.setTimeout(REQUEST_TIMEOUT_MS, () => {
      req.close(http2.constants.NGHTTP2_CANCEL);
      finish({ ok: false, error: "APNs request timed out." });
    });
    req.on("response", (headers) => {
      const s = headers[":status"];
      status = typeof s === "number" ? s : Number(s ?? 0);
    });
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => {
      if (body.length < 512) body += chunk;
    });
    req.on("error", (err) => {
      finish({ ok: false, error: err.message || "APNs stream error." });
    });
    req.on("end", () => {
      if (status >= 200 && status < 300) {
        finish({ ok: true });
      } else {
        let reason = "";
        try {
          const parsed = JSON.parse(body) as { reason?: unknown };
          if (typeof parsed.reason === "string") reason = parsed.reason;
        } catch {
          // Non-JSON APNs response; keep HTTP status only.
        }
        finish({
          ok: false,
          error: `APNs HTTP ${status || "unknown"}${reason ? `: ${reason}` : ""}`,
        });
      }
    });
    req.end("{}");
  });
}

/**
 * Sends silent PassKit update pushes to registered Apple Wallet device push tokens.
 * Returns `{ configured: false, sent: 0, failed: 0, errors: [] }` when Apple Wallet secrets are unset.
 */
export async function sendApplePassUpdates(
  pushTokens: string[],
  passTypeId?: string,
): Promise<ApnsPushResult> {
  const cfg = appleConfig();
  if (!cfg) {
    return { configured: false, sent: 0, failed: 0, errors: [] };
  }

  const tokens = Array.from(
    new Set(pushTokens.map((t) => t.trim()).filter((t) => APNS_TOKEN_RE.test(t))),
  );
  if (tokens.length === 0) {
    return { configured: true, sent: 0, failed: 0, errors: [] };
  }

  const topic = (passTypeId ?? cfg.passTypeId).trim();
  const host = (process.env["APPLE_APNS_HOST"]?.trim() || DEFAULT_APNS_HOST).replace(/\/$/, "");

  let creds: { cert: string; key: string };
  try {
    creds = extractPemCredentials(cfg);
  } catch (e) {
    return {
      configured: true,
      sent: 0,
      failed: tokens.length,
      errors: [e instanceof Error ? e.message : "Failed to load Apple certificate."],
    };
  }

  let sent = 0;
  let failed = 0;
  const errors: string[] = [];
  const pushError = (msg: string) => {
    if (errors.length < MAX_ERRORS) errors.push(msg.slice(0, 200));
  };

  let client: http2.ClientHttp2Session | null = null;
  try {
    client = http2.connect(host, {
      cert: creds.cert,
      key: creds.key,
    });
    client.on("error", () => {
      // Stream-level errors are captured per request below; prevent unhandled EventEmitter crash.
    });

    for (const token of tokens) {
      const outcome = await sendSingleApns(client, token, topic);
      if (outcome.ok) sent++;
      else {
        failed++;
        pushError(outcome.error);
      }
    }
  } catch (e) {
    const remaining = Math.max(0, tokens.length - sent - failed);
    failed += remaining;
    pushError(e instanceof Error ? e.message : "APNs connection failed.");
  } finally {
    try {
      client?.close();
    } catch {
      // Ignore close errors.
    }
  }

  return { configured: true, sent, failed, errors };
}
