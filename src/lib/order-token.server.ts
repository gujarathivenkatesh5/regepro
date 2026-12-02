// Private tracking token for public order-status links: HMAC of the order ID with a server secret,
// so knowing an order ID alone is not enough to read its status and items.
const enc = new TextEncoder();

async function key(): Promise<CryptoKey> {
  const secret = process.env["AI_KEYS_SECRET"];
  if (!secret) throw new Error("Order tracking is not configured.");
  return crypto.subtle.importKey("raw", enc.encode(`order-status:${secret}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}

export async function orderToken(orderId: string): Promise<string> {
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await key(), enc.encode(orderId)));
  return Array.from(sig.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function orderTokenMatches(orderId: string, token: string): Promise<boolean> {
  const expected = await orderToken(orderId);
  if (expected.length !== token.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ token.charCodeAt(i);
  return diff === 0;
}
