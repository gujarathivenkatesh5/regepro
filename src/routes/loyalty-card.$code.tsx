import { useEffect,useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import QRCode from "qrcode";
import { PublicShell,Unavailable,publicHead } from "@/components/public/PublicShell";
import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { businessThemeHeadScripts } from "@/lib/theme";
import { AddToWallet } from "@/components/loyalty/AddToWallet";
import { getLoyaltyAccount } from "@/lib/loyalty-accounts.functions";
import { accountState } from "@/lib/loyalty-accounts";
import { CARD,CardActivity,CardFace,CardFigure,CounterCode } from "@/components/loyalty/CustomerCardParts";
export const Route=createFileRoute("/loyalty-card/$code")({staticData:{sitemap:false},loader:({params})=>/^[A-Za-z0-9]{6,12}$/.test(params.code)?getLoyaltyAccount({data:{code:params.code}}):null,head:({loaderData})=>({...publicHead(loaderData?`${loaderData.program_name} — ${loaderData.business_name}`:"My loyalty card","Your customer loyalty balance and membership."),scripts:businessThemeHeadScripts(loaderData?.business_theme)}),errorComponent:()=> <Unavailable what="This card"/>,notFoundComponent:()=> <Unavailable what="This card"/>,component:CustomerCard});
function CustomerCard() {
  const a = Route.useLoaderData();
  useBusinessPageTheme(null, a?.business_theme ?? null);
  const [qr, setQr] = useState("");
  useEffect(() => {
    if (!a) {
      setQr("");
      return;
    }
    let cancelled = false;
    const qrPayload = typeof window !== "undefined" ? window.location.href.split("?")[0] || a.code : a.code;
    void QRCode.toDataURL(qrPayload, { width: 360, margin: 2 })
      .then((url) => {
        if (!cancelled) setQr(url);
      })
      .catch(() => {
        if (!cancelled) setQr("");
      });
    return () => {
      cancelled = true;
    };
  }, [a]);
  if (!a) return <Unavailable what="This card" />;const state=accountState(a);const stateLabel=state==="active"?"Ready to use":state==="revoked"?"This card has been cancelled":state==="expired"?"This card has expired":"This programme is paused";
 return (
  <PublicShell title={a.business_name} subtitle={`Hi ${a.first_name}, here is your card`}>
   <CardFace label="Loyalty card" title={a.program_name} color={a.color} pill={stateLabel}>
    <CardFigure value={a.type==="membership"?a.tier:a.balance} {...(a.type==="membership"?{}:{unit:a.type==="points"?"points":a.type==="rewards"?"rewards":"balance"})} note={a.expires_at?`Valid until ${new Date(a.expires_at).toLocaleDateString()}`:"No expiry"}/>
    {a.benefits&&<p className="text-sm">{a.benefits}</p>}
   </CardFace>
   {state==="active"&&<><CounterCode heading="Show your card at the counter" qr={qr} alt="Loyalty card QR code" code={a.code} note="Keep this link private." size="size-44"/><AddToWallet code={a.code} kind="account"/></>}
   {a.description&&<p className={`${CARD} text-sm`}>{a.description}</p>}
   <CardActivity title="Card activity" items={a.history.map((e)=>({text:`${e.kind}${e.amount?` · ${e.amount}`:""}`,at:e.at}))}/>
  </PublicShell>
 );
}
