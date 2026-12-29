import { describe, expect, it } from "vitest";
import { accountDeltaProblem, accountState } from "@/lib/loyalty-accounts";
import { googleAccountObject, type WalletAccount } from "@/lib/wallet-accounts";
const a: WalletAccount = { id:"abc",program_id:"def",business_id:"b",currency:"INR",code:"123ABC456DEF",first_name:"Asha",type:"gift",balance:500,tier:"",expires_at:"2027-01-01T00:00:00Z",status:"active",program_active:true,program_name:"Gift",description:"",benefits:"Shop credit",color:"#5574FF",business_name:"Store",logo_url:null,history:[] };
describe("customer balance cards", () => {
 it("prevents overdrawing prepaid or gift cards", () => { expect(accountDeltaProblem("gift",500,501,true)).not.toBeNull(); expect(accountDeltaProblem("prepaid",500,500,true)).toBeNull(); });
 it("uses whole points and rewards", () => { expect(accountDeltaProblem("points",100,0.5,false)).not.toBeNull(); expect(accountDeltaProblem("rewards",2,0.5,true)).not.toBeNull(); });
 it("does not give membership cards a financial balance", () => { expect(accountDeltaProblem("membership",0,1,false)).not.toBeNull(); });
 it("expires at the exact expiry time", () => { expect(accountState(a,Date.parse(a.expires_at!))).toBe("expired"); });
 it("reports frozen state when on hold while keeping revoked highest priority", () => {
  expect(accountState({...a,frozen:true},Date.parse("2026-12-14"))).toBe("frozen");
  expect(accountState({...a,frozen_at:"2026-12-01T00:00:00Z"},Date.parse("2026-12-14"))).toBe("frozen");
  expect(accountState({...a,status:"revoked",frozen:true},Date.parse("2026-12-14"))).toBe("revoked");
 });
 it("keeps cancelled cards inactive in Google Wallet", () => { expect(googleAccountObject({...a,status:"revoked"},"issuer","https://example.com",Date.parse("2026-12-14")).state).toBe("INACTIVE"); });
 it("mirrors the recorded balance and expires without a transaction", () => { const o=googleAccountObject(a,"issuer","https://example.com",Date.parse("2026-12-14")); expect(o.loyaltyPoints.balance.string).toBe("500"); expect(o.validTimeInterval?.end.date).toBe(a.expires_at); });
 it("shows the membership tier instead of a money balance", () => { expect(googleAccountObject({...a,type:"membership",tier:"VIP"},"issuer","https://example.com",Date.parse("2026-12-14")).loyaltyPoints.balance.string).toBe("VIP"); });
});
