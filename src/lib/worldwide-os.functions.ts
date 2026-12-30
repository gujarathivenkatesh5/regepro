// Server functions for Worldwide All-in-One Business OS:
// Global tax/currency settings, Unified Omnichannel Inbox, Client Portal & E-Signatures,
// Recurring Billing Plans, Automation Playbooks, and Double-Entry Accounting Exports.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { BUSINESS_ID_RE } from "@/lib/business-id";
import { readAllPages } from "@/lib/complete-read";
import { asUntypedDb } from "@/lib/untyped-db";
import {
  DEFAULT_AUTOMATION_PLAYBOOKS,
  nextBillingDate,
  type BillingCadence,
  type JournalExpense,
  type JournalInvoice,
} from "@/lib/worldwide-os-rules";

const bid = z.string().regex(BUSINESS_ID_RE);

export type GlobalSettingsRow = {
  business_id: string;
  country_iso: string;
  currency: string;
  tax_system: "gst" | "vat" | "sales_tax" | "consumption_tax" | "none";
  tax_label: string;
  tax_rate: number;
  tax_inclusive: boolean;
  tax_id_label: string;
  tax_id_value: string;
  invoice_title: string;
  default_language: string;
  rtl_enabled: boolean;
};

export type ConversationRow = {
  id: string;
  business_id: string;
  customer_name: string;
  customer_contact: string;
  channel: "whatsapp" | "sms" | "email" | "instagram" | "facebook" | "webchat" | "review";
  status: "open" | "pending" | "resolved" | "spam";
  subject: string;
  assigned_to: string;
  unread_count: number;
  last_message_preview: string;
  last_message_at: string;
};

export type MessageRow = {
  id: string;
  conversation_id: string;
  direction: "inbound" | "outbound" | "note";
  sender_name: string;
  body: string;
  created_at: string;
};

export type PortalDocRow = {
  id: string;
  token: string;
  doc_type: "proposal" | "contract" | "waiver" | "payment_link";
  title: string;
  customer_name: string;
  customer_email: string;
  body: string;
  amount: number;
  currency: string;
  status: "draft" | "sent" | "signed" | "paid" | "expired" | "cancelled";
  expires_at: string | null;
  signed_at: string | null;
  signer_name: string;
  signature_sha256: string;
  paid_at: string | null;
  created_at: string;
};

export type RecurringPlanRow = {
  id: string;
  customer_name: string;
  customer_email: string;
  title: string;
  amount: number;
  currency: string;
  tax_rate: number;
  cadence: BillingCadence;
  next_bill_date: string;
  dunning_days: number;
  cycles_completed: number;
  status: "active" | "paused" | "cancelled";
  last_billed_at: string | null;
};

export type PlaybookRow = {
  id: string;
  playbook_key: string;
  title: string;
  trigger_event: string;
  channel: "whatsapp" | "sms" | "email" | "push" | "internal";
  delay_minutes: number;
  template_body: string;
  enabled: boolean;
  runs_count: number;
  last_run_at: string | null;
};

type RpcCaller = {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

const INBOX_READ_PERMS = ["crm.view", "crm.own", "crm.manage", "quotes.manage", "marketing.manage"];
const INBOX_WRITE_PERMS = ["crm.own", "crm.manage", "quotes.manage", "marketing.manage"];
const PORTAL_READ_PERMS = [
  "crm.view",
  "crm.own",
  "crm.manage",
  "quotes.manage",
  "finance.view",
  "finance.manage",
];
const PORTAL_WRITE_PERMS = ["crm.manage", "quotes.manage", "finance.manage"];
const BILLING_READ_PERMS = ["finance.view", "finance.manage"];
const BILLING_WRITE_PERMS = ["finance.manage"];
const AUTO_READ_PERMS = ["marketing.manage", "integrations.manage", "workflows.manage", "crm.manage"];
const AUTO_WRITE_PERMS = ["marketing.manage", "integrations.manage", "workflows.manage"];
const GLOBAL_READ_PERMS = ["finance.view", "finance.manage"];
const GLOBAL_WRITE_PERMS = ["finance.manage"];

async function assertManage(
  supabase: unknown,
  businessId: string,
  opts?: { write?: boolean; perms?: readonly string[] },
) {
  const isWrite = opts?.write !== false;
  const permKeys = opts?.perms ? [...opts.perms] : [];
  const rpc = (supabase as RpcCaller).rpc.bind(supabase);
  const auth = (
    supabase as {
      auth?: {
        getUser?: () => Promise<{ data: { user: { id: string } | null }; error: { message: string } | null }>;
      };
    }
  ).auth;
  const userRes = auth?.getUser ? await auth.getUser() : { data: { user: null }, error: null };
  if (userRes.error) throw new Error(`Couldn't verify session: ${userRes.error.message}`);
  const userId = userRes.data.user?.id;
  const [canBiz, adminRes, permRes, viewAs] = await Promise.all([
    rpc("can_manage_business", { _business_id: businessId }),
    userId
      ? rpc("has_role", { _user_id: userId, _role: "admin" })
      : Promise.resolve({ data: false, error: null }),
    permKeys.length > 0
      ? rpc("has_any_business_permission", { _business_id: businessId, _permissions: permKeys })
      : Promise.resolve({ data: false, error: null }),
    isWrite
      ? rpc("view_as_active_for", { _business_id: businessId })
      : Promise.resolve({ data: false, error: null }),
  ]);
  if (canBiz.error) throw new Error(`Couldn't verify business access: ${canBiz.error.message}`);
  if (adminRes.error) throw new Error(`Couldn't verify admin role: ${adminRes.error.message}`);
  if (permRes.error) throw new Error(`Couldn't verify role permission: ${permRes.error.message}`);
  if (isWrite && viewAs.error) {
    throw new Error(`Couldn't verify View-As status: ${viewAs.error.message}`);
  }
  if (isWrite && viewAs.data === true && adminRes.data !== true) {
    throw new Error("Exit View-As before making changes.");
  }
  if (canBiz.data === true) return asUntypedDb(supabase);
  if (adminRes.data === true || permRes.data === true) {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return asUntypedDb(supabaseAdmin);
  }
  throw new Error("You don't have permission to manage this business.");
}

const IMAGE_SIG_RE = /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/;
const TYPED_SIG_RE = /^typed:[^\p{Cc}]{1,120}$/u;
const emailCheck = z.string().email();

// -------- Global Settings --------
export const getGlobalSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid }).parse(d))
  .handler(async ({ data, context }): Promise<GlobalSettingsRow | null> => {
    const db = await assertManage(context.supabase, data.businessId, {
      write: false,
      perms: GLOBAL_READ_PERMS,
    });
    const { data: row, error } = await db
      .from("business_global_settings")
      .select("*")
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return (row as GlobalSettingsRow | null) ?? null;
  });

export const saveGlobalSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bid,
        country_iso: z.string().trim().min(2).max(10),
        currency: z.string().trim().length(3),
        tax_system: z.enum(["gst", "vat", "sales_tax", "consumption_tax", "none"]),
        tax_label: z.string().trim().min(1).max(30),
        tax_rate: z.number().min(0).max(100),
        tax_inclusive: z.boolean(),
        tax_id_label: z.string().trim().min(1).max(40),
        tax_id_value: z.string().trim().max(80).default(""),
        invoice_title: z.string().trim().min(1).max(60),
        default_language: z.string().trim().min(2).max(10).default("en"),
        rtl_enabled: z.boolean().default(false),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId, {
      perms: GLOBAL_WRITE_PERMS,
    });
    const { businessId, ...rest } = data;
    const { error } = await db.from("business_global_settings").upsert(
      {
        business_id: businessId,
        ...rest,
        currency: rest.currency.toUpperCase(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "business_id" },
    );
    if (error) throw new Error(error.message);
    // Keep CRM currency and POS default tax rate aligned when those tables exist.
    const { error: crmErr } = await db.from("crm_settings").upsert(
      {
        business_id: businessId,
        currency: rest.currency.toUpperCase(),
      },
      { onConflict: "business_id" },
    );
    if (crmErr) {
      throw new Error(`Global settings saved, but syncing CRM currency failed: ${crmErr.message}`);
    }
    const { error: taxErr } = await db.from("tax_configurations").upsert(
      {
        business_id: businessId,
        default_tax_rate: rest.tax_rate,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "business_id" },
    );
    if (taxErr) {
      throw new Error(`Global settings saved, but syncing default tax rate failed: ${taxErr.message}`);
    }
    return { ok: true };
  });

// -------- Omnichannel Inbox --------
export const listInboxConversations = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid }).parse(d))
  .handler(async ({ data, context }): Promise<ConversationRow[]> => {
    const db = await assertManage(context.supabase, data.businessId, {
      write: false,
      perms: INBOX_READ_PERMS,
    });
    const { data: rows, error } = await db
      .from("omnichannel_conversations")
      .select("*")
      .eq("business_id", data.businessId)
      .order("last_message_at", { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);
    return (rows ?? []) as ConversationRow[];
  });

export const createInboxConversation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bid,
        customer_name: z.string().trim().min(1).max(120),
        customer_contact: z.string().trim().max(160).default(""),
        channel: z.enum(["whatsapp", "sms", "email", "instagram", "facebook", "webchat", "review"]),
        subject: z.string().trim().max(180).default(""),
        body: z.string().trim().min(1).max(4000),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId, {
      perms: INBOX_WRITE_PERMS,
    });
    const { data: conv, error } = await db
      .from("omnichannel_conversations")
      .insert({
        business_id: data.businessId,
        customer_name: data.customer_name,
        customer_contact: data.customer_contact,
        channel: data.channel,
        subject: data.subject,
        status: "open",
        unread_count: 1,
        last_message_preview: data.body.slice(0, 140),
        last_message_at: new Date().toISOString(),
      })
      .select("id")
      .single();
    if (error || !conv) throw new Error(error?.message ?? "Could not create conversation");
    const convId = String((conv as { id: string }).id);
    const msgRes = await db.from("omnichannel_messages").insert({
      business_id: data.businessId,
      conversation_id: convId,
      direction: "inbound",
      sender_name: data.customer_name,
      body: data.body,
    });
    if (msgRes.error) throw new Error(msgRes.error.message);
    return { id: convId };
  });

export const getInboxMessages = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bid, conversationId: z.string().uuid() }).parse(d),
  )
  .handler(async ({ data, context }): Promise<MessageRow[]> => {
    const db = await assertManage(context.supabase, data.businessId, {
      write: false,
      perms: INBOX_READ_PERMS,
    });
    const rpc = (context.supabase as RpcCaller).rpc.bind(context.supabase);
    const { data: userData } = await context.supabase.auth.getUser();
    const userId = userData.user?.id;
    const [viewAs, canBiz, adminRes, canInboxWrite] = await Promise.all([
      rpc("view_as_active_for", { _business_id: data.businessId }),
      rpc("can_manage_business", { _business_id: data.businessId }),
      userId ? rpc("has_role", { _user_id: userId, _role: "admin" }) : Promise.resolve({ data: false, error: null }),
      rpc("has_any_business_permission", { _business_id: data.businessId, _permissions: INBOX_WRITE_PERMS }),
    ]);
    if (viewAs.error) throw new Error(`Couldn't verify View-As status: ${viewAs.error.message}`);
    if (viewAs.data !== true && (canBiz.data === true || adminRes.data === true || canInboxWrite.data === true)) {
      const { error: readErr } = await db
        .from("omnichannel_conversations")
        .update({ unread_count: 0 })
        .eq("id", data.conversationId)
        .eq("business_id", data.businessId);
      if (readErr) throw new Error(readErr.message);
    }
    const { data: rows, error } = await db
      .from("omnichannel_messages")
      .select("id, conversation_id, direction, sender_name, body, created_at")
      .eq("business_id", data.businessId)
      .eq("conversation_id", data.conversationId)
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    return (rows ?? []) as MessageRow[];
  });

export const sendInboxMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bid,
        conversationId: z.string().uuid(),
        direction: z.enum(["outbound", "note", "inbound"]).default("outbound"),
        sender_name: z.string().trim().max(100).default("Team"),
        body: z.string().trim().min(1).max(4000),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId, {
      perms: INBOX_WRITE_PERMS,
    });
    const { data: conv, error: convCheckErr } = await db
      .from("omnichannel_conversations")
      .select("id")
      .eq("id", data.conversationId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (convCheckErr) throw new Error(convCheckErr.message);
    if (!conv) throw new Error("Conversation not found for this business.");
    const { error } = await db.from("omnichannel_messages").insert({
      business_id: data.businessId,
      conversation_id: data.conversationId,
      direction: data.direction,
      sender_name: data.sender_name,
      body: data.body,
    });
    if (error) throw new Error(error.message);
    const { error: convErr } = await db
      .from("omnichannel_conversations")
      .update({
        last_message_preview: data.body.slice(0, 140),
        last_message_at: new Date().toISOString(),
      })
      .eq("id", data.conversationId)
      .eq("business_id", data.businessId);
    if (convErr) {
      throw new Error(`Message saved, but failed to update conversation preview: ${convErr.message}`);
    }
    return { ok: true };
  });

export const setInboxStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bid,
        conversationId: z.string().uuid(),
        status: z.enum(["open", "pending", "resolved", "spam"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId, {
      perms: INBOX_WRITE_PERMS,
    });
    const { error } = await db
      .from("omnichannel_conversations")
      .update({ status: data.status })
      .eq("id", data.conversationId)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const updateInboxConversation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bid,
        conversationId: z.string().uuid(),
        customer_name: z.string().trim().min(1).max(120),
        customer_contact: z.string().trim().max(160).default(""),
        subject: z.string().trim().max(180).default(""),
        status: z.enum(["open", "pending", "resolved", "spam"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId, {
      perms: INBOX_WRITE_PERMS,
    });
    const { data: updated, error } = await db
      .from("omnichannel_conversations")
      .update({
        customer_name: data.customer_name,
        customer_contact: data.customer_contact,
        subject: data.subject,
        status: data.status,
      })
      .eq("id", data.conversationId)
      .eq("business_id", data.businessId)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!updated) throw new Error("Conversation not found for this business.");
    return { ok: true };
  });

export const deleteInboxConversation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bid, conversationId: z.string().uuid() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId, {
      perms: INBOX_WRITE_PERMS,
    });
    const { data: deleted, error } = await db
      .from("omnichannel_conversations")
      .delete()
      .eq("id", data.conversationId)
      .eq("business_id", data.businessId)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!deleted) throw new Error("Conversation not found for this business.");
    return { ok: true };
  });

// -------- Client Portal & E-Signatures --------
export const listPortalDocuments = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid }).parse(d))
  .handler(async ({ data, context }): Promise<PortalDocRow[]> => {
    const db = await assertManage(context.supabase, data.businessId, {
      write: false,
      perms: PORTAL_READ_PERMS,
    });
    const { data: rows, error } = await db
      .from("client_portal_documents")
      .select(
        "id, token, doc_type, title, customer_name, customer_email, body, amount, currency, status, expires_at, signed_at, signer_name, signature_sha256, paid_at, created_at",
      )
      .eq("business_id", data.businessId)
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);
    return (rows ?? []).map((r) => ({
      ...(r as PortalDocRow),
      amount: Number((r as { amount?: number | string }).amount ?? 0),
    }));
  });

function normalizePortalExpiry(raw: string | null): string | null {
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return new Date(`${raw}T23:59:59Z`).toISOString();
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error("Invalid expiry date.");
  }
  return parsed.toISOString();
}

export const createPortalDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bid,
        doc_type: z.enum(["proposal", "contract", "waiver", "payment_link"]),
        title: z.string().trim().min(2).max(180),
        customer_name: z.string().trim().min(1).max(120),
        customer_email: z.string().trim().max(200).default(""),
        body: z.string().max(15000).default(""),
        amount: z.number().min(0).max(100_000_000).default(0),
        currency: z.string().trim().length(3).default("INR"),
        expires_at: z.string().nullable().default(null),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId, {
      perms: PORTAL_WRITE_PERMS,
    });
    const { data: row, error } = await db
      .from("client_portal_documents")
      .insert({
        business_id: data.businessId,
        doc_type: data.doc_type,
        title: data.title,
        customer_name: data.customer_name,
        customer_email: data.customer_email,
        body: data.body,
        amount: data.amount,
        currency: data.currency.toUpperCase(),
        status: "sent",
        expires_at: normalizePortalExpiry(data.expires_at),
      })
      .select("id, token")
      .single();
    if (error) throw new Error(error.message);
    return row as { id: string; token: string };
  });

export const updatePortalDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bid,
        id: z.string().uuid(),
        title: z.string().trim().min(2).max(180),
        customer_name: z.string().trim().min(1).max(120),
        customer_email: z.string().trim().max(200).default(""),
        amount: z.number().min(0).max(100_000_000),
        currency: z.string().trim().length(3),
        body: z.string().max(15000).default(""),
        expires_at: z.string().nullable().default(null),
        status: z
          .enum(["draft", "sent", "signed", "paid", "expired", "cancelled"])
          .optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId, {
      perms: PORTAL_WRITE_PERMS,
    });
    const { data: existingDoc, error: readErr } = await db
      .from("client_portal_documents")
      .select("id, status")
      .eq("id", data.id)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!existingDoc) throw new Error("Portal document not found.");
    const existing = existingDoc as { id: string; status: string };
    if (existing.status === "signed" || existing.status === "paid") {
      throw new Error("Signed or paid portal documents cannot have their terms edited.");
    }
    if (data.status === "signed" || data.status === "paid") {
      throw new Error(
        "Portal documents can only be marked signed via e-signature or paid via Mark paid.",
      );
    }
    const patch: Record<string, unknown> = {
      title: data.title,
      customer_name: data.customer_name,
      customer_email: data.customer_email,
      amount: data.amount,
      currency: data.currency.toUpperCase(),
      body: data.body,
      expires_at: normalizePortalExpiry(data.expires_at),
    };
    if (data.status !== undefined) {
      patch["status"] = data.status;
    }
    const { data: updated, error: updErr } = await db
      .from("client_portal_documents")
      .update(patch)
      .eq("id", data.id)
      .eq("business_id", data.businessId)
      .not("status", "in", "(signed,paid)")
      .select("id")
      .maybeSingle();
    if (updErr) throw new Error(updErr.message);
    if (!updated) {
      throw new Error("Signed or paid portal documents cannot have their terms edited.");
    }
    return { ok: true };
  });

export const deletePortalDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bid, id: z.string().uuid() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId, {
      perms: PORTAL_WRITE_PERMS,
    });
    const { data: existingDoc, error: readErr } = await db
      .from("client_portal_documents")
      .select("id, status")
      .eq("id", data.id)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!existingDoc) throw new Error("Portal document not found.");
    const existing = existingDoc as { id: string; status: string };
    if (existing.status === "paid") {
      throw new Error("Paid portal documents are linked to invoices and cannot be deleted.");
    }
    const { data: deleted, error: delErr } = await db
      .from("client_portal_documents")
      .delete()
      .eq("id", data.id)
      .eq("business_id", data.businessId)
      .neq("status", "paid")
      .select("id")
      .maybeSingle();
    if (delErr) throw new Error(delErr.message);
    if (!deleted) {
      throw new Error("Paid portal documents are linked to invoices and cannot be deleted.");
    }
    return { ok: true };
  });

export const markPortalDocPaid = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid, id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId, {
      perms: PORTAL_WRITE_PERMS,
    });
    const paidAt = new Date().toISOString();
    const { data: existingDoc, error: readErr } = await db
      .from("client_portal_documents")
      .select("id, title, customer_name, amount, currency, status")
      .eq("id", data.id)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!existingDoc) throw new Error("Portal document not found.");
    const d = existingDoc as {
      id: string;
      title: string;
      customer_name: string;
      amount: number;
      currency?: string | null;
      status: string;
    };
    if (d.status === "paid") {
      throw new Error("This portal document is already marked paid.");
    }
    if (Number(d.amount) > 0) {
      const ref = `PORTAL-${d.id.slice(0, 8).toUpperCase()}`;
      const { data: existingInv, error: existingErr } = await db
        .from("invoices")
        .select("id")
        .eq("business_id", data.businessId)
        .eq("number", ref)
        .maybeSingle();
      if (existingErr) {
        throw new Error(`Could not verify existing invoice: ${existingErr.message}`);
      }
      let invId = (existingInv as { id?: string } | null)?.id ?? null;
      let createdNewInvoice = false;
      if (!invId) {
        // invoices CHECK constraint allows ('draft','issued','partially_paid','paid','void').
        // Insert issued with amount_paid=0 so invoice_payments_check accepts the payment row and
        // invoice_payments_sync transitions status/amount_paid/balance atomically.
        const { data: inv, error: invErr } = await db
          .from("invoices")
          .insert({
            business_id: data.businessId,
            number: ref,
            kind: "invoice",
            currency: (d.currency || "INR").toUpperCase(),
            customer_name: d.customer_name || "Portal Client",
            items: [{ name: d.title, qty: 1, price: Number(d.amount), tax: 0 }],
            status: "issued",
            amount_paid: 0,
            issue_date: paidAt.slice(0, 10),
            created_by: context.userId,
          })
          .select("id")
          .single();
        if (invErr) {
          throw new Error(`Could not create invoice before marking paid: ${invErr.message}`);
        }
        invId = (inv as { id?: string } | null)?.id ?? null;
        if (!invId) {
          throw new Error("Invoice ID was not returned; portal document was not marked paid.");
        }
        createdNewInvoice = true;
      }
      const { data: existingPay, error: payCheckErr } = await db
        .from("invoice_payments")
        .select("id")
        .eq("business_id", data.businessId)
        .eq("invoice_id", invId)
        .eq("reference", ref)
        .maybeSingle();
      if (payCheckErr) {
        throw new Error(`Could not verify invoice payment: ${payCheckErr.message}`);
      }
      if (!existingPay) {
        const { error: payErr } = await db.from("invoice_payments").insert({
          business_id: data.businessId,
          invoice_id: invId,
          amount: Number(d.amount),
          method: "other",
          reference: ref,
          note: `Paid from client portal: ${d.title}`,
          paid_on: paidAt.slice(0, 10),
          created_by: context.userId,
        });
        if (payErr) {
          if (createdNewInvoice) {
            const { error: voidErr } = await db
              .from("invoices")
              .update({ status: "void" })
              .eq("id", invId)
              .eq("business_id", data.businessId);
            if (voidErr) console.error("[worldwide-os] failed to void orphan portal invoice:", voidErr.message);
          }
          throw new Error(`Recording invoice payment failed; portal document was not marked paid: ${payErr.message}`);
        }
      }
    }
    const { data: updated, error: updErr } = await db
      .from("client_portal_documents")
      .update({ status: "paid", paid_at: paidAt })
      .eq("id", data.id)
      .eq("business_id", data.businessId)
      .neq("status", "paid")
      .select("id")
      .maybeSingle();
    if (updErr) throw new Error(updErr.message);
    if (!updated) throw new Error("This portal document is already marked paid.");
    return { ok: true };
  });

// Public token-scoped portal read & e-signature
export type PublicPortalDoc = {
  id: string;
  business_id: string;
  business_name: string;
  business_logo: string;
  doc_type: string;
  title: string;
  customer_name: string;
  body: string;
  amount: number;
  currency: string;
  status: string;
  expires_at: string | null;
  signed_at: string | null;
  signer_name: string;
  signature_sha256: string;
  paid_at: string | null;
  created_at: string;
};

export const getPublicPortalDocument = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ token: z.string().trim().min(8).max(120) }).parse(d))
  .handler(async ({ data }): Promise<PublicPortalDoc | null> => {
    const { createPublicClient } = await import("@/lib/public-client.server");
    const { data: rows, error } = await (createPublicClient() as unknown as RpcCaller).rpc(
      "get_portal_document_by_token",
      { _token: data.token },
    );
    if (error) throw new Error(error.message);
    const first = (rows as PublicPortalDoc[] | null)?.[0];
    return first ? { ...first, amount: Number(first.amount ?? 0) } : null;
  });

export const signPublicPortalDocument = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        token: z.string().trim().min(8).max(120),
        signerName: z.string().trim().min(2).max(120),
        signerEmail: z
          .string()
          .trim()
          .max(200)
          .refine((v) => !v || emailCheck.safeParse(v).success, "Enter a valid email address.")
          .default(""),
        signatureData: z
          .string()
          .max(150000)
          .refine(
            (v) => !v || IMAGE_SIG_RE.test(v) || TYPED_SIG_RE.test(v),
            "Signature must be a valid image or typed name.",
          )
          .default(""),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const [{ getRequestHeader }, { supabaseAdmin }, { createPublicClient }] = await Promise.all([
      import("@tanstack/react-start/server"),
      import("@/integrations/supabase/client.server"),
      import("@/lib/public-client.server"),
    ]);
    const ip = (
      getRequestHeader("cf-connecting-ip") ??
      getRequestHeader("x-real-ip") ??
      getRequestHeader("x-forwarded-for")?.split(",")[0]?.trim() ??
      ""
    ).slice(0, 64);
    const ua = (getRequestHeader("user-agent") ?? "").slice(0, 300);
    const visitor = Array.from(
      new Uint8Array(
        await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`portal-sign:${ip || "unknown"}`)),
      ),
    )
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    const allowed = await supabaseAdmin.rpc("bulk_qr_allow", {
      _visitor: visitor,
      _action: "portal-sign",
      _limit: 10,
      _minutes: 10,
    });
    if (allowed.error) throw new Error("Signature service is temporarily unavailable. Please try again.");
    if (!allowed.data) throw new Error("Too many signing attempts. Please wait a few minutes and try again.");

    const { data: rows, error } = await (createPublicClient() as unknown as RpcCaller).rpc(
      "sign_portal_document",
      {
        _token: data.token,
        _signer_name: data.signerName,
        _signer_email: data.signerEmail,
        _signature_data: data.signatureData,
        _signer_ip: ip || "unknown",
        _signer_ua: ua,
      },
    );
    if (error) throw new Error(error.message);
    const res = (
      rows as { ok: boolean; status: string; signature_sha256: string; signed_at: string }[] | null
    )?.[0];
    if (!res) throw new Error("Signature failed");
    return res;
  });

// -------- Recurring Billing Plans --------
export const listRecurringPlans = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid }).parse(d))
  .handler(async ({ data, context }): Promise<RecurringPlanRow[]> => {
    const db = await assertManage(context.supabase, data.businessId, {
      write: false,
      perms: BILLING_READ_PERMS,
    });
    const { data: rows, error } = await db
      .from("recurring_billing_plans")
      .select("*")
      .eq("business_id", data.businessId)
      .order("next_bill_date", { ascending: true });
    if (error) throw new Error(error.message);
    return (rows ?? []).map((r) => ({
      ...(r as RecurringPlanRow),
      amount: Number((r as { amount?: number | string }).amount ?? 0),
      tax_rate: Number((r as { tax_rate?: number | string }).tax_rate ?? 0),
    }));
  });

export const createRecurringPlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bid,
        customer_name: z.string().trim().min(1).max(120),
        customer_email: z.string().trim().max(200).default(""),
        title: z.string().trim().min(2).max(160),
        amount: z.number().positive().max(100_000_000),
        currency: z.string().trim().length(3).default("INR"),
        tax_rate: z.number().min(0).max(100).default(0),
        cadence: z.enum(["weekly", "monthly", "quarterly", "yearly"]).default("monthly"),
        next_bill_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        dunning_days: z.number().int().min(0).max(60).default(3),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId, {
      perms: BILLING_WRITE_PERMS,
    });
    const { businessId, ...rest } = data;
    const { error } = await db.from("recurring_billing_plans").insert({
      business_id: businessId,
      ...rest,
      currency: rest.currency.toUpperCase(),
      status: "active",
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const runRecurringCycle = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid, id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId, {
      perms: BILLING_WRITE_PERMS,
    });
    const { data: plan, error } = await db
      .from("recurring_billing_plans")
      .select("*")
      .eq("id", data.id)
      .eq("business_id", data.businessId)
      .single();
    if (error || !plan) throw new Error(error?.message ?? "Plan not found");
    const p = plan as RecurringPlanRow;
    if (p.status !== "active") {
      throw new Error(`Cannot run a ${p.status} recurring plan.`);
    }
    const cycleNumber = p.cycles_completed + 1;
    const nextDate = nextBillingDate(p.next_bill_date, p.cadence);
    const nowIso = new Date().toISOString();
    const invNumber = `REC-${p.id.slice(0, 6).toUpperCase()}-C${cycleNumber}`;
    const { data: existingInv, error: existingErr } = await db
      .from("invoices")
      .select("id")
      .eq("business_id", data.businessId)
      .eq("number", invNumber)
      .maybeSingle();
    if (existingErr) throw new Error(existingErr.message);
    let invoiceId = (existingInv as { id?: string } | null)?.id ?? null;
    if (!invoiceId) {
      const { data: createdInv, error: invErr } = await db
        .from("invoices")
        .insert({
          business_id: data.businessId,
          number: invNumber,
          kind: "invoice",
          customer_name: p.customer_name || "Recurring Client",
          items: [
            {
              name: `${p.title} (Cycle ${cycleNumber})`,
              qty: 1,
              price: Number(p.amount),
              tax: Number(p.tax_rate ?? 0),
            },
          ],
          currency: p.currency,
          status: "draft",
          amount_paid: 0,
          issue_date: nowIso.slice(0, 10),
          created_by: context.userId,
        })
        .select("id")
        .single();
      if (invErr) throw new Error(`Could not create cycle invoice: ${invErr.message}`);
      invoiceId = (createdInv as { id?: string } | null)?.id ?? null;
      if (!invoiceId) throw new Error("Cycle invoice was not created; billing cycle was not advanced.");
    }
    const upd = await db
      .from("recurring_billing_plans")
      .update({
        cycles_completed: cycleNumber,
        next_bill_date: nextDate,
        last_billed_at: nowIso,
      })
      .eq("id", data.id)
      .eq("business_id", data.businessId)
      .eq("status", "active")
      .eq("cycles_completed", p.cycles_completed)
      .select("id")
      .maybeSingle();
    if (upd.error) throw new Error(upd.error.message);
    if (!upd.data) {
      throw new Error("This billing cycle was already processed. Refresh and try again.");
    }
    return { nextDate, cycles: cycleNumber, invoiceId };
  });

export const setRecurringStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bid,
        id: z.string().uuid(),
        status: z.enum(["active", "paused", "cancelled"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId, {
      perms: BILLING_WRITE_PERMS,
    });
    const { error } = await db
      .from("recurring_billing_plans")
      .update({ status: data.status })
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const updateRecurringPlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bid,
        id: z.string().uuid(),
        customer_name: z.string().trim().min(1).max(120),
        customer_email: z.string().trim().max(200).default(""),
        title: z.string().trim().min(2).max(160),
        amount: z.number().positive().max(100_000_000),
        currency: z.string().trim().length(3),
        tax_rate: z.number().min(0).max(100).default(0),
        cadence: z.enum(["weekly", "monthly", "quarterly", "yearly"]),
        next_bill_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        dunning_days: z.number().int().min(0).max(60).default(3),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId, {
      perms: BILLING_WRITE_PERMS,
    });
    const { businessId, id, ...rest } = data;
    const { data: updated, error } = await db
      .from("recurring_billing_plans")
      .update({
        ...rest,
        currency: rest.currency.toUpperCase(),
      })
      .eq("id", id)
      .eq("business_id", businessId)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!updated) throw new Error("Recurring billing plan not found.");
    return { ok: true };
  });

export const deleteRecurringPlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bid, id: z.string().uuid() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId, {
      perms: BILLING_WRITE_PERMS,
    });
    const { data: deleted, error } = await db
      .from("recurring_billing_plans")
      .delete()
      .eq("id", data.id)
      .eq("business_id", data.businessId)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!deleted) throw new Error("Recurring billing plan not found.");
    return { ok: true };
  });

// -------- Automation Playbooks --------
export const listAutomationPlaybooks = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid }).parse(d))
  .handler(async ({ data, context }): Promise<PlaybookRow[]> => {
    const db = await assertManage(context.supabase, data.businessId, {
      write: false,
      perms: AUTO_READ_PERMS,
    });
    const { data: existing, error } = await db
      .from("business_automation_playbooks")
      .select("*")
      .eq("business_id", data.businessId)
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    if ((existing ?? []).length === 0) {
      const rpc = (context.supabase as RpcCaller).rpc.bind(context.supabase);
      const { data: userData } = await context.supabase.auth.getUser();
      const userId = userData.user?.id;
      const [viewAs, canBiz, adminRes, canAutoWrite] = await Promise.all([
        rpc("view_as_active_for", { _business_id: data.businessId }),
        rpc("can_manage_business", { _business_id: data.businessId }),
        userId ? rpc("has_role", { _user_id: userId, _role: "admin" }) : Promise.resolve({ data: false, error: null }),
        rpc("has_any_business_permission", { _business_id: data.businessId, _permissions: AUTO_WRITE_PERMS }),
      ]);
      if (viewAs.error) throw new Error(`Couldn't verify View-As status: ${viewAs.error.message}`);
      if (viewAs.data === true || (canBiz.data !== true && adminRes.data !== true && canAutoWrite.data !== true)) {
        return [];
      }
      const { error: seedErr } = await db.from("business_automation_playbooks").insert(
        DEFAULT_AUTOMATION_PLAYBOOKS.map((p) => ({
          business_id: data.businessId,
          ...p,
          enabled: false,
        })),
      );
      if (seedErr) throw new Error(seedErr.message);
      const seeded = await db
        .from("business_automation_playbooks")
        .select("*")
        .eq("business_id", data.businessId)
        .order("created_at", { ascending: true });
      if (seeded.error) throw new Error(seeded.error.message);
      return (seeded.data ?? []) as PlaybookRow[];
    }
    return (existing ?? []) as PlaybookRow[];
  });

export const toggleAutomationPlaybook = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bid,
        id: z.string().uuid(),
        enabled: z.boolean(),
        template_body: z.string().trim().min(5).max(1000).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId, {
      perms: AUTO_WRITE_PERMS,
    });
    const patch: Record<string, unknown> = { enabled: data.enabled };
    if (data.template_body !== undefined) patch["template_body"] = data.template_body;
    const { error } = await db
      .from("business_automation_playbooks")
      .update(patch)
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// -------- Accounting Export Data --------
export const loadAccountingExportData = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid }).parse(d))
  .handler(
    async ({
      data,
      context,
    }): Promise<{
      businessName: string;
      invoices: JournalInvoice[];
      expenses: JournalExpense[];
    }> => {
      const db = await assertManage(context.supabase, data.businessId, {
        write: false,
        perms: GLOBAL_READ_PERMS,
      });
      const [biz, invoicesRaw, expensesRaw] = await Promise.all([
        db.from("businesses").select("name").eq("id", data.businessId).maybeSingle(),
        readAllPages((from, to) =>
          db
            .from<JournalInvoice>("invoices")
            .select("number, issue_date, customer_name, subtotal, discount, tax_total, total, currency, status")
            .eq("business_id", data.businessId)
            .not("status", "in", "(cancelled,draft,void)")
            .order("issue_date", { ascending: false })
            .order("id")
            .range(from, to),
        ),
        readAllPages((from, to) =>
          db
            .from<JournalExpense>("expenses")
            .select("expense_date, created_at, category, description, amount")
            .eq("business_id", data.businessId)
            .order("created_at", { ascending: false })
            .order("id")
            .range(from, to),
        ),
      ]);
      if (biz.error) throw new Error(`Could not load business profile: ${biz.error.message}`);
      return {
        businessName: String((biz.data as { name?: string } | null)?.name ?? "Business"),
        invoices: invoicesRaw.map((i) => ({
          ...i,
          subtotal: Number(i.subtotal ?? 0),
          discount: Number(i.discount ?? 0),
          tax_total: Number(i.tax_total ?? 0),
          total: Number(i.total ?? 0),
        })),
        expenses: expensesRaw.map((e) => ({
          ...e,
          amount: Number(e.amount ?? 0),
        })),
      };
    },
  );
