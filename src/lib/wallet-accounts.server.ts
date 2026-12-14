import { effectiveWalletState } from "./wallet-retry";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { GoogleConfig } from "./wallet-config.server";
import { countryLocale } from "./world-locale";
import { googleAccountObject, type WalletAccount } from "./wallet-accounts";
import { updateLoyaltyObject } from "./google-wallet.server";
import { siteOrigin } from "./wallet.server";
export async function loadWalletAccount(sa: SupabaseClient<Database>, id: string): Promise<WalletAccount | null> {
 const { data, error } = await sa.rpc("wallet_account_data", { _id: id });
 if (error) throw new Error("Couldn't load the Wallet card.");
 if (!data) return null;
 const a = data as unknown as WalletAccount;
 const business = await sa.from("businesses").select("country").eq("id", a.business_id).single();
 if (business.error) throw new Error("Couldn't load the business currency.");
 return { ...a, currency: countryLocale(business.data.country).currency };
}
export async function syncGoogleAccount(sa: SupabaseClient<Database>, config: GoogleConfig, id: string) {
 const a = await loadWalletAccount(sa,id); if (!a) return "missing" as const;
 const pass = await sa.from("loyalty_account_wallet_passes").select("status").eq("account_id",id).maybeSingle();
 if (pass.error) throw new Error("Couldn't read Wallet status."); if (!pass.data) return "not_saved" as const;
 const obj = googleAccountObject(a,config.issuerId,`${siteOrigin()}/loyalty-card/${a.code}`);
 obj.state = effectiveWalletState(obj.state, pass.data.status);
 const result = await updateLoyaltyObject(config,obj);
 if (result === "updated") { const update = await sa.from("loyalty_account_wallet_passes").update({last_synced_at:new Date().toISOString()}).eq("account_id",id); if(update.error) throw new Error("Couldn't record Wallet update."); }
 return result;
}
