import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { readAllPages } from "../complete-read";
import { registrationSchema, type Invitation, type BulkBrand, type BulkProfile } from "./rules";
import { CATALOG } from "../catalog";

const invitationInput = z.object({ qrId: z.string().regex(/^BGOS-[A-F0-9]{16}$/), token: z.string().regex(/^[a-f0-9]{64}$/) });
async function hash(token: string) { return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))).map((v) => v.toString(16).padStart(2, "0")).join(""); }
const randomHex = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n))).map((v) => v.toString(16).padStart(2, "0")).join("");
async function adminDb(context: { supabase: { rpc: Function }; userId: string }) {
  const r = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  if (r.error || !r.data) throw new Error("Master Admin permission required");
  return (await import("@/integrations/supabase/client.server")).supabaseAdmin;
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
export const getBulkReviewBrand=createServerFn({method:"GET"}).inputValidator((d:unknown)=>z.object({businessId:z.string().max(20)}).parse(d)).handler(async({data})=>{const {createPublicClient}=await import("../public-client.server");const r=await createPublicClient().rpc("bulk_qr_review_brand",{_business:data.businessId});if(r.error)throw new Error("New QR branding unavailable");return r.data as unknown as BulkBrand|null;});
export const getBulkProfile = createServerFn({ method: "GET" }).inputValidator((d: unknown) => z.object({ qrId: invitationInput.shape.qrId }).parse(d)).handler(async ({ data }) => {
  const { createPublicClient } = await import("../public-client.server");
  const r = await createPublicClient().rpc("bulk_qr_profile", { _qr: data.qrId }); if (r.error) throw new Error("Business page unavailable"); return r.data as unknown as BulkProfile | null;
});
export const bulkFeatureCatalog = createServerFn({ method: "GET" }).handler(() => CATALOG.filter((c) => c.status === "live").map((c) => ({ name: c.name, category: c.category, features: c.features })));

export const startBulkBatch = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((d: unknown) => z.object({ campaign: z.string().trim().min(2).max(100), batch: z.string().trim().min(2).max(100), quantity: z.number().int().min(1).max(5000), source: z.string().max(100).default(""), notes: z.string().max(500).default(""), expiresAt: z.string().datetime().nullable().default(null) }).parse(d)).handler(async ({ data, context }) => {
  const db = await adminDb(context);
  if (data.expiresAt && Date.parse(data.expiresAt) <= Date.now()) throw new Error("Expiry must be in the future");
  const c = await db.from("bulk_qr_campaigns").insert({ name: data.campaign, source: data.source, notes: data.notes, expires_at: data.expiresAt, created_by: context.userId }).select("id").single(); if (c.error) throw c.error;
  const b = await db.from("bulk_qr_batches").insert({ campaign_id: c.data.id, name: data.batch, quantity: data.quantity, created_by: context.userId }).select("id").single(); if (b.error) throw b.error; return b.data;
});
export const generateBulkChunk = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((d: unknown) => z.object({ batchId: z.string().uuid() }).parse(d)).handler(async ({ data, context }) => {
  const db = await adminDb(context); const b = await db.from("bulk_qr_batches").select("quantity").eq("id", data.batchId).single(); if (b.error) throw b.error;
  const count = await db.from("bulk_qr_inventory").select("id", { count: "exact", head: true }).eq("batch_id", data.batchId); if (count.error) throw count.error;
  const needed = Math.min(100, b.data.quantity - (count.count ?? 0)); if (needed <= 0) return { generated: count.count ?? 0, complete: true };
  const secret = process.env["AI_KEYS_SECRET"]; if (!secret) throw new Error("Secure invitation encryption is unavailable");
  const { encryptSecret } = await import("../ai-crypto");
  const rows = await Promise.all(Array.from({ length: needed }, async () => { const token = randomHex(32); const encrypted = await encryptSecret(token, secret); return { qr_id: `BGOS-${randomHex(8).toUpperCase()}`, batch_id: data.batchId, token_hash: await hash(token), token_ciphertext: encrypted.ciphertext, token_iv: encrypted.iv }; }));
  const saved = await db.rpc("bulk_qr_append", { _batch: data.batchId, _rows: rows }); if (saved.error) throw saved.error;
  const actual = await db.from("bulk_qr_inventory").select("id", { count: "exact", head: true }).eq("batch_id", data.batchId); if (actual.error) throw actual.error;
  return { generated: actual.count ?? 0, complete: (actual.count ?? 0) >= b.data.quantity };
});
export const getBulkAdmin = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const db = await adminDb(context);
  const [inventory, campaigns, batches, recipients, events, requests, settings] = await Promise.all([
    readAllPages((a,b) => db.from("bulk_qr_inventory").select("id,qr_id,batch_id,status,product,destination,owner_id,business_id,activated_at,trial_started_at,created_at,deleted_at").order("created_at", { ascending: false }).order("id").range(a,b)),
    readAllPages((a,b) => db.from("bulk_qr_campaigns").select("*").order("created_at", { ascending: false }).order("id").range(a,b)),
    readAllPages((a,b) => db.from("bulk_qr_batches").select("*").order("created_at", { ascending: false }).order("id").range(a,b)),
    readAllPages((a,b) => db.from("bulk_qr_recipients").select("*").order("id").range(a,b)),
    readAllPages((a,b) => db.from("bulk_qr_events").select("*").order("created_at", { ascending: false }).order("id").range(a,b)),
    readAllPages((a,b) => db.from("bulk_qr_requests").select("*").order("created_at", { ascending: false }).order("id").range(a,b)),
    db.from("bulk_qr_settings").select("*").eq("id",1).single(),
  ]); if (settings.error) throw settings.error;
  return { inventory,campaigns,batches,recipients,events,requests,settings: settings.data };
});
export const getBulkShareLinks = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((d: unknown) => z.object({ ids: z.array(z.string().uuid()).min(1).max(100) }).parse(d)).handler(async ({ data, context }) => {
  const db = await adminDb(context); const r = await db.from("bulk_qr_inventory").select("id,qr_id,token_ciphertext,token_iv").in("id",data.ids).is("deleted_at",null); if (r.error) throw r.error;
  const { decryptSecret } = await import("../ai-crypto"); const secret = process.env["AI_KEYS_SECRET"]; if (!secret) throw new Error("Invitation encryption unavailable");
  return Promise.all(r.data.map(async (q) => ({ id:q.id,qrId:q.qr_id,token:await decryptSecret(q.token_ciphertext,q.token_iv,secret) })));
});
export const bulkAdminUpdate = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((d: unknown) => z.discriminatedUnion("kind",[
  z.object({ kind:z.literal("campaign"),id:z.string().uuid(),status:z.enum(["active","paused","revoked"]) }),
  z.object({ kind:z.literal("inventory"),ids:z.array(z.string().uuid()).min(1).max(500),status:z.enum(["suspended","revoked","deleted","activated"]) }),
  z.object({ kind:z.literal("request"),id:z.string().uuid(),status:z.enum(["requested","contacted","quoted","fulfilled","cancelled"]) }),
  z.object({ kind:z.literal("settings"),brandName:z.string().min(2).max(100),logo:z.string().max(700000),phone:z.string().regex(/^[6-9]\d{9}$/),cta:z.string().min(5).max(200),attribution:z.string().min(5).max(100),trialDays:z.number().int().min(0).max(90),resumeDays:z.number().int().min(1).max(30) }),
]).parse(d)).handler(async ({ data,context }) => {
  const db=await adminDb(context); let r;
  if(data.kind==="campaign") r=await db.from("bulk_qr_campaigns").update({status:data.status}).eq("id",data.id);
  else if(data.kind==="inventory") { let q=db.from("bulk_qr_inventory").update({status:data.status,...(data.status==="deleted"?{deleted_at:new Date().toISOString()}: {})}).in("id",data.ids);if(data.status==="activated")q=q.not("business_id","is",null).is("deleted_at",null); r=await q; }
  else if(data.kind==="request") r=await db.from("bulk_qr_requests").update({status:data.status}).eq("id",data.id);
  else { const old=await db.from("bulk_qr_settings").select("version").eq("id",1).single();if(old.error)throw old.error;r=await db.from("bulk_qr_settings").update({brand_name:data.brandName,logo_url:data.logo,phone:data.phone,cta:data.cta,attribution:data.attribution,trial_days:data.trialDays,resume_days:data.resumeDays,version:old.data.version+1,updated_at:new Date().toISOString()}).eq("id",1); }
  if(r.error)throw r.error;const audit=await db.from("audit_logs").insert({actor_id:context.userId,action:`bulk_qr.${data.kind}.changed`,details:data});if(audit.error)throw audit.error;return {ok:true};
});
export const recordBulkHandoff = createServerFn({ method:"POST" }).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>z.object({id:z.string().uuid(),channel:z.enum(["whatsapp","sms","email","copy","qr_download","social"]),name:z.string().max(100).default(""),contact:z.string().max(255).default("")}).parse(d)).handler(async({data,context})=>{
  const db=await adminDb(context);
  if(data.contact){ const recipient=await db.from("bulk_qr_recipients").insert({qr_id:data.id,name:data.name,contact:data.contact,channel:data.channel});if(recipient.error&&recipient.error.code!=="23505")throw recipient.error;if(recipient.error)throw new Error("This QR already has an intended recipient; choose another QR"); }
  const e=await db.from("bulk_qr_events").insert({qr_id:data.id,event:"manual_handoff",channel:data.channel,actor_id:context.userId});if(e.error)throw e.error;
  const updated=await db.from("bulk_qr_inventory").update({status:"shared"}).eq("id",data.id).eq("status","available");if(updated.error)throw updated.error;return {ok:true};
});
export const assignBulkContacts=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>z.object({rows:z.array(z.object({id:z.string().uuid(),name:z.string().max(100),contact:z.string().min(5).max(255)})).min(1).max(500),channel:z.enum(["whatsapp","sms","email","social"])}).parse(d)).handler(async({data,context})=>{const db=await adminDb(context);const r=await db.rpc("bulk_qr_assign_contacts",{_actor:context.userId,_rows:data.rows,_channel:data.channel});if(r.error)throw new Error(r.error.message);return {assigned:r.data};});
export const activateBulkQr=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>invitationInput.extend({registration:registrationSchema}).parse(d)).handler(async({data,context})=>{
  const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
  const r=await supabaseAdmin.rpc("bulk_qr_activate",{_actor:context.userId,_qr:data.qrId,_hash:await hash(data.token),_data:data.registration});if(r.error)throw new Error(r.error.message);
  return r.data as {qrId:string;businessBid:string;businessId:string};
});
export const recordBulkVisit=createServerFn({method:"POST"}).inputValidator((d:unknown)=>invitationInput.parse(d)).handler(async({data})=>{
  const {createPublicClient}=await import("../public-client.server"); const tokenHash=await hash(data.token);
  const page=await createPublicClient().rpc("bulk_qr_page",{_qr:data.qrId,_hash:tokenHash});if(page.error||!(page.data as unknown as Invitation)?.available)return {recorded:false};
  const {visitorHash}=await import("../visitor.server");const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
  const r=await supabaseAdmin.rpc("bulk_qr_visit",{_qr:data.qrId,_hash:tokenHash,_visitor:await visitorHash(`bulk:${data.qrId}`)});if(r.error)throw r.error;return {recorded:r.data};
});
export const saveBulkDraft=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>invitationInput.extend({registration:registrationSchema}).parse(d)).handler(async({data,context})=>{
  const {supabaseAdmin}=await import("@/integrations/supabase/client.server");const r=await supabaseAdmin.rpc("bulk_qr_save_draft",{_actor:context.userId,_qr:data.qrId,_hash:await hash(data.token),_draft:data.registration});if(r.error)throw new Error(r.error.message);return {saved:true};
});
export const getBulkDraft=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>invitationInput.parse(d)).handler(async({data,context})=>{
  const {supabaseAdmin}=await import("@/integrations/supabase/client.server");const r=await supabaseAdmin.from("bulk_qr_inventory").select("draft").eq("qr_id",data.qrId).eq("token_hash",await hash(data.token)).eq("draft_owner",context.userId).gt("draft_until",new Date().toISOString()).maybeSingle();if(r.error)throw r.error;return r.data?.draft??null;
});
export const getMyBulkQrs=createServerFn({method:"GET"}).middleware([requireSupabaseAuth]).handler(async({context})=>{
  const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");
  const rows=await readAllPages((a,b)=>db.from("bulk_qr_inventory").select("id,qr_id,product,destination,google_url,status,business_id,trial_started_at,activated_at,draft").eq("owner_id",context.userId).is("deleted_at",null).order("created_at",{ascending:false}).order("id").range(a,b));
  const ids=rows.map(r=>r.business_id).filter((v):v is string=>!!v);
  const businesses=ids.length?await db.from("businesses").select("id,bid,name,subscription_status,demo_end_date,description,address,city,state,phone,whatsapp,website,maps_direction_link,logo_url").in("id",ids):{data:[],error:null};if(businesses.error)throw businesses.error;
  return {rows,businesses:businesses.data??[]};
});
export const requestBulkAddon=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>z.object({id:z.string().uuid(),kind:z.enum(["nfc","custom_plan"]),quantity:z.number().int().min(1).max(5000),note:z.string().max(1000)}).parse(d)).handler(async({data,context})=>{
  const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");const own=await db.from("bulk_qr_inventory").select("business_id").eq("id",data.id).eq("owner_id",context.userId).single();if(own.error||!own.data.business_id)throw new Error("Owned QR unavailable");
  const r=await db.from("bulk_qr_requests").insert({inventory_id:data.id,business_id:own.data.business_id,kind:data.kind,quantity:data.quantity,note:data.note,created_by:context.userId});if(r.error)throw r.error;return {ok:true};
});
export const saveBulkBusiness=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>z.object({id:z.string().uuid(),name:z.string().trim().min(2).max(200),description:z.string().max(1000),phone:z.string().regex(/^[6-9]\d{9}$/),address:z.string().min(5).max(300),website:z.string().max(500).refine(v=>!v||/^https:\/\//.test(v)),whatsapp:z.string().max(15)}).parse(d)).handler(async({data,context})=>{
  const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");const own=await db.from("bulk_qr_inventory").select("business_id").eq("id",data.id).eq("owner_id",context.userId).single();if(own.error||!own.data.business_id)throw new Error("Owned QR unavailable");
  const r=await context.supabase.from("businesses").update({name:data.name,description:data.description,phone:data.phone,address:data.address,website:data.website,whatsapp:data.whatsapp}).eq("id",own.data.business_id).select("id");if(r.error)throw r.error;if(r.data.length!==1)throw new Error("Business could not be updated");return {ok:true};
});