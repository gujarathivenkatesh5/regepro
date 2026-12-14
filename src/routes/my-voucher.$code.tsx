import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import QRCode from "qrcode";
import { AddToWallet } from "@/components/loyalty/AddToWallet";
import { PublicShell, Unavailable, publicHead } from "@/components/public/PublicShell";
import { getCustomerVoucher } from "@/lib/loyalty-public.functions";
import { offerText, usesLeft, VOUCHER_EVENT_LABEL, VOUCHER_STATE_LABEL, voucherState } from "@/lib/customer-vouchers";

export const Route = createFileRoute("/my-voucher/$code")({
  staticData: { sitemap: false },
  loader: ({ params }) => (/^[A-Za-z0-9]{6,12}$/.test(params.code) ? getCustomerVoucher({ data: { code: params.code } }) : null),
  head: ({ loaderData }) => publicHead(loaderData ? `${loaderData.title} — ${loaderData.business_name}` : "My voucher", "Your personal voucher."),
  errorComponent: () => <Unavailable what="This voucher" />,
  notFoundComponent: () => <Unavailable what="This voucher" />,
  component: VoucherPage,
});

const money = (n: number) => `₹${n.toLocaleString("en-IN")}`;

function VoucherPage() {
  const v = Route.useLoaderData();
  const [qr, setQr] = useState("");
  useEffect(() => {
    if (!v) return;
    void QRCode.toDataURL(window.location.href.split("?")[0] ?? window.location.href, { width: 480, margin: 1, errorCorrectionLevel: "M" }).then(setQr);
  }, [v]);
  if (!v) return <Unavailable what="This voucher" />;
  const st = voucherState(v);
  const usable = st === "active" || st === "scheduled";
  return (
    <PublicShell title={v.business_name} subtitle={`Hi ${v.first_name}, here is your voucher`}>
      <div className="rounded-2xl bg-primary p-5 text-primary-foreground shadow-lg">
        <div className="flex items-center gap-3">
          {v.logo_url && <img src={v.logo_url} alt="" className="h-12 w-12 shrink-0 rounded-xl bg-white object-contain p-1" />}
          <p className="min-w-0 truncate font-display text-lg font-bold">{v.title}</p>
        </div>
        <p className="mt-4 font-display text-4xl font-bold">{offerText(v, money)}</p>
        <p className="mt-1 text-sm opacity-90">
          {v.min_order > 0 ? `On orders of ${money(Number(v.min_order))} or more · ` : ""}
          {v.expires_at ? `Valid until ${new Date(v.expires_at).toLocaleDateString()}` : "No expiry"}
          {v.max_uses > 1 ? ` · ${usesLeft(v)} of ${v.max_uses} uses left` : ""}
        </p>
      </div>
      {st !== "active" && <p className="glass rounded-2xl p-4 text-center text-sm font-medium">{VOUCHER_STATE_LABEL[st]}{st === "scheduled" && v.valid_from ? ` — from ${new Date(v.valid_from).toLocaleDateString()}` : ""}</p>}
      {usable && (
        <div className="glass grid justify-items-center gap-2 rounded-2xl p-5 text-center">
          <p className="text-sm font-medium">Show this at the counter to use your voucher</p>
          {qr ? <img src={qr} alt="Voucher QR code" className="h-48 w-48 rounded-lg bg-white p-2" /> : <div className="h-48 w-48 animate-pulse rounded-lg bg-muted" />}
          <p className="font-mono text-lg tracking-widest">{v.code}</p>
          <p className="text-xs text-muted-foreground">This voucher is only for you. Bookmark this page to keep it.</p>
        </div>
      )}
      {usable && <AddToWallet code={v.code} kind="voucher" />}
      {v.terms && <p className="glass rounded-2xl p-4 text-xs text-muted-foreground">{v.terms}</p>}
      {v.history.length > 0 && (
        <div className="glass grid gap-1 rounded-2xl p-4">
          <p className="text-sm font-medium">Activity</p>
          <ul className="divide-y divide-border text-sm">{v.history.map((h, i) => (
            <li key={`${h.at}-${i}`} className="flex justify-between gap-2 py-1.5"><span>{VOUCHER_EVENT_LABEL[h.kind] ?? h.kind}</span><span className="text-xs text-muted-foreground">{new Date(h.at).toLocaleDateString()}</span></li>
          ))}</ul>
        </div>
      )}
    </PublicShell>
  );
}
