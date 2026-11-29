/** New secret invitation token for a bulk QR: only its hash and an encrypted copy are stored (same scheme as generation). */
export async function newInvitationToken(): Promise<{ hash: string; ciphertext: string; iv: string }> {
  const secret = process.env["AI_KEYS_SECRET"];
  if (!secret) throw new Error("Secure invitation encryption is unavailable");
  const token = Array.from(crypto.getRandomValues(new Uint8Array(32))).map((v) => v.toString(16).padStart(2, "0")).join("");
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))).map((v) => v.toString(16).padStart(2, "0")).join("");
  const { encryptSecret } = await import("../ai-crypto");
  const enc = await encryptSecret(token, secret);
  return { hash: digest, ciphertext: enc.ciphertext, iv: enc.iv };
}
