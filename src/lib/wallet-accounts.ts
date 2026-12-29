import { accountState, type PublicLoyaltyAccount } from "./loyalty-accounts";
export type WalletAccount = PublicLoyaltyAccount & { id: string; program_id: string; business_id: string; currency: string; countryCode?: string };
export function googleAccountClass(a: WalletAccount, issuerId: string, logoUrl: string) {
  return { id: `${issuerId}.rgp_account_program_${a.program_id.replace(/-/g, "")}`, issuerName: "ReviewGeniePro", programName: a.program_name, programLogo: { sourceUri: { uri: logoUrl } }, hexBackgroundColor: a.color, reviewStatus: "UNDER_REVIEW", countryCode: (a.countryCode || "IN").toUpperCase() };
}
export function googleAccountObject(a: WalletAccount, issuerId: string, url: string, now = Date.now()) {
  const state = accountState(a, now);
  return { id: `${issuerId}.rgp_account_${a.id.replace(/-/g, "")}`, classId: `${issuerId}.rgp_account_program_${a.program_id.replace(/-/g, "")}`, state: state === "expired" ? "EXPIRED" : state === "active" ? "ACTIVE" : "INACTIVE", accountId: a.code, accountName: a.first_name,
    loyaltyPoints: { label: a.type === "membership" ? "MEMBERSHIP" : a.type === "points" ? "POINTS" : a.type === "rewards" ? "REWARDS" : `BALANCE (${a.currency})`, balance: { string: a.type === "membership" ? a.tier : String(a.balance) } },
    barcode: { type: "QR_CODE", value: a.code, alternateText: a.code },
    textModulesData: [{ id: "benefits", header: "BENEFITS", body: a.benefits }, { id: "status", header: "STATUS", body: state === "active" ? "Ready to use" : state }],
    linksModuleData: { uris: [{ uri: url, description: "Open my card" }] },
    ...(a.expires_at ? { validTimeInterval: { end: { date: a.expires_at } } } : {}),
  };
}
