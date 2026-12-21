import { BUSINESS_ID_RE } from "@/lib/business-id";
// API credential manager. Scope rights are checked with the caller's own session (can_manage_credential_scope /
// can_reveal_credential_scope) before the service-role client touches the encrypted columns.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { CREDENTIAL_PROVIDERS, SECRET_FIELDS } from "./dev-shortcuts";

const scopeSchema = z.object({
  scope: z.enum(["platform", "agency", "business"]),
  businessId: z.string().regex(BUSINESS_ID_RE).optional(),
  groupId: z.string().uuid().optional(),
});
type Scope = z.infer<typeof scopeSchema>;
const https = z.string().trim().max(500).refine((v) => v === "" || /^https:\/\//.test(v), "Must start with https://");
const secretsSchema = z.object(Object.fromEntries(SECRET_FIELDS.map((f) => [f, z.string().max(4000).optional()])) as Record<(typeof SECRET_FIELDS)[number], z.ZodOptional<z.ZodString>>);

type Ctx = { supabase: { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> }; userId: string };

function scopeIds(s: Scope) {
  if (s.scope === "business" && !s.businessId) throw new Error("Choose a business");
  if (s.scope === "agency" && !s.groupId) throw new Error("Choose an agency");
  return { business_id: s.scope === "business" ? s.businessId! : null, group_id: s.scope === "agency" ? s.groupId! : null };
}

async function assertScope(ctx: Ctx, s: { scope: string; business_id: string | null; group_id: string | null }, reveal = false) {
  const { data, error } = await ctx.supabase.rpc(reveal ? "can_reveal_credential_scope" : "can_manage_credential_scope", { _scope: s.scope, _business: s.business_id, _group: s.group_id });
  if (error) throw new Error("Could not check your access");
  if (data !== true) throw new Error(reveal ? "You don't have permission to reveal credentials here" : "You don't have permission to manage credentials here");
}

async function loadRow(id: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.from("integration_credentials").select("*").eq("id", id).maybeSingle();
  if (error || !data) throw new Error("Credential not found");
  if (data.provider.startsWith("owner_oauth_") || data.provider.startsWith("oauth_app_")) throw new Error("OAuth records are managed only through their dedicated account controls; tokens cannot be revealed.");
  return { admin: supabaseAdmin, row: data };
}

import { asUntypedDb } from "./untyped-db";

async function logEvent(credentialId: string, actor: string, action: "created" | "updated" | "revealed" | "rotated" | "revoked" | "tested", detail: Record<string, unknown> = {}) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin.from("integration_credential_events").insert({ credential_id: credentialId, actor_id: actor, action, detail: detail as never });
  if (error) console.error("[credentials] failed to record credential event:", error.message);
}

const LIST_COLS = "id, scope, business_id, group_id, provider, label, environment, client_id, project_id, account_id, redirect_uri, endpoint, webhook_url, scopes, secret_hints, token_expires_at, status, last_test_at, last_success_at, last_error, usage_count, quota_limit, rotated_at, revoked_at, created_at, updated_at";
export type CredentialSummary = {
  id: string; scope: string; business_id: string | null; group_id: string | null; provider: string; label: string; environment: string;
  client_id: string; project_id: string; account_id: string; redirect_uri: string; endpoint: string; webhook_url: string; scopes: string[];
  secret_hints: Record<string, string>; token_expires_at: string | null; status: string; last_test_at: string | null; last_success_at: string | null;
  last_error: string; usage_count: number; quota_limit: number | null; rotated_at: string | null; revoked_at: string | null; created_at: string; updated_at: string;
  public_id: string | null;
};

/** Lists credentials the caller may manage (RLS decides) — never includes secret values. */
export const listCredentials = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE).optional() }).parse(d ?? {}))
  .handler(async ({ data, context }): Promise<CredentialSummary[]> => {
    let q = context.supabase.from("integration_credentials").select(LIST_COLS).order("created_at", { ascending: false }).limit(200);
    if (data.businessId) q = q.or(`business_id.eq.${data.businessId},scope.neq.business`);
    const { data: rows, error } = await q;
    if (error) throw new Error("Could not load credentials");
    const ids = (rows ?? []).map((r) => r.id);
    const { data: pids } = ids.length ? await context.supabase.from("entity_ids").select("public_id, entity_key").eq("entity_type", "api_config").in("entity_key", ids) : { data: [] };
    const map = new Map((pids ?? []).map((p) => [p.entity_key, p.public_id]));
    return (rows ?? []).map((r) => ({ ...(r as unknown as Omit<CredentialSummary, "public_id">), secret_hints: (r.secret_hints ?? {}) as Record<string, string>, public_id: map.get(r.id) ?? null }));
  });

const saveSchema = scopeSchema.extend({
  id: z.string().uuid().optional(),
  provider: z.string().refine((p) => CREDENTIAL_PROVIDERS.some((x) => x.id === p), "Unknown provider"),
  label: z.string().trim().max(120).default(""),
  environment: z.enum(["production", "sandbox"]).default("production"),
  client_id: z.string().trim().max(300).default(""),
  project_id: z.string().trim().max(200).default(""),
  account_id: z.string().trim().max(200).default(""),
  redirect_uri: https.default(""),
  endpoint: https.default(""),
  webhook_url: https.default(""),
  scopes: z.array(z.string().trim().min(1).max(200)).max(40).default([]),
  token_expires_at: z.string().datetime().nullable().optional(),
  quota_limit: z.number().int().positive().max(100000000).nullable().optional(),
  secrets: secretsSchema.default({}),
  rotate: z.boolean().default(false),
});

/** Creates or updates a credential. New secret values replace only the fields typed; rotate replaces all. */
export const saveCredential = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => saveSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { sealSecrets, openSecrets } = await import("./integration-credentials.server");
    const ctx = context as unknown as Ctx;
    const base = {
      provider: data.provider, label: data.label, environment: data.environment, client_id: data.client_id, project_id: data.project_id,
      account_id: data.account_id, redirect_uri: data.redirect_uri, endpoint: data.endpoint, webhook_url: data.webhook_url, scopes: data.scopes,
      token_expires_at: data.token_expires_at ?? null, quota_limit: data.quota_limit ?? null, updated_at: new Date().toISOString(),
    };
    if (data.id) {
      const { admin, row } = await loadRow(data.id);
      await assertScope(ctx, row);
      if (row.revoked_at) throw new Error("This credential was revoked; add a new one instead");
      const typedAny = Object.values(data.secrets).some((v) => typeof v === "string" && v.trim() !== "");
      const targetChanged = (row.endpoint ?? "") !== data.endpoint || row.provider !== data.provider;
      if (targetChanged && !typedAny) throw new Error("Enter the secret again when you change the provider or address");
      const current = data.rotate || targetChanged ? {} : await openSecrets(row.secrets_ciphertext, row.secrets_iv);
      const typed = Object.fromEntries(Object.entries(data.secrets).filter(([, v]) => typeof v === "string" && v.trim() !== ""));
      const changedSecrets = Object.keys(typed).length > 0 || data.rotate || targetChanged;
      const sealed = await sealSecrets({ ...current, ...typed });
      const patch = {
        ...base,
        ...(changedSecrets ? { secrets_ciphertext: sealed.ciphertext, secrets_iv: sealed.iv, secret_hints: sealed.hints, status: "untested", last_error: "" } : {}),
        ...(data.rotate ? { rotated_at: new Date().toISOString() } : {}),
      };
      const { error } = await admin.from("integration_credentials").update(patch as never).eq("id", data.id);
      if (error) throw new Error("Could not save the credential");
      await logEvent(data.id, context.userId, data.rotate ? "rotated" : "updated", { fields: Object.keys(typed), secretsChanged: changedSecrets });
      return { id: data.id };
    }
    const ids = scopeIds(data);
    await assertScope(ctx, { scope: data.scope, ...ids });
    const sealed = await sealSecrets(data.secrets);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: created, error } = await supabaseAdmin.from("integration_credentials").insert({
      ...base, scope: data.scope, ...ids, secrets_ciphertext: sealed.ciphertext, secrets_iv: sealed.iv, secret_hints: sealed.hints, created_by: context.userId,
    } as never).select("id").single();
    if (error || !created) throw new Error("Could not save the credential");
    await logEvent(created.id, context.userId, "created", { provider: data.provider, scope: data.scope });
    return { id: created.id };
  });

/** Authorized reveal: permission re-checked, every reveal is logged. */
export const revealCredential = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { openSecrets } = await import("./integration-credentials.server");
    const { row } = await loadRow(data.id);
    await assertScope(context as unknown as Ctx, row, true);
    if (row.revoked_at) throw new Error("This credential was revoked");
    const bag = await openSecrets(row.secrets_ciphertext, row.secrets_iv);
    await logEvent(data.id, context.userId, "revealed", { fields: Object.keys(bag) });
    return { secrets: Object.fromEntries(Object.entries(bag).filter(([, v]) => typeof v === "string")) as Record<string, string> };
  });

export const revokeCredential = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), reason: z.string().trim().max(300).default("") }).parse(d))
  .handler(async ({ data, context }) => {
    const { admin, row } = await loadRow(data.id);
    await assertScope(context as unknown as Ctx, row);
    const { error } = await admin.from("integration_credentials").update({ status: "revoked", revoked_at: new Date().toISOString(), secrets_ciphertext: null, secrets_iv: null, updated_at: new Date().toISOString() }).eq("id", data.id);
    if (error) throw new Error("Could not revoke the credential");
    await logEvent(data.id, context.userId, "revoked", { reason: data.reason });
    // Resolve any open API Control Tower errors for this revoked credential.
    const tower = asUntypedDb(admin);
    const { error: resolveErr } = await tower
      .from("api_error_logs")
      .update({ resolution_status: "resolved", resolved_at: new Date().toISOString() })
      .eq("credential_id", data.id)
      .eq("resolution_status", "open");
    if (resolveErr) {
      console.error("[credentials] failed to resolve api error logs on revoke:", resolveErr.message);
    }
    return { ok: true };
  });

/** Real connection test; providers without a test are reported honestly and keep their status. */
export const testCredential = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { openSecrets, testProvider } = await import("./integration-credentials.server");
    const { admin, row } = await loadRow(data.id);
    await assertScope(context as unknown as Ctx, row);
    if (row.revoked_at) throw new Error("This credential was revoked");
    const startedAt = Date.now();
    const result = await testProvider(row, await openSecrets(row.secrets_ciphertext, row.secrets_iv));
    const latencyMs = Math.max(0, Date.now() - startedAt);
    if (result.tested) {
      const { classifyApiError, redactSecrets } = await import("./api-diagnostics");
      const safeMsg = redactSecrets(result.message).slice(0, 500);
      const now = new Date().toISOString();
      const { error: updErr } = await admin.from("integration_credentials").update({
        status: result.ok ? "ok" : "failed", last_test_at: now, last_error: result.ok ? "" : safeMsg,
        ...(result.ok ? { last_success_at: now } : {}),
      }).eq("id", data.id);
      if (updErr) throw new Error("Could not save credential test status");
      await logEvent(data.id, context.userId, "tested", { ok: result.ok, message: safeMsg.slice(0, 300) });
      // Sync probe outcome into API Control Tower health checks & error logs.
      const tower = asUntypedDb(admin);
      const classified = result.ok ? null : classifyApiError(null, safeMsg);
      const resultLabel = result.ok
        ? "Connected successfully"
        : classified!.category.replace(/_/g, " ");
      const { error: hcErr } = await tower.from("api_health_checks").insert({
        credential_id: data.id,
        business_id: row.business_id,
        provider: row.provider,
        ok: result.ok,
        tested: true,
        latency_ms: latencyMs,
        result_label: resultLabel,
        message: safeMsg,
        checked_at: now,
      });
      if (hcErr) {
        console.error("[credentials] failed to record health check:", hcErr.message);
      }
      if (result.ok) {
        const { error: resErr } = await tower
          .from("api_error_logs")
          .update({ resolution_status: "resolved", resolved_at: now })
          .eq("credential_id", data.id)
          .eq("resolution_status", "open");
        if (resErr) {
          console.error("[credentials] failed to resolve open api error logs:", resErr.message);
        }
      } else {
        const { error: logErr } = await tower.from("api_error_logs").insert({
          credential_id: data.id,
          business_id: row.business_id,
          scope: row.scope,
          provider: row.provider,
          integration_name: row.label || row.provider,
          error_category: classified!.category,
          error_message: classified!.message,
          recommended_action: classified!.action,
          resolution_status: "open",
        });
        if (logErr) {
          console.error("[credentials] failed to record api error log:", logErr.message);
        }
      }
    }
    return result;
  });

export type CredentialEvent = { id: number; action: string; detail: string; created_at: string; actor_id: string | null };
export const credentialEvents = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<CredentialEvent[]> => {
    const { data: rows, error } = await context.supabase.from("integration_credential_events").select("id, action, detail, created_at, actor_id").eq("credential_id", data.id).order("created_at", { ascending: false }).limit(100);
    if (error) throw new Error("Could not load history");
    return (rows ?? []).map((r) => ({ id: r.id, action: r.action, detail: JSON.stringify(r.detail ?? {}), created_at: r.created_at, actor_id: r.actor_id }));
  });
