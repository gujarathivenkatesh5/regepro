import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { LOYALTY_KEYS } from "./loyalty-access";
import { BUSINESS_ID_RE } from "./business-id";
import { readAllPages } from "./complete-read";
import { chunkIds } from "./chunk";
import { allowRateLimit, redisConfigured } from "./redis.server";
import type { UntypedDbClient } from "./untyped-db";
const schema = z.object({ code:z.string().regex(/^[A-Za-z0-9]{6,12}$/),kind:z.enum(["card","pack","voucher","account"]) });
const source = {card:["loyalty_cards","wallet_passes","wallet_sync_queue","card_id"],pack:["loyalty_visit_packs","visit_pack_wallet_passes","visit_pack_wallet_queue","pack_id"],voucher:["customer_vouchers","customer_voucher_wallet_passes","customer_voucher_wallet_queue","voucher_id"],account:["loyalty_accounts","loyalty_account_wallet_passes","loyalty_account_wallet_queue","account_id"]} as const;
// Dynamic names come only from the fixed source map. Caller-scoped reads and SQL permissions precede every privileged write.
type Client = UntypedDbClient & { rpc:(f:string,a?:Record<string,unknown>)=>PromiseLike<{data:unknown;error:unknown}> };
export const ownerWalletStatus = createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>schema.parse(d)).handler(async({data,context})=>{
 const [table,passes,queue,key]=source[data.kind]; const client=context.supabase as unknown as Client;
 const {supabaseAdmin}=await import("@/integrations/supabase/client.server"); const sa=supabaseAdmin as unknown as Client;
 const isMasterRes = await client.rpc("has_role", { _user_id: context.userId, _role: "admin" });
 const isMaster = isMasterRes.data === true;
 const row=await (isMaster ? sa : client).from<{id:string;business_id:string}>(table).select("id,business_id").eq("code",data.code.toUpperCase()).maybeSingle();
 if(row.error||!row.data) throw new Error("Card not found for this business.");
 if(!isMaster){
   const permission=await client.rpc("has_business_permission",{_business_id:row.data.business_id,_permission:"loyalty.manage"});
   if(permission.data!==true) throw new Error("Only loyalty managers can view synchronization details.");
 }
 let pq=sa.from<{status:string;last_synced_at?:string|null}>(passes).select("status,last_synced_at").eq(key,row.data.id); if(data.kind!=="account") pq=pq.eq("platform","google");
 const [p,q]=await Promise.all([pq.maybeSingle(),sa.from<{attempts:number;queued_at:string;last_error:string|null}>(queue).select("attempts,queued_at,last_error").eq(key,row.data.id).maybeSingle()]);
 if(p.error||q.error) throw new Error("Couldn't load synchronization status.");
 return {exists:!!p.data,status:String(p.data?.status??"not_issued"),lastSynced:p.data?.last_synced_at as string|null|undefined,pending:!!q.data,attempts:Number(q.data?.attempts??0),failed:!!q.data?.last_error};
});
export const retryOwnerWallet = createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>schema.parse(d)).handler(async({data,context})=>{
 const [table,passes,queue,key]=source[data.kind]; const client=context.supabase as unknown as Client;
 const {supabaseAdmin}=await import("@/integrations/supabase/client.server"); const sa=supabaseAdmin as unknown as Client;
 const isMasterRes = await client.rpc("has_role", { _user_id: context.userId, _role: "admin" });
 const isMaster = isMasterRes.data === true;
 const row=await (isMaster ? sa : client).from<{id:string;business_id:string}>(table).select("id,business_id").eq("code",data.code.toUpperCase()).maybeSingle();
 if(row.error||!row.data) throw new Error("Card not found for this business.");
 if(!isMaster){
   const [permission,viewAs]=await Promise.all([client.rpc("has_business_permission",{_business_id:row.data.business_id,_permission:"loyalty.manage"}),client.rpc("view_as_active_for",{_business_id:row.data.business_id})]);
   if(permission.data!==true||viewAs.data===true) throw new Error("Only loyalty managers can retry synchronization.");
 }
 let pq=sa.from<{status:string}>(passes).select("status").eq(key,row.data.id); if(data.kind!=="account") pq=pq.eq("platform","google");
 const applePassRes = data.kind === "card"
   ? await sa.from<{status:string}>(passes).select("status").eq(key,row.data.id).eq("platform","apple").eq("status","active").maybeSingle()
   : { data: null, error: null };
 const pass=await pq.maybeSingle();
 if(pass.error || applePassRes.error) throw new Error("Couldn't read Wallet status.");
 if(!pass.data && !applePassRes.data) return {ok:true,message:"The customer hasn't requested a Wallet pass yet."};
 const {appleConfig,googleConfig}=await import("./wallet-config.server");
 const config=googleConfig();
 const aConfig=data.kind==="card"?appleConfig():null;
 if(!config && !aConfig) return {ok:false,message:"Apple & Google Wallet aren't configured. The web card still works."};
 const queued=new Date().toISOString(); const enqueue=await sa.from(queue).upsert({[key]:row.data.id,queued_at:queued,attempts:0,last_error:null,next_attempt_at:queued}); if(enqueue.error) throw new Error("Couldn't queue the update.");
 try{
 const w=await import("./wallet.server");
 let googleResult: "updated" | "not_saved" | "missing" | "skipped" = "skipped";
 let googleErr = false;
 if (config && pass.data) {
   try {
     googleResult=data.kind==="account"?await (await import("./wallet-accounts.server")).syncGoogleAccount(supabaseAdmin,config,row.data.id):data.kind==="card"?await w.syncGoogleCard(sa,config,row.data.id):data.kind==="pack"?await w.syncGooglePack(sa,config,row.data.id):await w.syncGoogleVoucher(sa,config,row.data.id);
   } catch {
     googleErr = true;
   }
 }
 let apns: { configured: boolean; sent: number; failed: number } = { configured: false, sent: 0, failed: 0 };
 if (aConfig && applePassRes.data) {
   apns = await w.pushAppleCardUpdates(sa, row.data.id);
 }
 if (googleErr || apns.failed > 0) {
   const errMsg = googleErr && apns.failed > 0
     ? "Google & Apple Wallet update failed; retry is queued."
     : apns.failed > 0
       ? `Apple Wallet APNs push failed (${apns.failed} failed); retry is queued.`
       : "Google Wallet update failed; retry is queued.";
   const update=await sa.from(queue).update({attempts:1,last_error:errMsg,next_attempt_at:new Date(Date.now()+120000).toISOString()}).eq(key,row.data.id).eq("queued_at",queued);
   if(update.error) throw new Error("Couldn't record the failed update.");
   return {ok:false,message:errMsg};
 }
 const removed=await sa.from(queue).delete().eq(key,row.data.id).eq("queued_at",queued); if(removed.error) throw new Error("Couldn't record update completion.");
 const audit=await supabaseAdmin.from("audit_logs").insert({actor_id:context.userId,business_id:row.data.business_id,action:"wallet.owner_resync",details:{kind:data.kind,target_id:row.data.id,result:googleResult,apple_sent:apns.sent,apple_failed:apns.failed}}); if(audit.error) throw new Error("Couldn't record synchronization history.");
 const parts: string[] = [];
 if (googleResult === "updated") parts.push("Google Wallet pass updated.");
 else if (googleResult === "not_saved") parts.push("The customer hasn't saved this pass to Google Wallet yet.");
 else if (googleResult === "missing") parts.push("The source card is no longer available.");
 if (applePassRes.data && aConfig) {
   parts.push(apns.sent > 0 ? `Apple Wallet update sent to ${apns.sent} device(s).` : "Apple Wallet pass refreshed (no devices registered yet).");
 }
 return {ok:true,message:parts.join(" ") || "Wallet pass updated."};
 }catch{const update=await sa.from(queue).update({attempts:1,last_error:"Wallet update failed; retry is queued.",next_attempt_at:new Date(Date.now()+120000).toISOString()}).eq(key,row.data.id).eq("queued_at",queued);if(update.error) throw new Error("Couldn't record the failed update.");return {ok:false,message:"Wallet update failed. The recorded balance is safe and a retry is queued."};}
});
export const googleWalletAccountLink = createServerFn({method:"POST"}).inputValidator((d:unknown)=>z.object({code:z.string().regex(/^[A-Za-z0-9]{6,12}$/)}).parse(d)).handler(async({data}):Promise<{url:string}|{error:string}>=>{
 const { getRequestIP } = await import("@tanstack/react-start/server");
 const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
 const ip = getRequestIP({ xForwardedFor: true }) ?? "unknown";
 const visitor = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`wallet-account-link:${ip}`)))).map((b) => b.toString(16).padStart(2, "0")).join("");
 if (redisConfigured()) {
  const rl = await allowRateLimit(`wallet-account-link:${visitor}`, 20, 600);
  if (!rl.allowed) return { error: "Too many Wallet link requests. Please wait a few minutes." };
 }
 const allowed = await supabaseAdmin.rpc("bulk_qr_allow", { _visitor: visitor, _action: "wallet-account-link", _limit: 20, _minutes: 10 });
 if (allowed.error) { console.error("googleWalletAccountLink rate limit failed", allowed.error.message); return { error: "Google Wallet is temporarily unavailable. Please try again." }; }
 if (!allowed.data) return { error: "Too many Wallet link requests. Please wait a few minutes." };
 const {googleConfig}=await import("./wallet-config.server");const config=googleConfig();if(!config)return {error:"Google Wallet isn't configured yet."};
 const row=await supabaseAdmin.from("loyalty_accounts").select("id,business_id").eq("code",data.code.toUpperCase()).maybeSingle();
 if(row.error){console.error("googleWalletAccountLink lookup failed",row.error.message);return {error:"Couldn't load this card right now."};}
 if(!row.data)return {error:"This card wasn't found."};
 const listed=await supabaseAdmin.rpc("business_publicly_listed",{_business_id:row.data.business_id});
 if(listed.error){console.error("googleWalletAccountLink visibility check failed",listed.error.message);return {error:"Couldn't load this card right now."};}
 if(listed.data!==true)return {error:"This card wasn't found."};
 const {loadWalletAccount}=await import("./wallet-accounts.server");const a=await loadWalletAccount(supabaseAdmin,row.data.id);if(!a)return {error:"This card wasn't found."};
 const {accountState}=await import("./loyalty-accounts");if(accountState(a)!=="active")return {error:"Only an active card can be added to Google Wallet."};
 const {googleAccountClass,googleAccountObject}=await import("./wallet-accounts");const {siteOrigin,googleLogoUrl,logWallet}=await import("./wallet.server");const obj=googleAccountObject(a,config.issuerId,`${siteOrigin()}/loyalty-card/${a.code}`);
 const inserted=await supabaseAdmin.from("loyalty_account_wallet_passes").upsert({account_id:a.id,object_id:obj.id},{onConflict:"account_id",ignoreDuplicates:true});if(inserted.error)return {error:"Couldn't record the pass."};
 const p=await supabaseAdmin.from("loyalty_account_wallet_passes").select("status").eq("account_id",a.id).single();if(p.error||p.data.status!=="active")return {error:"This pass has been turned off."};
 const {saveUrl}=await import("./google-wallet.server");const url=await saveUrl(config,siteOrigin(),googleAccountClass(a,config.issuerId,googleLogoUrl()),obj);
 await logWallet(supabaseAdmin as never,"pass_created",true,"Loyalty account Google Wallet save link created.");return {url};
});

export type BusinessWalletPassRow = {
  id: string;
  kind: "card" | "pack" | "voucher" | "account";
  code: string;
  holderName: string;
  platform: "google" | "apple";
  status: string;
  lastSynced: string | null;
  pending: boolean;
  attempts: number;
  lastError: string | null;
  cardUrl: string;
};

/** Business-scoped Wallet Passes overview for owners & loyalty managers (never exposes platform keys). */
export const listBusinessWalletPasses = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE) }).parse(d))
  .handler(
    async ({
      data,
      context,
    }): Promise<{
      googleConfigured: boolean;
      appleConfigured: boolean;
      passes: BusinessWalletPassRow[];
    }> => {
      const client = context.supabase as unknown as Client;
      const [canView, canBiz] = await Promise.all([
        client.rpc("has_any_business_permission", {
          _business_id: data.businessId,
          _permissions: [...LOYALTY_KEYS],
        }),
        client.rpc("can_manage_business", { _business_id: data.businessId }),
      ]);
      if (canView.data !== true && canBiz.data !== true) {
        throw new Error("You don't have permission to view Wallet passes for this business.");
      }

      const [{ appleConfig, googleConfig }, { supabaseAdmin }] = await Promise.all([
        import("./wallet-config.server"),
        import("@/integrations/supabase/client.server"),
      ]);
      const sa = supabaseAdmin as unknown as Client;

      type HolderRow = { id: string; code: string; name?: string; customer_id?: string | null };
      const [cards, packs, vouchers, rawAccounts] = await Promise.all([
        readAllPages<HolderRow>((from, to) =>
          sa
            .from<HolderRow>("loyalty_cards")
            .select("id, code, name")
            .eq("business_id", data.businessId)
            .order("id")
            .range(from, to),
        ),
        readAllPages<HolderRow>((from, to) =>
          sa
            .from<HolderRow>("loyalty_visit_packs")
            .select("id, code, name")
            .eq("business_id", data.businessId)
            .order("id")
            .range(from, to),
        ),
        readAllPages<HolderRow>((from, to) =>
          sa
            .from<HolderRow>("customer_vouchers")
            .select("id, code, name")
            .eq("business_id", data.businessId)
            .order("id")
            .range(from, to),
        ),
        readAllPages<HolderRow>((from, to) =>
          sa
            .from<HolderRow>("loyalty_accounts")
            .select("id, code, customer_id")
            .eq("business_id", data.businessId)
            .order("id")
            .range(from, to),
        ),
      ]);

      const customerIds = [
        ...new Set(rawAccounts.map((a) => a.customer_id).filter((id): id is string => Boolean(id))),
      ];
      const customerNames = new Map<string, string>();
      for (const chunk of chunkIds(customerIds, 80)) {
        const custRes = await sa
          .from<{ id: string; name: string }>("customers")
          .select("id, name")
          .eq("business_id", data.businessId)
          .in("id", chunk);
        if (custRes.error) {
          throw new Error("Couldn't load customer names for loyalty accounts.");
        }
        for (const c of custRes.data ?? []) {
          customerNames.set(c.id, c.name);
        }
      }
      const accounts: HolderRow[] = rawAccounts.map((a) => ({
        id: a.id,
        code: a.code,
        name: a.customer_id ? customerNames.get(a.customer_id) ?? "Customer" : "Customer",
      }));

      const out: BusinessWalletPassRow[] = [];

      const loadGroup = async (
        kind: BusinessWalletPassRow["kind"],
        holders: HolderRow[],
        passTable: string,
        queueTable: string,
        fk: string,
        urlPrefix: string,
        hasPlatform: boolean,
      ) => {
        if (holders.length === 0) return;
        const ids = holders.map((h) => h.id);
        const byId = new Map(holders.map((h) => [h.id, h]));
        const qByFk = new Map<string, { attempts: number; last_error: string | null }>();
        const passRows: Record<string, unknown>[] = [];
        for (let i = 0; i < ids.length; i += 40) {
          const chunk = ids.slice(i, i + 40);
          const [chunkPasses, chunkQueue] = await Promise.all([
            readAllPages<Record<string, unknown>>((from, to) => {
              let q = sa
                .from(passTable)
                .select(
                  hasPlatform
                    ? `${fk}, platform, status, last_synced_at`
                    : `${fk}, status, last_synced_at`,
                )
                .in(fk, chunk)
                .order(fk);
              if (hasPlatform) q = q.order("platform");
              return q.range(from, to);
            }),
            readAllPages<Record<string, unknown>>((from, to) =>
              sa
                .from(queueTable)
                .select(`${fk}, attempts, last_error`)
                .in(fk, chunk)
                .order(fk)
                .range(from, to),
            ),
          ]);
          passRows.push(...chunkPasses);
          for (const qr of chunkQueue) {
            qByFk.set(String(qr[fk]), {
              attempts: Number(qr["attempts"] ?? 0),
              last_error: qr["last_error"] ? String(qr["last_error"]) : null,
            });
          }
        }
        for (const pr of passRows) {
          const id = String(pr[fk]);
          const h = byId.get(id);
          if (!h) continue;
          const platform = hasPlatform && pr["platform"] === "apple" ? "apple" : "google";
          // Queue tables (`wallet_sync_queue`, etc.) track Google Wallet sync only — never bleed onto Apple rows.
          const q = platform === "google" ? qByFk.get(id) : undefined;
          out.push({
            id: `${kind}:${platform}:${id}`,
            kind,
            code: h.code,
            holderName: h.name || "Customer",
            platform,
            status: String(pr["status"] ?? "active"),
            lastSynced: pr["last_synced_at"] ? String(pr["last_synced_at"]) : null,
            pending: !!q,
            attempts: q?.attempts ?? 0,
            lastError: q?.last_error ?? null,
            cardUrl: `${urlPrefix}/${h.code}`,
          });
        }
      };

      await Promise.all([
        loadGroup(
          "card",
          cards,
          "wallet_passes",
          "wallet_sync_queue",
          "card_id",
          "/stamp-card",
          true,
        ),
        loadGroup(
          "pack",
          packs,
          "visit_pack_wallet_passes",
          "visit_pack_wallet_queue",
          "pack_id",
          "/visit-pack",
          true,
        ),
        loadGroup(
          "voucher",
          vouchers,
          "customer_voucher_wallet_passes",
          "customer_voucher_wallet_queue",
          "voucher_id",
          "/my-voucher",
          true,
        ),
        loadGroup(
          "account",
          accounts,
          "loyalty_account_wallet_passes",
          "loyalty_account_wallet_queue",
          "account_id",
          "/loyalty-card",
          false,
        ),
      ]);

      return {
        googleConfigured: !!googleConfig(),
        appleConfigured: !!appleConfig(),
        passes: out.sort((a, b) => {
          if (a.lastError && !b.lastError) return -1;
          if (!a.lastError && b.lastError) return 1;
          return (b.lastSynced ?? "").localeCompare(a.lastSynced ?? "");
        }),
      };
    },
  );
