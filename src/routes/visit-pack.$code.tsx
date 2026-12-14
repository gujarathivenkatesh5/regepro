import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import QRCode from "qrcode";
import { AddToWallet } from "@/components/loyalty/AddToWallet";
import { PublicShell, Unavailable, publicHead } from "@/components/public/PublicShell";
import { getVisitPack } from "@/lib/loyalty-public.functions";
import { PACK_EVENT_LABEL, PACK_STATE_LABEL, packState, remainingVisits } from "@/lib/visit-packs";

export const Route = createFileRoute("/visit-pack/$code")({
  staticData: { sitemap: false },
  loader: ({ params }) => (/^[A-Za-z0-9]{6,12}$/.test(params.code) ? getVisitPack({ data: { code: params.code } }) : null),
  head: ({ loaderData }) => publicHead(loaderData ? `${loaderData.program_name} — ${loaderData.business_name}` : "My visit pack", "Your visit pack and visits left."),
  errorComponent: () => <Unavailable what="This pack" />,
  notFoundComponent: () => <Unavailable what="This pack" />,
  component: PackPage,
});

function PackPage() {
  const pack = Route.useLoaderData();
  const [qr, setQr] = useState("");
  useEffect(() => {
    if (!pack) return;
    void QRCode.toDataURL(window.location.href.split("?")[0] ?? window.location.href, { width: 480, margin: 1, errorCorrectionLevel: "M" }).then(setQr);
  }, [pack]);
  if (!pack) return <Unavailable what="This pack" />;
  const st = packState(pack);
  const left = remainingVisits(pack);
  return (
    <PublicShell title={pack.business_name} subtitle={`Hi ${pack.first_name}, here is your visit pack`}>
      <div className="rounded-2xl p-5 text-white shadow-lg" style={{ background: pack.color }}>
        <div className="flex items-center gap-3">
          {pack.logo_url && <img src={pack.logo_url} alt="" className="h-12 w-12 shrink-0 rounded-xl bg-white object-contain p-1" />}
          <div className="min-w-0"><p className="truncate font-display text-lg font-bold">{pack.program_name}</p><p className="text-sm opacity-90">{pack.service}</p></div>
        </div>
        <p className="mt-4 font-display text-4xl font-bold">{left}<span className="text-lg font-normal opacity-90"> of {pack.visits_total} visits left</span></p>
        <p className="mt-1 text-sm opacity-90">{pack.expires_at ? `Valid until ${new Date(pack.expires_at).toLocaleDateString()}` : "No expiry"}</p>
      </div>
      {st !== "active" && <p className="glass rounded-2xl p-4 text-center text-sm font-medium">{PACK_STATE_LABEL[st]}</p>}
      {st === "active" && (
        <div className="glass grid justify-items-center gap-2 rounded-2xl p-5 text-center">
          <p className="text-sm font-medium">Show this at the counter to use a visit</p>
          {qr ? <img src={qr} alt="Pack QR code" className="h-48 w-48 rounded-lg bg-white p-2" /> : <div className="h-48 w-48 animate-pulse rounded-lg bg-muted" />}
          <p className="font-mono text-lg tracking-widest">{pack.code}</p>
          <p className="text-xs text-muted-foreground">Bookmark this page or add it to your home screen to keep your pack.</p>
        </div>
      )}
      {st === "active" && <AddToWallet code={pack.code} kind="pack" />}
      {pack.description && <p className="glass rounded-2xl p-4 text-xs text-muted-foreground">{pack.description}</p>}
      {pack.history.length > 0 && (
        <div className="glass grid gap-1 rounded-2xl p-4">
          <p className="text-sm font-medium">Recent activity</p>
          <ul className="divide-y divide-border text-sm">{pack.history.map((h, i) => (
            <li key={`${h.at}-${i}`} className="flex justify-between gap-2 py-1.5"><span>{PACK_EVENT_LABEL[h.kind] ?? h.kind}{h.kind === "redeem" || h.kind === "reverse" ? ` · ${h.visits}` : ""}</span><span className="text-xs text-muted-foreground">{new Date(h.at).toLocaleDateString()}</span></li>
          ))}</ul>
        </div>
      )}
    </PublicShell>
  );
}
