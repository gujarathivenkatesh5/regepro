import { BUSINESS_ID_RE } from "@/lib/business-id";
// AI Studio: assistants that read only what the signed-in person may see (their own session + RLS),
// rate-limited per person through allow_studio_ai and counted against the business plan quota.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { generateText } from "./ai.server";
import { cleanAiOutput } from "./ai-text-cleaner";
import { draftAiObjectList, draftAiText, draftAiTextList, parseStructuredAiOutput } from "./ai-output";
import { buildAuditExplainPrompt, buildCaptionPrompt, buildKeywordPrompt, buildStudioPrompt, buildStudioToolPrompt, buildTicketReplyPrompt, studioLanguage, STUDIO_ASSISTANTS, STUDIO_TOOLS, type StudioAssistant, type StudioTool } from "./studio-prompts";

const businessId = z.string().regex(BUSINESS_ID_RE);
type Sb = { rpc: (fn: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown }>; from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any

async function gate(sb: Sb, id: string) {
  const [{ data: ok }, { data: quota }] = await Promise.all([sb.rpc("allow_studio_ai", { _business_id: id }), sb.rpc("ai_quota_ok", { _business_id: id })]);
  if (!ok) throw new Error("AI Studio isn't available for you here, or you've reached 40 requests this hour.");
  if (quota === false) throw new Error("This business has used its AI credits for this month. Upgrade the plan or wait for next month.");
}
async function biz(sb: Sb, id: string) {
  const { loadOwnerAiGuidance } = await import("./review-settings.server");
  const [{ data }, { data: crm }, { data: svcRows }, guidance] = await Promise.all([
    sb.from("businesses").select("name, business_type, custom_business_type_name, location, city, description").eq("id", id).maybeSingle(),
    sb.from("crm_settings").select("currency").eq("business_id", id).maybeSingle(),
    sb.from("business_services").select("name").eq("business_id", id).order("position").limit(50),
    loadOwnerAiGuidance(id),
  ]);
  const currency = typeof crm?.currency === "string" && crm.currency.trim() ? crm.currency.trim() : "";
  const services = ((svcRows ?? []) as { name?: string }[]).map((s) => String(s.name ?? "").trim()).filter(Boolean);
  return {
    name: String(data?.name ?? "the business"),
    category: String(data?.custom_business_type_name || data?.business_type || ""),
    location: String(data?.city || data?.location || ""),
    description: String(data?.description ?? "").trim(),
    services,
    currency,
    brandVoice: guidance.brandVoice,
    customInstructions: guidance.customInstructions,
  };
}
const since = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const sum = (rows: Record<string, unknown>[] | null, k: string) => (rows ?? []).reduce((a, r) => a + Number(r[k] ?? 0), 0);
const keywordSchema = z.object({
  keywords: draftAiObjectList(z.object({
    keyword: draftAiText(160),
    intent: z.unknown().transform((v) => (v === "compare" || v === "buy" || v === "visit" ? v : "discover") as "discover" | "compare" | "buy" | "visit"),
  }), 5, 15, (item) => item.keyword),
});
const captionsSchema = z.object({ options: draftAiTextList(3, 3, 5000) });

const sumByCurrency = (rows: Record<string, unknown>[], k: string, fallbackCur: string) => {
  const byCur = new Map<string, number>();
  for (const r of rows) {
    const cur = String(r["currency"] || fallbackCur || "UNSPECIFIED").toUpperCase();
    byCur.set(cur, (byCur.get(cur) ?? 0) + Number(r[k] ?? 0));
  }
  return [...byCur.entries()]
    .map(([c, v]) => (c === "UNSPECIFIED" ? v.toFixed(0) : `${c} ${v.toFixed(0)}`))
    .join(", ");
};

async function facts(sb: Sb, id: string, a: StudioAssistant, currency = ""): Promise<string[]> {
  const f: string[] = [];
  const money = (v: number) => (currency ? `${currency} ${v.toFixed(0)}` : v.toFixed(0));
  const d30 = since(30);
  const tryq = async (fn: () => Promise<void>) => { try { await fn(); } catch { /* person may not see this data */ } };

  if (["business", "bi", "finance"].includes(a)) {
    await tryq(async () => {
      const { data: inv } = await sb.from("invoices").select("total, balance, status, kind, issue_date, currency").eq("business_id", id).gte("issue_date", d30.slice(0, 10)).neq("status", "void");
      const rows = (inv ?? []) as Record<string, unknown>[];
      const invoiced = rows.filter((r) => r["kind"] === "invoice");
      const sameCurrency = invoiced.every((r) => !r["currency"] || !currency || String(r["currency"]).toUpperCase() === currency.toUpperCase());
      const totalInv = sum(invoiced, "total");
      if (invoiced.length) {
        f.push(`Last 30 days: ${invoiced.length} invoices worth ${sumByCurrency(invoiced, "total", currency)}, ${sumByCurrency(invoiced, "balance", currency)} still unpaid`);
      }
      const { data: ex } = await sb.from("expenses").select("amount, category, status").eq("business_id", id).gte("expense_date", d30.slice(0, 10)).in("status", ["approved", "reimbursed"]);
      const exr = (ex ?? []) as Record<string, unknown>[];
      const totalEx = sum(exr, "amount");
      if (exr.length) {
        const byCat = new Map<string, number>();
        for (const e of exr) byCat.set(String(e["category"]), (byCat.get(String(e["category"])) ?? 0) + Number(e["amount"]));
        f.push(`Last 30 days expenses ${money(totalEx)}: ${[...byCat].sort((x, y) => y[1] - x[1]).slice(0, 5).map(([c, v]) => `${c} ${money(v)}`).join(", ")}`);
      }
      if ((invoiced.length || exr.length) && sameCurrency) {
        f.push(`30-day invoiced minus approved expenses: ${money(totalInv - totalEx)}`);
      }
    });
  }

  if (["business", "bi", "inventory"].includes(a)) {
    await tryq(async () => {
      const { data: low } = await sb.from("products").select("name, stock_qty, reorder_level").eq("business_id", id).eq("track_stock", true);
      const tracked = (low ?? []) as Record<string, unknown>[];
      const out = tracked.filter((p) => Number(p["stock_qty"]) <= 0);
      const lows = tracked.filter((p) => Number(p["stock_qty"]) > 0 && Number(p["stock_qty"]) < Number(p["reorder_level"]));
      if (tracked.length) f.push(`Tracked inventory SKUs: ${tracked.length} (${out.length} out of stock, ${lows.length} below reorder level)`);
      if (out.length) f.push(`Out of stock: ${out.slice(0, 8).map((p) => String(p["name"])).join(", ")}`);
      if (lows.length) f.push(`Low stock: ${lows.slice(0, 8).map((p) => `${p["name"]} (${p["stock_qty"]}/${p["reorder_level"]})`).join(", ")}`);
      if (a === "inventory") {
        const { data: pos } = await sb.from("purchase_orders").select("status, total").eq("business_id", id).limit(200);
        const poRows = (pos ?? []) as Record<string, unknown>[];
        const openPos = poRows.filter((p) => !["received", "cancelled", "closed"].includes(String(p["status"] ?? "").toLowerCase()));
        if (openPos.length) f.push(`Open purchase orders: ${openPos.length} worth ${money(sum(openPos, "total"))}`);
      }
    });
  }

  if (["business", "sales", "bi", "marketing"].includes(a)) {
    await tryq(async () => {
      const { data: leads } = await sb.from("leads").select("status, source, value, custom").eq("business_id", id).gte("created_at", d30);
      const { isDeletedLead } = await import("./crm-lead-assistant");
      const rows = ((leads ?? []) as Record<string, unknown>[]).filter((r) => !isDeletedLead(r as { custom?: unknown }));
      if (rows.length) {
        const by = (k: string) => {
          const m = new Map<string, number>();
          for (const r of rows) m.set(String(r[k] || "unknown"), (m.get(String(r[k] || "unknown")) ?? 0) + 1);
          return [...m].map(([x, n]) => `${x} ${n}`).join(", ");
        };
        f.push(`Last 30 days: ${rows.length} leads (value ${money(sum(rows, "value"))}). By stage: ${by("status")}. By source: ${by("source")}`);
      }
      if (a === "sales" || a === "business" || a === "bi") {
        const [{ data: acts }, { data: quotes }] = await Promise.all([
          sb.from("crm_activities").select("due_at, done_at").eq("business_id", id).is("done_at", null).not("due_at", "is", null).limit(500),
          sb.from("quotations").select("status, total, currency, items").eq("business_id", id).in("status", ["draft", "sent", "accepted"]).limit(300),
        ]);
        const overdue = ((acts ?? []) as { due_at: string }[]).filter((x) => Date.parse(x.due_at) < Date.now()).length;
        if (overdue || (acts ?? []).length) f.push(`Open scheduled follow-ups: ${(acts ?? []).length} (${overdue} overdue)`);
        const qr = (quotes ?? []) as Record<string, unknown>[];
        if (qr.length) {
          const { isMultiSessionQuote } = await import("./multi-session-quote");
          const sentQ = qr.filter((q) => q["status"] === "sent");
          const accQ = qr.filter((q) => q["status"] === "accepted");
          const msCount = qr.filter((q) => isMultiSessionQuote(q["items"])).length;
          f.push(
            `Quotations: ${qr.length} open/accepted (${sentQ.length} awaiting decision${sentQ.length ? ` worth ${sumByCurrency(sentQ, "total", currency)}` : ""}, ${accQ.length} accepted${msCount ? `, ${msCount} multi-day/multi-session` : ""})`,
          );
        }
      }
    });
  }

  if (["business", "marketing", "seo", "bi", "support"].includes(a)) {
    await tryq(async () => {
      const { data: rv } = await sb.from("review_inbox").select("rating, source, reply_status").eq("business_id", id).gte("created_at", since(90));
      const rows = (rv ?? []) as Record<string, unknown>[];
      if (rows.length) f.push(`Last 90 days: ${rows.length} reviews, average ${(sum(rows, "rating") / rows.length).toFixed(1)}★, ${rows.filter((r) => r["reply_status"] !== "posted").length} without a posted reply`);
    });
  }

  if (["marketing", "loyalty", "business", "bi"].includes(a)) {
    await tryq(async () => {
      const { data: proms } = await sb.from("promotion_offers").select("code, status, claimed_count").eq("business_id", id).eq("status", "active").is("deleted_at", null).limit(50);
      const pr = (proms ?? []) as Record<string, unknown>[];
      if (pr.length) f.push(`Active offers/vouchers: ${pr.length} (${sum(pr, "claimed_count")} claimed total)`);
    });
  }

  if (["loyalty", "marketing", "business", "bi"].includes(a)) {
    await tryq(async () => {
      const [{ data: progs }, { data: cards }] = await Promise.all([
        sb.from("loyalty_programs").select("name, active").eq("business_id", id).eq("active", true).is("archived_at", null).limit(50),
        sb.from("loyalty_cards").select("stamps, rewards_available, rewards_redeemed, frozen_at").eq("business_id", id).limit(1000),
      ]);
      const activeCards = ((cards ?? []) as Record<string, unknown>[]).filter((c) => !c["frozen_at"]);
      if ((progs ?? []).length || activeCards.length) {
        f.push(
          `Loyalty: ${(progs ?? []).length} active program(s), ${activeCards.length} active wallet card(s), ${sum(activeCards, "rewards_available")} rewards ready to redeem, ${sum(activeCards, "rewards_redeemed")} redeemed`,
        );
      }
    });
  }

  if (["bookings", "business", "bi"].includes(a)) {
    await tryq(async () => {
      const { data: appts } = await sb.from("appointments").select("status, starts_at").eq("business_id", id).gte("starts_at", d30).lte("starts_at", new Date().toISOString()).limit(500);
      const rows = (appts ?? []) as Record<string, unknown>[];
      if (rows.length) {
        const byStatus = new Map<string, number>();
        for (const r of rows) {
          const st = String(r["status"] || "unknown");
          byStatus.set(st, (byStatus.get(st) ?? 0) + 1);
        }
        f.push(`Last 30 days appointments: ${rows.length} (${[...byStatus].map(([k, v]) => `${k} ${v}`).join(", ")})`);
      }
    });
  }

  if (a === "support" || a === "bi") {
    await tryq(async () => {
      const { data: t } = await sb.from("support_tickets").select("status, priority, due_at, csat").eq("business_id", id).gte("created_at", d30);
      const rows = (t ?? []) as Record<string, unknown>[];
      if (rows.length) {
        const openCount = rows.filter((r) => ["open", "pending"].includes(String(r["status"]))).length;
        const overdueCount = rows.filter((r) => r["due_at"] && Date.parse(String(r["due_at"])) < Date.now() && ["open", "pending"].includes(String(r["status"]))).length;
        const rated = rows.filter((r) => Number(r["csat"]) > 0);
        const csatPart = rated.length ? `, avg CSAT ${(sum(rated, "csat") / rated.length).toFixed(1)}/5` : "";
        f.push(`Last 30 days: ${rows.length} tickets, ${openCount} open, ${overdueCount} overdue${csatPart}`);
      }
    });
  }

  if (a === "workforce" || a === "bi") {
    await tryq(async () => {
      const { data: att } = await sb.from("attendance_records").select("staff_id, flags, check_out_at, work_date").eq("business_id", id).gte("work_date", d30.slice(0, 10));
      const rows = (att ?? []) as Record<string, unknown>[];
      if (rows.length) f.push(`Last 30 days: ${rows.length} attendance records for ${new Set(rows.map((r) => r["staff_id"])).size} staff; ${rows.filter((r) => ((r["flags"] as string[]) ?? []).includes("late")).length} late check-ins; ${rows.filter((r) => !r["check_out_at"]).length} without check-out`);
      const { data: lv } = await sb.from("leave_requests").select("status").eq("business_id", id).gte("created_at", d30);
      if ((lv ?? []).length) f.push(`Leave requests last 30 days: ${(lv ?? []).length}`);
    });
  }

  if (a === "appreciation" || a === "workforce" || a === "business") {
    await tryq(async () => {
      const { data: app } = await sb.from("staff_appreciations").select("rating, created_at").eq("business_id", id).gte("created_at", since(90)).limit(500);
      const rows = (app ?? []) as Record<string, unknown>[];
      if (rows.length) {
        f.push(`Last 90 days staff appreciations: ${rows.length}, average ${(sum(rows, "rating") / rows.length).toFixed(1)}★`);
      }
    });
  }

  if (a === "seo") {
    await tryq(async () => {
      const { data: au } = await sb.from("seo_audits").select("url, score, summary").eq("business_id", id).eq("status", "done").order("created_at", { ascending: false }).limit(1);
      const r = ((au ?? []) as Record<string, unknown>[])[0];
      if (r) f.push(`Latest website check of ${r["url"]}: ${r["summary"]}`);
      const { data: kw } = await sb.from("seo_keywords").select("keyword").eq("business_id", id).limit(20);
      if ((kw ?? []).length) f.push(`Target keywords: ${((kw ?? []) as { keyword: string }[]).map((k) => k.keyword).join(", ")}`);
      const { data: ls } = await sb.from("listings").select("platform, status").eq("business_id", id);
      if ((ls ?? []).length) f.push(`Listings: ${((ls ?? []) as Record<string, unknown>[]).map((l) => `${l["platform"]} ${l["status"]}`).join(", ")}`);
    });
  }

  if (["business", "sales", "bookings", "workforce", "bi", "finance"].includes(a)) {
    await tryq(async () => {
      const [{ data: projs }, { data: sessRows }] = await Promise.all([
        sb.from("projects").select("id, status, budget").eq("business_id", id).not("status", "in", '("completed","cancelled")').limit(200),
        sb.from("universal_project_sessions").select("status, assigned_staff, client_approved").eq("business_id", id).not("status", "in", '("completed","delivered","cancelled")').limit(500),
      ]);
      const pList = (projs ?? []) as Record<string, unknown>[];
      const sList = (sessRows ?? []) as Record<string, unknown>[];
      if (pList.length || sList.length) {
        const unassigned = sList.filter((s) => !Array.isArray(s["assigned_staff"]) || (s["assigned_staff"] as unknown[]).length === 0).length;
        const pendingApp = sList.filter((s) => s["status"] === "awaiting_approval" || !s["client_approved"]).length;
        f.push(
          `Multi-day projects & sessions: ${pList.length} active projects, ${sList.length} upcoming/active sessions (${unassigned} unassigned team, ${pendingApp} awaiting client approval)`,
        );
      }
    });
  }

  if (["business", "bookings", "bi", "finance", "workforce"].includes(a)) {
    await tryq(async () => {
      const [{ data: shoots }, { data: jobs }] = await Promise.all([
        sb.from("studio_shoots").select("status, amount_total").eq("business_id", id).not("status", "in", '("delivered","cancelled")').limit(200),
        sb.from("industry_module_records").select("record_type, status").eq("business_id", id).neq("record_type", "shoot_crew").not("status", "in", '("completed","cancelled")').limit(300),
      ]);
      const shRows = (shoots ?? []) as Record<string, unknown>[];
      if (shRows.length) {
        f.push(`Active shoots/events: ${shRows.length} (contracted total ${money(sum(shRows, "amount_total"))})`);
      }
      const jRows = (jobs ?? []) as Record<string, unknown>[];
      if (jRows.length) {
        f.push(`Open service jobs / field work orders: ${jRows.length}`);
      }
    });
  }

  if (["business", "bi", "finance", "loyalty", "inventory"].includes(a)) {
    await tryq(async () => {
      const [{ data: cOrders }, { data: sOrders }] = await Promise.all([
        sb.from("customer_orders").select("status, grand_total, subtotal").eq("business_id", id).gte("created_at", d30).neq("status", "cancelled").limit(500),
        sb.from("shop_orders").select("status, total").eq("business_id", id).gte("created_at", d30).neq("status", "cancelled").limit(500),
      ]);
      const co = (cOrders ?? []) as Record<string, unknown>[];
      const so = (sOrders ?? []) as Record<string, unknown>[];
      if (co.length || so.length) {
        f.push(`Last 30 days orders: ${co.length} POS/table/online menu orders, ${so.length} Online Shop orders`);
      }
    });
  }

  if (a === "workforce" || a === "business" || a === "bi") {
    await tryq(async () => {
      const [{ data: staffRows }, { data: roleRows }] = await Promise.all([
        sb.from("staff_members").select("id, status").eq("business_id", id).eq("status", "active").is("deleted_at", null).limit(500),
        sb.from("business_roles").select("name").eq("business_id", id).limit(100),
      ]);
      if ((staffRows ?? []).length || (roleRows ?? []).length) {
        const rNames = ((roleRows ?? []) as { name?: string }[]).map((r) => r.name).filter(Boolean).slice(0, 8);
        f.push(`Team & roles: ${(staffRows ?? []).length} active staff across ${(roleRows ?? []).length} custom role(s)${rNames.length ? ` (${rNames.join(", ")})` : ""}`);
      }
    });
  }

  if (a === "marketing" || a === "business" || a === "loyalty") {
    await tryq(async () => {
      const { data: journey } = await sb.from("review_journeys").select("config").eq("business_id", id).maybeSingle();
      if (journey?.config) {
        const { parsePageDesign } = await import("./review-page-styles");
        const pd = parsePageDesign(journey.config);
        f.push(`Customer review page style: "${pd.style}", post-order/quote item auto-select: ${pd.orderReview.autoSelectOrderedItems ? "on" : "off"}`);
      }
    });
  }

  return f;
}

export const askStudio = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId, assistant: z.enum(STUDIO_ASSISTANTS.map((s) => s.id) as [StudioAssistant, ...StudioAssistant[]]), question: z.string().trim().min(3).max(2000), language: z.string().max(40).default("English").transform(studioLanguage) }).parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase as unknown as Sb;
    await gate(sb, data.businessId);
    const b = await biz(sb, data.businessId);
    const f = await facts(sb, data.businessId, data.assistant, b.currency);
    const { loadBusinessAiTaskSettings } = await import("./ai-task-settings.server");
    const taskSettings = await loadBusinessAiTaskSettings(context.supabase, data.businessId, "studio");
    const { assertSafeContent } = await import("./review-safety");
    const answer = assertSafeContent(cleanAiOutput(await generateText(buildStudioPrompt({ assistant: data.assistant, businessName: b.name, category: b.category, location: b.location, description: b.description, services: b.services, brandVoice: b.brandVoice, customInstructions: b.customInstructions, facts: f, question: data.question, language: data.language }), "medium", "studio", { businessId: data.businessId, feature: "studio", taskSettings }), { mode: "plain" }), "studio_ask");
    return { answer, factsUsed: f };
  });

export const suggestKeywords = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId, language: z.string().max(40).default("English").transform(studioLanguage) }).parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase as unknown as Sb;
    await gate(sb, data.businessId);
    const b = await biz(sb, data.businessId);
    const { data: sv } = await sb.from("business_services").select("name").eq("business_id", data.businessId).limit(40);
    const { loadBusinessAiTaskSettings } = await import("./ai-task-settings.server");
    const taskSettings = await loadBusinessAiTaskSettings(context.supabase, data.businessId, "seo");
    const raw = await generateText(buildKeywordPrompt({ businessName: b.name, category: b.category, location: b.location, description: b.description, services: ((sv ?? []) as { name: string }[]).map((s) => s.name), brandVoice: b.brandVoice, customInstructions: b.customInstructions, language: data.language }), "low", "studio", { businessId: data.businessId, feature: "seo", taskSettings });
    return parseStructuredAiOutput(raw, keywordSchema).keywords;
  });

export const draftTicketReply = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId, ticketId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase as unknown as Sb;
    await gate(sb, data.businessId);
    const { data: t } = await sb.from("support_tickets").select("subject, description, name").eq("id", data.ticketId).eq("business_id", data.businessId).maybeSingle();
    if (!t) throw new Error("Ticket not found");
    const [{ data: msgs }, { data: kb }] = await Promise.all([
      sb.from("ticket_messages").select("author_kind, body, internal").eq("ticket_id", data.ticketId).order("created_at"),
      sb.from("kb_articles").select("title, body").eq("business_id", data.businessId).eq("published", true).limit(8),
    ]);
    const b = await biz(sb, data.businessId);
    const thread = [{ who: "Customer", text: String(t.description ?? "") }, ...((msgs ?? []) as Record<string, unknown>[]).filter((m) => !m["internal"]).map((m) => ({ who: m["author_kind"] === "staff" ? "Team" : "Customer", text: String(m["body"]) }))];
    const { loadBusinessAiTaskSettings } = await import("./ai-task-settings.server");
    const taskSettings = await loadBusinessAiTaskSettings(context.supabase, data.businessId, "support");
    const { assertSafeContent } = await import("./review-safety");
    return assertSafeContent(cleanAiOutput(await generateText(buildTicketReplyPrompt({ businessName: b.name, description: b.description, services: b.services, brandVoice: b.brandVoice, customInstructions: b.customInstructions, subject: String(t.subject), thread, kb: (kb ?? []) as { title: string; body: string }[] }), "low", "studio", { businessId: data.businessId, feature: "support", taskSettings }), { mode: "plain" }), "ticket_reply");
  });

export const writeCaptions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId, topic: z.string().trim().min(3).max(500), channel: z.string().max(40), language: z.string().max(40).default("English").transform(studioLanguage) }).parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase as unknown as Sb;
    await gate(sb, data.businessId);
    const b = await biz(sb, data.businessId);
    const { loadBusinessAiTaskSettings } = await import("./ai-task-settings.server");
    const taskSettings = await loadBusinessAiTaskSettings(context.supabase, data.businessId, "growth");
    const { assertSafeContent } = await import("./review-safety");
    const raw = await generateText(buildCaptionPrompt({ businessName: b.name, category: b.category, location: b.location, description: b.description, services: b.services, brandVoice: b.brandVoice, customInstructions: b.customInstructions, topic: data.topic, channel: data.channel, language: data.language }), "low", "studio", { businessId: data.businessId, feature: "growth", taskSettings });
    return parseStructuredAiOutput(raw, captionsSchema).options.map((c) => assertSafeContent(cleanAiOutput(c, { mode: "plain" }), "studio_captions"));
  });

export const explainAudit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId, auditId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase as unknown as Sb;
    await gate(sb, data.businessId);
    const { data: a } = await sb.from("seo_audits").select("url, score, findings").eq("id", data.auditId).eq("business_id", data.businessId).maybeSingle();
    if (!a) throw new Error("Audit not found");
    const { loadBusinessAiTaskSettings } = await import("./ai-task-settings.server");
    const taskSettings = await loadBusinessAiTaskSettings(context.supabase, data.businessId, "seo");
    const text = cleanAiOutput(await generateText(buildAuditExplainPrompt({ url: String(a.url), score: Number(a.score ?? 0), findings: (a.findings ?? []) as { title: string; severity: string; detail: string }[] }), "low", "studio", { businessId: data.businessId, feature: "seo", taskSettings }), { mode: "plain" });
    const { error: updErr } = await sb.from("seo_audits").update({ summary: text }).eq("id", data.auditId).eq("business_id", data.businessId);
    if (updErr) throw new Error(`Audit explanation generated but couldn't be saved: ${updErr.message}`);
    return text;
  });

const MEDIUM_TOOLS = new Set<StudioTool>([
  "whatsapp_broadcast",
  "promo_offer_builder",
  "sop_writer",
  "job_description",
  "faq_generator",
  "executive_action_plan",
]);

export const runStudioTool = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    businessId,
    tool: z.enum(STUDIO_TOOLS.map((t) => t.id) as [StudioTool, ...StudioTool[]]),
    input: z.string().trim().min(3).max(4000),
    language: z.string().max(40).default("English").transform(studioLanguage),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase as unknown as Sb;
    await gate(sb, data.businessId);
    const b = await biz(sb, data.businessId);
    const { loadBusinessAiTaskSettings } = await import("./ai-task-settings.server");
    const taskSettings = await loadBusinessAiTaskSettings(context.supabase, data.businessId, "studio");
    const { assertSafeContent } = await import("./review-safety");
    const output = assertSafeContent(
      cleanAiOutput(
        await generateText(
          buildStudioToolPrompt({ tool: data.tool, businessName: b.name, category: b.category, location: b.location, description: b.description, services: b.services, brandVoice: b.brandVoice, customInstructions: b.customInstructions, input: data.input, language: data.language }),
          MEDIUM_TOOLS.has(data.tool) ? "medium" : "low",
          "studio",
          // Translations (often reviews and replies) keep place and business names as proper nouns.
          { businessId: data.businessId, feature: "studio", taskSettings, ...(data.tool === "translator" ? { protectPlaces: true } : {}) },
        ),
        {
          mode: data.tool === "whatsapp_broadcast" ? "whatsapp" : "plain",
          maxBoldSpans: data.tool === "whatsapp_broadcast" ? 6 : 3,
        },
      ),
      `studio_tool_${data.tool}`,
    );
    return { output };
  });

// ---------- AI Chat (saved conversations) ----------
// Conversations are private to the person and business (RLS: own rows + "ai.use"); every answer goes
// through the central AI router (generateText) with the same rate limit and plan quota as AI Studio.
const chatLanguage = z.string().trim().min(2).max(40).regex(/^[\p{L}\p{M} ()+-]+$/u, "Choose a valid language name.");
const assistantId = z.enum(STUDIO_ASSISTANTS.map((s) => s.id) as [StudioAssistant, ...StudioAssistant[]]);

async function answerChat(sb: Sb, businessId: string, conversationId: string, message: string, history: { role: "user" | "assistant"; content: string }[], assistant: StudioAssistant, language: string, supabase: unknown) {
  language = chatLanguage.safeParse(language).success ? studioLanguage(language) : "English";
  await gate(sb, businessId);
  const b = await biz(sb, businessId);
  const f = await facts(sb, businessId, assistant, b.currency);
  const { loadBusinessAiTaskSettings } = await import("./ai-task-settings.server");
  const { buildChatPrompt } = await import("./studio-prompts");
  const taskSettings = await loadBusinessAiTaskSettings(supabase as never, businessId, "studio");
  const { assertSafeContent } = await import("./review-safety");
  const answer = assertSafeContent(cleanAiOutput(await generateText(buildChatPrompt({ assistant, businessName: b.name, category: b.category, location: b.location, description: b.description, services: b.services, brandVoice: b.brandVoice, customInstructions: b.customInstructions, facts: f, history, message, language }), "medium", "studio", { businessId, feature: "studio", taskSettings }), { mode: "markdown" }), "studio_chat");
  const { data: saved, error } = await sb.from("ai_chat_messages").insert({ conversation_id: conversationId, business_id: businessId, role: "assistant", content: answer }).select("id, role, content, created_at").single();
  if (error) throw new Error("The answer was written but couldn't be saved. Please try again.");
  return saved as { id: string; role: "assistant"; content: string; created_at: string };
}

async function loadConversation(sb: Sb, businessId: string, conversationId: string) {
  const { data: conv, error } = await sb.from("ai_chat_conversations").select("id, business_id, assistant, language").eq("id", conversationId).eq("business_id", businessId).maybeSingle();
  if (error || !conv) throw new Error("This conversation isn't available.");
  const { data: msgs, error: mErr } = await sb.from("ai_chat_messages").select("id, role, content, created_at").eq("conversation_id", conversationId).order("created_at", { ascending: true }).limit(500);
  if (mErr) throw new Error("Couldn't read this conversation. Please try again.");
  return { conv: conv as { id: string; assistant: StudioAssistant; language: string }, msgs: (msgs ?? []) as { id: string; role: "user" | "assistant"; content: string; created_at: string }[] };
}

/** Sends a message. Creates the conversation when conversationId is missing. */
export const sendChatMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId, conversationId: z.string().uuid().optional(), assistant: assistantId.default("business"), language: chatLanguage.optional(), message: z.string().trim().min(1).max(4000) }).parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase as unknown as Sb;
    const { chatTitleFrom } = await import("./studio-prompts");
    let conversationId = data.conversationId;
    let history: { role: "user" | "assistant"; content: string }[] = [];
    let assistant = data.assistant; let language = data.language ?? "English";
    if (conversationId) {
      const { conv, msgs } = await loadConversation(sb, data.businessId, conversationId);
      history = msgs; assistant = conv.assistant; language = data.language ?? conv.language;
      if (data.language && data.language !== conv.language) {
        await sb.from("ai_chat_conversations").update({ language }).eq("id", conversationId).eq("business_id", data.businessId);
      }
    } else {
      const { data: conv, error } = await sb.from("ai_chat_conversations").insert({ business_id: data.businessId, title: chatTitleFrom(data.message), assistant, language }).select("id").single();
      if (error || !conv) throw new Error("You can't start an AI chat in this business.");
      conversationId = (conv as { id: string }).id;
    }
    const { data: userMsg, error: uErr } = await sb.from("ai_chat_messages").insert({ conversation_id: conversationId, business_id: data.businessId, role: "user", content: data.message }).select("id, role, content, created_at").single();
    if (uErr) throw new Error("Your message couldn't be saved. Please try again.");
    const userMessage = userMsg as { id: string; role: "user"; content: string; created_at: string };
    // The question is saved even when no answer can be written, so the person can press Regenerate later.
    try {
      const reply = await answerChat(sb, data.businessId, conversationId!, data.message, history, assistant, language, context.supabase);
      return { conversationId: conversationId!, userMessage, reply, error: null as string | null };
    } catch (e) {
      return { conversationId: conversationId!, userMessage, reply: null, error: e instanceof Error ? e.message : "The AI couldn't answer. Please try again." };
    }
  });

/** Regenerates the last answer, or — with editMessageId — edits that message, drops everything after it and answers again. */
export const regenerateChatReply = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId, conversationId: z.string().uuid(), editMessageId: z.string().uuid().optional(), newText: z.string().trim().min(1).max(4000).optional(), language: chatLanguage.optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase as unknown as Sb;
    const { conv, msgs } = await loadConversation(sb, data.businessId, data.conversationId);
    const idx = data.editMessageId ? msgs.findIndex((m) => m.id === data.editMessageId && m.role === "user") : msgs.map((m) => m.role).lastIndexOf("user");
    if (idx < 0) throw new Error("There is no message to answer again.");
    const target = msgs[idx]!;
    const text = data.editMessageId && data.newText ? data.newText : target.content;
    const later = msgs.slice(idx + 1).map((m) => m.id);
    const language = data.language ?? conv.language;
    // Generate the replacement reply BEFORE removing later messages so AI/quota errors never wipe chat history.
    const reply = await answerChat(sb, data.businessId, conv.id, text, msgs.slice(0, idx), conv.assistant, language, context.supabase);
    if (later.length) {
      const { error } = await sb.from("ai_chat_messages").delete().in("id", later).eq("business_id", data.businessId);
      if (error) throw new Error("A new reply was generated, but the older replies couldn't be replaced.");
    }
    if (text !== target.content) {
      const { error } = await sb.from("ai_chat_messages").update({ content: text }).eq("id", target.id).eq("business_id", data.businessId);
      if (error) throw new Error("Couldn't save the edited message.");
    }
    return { removed: later, editedId: target.id, editedText: text, reply };
  });
