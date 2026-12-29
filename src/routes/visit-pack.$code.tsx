import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import QRCode from "qrcode";
import { Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AddToWallet } from "@/components/loyalty/AddToWallet";
import { CARD, CardActivity, CardFace, CardFigure, CounterCode } from "@/components/loyalty/CustomerCardParts";
import { PublicShell, Unavailable, publicHead } from "@/components/public/PublicShell";
import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { businessThemeHeadScripts } from "@/lib/theme";
import { getVisitPack } from "@/lib/loyalty-public.functions";
import { PACK_EVENT_LABEL, PACK_STATE_LABEL, packState, remainingVisits } from "@/lib/visit-packs";

export const Route = createFileRoute("/visit-pack/$code")({
  staticData: { sitemap: false },
  loader: ({ params }) => (/^[A-Za-z0-9]{6,12}$/.test(params.code) ? getVisitPack({ data: { code: params.code } }) : null),
  head: ({ loaderData }) => ({
    ...publicHead(loaderData ? `${loaderData.program_name} — ${loaderData.business_name}` : "My visit pack", "Your visit pack and visits left."),
    scripts: businessThemeHeadScripts(loaderData?.business_theme),
  }),
  errorComponent: () => <Unavailable what="This pack" />,
  notFoundComponent: () => <Unavailable what="This pack" />,
  component: PackPage,
});

function PackPage() {
  const pack = Route.useLoaderData();
  useBusinessPageTheme(null, pack?.business_theme ?? null);
  const [qr, setQr] = useState("");
  useEffect(() => {
    if (!pack) {
      setQr("");
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(window.location.href.split("?")[0] ?? window.location.href, {
      width: 480,
      margin: 1,
      errorCorrectionLevel: "M",
    })
      .then((url) => {
        if (!cancelled) setQr(url);
      })
      .catch(() => {
        if (!cancelled) setQr("");
      });
    return () => {
      cancelled = true;
    };
  }, [pack]);
  if (!pack) return <Unavailable what="This pack" />;
  const st = packState(pack);
  const left = remainingVisits(pack);
  return (
    <PublicShell title={pack.business_name} subtitle={`Hi ${pack.first_name}, here is your visit pack`}>
      <CardFace label="Visit pack" title={pack.program_name} subtitle={pack.service} color={pack.color} {...(pack.logo_url ? { logoUrl: pack.logo_url } : {})} pill={PACK_STATE_LABEL[st]}>
        <CardFigure value={left} unit={`of ${pack.visits_total} visits left`} note={pack.expires_at ? `Valid until ${new Date(pack.expires_at).toLocaleDateString()}` : "No expiry"} />
      </CardFace>
      {st !== "active" && <p className={`${CARD} text-center text-sm font-medium`}>{PACK_STATE_LABEL[st]}</p>}
      {st === "active" && <CounterCode heading="Show this at the counter to use a visit" qr={qr} alt="Pack QR code" code={pack.code} note="Bookmark this page or add it to your home screen to keep your pack." />}
      {st === "active" && (
        <section aria-label="Save visit pack to wallet" className={`${CARD} grid gap-2.5 p-5`}>
          <p className="text-center text-[13px] leading-[18px] text-muted-foreground">Keep all your loyalty cards and visit packs in one place on any device.</p>
          <div className="grid gap-2">
            <AddToWallet code={pack.code} kind="pack" />
            <Button variant="tile" className="h-12 w-full rounded-lg border-border font-semibold text-foreground" asChild>
              <Link to="/wallet" search={{ add: pack.code, kind: "pack" }}><Wallet className="size-4 text-primary" /> Save to my wallet</Link>
            </Button>
          </div>
        </section>
      )}
      {pack.description && <p className={`${CARD} text-xs text-muted-foreground`}>{pack.description}</p>}
      {pack.history.length > 0 && <CardActivity title="Recent activity" items={pack.history.map((h) => ({ text: `${PACK_EVENT_LABEL[h.kind] ?? h.kind}${h.kind === "redeem" || h.kind === "reverse" ? ` · ${h.visits}` : ""}`, at: h.at }))} />}
    </PublicShell>
  );
}
