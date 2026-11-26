import { encryptSecret } from "./ai-crypto";

const encoder = new TextEncoder();

/** A keyed, deterministic digest for duplicate checks; the raw key is never stored in import metadata. */
export async function fingerprintAiKey(value: string, secret: string): Promise<string> {
  if (secret.length < 32) throw new Error("Encryption secret is missing");
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(`ai-key-import-fingerprint:${secret}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value)));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function encryptImportedAiKey(value: string, secret: string) {
  const encrypted = await encryptSecret(value, secret);
  const fingerprint = await fingerprintAiKey(value, secret);
  return { ...encrypted, fingerprint };
}