// Verifies a business API key from the Authorization header. Returns the business and scopes, or a Response to send back.
import { bearerKey, hashKey } from "./api-keys";

export async function authApiKey(request: Request, scope: string): Promise<{ businessId: string } | Response> {
  const key = bearerKey(request.headers.get("authorization"));
  if (!key) return Response.json({ error: "Missing or malformed API key. Send Authorization: Bearer bgo_..." }, { status: 401 });
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin.from("business_api_keys").select("id, business_id, scopes, revoked_at").eq("key_hash", await hashKey(key)).maybeSingle();
  if (!data || data.revoked_at) return Response.json({ error: "Invalid or revoked API key" }, { status: 401 });
  if (!data.scopes.includes(scope)) return Response.json({ error: `This key lacks the ${scope} permission` }, { status: 403 });
  const { data: biz } = await supabaseAdmin.from("businesses").select("account_status, deleted_at").eq("id", data.business_id).maybeSingle();
  if (!biz || biz.deleted_at != null || ["suspended", "archived", "inactive"].includes(biz.account_status)) return Response.json({ error: "Business is not active" }, { status: 403 });
  await supabaseAdmin.from("business_api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", data.id);
  return { businessId: data.business_id };
}
