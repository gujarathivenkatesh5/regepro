// Server-only direct Razorpay REST API client (https://api.razorpay.com/v1).
// Replaces the Lovable connector gateway for independent VPS production runtime.
// Supports RAZORPAY_KEY_ID + RAZORPAY_KEY_SECRET (standard Razorpay live/test API keys).
const RAZORPAY_API_BASE = "https://api.razorpay.com/v1";

function firstNonEmpty(...names: string[]): string {
  for (const name of names) {
    const val = (process.env[name] ?? "").trim();
    if (val) return val;
  }
  return "";
}

export function razorpayConfigured(): boolean {
  const keyId = firstNonEmpty("RAZORPAY_KEY_ID", "RAZORPAY_CONNECTION_KEY_ID");
  const keySecret = firstNonEmpty("RAZORPAY_KEY_SECRET", "RAZORPAY_CONNECTION_KEY");
  return keyId.length > 0 && keySecret.length > 0;
}

export function razorpayEnv() {
  const keyId = firstNonEmpty("RAZORPAY_KEY_ID", "RAZORPAY_CONNECTION_KEY_ID");
  const keySecret = firstNonEmpty("RAZORPAY_KEY_SECRET", "RAZORPAY_CONNECTION_KEY");
  if (!keyId || !keySecret) throw new Error("Online payments are not set up yet");
  return { keyId, keySecret, live: keyId.startsWith("rzp_live_") };
}

export async function razorpay<T = Record<string, unknown>>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const { keyId, keySecret } = razorpayEnv();
  const auth = Buffer.from(`${keyId}:${keySecret}`, "utf8").toString("base64");
  const cleanPath = path.replace(/^\/+/, "");
  const res = await fetch(`${RAZORPAY_API_BASE}/${cleanPath}`, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/json",
    },
    ...(init.body ? { body: JSON.stringify(init.body) } : {}),
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) {
    const text = await res.text();
    console.error(`Razorpay ${cleanPath} failed [${res.status}]: ${text}`);
    let msg = "Razorpay could not process this request";
    try {
      const j = JSON.parse(text) as { error?: { description?: string } };
      if (j.error?.description) msg = j.error.description;
    } catch {
      /* keep default */
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}
