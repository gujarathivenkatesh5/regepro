import { parseBatchInput } from "./batch-input";
import { createServerFn } from "@tanstack/react-start";
import { whatsappNumberField } from "../whatsapp";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { readAllPages } from "../complete-read";
import { registrationSchema, type Invitation, type BulkBrand, type BulkProfile } from "./rules";
import { CATALOG } from "../catalog";
import { requirePerm, type RpcClient } from "../admin-perms.server";
import { chunkIds } from "../chunk";
import type { PlatformPermission } from "../platform-admin";
import type { LocationSearchResult } from "../business-location";

const invitationInput = z.object({ qrId: z.string().regex(/^BGOS-[A-F0-9]{16}$/), token: z.string().regex(/^[a-f0-9]{64}$/) });
async function hash(token: string) { return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))).map((v) => v.toString(16).padStart(2, "0")).join(""); }
const randomHex = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n))).map((v) => v.toString(16).padStart(2, "0")).join("");
/** Admin calls: the exact permission is checked on the server with the caller's session; denials go to the admin audit. */
async function permDb(context: { supabase: RpcClient; userId: string }, perm: PlatformPermission | PlatformPermission[], action: string) {
  return (await requirePerm(context, perm, { module: "bulk", action })).db;
}

export const getBulkInvitation = createServerFn({ method: "POST" }).inputValidator((d: unknown) => invitationInput.parse(d)).handler(async ({ data }) => {
  const { createPublicClient } = await import("../public-client.server");
  const r = await createPublicClient().rpc("bulk_qr_page", { _qr: data.qrId, _hash: await hash(data.token) });
  if (r.error) throw new Error("Invitation could not be loaded");
  return r.data as unknown as Invitation;
});
export const getBulkBrand = createServerFn({ method: "GET" }).handler(async () => {
  const { createPublicClient } = await import("../public-client.server");
  const r = await createPublicClient().rpc("bulk_qr_brand"); if (r.error) throw new Error("Branding unavailable"); return r.data as unknown as BulkBrand;
});
export const getBulkProfile = createServerFn({ method: "GET" }).inputValidator((d: unknown) => z.object({ qrId: invitationInput.shape.qrId }).parse(d)).handler(async ({ data }) => {
  const { createPublicClient } = await import("../public-client.server");
  const r = await createPublicClient().rpc("bulk_qr_profile", { _qr: data.qrId }); if (r.error) throw new Error("Business page unavailable"); return r.data as unknown as BulkProfile | null;
});
/** What a visitor sees before choosing Smart AI: live catalogue tools plus the real trial/paid plan features and limits. */
export const bulkFeatureCatalog = createServerFn({ method: "GET" }).handler(async () => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const [plans, settings] = await Promise.all([
    supabaseAdmin.from("plans").select("id,name,monthly_price,features,max_ai_drafts_month,max_ai_requests_month,max_staff,max_branches").in("id", ["trial", "starter", "growth", "pro"]).eq("status", "active").order("position"),
    supabaseAdmin.from("bulk_qr_settings").select("trial_days").eq("id", 1).single(),
  ]);
  if (plans.error || settings.error) throw new Error("Plan details unavailable");
  return {
    catalog: CATALOG.filter((c) => c.status === "live").map((c) => ({ name: c.name, category: c.category, features: c.features })),
    trialDays: settings.data.trial_days,
    plans: plans.data.map((p) => ({ id: p.id, name: p.name, monthly: p.monthly_price === null ? null : Number(p.monthly_price), features: p.features, aiDrafts: p.max_ai_drafts_month, aiRequests: p.max_ai_requests_month, staff: p.max_staff, branches: p.max_branches })),
  };
});

export const startBulkBatch = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((d: unknown) => parseBatchInput(d)).handler(async ({ data, context }) => {
  const db = await permDb(context, "bulk.generate", "generate");
  if (data.expiresAt && Date.parse(data.expiresAt) <= Date.now()) throw new Error("Expiry must be in the future");
  const c = await db.from("bulk_qr_campaigns").insert({ name: data.campaign, source: data.source, notes: data.notes, expires_at: data.expiresAt, created_by: context.userId }).select("id").single(); if (c.error) throw c.error;
  const b = await db.from("bulk_qr_batches").insert({ campaign_id: c.data.id, name: data.batch, quantity: data.quantity, created_by: context.userId }).select("id").single(); if (b.error) throw b.error; return b.data;
});
export const generateBulkChunk = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((d: unknown) => z.object({ batchId: z.string().uuid() }).parse(d)).handler(async ({ data, context }) => {
  const db = await permDb(context, "bulk.generate", "generate"); const b = await db.from("bulk_qr_batches").select("quantity").eq("id", data.batchId).single(); if (b.error) throw b.error;
  const count = await db.from("bulk_qr_inventory").select("id", { count: "exact", head: true }).eq("batch_id", data.batchId); if (count.error) throw count.error;
  const needed = Math.min(100, b.data.quantity - (count.count ?? 0)); if (needed <= 0) return { generated: count.count ?? 0, complete: true };
  const secret = process.env["AI_KEYS_SECRET"]; if (!secret) throw new Error("Secure invitation encryption is unavailable");
  const { encryptSecret } = await import("../ai-crypto");
  const rows = await Promise.all(Array.from({ length: needed }, async () => { const token = randomHex(32); const encrypted = await encryptSecret(token, secret); return { qr_id: `BGOS-${randomHex(8).toUpperCase()}`, batch_id: data.batchId, token_hash: await hash(token), token_ciphertext: encrypted.ciphertext, token_iv: encrypted.iv }; }));
  const saved = await db.rpc("bulk_qr_append", { _batch: data.batchId, _rows: rows }); if (saved.error) throw saved.error;
  const actual = await db.from("bulk_qr_inventory").select("id", { count: "exact", head: true }).eq("batch_id", data.batchId); if (actual.error) throw actual.error;
  const complete = (actual.count ?? 0) >= b.data.quantity;
  if (complete) { const n = await db.rpc("bulk_qr_notify", { _key: `batch-generated:${data.batchId}`, _category: "inventory", _title: "Bulk QR codes generated", _status: "generated", _body: `${actual.count ?? 0} QR codes ready for distribution`, _batch: data.batchId }); if (n.error) throw n.error; }
  return { generated: actual.count ?? 0, complete };
});
export const getBulkAdmin = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const db = await permDb(context, "bulk.view", "view");
  const [inventory, campaigns, batches, recipients, events, requests, settings] = await Promise.all([
    readAllPages((a,b) => db.from("bulk_qr_inventory").select("id,qr_id,batch_id,status,product,destination,owner_id,business_id,activated_at,trial_started_at,created_at,deleted_at").is("deleted_at", null).not("status", "in", "(revoked,deleted)").order("created_at", { ascending: false }).order("id").range(a,b)),
    readAllPages((a,b) => db.from("bulk_qr_campaigns").select("*").is("deleted_at", null).neq("status", "revoked").order("created_at", { ascending: false }).order("id").range(a,b)),
    readAllPages((a,b) => db.from("bulk_qr_batches").select("*").is("deleted_at", null).is("revoked_at", null).order("created_at", { ascending: false }).order("id").range(a,b)),
    readAllPages((a,b) => db.from("bulk_qr_recipients").select("*, bulk_qr_inventory!inner(status,deleted_at)").is("deleted_at", null).is("bulk_qr_inventory.deleted_at", null).not("bulk_qr_inventory.status", "in", "(revoked,deleted)").order("id").range(a,b)),
    readAllPages((a,b) => db.from("bulk_qr_events").select("*").order("created_at", { ascending: false }).order("id").range(a,b)),
    readAllPages((a,b) => db.from("bulk_qr_requests").select("*").order("created_at", { ascending: false }).order("id").range(a,b)),
    db.from("bulk_qr_settings").select("*").eq("id",1).single(),
  ]); if (settings.error) throw settings.error;
  const [brand, links] = await Promise.all([
    db.rpc("bulk_qr_brand"),
    readAllPages((a,b) => db.from("bulk_qr_manage_links").select("inventory_id,origin,created_at,expires_at,revoked_at,last_used_at").order("created_at",{ascending:false}).order("id").range(a,b)),
  ]); if (brand.error) throw brand.error;
  const revoked = await db.from("bulk_qr_inventory").select("id", { count: "exact", head: true }).eq("status", "revoked").is("deleted_at", null); if (revoked.error) throw revoked.error;
  const live = new Set(inventory.map((q) => q.id));
  return { inventory,campaigns,batches,recipients: recipients.map(({ bulk_qr_inventory: _inv, ...r }) => r),events: events.filter((e) => live.has(e.qr_id)),requests,settings: settings.data, brand: brand.data as unknown as BulkBrand, manageLinks: links, revokedCount: revoked.count ?? 0 };
});
export const getBulkShareLinks = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((d: unknown) => z.object({ ids: z.array(z.string().uuid()).min(1).max(100) }).parse(d)).handler(async ({ data, context }) => {
  const db = await permDb(context, ["bulk.distribute", "bulk.export"], "links");
  const rows: { id: string; qr_id: string; token_ciphertext: string; token_iv: string }[] = [];
  for (const chunk of chunkIds(data.ids, 40)) {
    const r = await db.from("bulk_qr_inventory").select("id,qr_id,token_ciphertext,token_iv").in("id",chunk).is("deleted_at",null).not("status","in","(revoked,deleted)");
    if (r.error) throw r.error;
    rows.push(...(r.data ?? []));
  }
  const { decryptSecret } = await import("../ai-crypto"); const secret = process.env["AI_KEYS_SECRET"]; if (!secret) throw new Error("Invitation encryption unavailable");
  return Promise.all(rows.map(async (q) => ({ id:q.id,qrId:q.qr_id,token:await decryptSecret(q.token_ciphertext,q.token_iv,secret) })));
});
export const bulkAdminUpdate = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((d: unknown) => z.discriminatedUnion("kind",[
  z.object({ kind:z.literal("campaign"),id:z.string().uuid(),status:z.enum(["active","paused","revoked"]),reason:z.string().max(300).default("") }),
  z.object({ kind:z.literal("inventory"),ids:z.array(z.string().uuid()).min(1).max(500),status:z.enum(["suspended","revoked","deleted","activated"]),reason:z.string().max(300).default("") }),
  z.object({ kind:z.literal("request"),id:z.string().uuid(),status:z.enum(["requested","contacted","quoted","fulfilled","cancelled"]) }),
  z.object({ kind:z.literal("settings"),logo:z.string().max(700000).refine(v=>!v||/^https:\/\//.test(v)||/^data:image\/(png|jpeg|webp);base64,/.test(v),"Use an https logo link"),trialDays:z.number().int().min(0).max(90),manageDays:z.number().int().min(7).max(730) }),
]).parse(d)).handler(async ({ data,context }) => {
  // Revoking and deleting always go through the audited database actions (reason, protection of activated codes, per-record results).
  if((data.kind==="campaign"||data.kind==="inventory")&&data.status==="revoked"&&data.reason.trim().length<3) throw new Error("Enter a reason for revoking (at least 3 characters)");
  if(data.kind==="campaign"&&data.status==="revoked"){ const db=await permDb(context,"bulk.revoke","campaign.revoke"); const r=await db.rpc("bulk_qr_group_action",{_actor:context.userId,_target:"campaign",_id:data.id,_action:"revoke",_payload:{reason:data.reason}}); if(r.error)throw new Error(r.error.message); return {ok:true}; }
  if(data.kind==="inventory"&&(data.status==="revoked"||data.status==="deleted")){ const db=await permDb(context,data.status==="revoked"?"bulk.revoke":["bulk.delete","revoked.delete"],data.status); const r=await db.rpc("bulk_qr_dist_action",{_actor:context.userId,_action:data.status==="revoked"?"revoke":"delete_qr",_ids:data.ids,_payload:{reason:data.reason}}); if(r.error)throw new Error(r.error.message); return {ok:true}; }
  const perm: PlatformPermission[] = data.kind==="campaign"?["bulk.campaigns.manage","bulk.pause"]:data.kind==="inventory"?["bulk.pause"]:data.kind==="request"?["bulk.requests.manage"]:["bulk.settings.manage"];
  const db=await permDb(context,perm,`${data.kind}.update`); let r;
  if(data.kind==="campaign") r=await db.from("bulk_qr_campaigns").update({status:data.status}).eq("id",data.id).neq("status","revoked");
  else if(data.kind==="inventory") { r={error:null as unknown}; for (const chunk of chunkIds(data.ids, 40)) { let q=db.from("bulk_qr_inventory").update({status:data.status}).in("id",chunk).neq("status","revoked").is("deleted_at",null);if(data.status==="activated")q=q.not("business_id","is",null); const cr=await q; if(cr.error){r=cr;break;} } }
  else if(data.kind==="request") r=await db.from("bulk_qr_requests").update({status:data.status}).eq("id",data.id);
  else { const old=await db.from("bulk_qr_settings").select("version").eq("id",1).single();if(old.error)throw old.error;r=await db.from("bulk_qr_settings").update({logo_url:data.logo,trial_days:data.trialDays,manage_days:data.manageDays,version:old.data.version+1,updated_at:new Date().toISOString()}).eq("id",1); }
  if(r.error)throw r.error;const audit=await db.from("audit_logs").insert({actor_id:context.userId,action:`bulk_qr.${data.kind}.changed`,details:data});if(audit.error)throw audit.error;return {ok:true};
});
/** A manual share is recorded through the same distribution action as everything else (one record per QR, send count, event). */
export const recordBulkHandoff = createServerFn({ method:"POST" }).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>z.object({id:z.string().uuid(),channel:z.enum(["whatsapp","sms","email","copy","qr_download","social"]),name:z.string().max(100).default(""),contact:z.string().max(255).default("")}).parse(d)).handler(async({data,context})=>{
  const db=await permDb(context, "bulk.distribute", "share");
  if(data.contact){ const e=await db.rpc("bulk_qr_dist_action",{_actor:context.userId,_action:"edit",_ids:[data.id],_payload:{name:data.name,contact:data.contact,channel:data.channel}});if(e.error)throw new Error(e.error.message); }
  const r=await db.rpc("bulk_qr_dist_action",{_actor:context.userId,_action:"send",_ids:[data.id],_payload:{channel:data.channel}});if(r.error)throw new Error(r.error.message);
  const out=(r.data as unknown as {results:{outcome:string;reason:string}[]}).results[0];if(out&&out.outcome!=="processed")throw new Error(out.reason||"Invitation not shared");return {ok:true};
});
export const assignBulkContacts=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>z.object({rows:z.array(z.object({id:z.string().uuid(),name:z.string().max(100),contact:z.string().min(5).max(255)})).min(1).max(500),channel:z.enum(["whatsapp","sms","email","social"])}).parse(d)).handler(async({data,context})=>{const db=await permDb(context, "bulk.recipients.manage", "assign_contacts");const r=await db.rpc("bulk_qr_assign_contacts",{_actor:context.userId,_rows:data.rows,_channel:data.channel});if(r.error)throw new Error(r.error.message);return {assigned:r.data};});
export const recordBulkVisit=createServerFn({method:"POST"}).inputValidator((d:unknown)=>invitationInput.parse(d)).handler(async({data})=>{
  const {createPublicClient}=await import("../public-client.server"); const tokenHash=await hash(data.token);
  const page=await createPublicClient().rpc("bulk_qr_page",{_qr:data.qrId,_hash:tokenHash});if(page.error||!(page.data as unknown as Invitation)?.available)return {recorded:false};
  const {visitorHash}=await import("../visitor.server");const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
  const r=await supabaseAdmin.rpc("bulk_qr_visit",{_qr:data.qrId,_hash:tokenHash,_visitor:await visitorHash(`bulk:${data.qrId}`)});if(r.error)throw r.error;return {recorded:r.data};
});
export const recordBulkProfileEvent=createServerFn({method:"POST"}).inputValidator((d:unknown)=>z.object({qrId:z.string().min(3).max(40),event:z.enum(["profile_view","profile_click","activated_qr_rescan","qr_exported"]),channel:z.string().max(40).default("")}).parse(d)).handler(async({data})=>{
  const {visitorHash}=await import("../visitor.server");
  const {createPublicClient}=await import("../public-client.server");
  const r=await createPublicClient().rpc("bulk_qr_profile_event" as never,{_qr_id:data.qrId,_event:data.event,_channel:data.channel,_visitor_hash:await visitorHash(`bulk-profile:${data.qrId}`)} as never);
  return {recorded:Boolean(r.data)};
});
// "My QR" = activated codes the signed-in user owns directly OR that point at a business they may manage
// (login-free activation leaves owner_id empty, so ownership comes from the business).
async function managedBusinessIds(supabase: SupabaseClient<Database>): Promise<string[]> {
  const rows=await readAllPages((a,b)=>supabase.from("businesses").select("id").is("deleted_at",null).order("id").range(a,b));
  const ids=(rows as {id:string}[]).map(r=>r.id);
  const checks=await Promise.all(ids.map(async id=>{const r=await supabase.rpc("can_manage_business",{_business_id:id});return r.error||r.data!==true?null:id;}));
  return checks.filter((v):v is string=>!!v);
}
async function ownedQr(context: { supabase: SupabaseClient<Database>; userId: string }, id: string) {
  const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");
  const own=await db.from("bulk_qr_inventory").select("business_id,owner_id").eq("id",id).is("deleted_at",null).eq("status","activated").maybeSingle();
  if(own.error||!own.data?.business_id)throw new Error("Owned QR unavailable");
  if(own.data.owner_id!==context.userId){const ok=await context.supabase.rpc("can_manage_business",{_business_id:own.data.business_id});if(ok.error||ok.data!==true)throw new Error("Owned QR unavailable");}
  return {db,businessId:own.data.business_id as string};
}
export const getMyBulkQrs=createServerFn({method:"GET"}).middleware([requireSupabaseAuth]).handler(async({context})=>{
  const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");
  const cols="id,qr_id,product,destination,google_url,status,business_id,trial_started_at,activated_at,draft";
  const managed=await managedBusinessIds(context.supabase);
  const byOwner=await readAllPages((a,b)=>db.from("bulk_qr_inventory").select(cols).eq("owner_id",context.userId).is("deleted_at",null).eq("status","activated").order("id").range(a,b));
  const byBusiness:typeof byOwner=[];
  for(const chunk of chunkIds(managed, 40)){byBusiness.push(...await readAllPages((a,b)=>db.from("bulk_qr_inventory").select(cols).in("business_id",chunk).is("deleted_at",null).eq("status","activated").order("id").range(a,b)));}
  const seen=new Set<string>();const rows=[...byOwner,...byBusiness].filter(r=>!seen.has(r.id)&&(seen.add(r.id),true)).sort((x,y)=>String(y.activated_at??"").localeCompare(String(x.activated_at??"")));
  const ids=[...new Set(rows.map(r=>r.business_id).filter((v):v is string=>!!v))];
  const businesses: { id: string; bid: string; name: string; subscription_status: string; demo_end_date: string | null; description: string; address: string; city: string; state: string; phone: string; whatsapp: string; website: string; maps_direction_link: string; logo_url: string }[] = [];
  for (const chunk of chunkIds(ids, 40)) {
    const part = await db.from("businesses").select("id,bid,name,subscription_status,demo_end_date,description,address,city,state,phone,whatsapp,website,maps_direction_link,logo_url").in("id",chunk);
    if(part.error)throw part.error;
    businesses.push(...(part.data??[]));
  }
  return {rows,businesses};
});
export const requestBulkAddon=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>z.object({id:z.string().uuid(),kind:z.enum(["nfc","custom_plan"]),quantity:z.number().int().min(1).max(5000),note:z.string().max(1000)}).parse(d)).handler(async({data,context})=>{
  const {db,businessId}=await ownedQr(context,data.id);
  const r=await db.from("bulk_qr_requests").insert({inventory_id:data.id,business_id:businessId,kind:data.kind,quantity:data.quantity,note:data.note,created_by:context.userId});if(r.error)throw r.error;return {ok:true};
});
export const saveBulkBusiness=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>z.object({id:z.string().uuid(),name:z.string().trim().min(2).max(200),description:z.string().max(1000),phone:z.string().regex(/^[6-9]\d{9}$/),address:z.string().min(5).max(300),website:z.string().max(500).refine(v=>!v||/^https:\/\//.test(v)),whatsapp:whatsappNumberField}).parse(d)).handler(async({data,context})=>{
  const {db,businessId}=await ownedQr(context,data.id);
  const r=await context.supabase.from("businesses").update({name:data.name,description:data.description,phone:data.phone,address:data.address,website:data.website,whatsapp:data.whatsapp}).eq("id",businessId).select("id");if(r.error)throw r.error;if(r.data.length!==1)throw new Error("Business could not be updated");return {ok:true};
});

// ---------- Login-free activation and private management links ----------
// The public QR ID + invitation token only allow a single claim; managing a business afterwards needs a separate, secret,
// expiring management key (only its SHA-256 is stored). Possession of a QR ID never grants management.
const manageKey = z.string().regex(/^[a-f0-9]{64}$/);
async function allow(action: string, limit: number, minutes: number) {
  const { visitorHash } = await import("../visitor.server");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const r = await supabaseAdmin.rpc("bulk_qr_allow", { _visitor: await visitorHash(`bulk-qr:${action}`), _action: action, _limit: limit, _minutes: minutes });
  if (r.error) throw new Error("Please try again in a moment");
  if (!r.data) throw new Error("Too many attempts. Please wait a few minutes and try again.");
}
/** An unclaimed invitation is required; searches are never persisted or sent to public Nominatim. */
export const findBulkLocation = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => z.discriminatedUnion("mode", [
    invitationInput.extend({ mode: z.literal("search"), query: z.string().trim().min(3).max(500) }),
    invitationInput.extend({ mode: z.literal("reverse"), latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }),
  ]).parse(input))
  .handler(async ({ data }): Promise<LocationSearchResult> => {
    const { createPublicClient } = await import("../public-client.server");
    const invitation = await createPublicClient().rpc("bulk_qr_page", { _qr: data.qrId, _hash: await hash(data.token) });
    if (invitation.error || !(invitation.data as unknown as Invitation)?.available) return { locations: [], status: "unavailable" };
    try { await allow("location", 30, 1); } catch { return { locations: [], status: "limited" }; }
    const { geocode } = await import("../geocode.server");
    return geocode(data.mode === "search" ? { mode: "search", query: data.query } : { mode: "reverse", latitude: data.latitude, longitude: data.longitude });
  });
export type PublicActivation = { qrId: string; businessBid: string; product: "basic" | "smart"; destination: "webpage" | "google"; googleUrl: string; trial: boolean; trialEnds: string | null; manageExpires: string; manageKey: string };
export const activateBulkQrPublic = createServerFn({ method: "POST" }).inputValidator((d: unknown) => invitationInput.extend({ registration: registrationSchema }).parse(d)).handler(async ({ data }) => {
  await allow("activate", 10, 60);
  const key = randomHex(32);
  const rawDigits = data.registration.mobile.replace(/\D/g, "");
  const cleanMobile = rawDigits.length === 12 && rawDigits.startsWith("91")
    ? rawDigits.slice(2)
    : rawDigits.length === 11 && rawDigits.startsWith("0")
      ? rawDigits.slice(1)
      : rawDigits;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const r = await supabaseAdmin.rpc("bulk_qr_activate_public", {
    _qr: data.qrId,
    _hash: await hash(data.token),
    _data: { ...data.registration, mobile: cleanMobile },
    _manage_hash: await hash(key),
  });
  if (r.error) throw new Error(r.error.message);
  return { ...(r.data as unknown as Omit<PublicActivation, "manageKey">), manageKey: key };
});
export type ManagedQr = { expiresAt: string; qrId: string; status: string; product: "basic" | "smart"; destination: "webpage" | "google"; googleUrl: string; trialStarted: string | null; activatedAt: string;
  business: { bid: string; name: string; description: string; phone: string; whatsapp: string; address: string; website: string; logo: string; accountStatus: string; subscription: string; trialEnds: string | null } };
export const getManagedQr = createServerFn({ method: "POST" }).inputValidator((d: unknown) => z.object({ key: manageKey }).parse(d)).handler(async ({ data }) => {
  await allow("manage-read", 60, 10);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const r = await supabaseAdmin.rpc("bulk_qr_manage_get", { _hash: await hash(data.key) });
  if (r.error) throw new Error("Management page unavailable");
  return (r.data as unknown as ManagedQr | null) ?? null;
});
const validPhone = (v: string) => /^\+?\d[\d\s\-()]{6,18}\d$/.test(v.trim()) && v.replace(/\D/g, "").length >= 8 && v.replace(/\D/g, "").length <= 15;
export const saveManagedBusiness = createServerFn({ method: "POST" }).inputValidator((d: unknown) => z.object({ key: manageKey, name: z.string().trim().min(2).max(200), description: z.string().max(1000), phone: z.string().trim().refine(validPhone, "Enter a valid mobile number (8–15 digits, country code allowed)"), address: z.string().trim().min(5).max(300), website: z.string().max(500).refine((v) => !v || /^https:\/\//.test(v), "Use an https:// website link"), whatsapp: whatsappNumberField }).parse(d)).handler(async ({ data }) => {
  await allow("manage-write", 20, 60);
  const { key, ...business } = data;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const r = await supabaseAdmin.rpc("bulk_qr_manage_save", { _hash: await hash(key), _data: business });
  if (r.error) throw new Error(r.error.message);
  return { ok: true };
});
export const rotateManageLink = createServerFn({ method: "POST" }).inputValidator((d: unknown) => z.object({ key: manageKey }).parse(d)).handler(async ({ data }) => {
  await allow("manage-write", 20, 60);
  const next = randomHex(32);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const r = await supabaseAdmin.rpc("bulk_qr_manage_rotate", { _hash: await hash(data.key), _new_hash: await hash(next) });
  if (r.error) throw new Error(r.error.message);
  return { key: next, expiresAt: (r.data as { expiresAt: string }).expiresAt };
});
export const revokeManageLink = createServerFn({ method: "POST" }).inputValidator((d: unknown) => z.object({ key: manageKey }).parse(d)).handler(async ({ data }) => {
  await allow("manage-write", 20, 60);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const r = await supabaseAdmin.rpc("bulk_qr_manage_revoke", { _hash: await hash(data.key) });
  if (r.error) throw new Error("Could not switch off this link");
  return { revoked: !!r.data };
});
/** Master Admin recovery: replaces every active management link of an activated QR (or only switches them off). */
export const adminManageLink = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((d: unknown) => z.object({ id: z.string().uuid(), issue: z.boolean() }).parse(d)).handler(async ({ data, context }) => {
  const db = await permDb(context, "bulk.recipients.manage", "manage_link");
  const next = data.issue ? randomHex(32) : null;
  const r = await db.rpc("bulk_qr_admin_manage_link", { _inventory: data.id, _new_hash: (next ? await hash(next) : null) as unknown as string, _actor: context.userId });
  if (r.error) throw new Error(r.error.message);
  return { key: next, ...(r.data as { expiresAt: string | null; revoked: number }) };
});


// ---------- Public registration progress and lead capture (login-free, rate-limited, consent required) ----------
export const recordBulkStart = createServerFn({ method: "POST" }).inputValidator((d: unknown) => invitationInput.extend({ product: z.enum(["basic", "smart"]) }).parse(d)).handler(async ({ data }) => {
  const { visitorHash } = await import("../visitor.server");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const r = await supabaseAdmin.rpc("bulk_qr_started", { _qr: data.qrId, _hash: await hash(data.token), _product: data.product, _visitor: await visitorHash(`bulk:${data.qrId}`) });
  if (r.error) return { recorded: false };
  return { recorded: !!r.data };
});
const leadInput = z.object({
  name: z.string().trim().min(2, "Enter your business or contact name").max(200), mobile: z.string().trim().refine(validPhone, "Enter a valid mobile number (8–15 digits, country code allowed)"),
  owner: z.string().max(100).default(""), category: z.string().max(60).default(""), whatsapp: whatsappNumberField.default(""),
  email: z.string().max(255).refine((v) => !v || z.string().email().safeParse(v).success, "Enter a valid email").default(""),
  state: z.string().max(100).default(""), district: z.string().max(100).default(""), city: z.string().max(100).default(""), locality: z.string().max(100).default(""),
  address: z.string().max(300).default(""), website: z.string().max(500).default(""), product: z.enum(["basic", "smart", ""]).default(""),
  message: z.string().max(1000).default(""), consent: z.literal(true, { errorMap: () => ({ message: "Please agree to be contacted first" }) }),
});
export const captureBulkLead = createServerFn({ method: "POST" }).inputValidator((d: unknown) => invitationInput.extend({ kind: z.enum(["contact", "enquiry", "callback"]), lead: leadInput }).parse(d)).handler(async ({ data }) => {
  await allow(`lead-${data.kind}`, 8, 60);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const r = await supabaseAdmin.rpc("bulk_qr_capture_lead", { _qr: data.qrId, _hash: await hash(data.token), _data: data.lead, _kind: data.kind });
  if (r.error) throw new Error(r.error.message);
  return { saved: !!r.data };
});
