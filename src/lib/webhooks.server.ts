// Outgoing webhooks: signed JSON POSTs to the business's own https endpoints, logged per delivery.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { signWebhook } from "./api-keys";
import { assertPublicHost } from "./ai-providers.server";
import { validateWebhookUrl } from "./webhook-rules";

export async function deliverWebhook(sb: SupabaseClient<Database>, businessId: string, endpointId: string, event: string, payload: unknown): Promise<{ ok: boolean; status: number | null }> {
  const { data: ep, error: epError } = await sb.from("webhook_endpoints").select("url, secret, secret_ciphertext, secret_iv, active").eq("id", endpointId).eq("business_id", businessId).maybeSingle();
  if (epError) {
    console.error("Webhook endpoint lookup failed:", epError.message);
    return { ok: false, status: null };
  }
  if (!ep || !ep.active) return { ok: false, status: null };
  const target = validateWebhookUrl(ep.url);
  if (!target.ok) return saveResult(sb, businessId, endpointId, event, false, null, "Destination rejected by network safety checks.");
  let signingSecret = "";
  try {
    const encryptionKey = process.env["AI_KEYS_SECRET"];
    if (!encryptionKey) throw new Error("Encryption secret is not set");
    const { decryptSecret, encryptSecret } = await import("./ai-crypto");
    if (ep.secret_ciphertext && ep.secret_iv) {
      signingSecret = await decryptSecret(ep.secret_ciphertext, ep.secret_iv, encryptionKey);
    } else if (ep.secret) {
      const encrypted = await encryptSecret(ep.secret, encryptionKey);
      const { error } = await sb.from("webhook_endpoints").update({
        secret: "",
        secret_ciphertext: encrypted.ciphertext,
        secret_iv: encrypted.iv,
        secret_last4: encrypted.last4,
      }).eq("id", endpointId).eq("business_id", businessId);
      if (error) throw error;
      signingSecret = ep.secret;
    } else {
      throw new Error("Missing signing secret");
    }
    await assertPublicHost(target.url.hostname);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    const reason = msg.includes("Address not allowed") || msg.includes("Encryption secret is not set") ? msg : "Webhook secret could not be read safely.";
    console.warn("Webhook delivery blocked", reason);
    return saveResult(sb, businessId, endpointId, event, false, null, reason);
  }
  const body = JSON.stringify({ event, business_id: businessId, sent_at: new Date().toISOString(), data: payload });
  let status: number | null = null; let text = ""; let ok = false;
  try {
    const res = await fetch(target.url, { method: "POST", redirect: "manual", headers: { "Content-Type": "application/json", "X-BGO-Event": event, "X-BGO-Signature": `sha256=${await signWebhook(signingSecret, body)}` }, body, signal: AbortSignal.timeout(8000) });
    status = res.status; ok = res.ok; text = ok ? "Delivered" : `HTTP ${res.status}`; await res.body?.cancel();
  } catch { text = "Delivery failed (network error or timeout)"; }
  return saveResult(sb, businessId, endpointId, event, ok, status, text);
}

async function saveResult(sb: SupabaseClient<Database>, businessId: string, endpointId: string, event: string, ok: boolean, status: number | null, response: string) {
  const ins = await sb.from("webhook_deliveries").insert({ business_id: businessId, endpoint_id: endpointId, event, ok, status_code: status, response: response.slice(0, 1000) });
  if (ins.error) console.error("Failed to record webhook delivery:", ins.error.message);
  const upd = await sb.from("webhook_endpoints").update({ last_status: status, last_delivery_at: new Date().toISOString() }).eq("id", endpointId).eq("business_id", businessId);
  if (upd.error) console.error("Failed to update webhook endpoint status:", upd.error.message);
  return { ok, status };
}
