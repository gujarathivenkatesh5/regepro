import { describe,expect,it } from "vitest";
import { walletRetryAt,effectiveWalletState } from "@/lib/wallet-retry";
describe("Wallet updates",()=>{
 it("uses increasing bounded retry delays",()=>{expect(Date.parse(walletRetryAt(1,0))).toBe(120000);expect(Date.parse(walletRetryAt(2,0))).toBe(240000);expect(Date.parse(walletRetryAt(10,0))).toBeLessThanOrEqual(86400000);});
 it("never reactivates a revoked pass during synchronization",()=>{expect(effectiveWalletState("ACTIVE","revoked")).toBe("INACTIVE");expect(effectiveWalletState("EXPIRED","active")).toBe("EXPIRED");});
});
