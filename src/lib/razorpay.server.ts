// Server-only Razorpay calls through the Lovable connector gateway (key secret stays in the gateway).
const GATEWAY_URL = "https://connector-gateway.lovable.dev/razorpay";

export function razorpayEnv() {
  const lovableKey = process.env["LOVABLE_API_KEY"];
  const connectionKey = process.env["RAZORPAY_CONNECTION_KEY"];
  const keyId = process.env["RAZORPAY_CONNECTION_KEY_ID"];
  if (!lovableKey || !connectionKey || !keyId) throw new Error("Online payments are not set up yet");
  return { lovableKey, connectionKey, keyId, live: keyId.startsWith("rzp_live_") };
}

export async function razorpay<T = Record<string, unknown>>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const { lovableKey, connectionKey } = razorpayEnv();
  const res = await fetch(`${GATEWAY_URL}/${path}`, {
    method: init.method ?? "GET",
    headers: { Authorization: `Bearer ${lovableKey}`, "X-Connection-Api-Key": connectionKey, "Content-Type": "application/json" },
    ...(init.body ? { body: JSON.stringify(init.body) } : {}),
  });
  if (!res.ok) {
    const text = await res.text();
    console.error(`Razorpay ${path} failed [${res.status}]: ${text}`);
    let msg = "Razorpay could not process this request";
    try { const j = JSON.parse(text) as { error?: { description?: string } }; if (j.error?.description) msg = j.error.description; } catch { /* keep default */ }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}
