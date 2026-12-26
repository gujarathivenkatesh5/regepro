import { BUSINESS_ID_RE } from "@/lib/business-id";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requirePermission } from "./perm.server";
import { API_SCOPES, hashKey, newApiKey } from "./api-keys";
import { WEBHOOK_EVENT_IDS, validateWebhookUrl } from "./webhook-rules";

/** Creates an API key for a business. The full key is returned once and never stored. */
export const createApiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE), label: z.string().trim().min(1).max(80), scopes: z.array(z.enum(API_SCOPES)).min(1) }).parse(d))
  .handler(async ({ data, context }) => {
    await requirePermission(context.supabase, data.businessId, "integrations.manage", context.userId);
    // A key that can write leads needs the same authority as adding leads by hand.
    if ((data.scopes as string[]).includes("leads.write")) await requirePermission(context.supabase, data.businessId, "crm.manage", context.userId);
    const { key, prefix } = newApiKey();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("business_api_keys").insert({ business_id: data.businessId, label: data.label, prefix, key_hash: await hashKey(key), scopes: data.scopes, created_by: context.userId });
    if (error) throw new Error(error.message);
    return { key, prefix };
  });

/** Sends a test event to one webhook endpoint now. */
export const testWebhook = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE), endpointId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await requirePermission(context.supabase, data.businessId, "integrations.manage", context.userId);
    const [owner, isMaster] = await Promise.all([
      context.supabase.rpc("can_manage_business", { _business_id: data.businessId }),
      context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" }),
    ]);
    if (isMaster.data !== true && (owner.error || owner.data !== true)) throw new Error("Only the business owner can send webhook tests.");
    const { deliverWebhook } = await import("./webhooks.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Only an active endpoint saved for this business, whose address still passes the webhook rules, gets a test.
    const { data: ep } = await supabaseAdmin.from("webhook_endpoints").select("url, active").eq("id", data.endpointId).eq("business_id", data.businessId).maybeSingle();
    if (!ep || !ep.active) throw new Error("Turn this webhook on before testing it.");
    if (!validateWebhookUrl(ep.url).ok) throw new Error("This webhook address is not allowed. Update it first.");
    const { count } = await supabaseAdmin.from("webhook_deliveries").select("id", { count: "exact", head: true }).eq("endpoint_id", data.endpointId).eq("event", "test").gte("created_at", new Date(Date.now() - 3600_000).toISOString());
    if ((count ?? 0) >= 10) throw new Error("You can send 10 test events an hour. Please try again later.");
    return deliverWebhook(supabaseAdmin, data.businessId, data.endpointId, "test", { message: "Test event from ReviewGeniePro", at: new Date().toISOString() });
  });

const webhookEvents = z.array(z.enum(WEBHOOK_EVENT_IDS)).min(1).max(10).transform((events) => [...new Set(events)]);
const webhookEndpointInput = z.object({
  businessId: z.string().regex(BUSINESS_ID_RE),
  url: z.string().trim().min(1).max(500),
  events: webhookEvents,
});

/** Lists safe endpoint details and encrypts any legacy plaintext secret on first access. */
export const listBusinessWebhooks = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE) }).parse(d))
  .handler(async ({ data, context }) => {
    await requirePermission(context.supabase, data.businessId, "integrations.manage", context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows, error } = await supabaseAdmin.from("webhook_endpoints")
      .select("id, business_id, url, events, secret, secret_ciphertext, secret_iv, secret_last4, active, last_status, last_delivery_at, created_at")
      .eq("business_id", data.businessId).order("created_at", { ascending: false });
    if (error) throw new Error("Couldn't load webhook endpoints.");
    const { encryptSecret } = await import("./ai-crypto");
    const secretKey = process.env["AI_KEYS_SECRET"];
    if (!secretKey) throw new Error("Encryption secret is not set: add the AI_KEYS_SECRET backend secret in Project Settings → Secrets.");
    const output = [];
    for (const row of rows ?? []) {
      let secretLast4 = row.secret_last4;
      if ((!row.secret_ciphertext || !row.secret_iv) && row.secret) {
        const encrypted = await encryptSecret(row.secret, secretKey);
        const { error: updateError } = await supabaseAdmin.from("webhook_endpoints").update({
          secret: "", secret_ciphertext: encrypted.ciphertext, secret_iv: encrypted.iv, secret_last4: encrypted.last4,
        }).eq("id", row.id).eq("business_id", data.businessId);
        if (updateError) throw new Error("Couldn't secure an existing webhook signing key.");
        secretLast4 = encrypted.last4;
      }
      if (!row.secret_ciphertext && !row.secret && !secretLast4) throw new Error("An existing webhook has no signing key. Recreate its endpoint before using it.");
      output.push({
        id: row.id,
        url: row.url,
        events: row.events,
        active: row.active,
        last_status: row.last_status,
        last_delivery_at: row.last_delivery_at,
        created_at: row.created_at,
        secret_last4: secretLast4,
      });
    }
    return output;
  });

/** Creates an endpoint and returns its signing key once so the owner can store it on their server. */
export const createWebhookEndpoint = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => webhookEndpointInput.parse(d))
  .handler(async ({ data, context }) => {
    await requirePermission(context.supabase, data.businessId, "integrations.manage", context.userId);
    const target = validateWebhookUrl(data.url);
    if (!target.ok) throw new Error(target.reason);
    const secret = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
    const { encryptSecret } = await import("./ai-crypto");
    const encKey = process.env["AI_KEYS_SECRET"];
    if (!encKey) throw new Error("Encryption secret is not set: add the AI_KEYS_SECRET backend secret in Project Settings → Secrets.");
    const encrypted = await encryptSecret(secret, encKey);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row, error } = await supabaseAdmin.from("webhook_endpoints").insert({
      business_id: data.businessId,
      url: target.url.toString(),
      events: data.events,
      secret: "",
      secret_ciphertext: encrypted.ciphertext,
      secret_iv: encrypted.iv,
      secret_last4: encrypted.last4,
      active: true,
      created_by: context.userId,
    }).select("id, url, events, active, last_status, last_delivery_at, created_at").single();
    if (error || !row) throw new Error("Couldn't create the webhook endpoint.");
    return { ...row, secret, secret_last4: encrypted.last4 };
  });

/** Updates only safe endpoint fields; signing keys are never returned or editable here. */
export const updateWebhookEndpoint = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => webhookEndpointInput.extend({ endpointId: z.string().uuid(), active: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    await requirePermission(context.supabase, data.businessId, "integrations.manage", context.userId);
    const target = validateWebhookUrl(data.url);
    if (!target.ok) throw new Error(target.reason);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("webhook_endpoints").update({ url: target.url.toString(), events: data.events, active: data.active })
      .eq("id", data.endpointId).eq("business_id", data.businessId);
    if (error) throw new Error("Couldn't update the webhook endpoint.");
    return { ok: true };
  });

export const deleteWebhookEndpoint = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE), endpointId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await requirePermission(context.supabase, data.businessId, "integrations.manage", context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("webhook_endpoints").delete().eq("id", data.endpointId).eq("business_id", data.businessId);
    if (error) throw new Error("Couldn't remove the webhook endpoint.");
    return { ok: true };
  });
