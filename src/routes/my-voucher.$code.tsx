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
import { getCustomerVoucher } from "@/lib/loyalty-public.functions";
import { offerText, usesLeft, VOUCHER_EVENT_LABEL, VOUCHER_STATE_LABEL, voucherState } from "@/lib/customer-vouchers";
import { formatMoney } from "@/lib/crm-rules";

export const Route = createFileRoute("/my-voucher/$code")({
  staticData: { sitemap: false },
  loader: ({ params }) => (/^[A-Za-z0-9]{6,12}$/.test(params.code) ? getCustomerVoucher({ data: { code: params.code } }) : null),
  head: ({ loaderData }) => ({
    ...publicHead(loaderData ? `${loaderData.title} — ${loaderData.business_name}` : "My voucher", "Your personal voucher."),
    scripts: businessThemeHeadScripts(loaderData?.business_theme),
  }),
  errorComponent: () => <Unavailable what="This voucher" />,
  notFoundComponent: () => <Unavailable what="This voucher" />,
  component: VoucherPage,
});

function VoucherPage() {
  const v = Route.useLoaderData();
  const money = (n: number) => formatMoney(n, v?.currency || "INR");
  useBusinessPageTheme(null, v?.business_theme ?? null);
  const [qr, setQr] = useState("");
  useEffect(() => {
    if (!v) {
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
  }, [v]);
  if (!v) return <Unavailable what="This voucher" />;
  const st = voucherState(v);
  const usable = st === "active" || st === "scheduled";
  return (
    <PublicShell title={v.business_name} subtitle={`Hi ${v.first_name}, here is your voucher`}>
      <CardFace label="Voucher" title={v.title} {...(v.logo_url ? { logoUrl: v.logo_url } : {})} pill={VOUCHER_STATE_LABEL[st]}>
        <CardFigure value={offerText(v, money)} note={`${v.min_order > 0 ? `On orders of ${money(Number(v.min_order))} or more · ` : ""}${v.expires_at ? `Valid until ${new Date(v.expires_at).toLocaleDateString()}` : "No expiry"}${v.max_uses > 1 ? ` · ${usesLeft(v)} of ${v.max_uses} uses left` : ""}`} />
      </CardFace>
      {st !== "active" && <p className={`${CARD} text-center text-sm font-medium`}>{VOUCHER_STATE_LABEL[st]}{st === "scheduled" && v.valid_from ? ` — from ${new Date(v.valid_from).toLocaleDateString()}` : ""}</p>}
      {usable && <CounterCode heading="Show this at the counter to use your voucher" qr={qr} alt="Voucher QR code" code={v.code} note="This voucher is only for you. Bookmark this page to keep it." />}
      {usable && (
        <section aria-label="Save voucher to wallet" className={`${CARD} grid gap-2.5 p-5`}>
          <p className="text-center text-[13px] leading-[18px] text-muted-foreground">Keep all your vouchers and loyalty cards in one place on any device.</p>
          <div className="grid gap-2">
            <AddToWallet code={v.code} kind="voucher" />
            <Button variant="tile" className="h-12 w-full rounded-lg border-border font-semibold text-foreground" asChild>
              <Link to="/wallet" search={{ add: v.code, kind: "voucher" }}><Wallet className="size-4 text-primary" /> Save to my wallet</Link>
            </Button>
          </div>
        </section>
      )}
      {v.terms && <p className={`${CARD} text-xs text-muted-foreground`}>{v.terms}</p>}
      {v.history.length > 0 && <CardActivity title="Activity" items={v.history.map((h) => ({ text: VOUCHER_EVENT_LABEL[h.kind] ?? h.kind, at: h.at }))} />}
    </PublicShell>
  );
}
