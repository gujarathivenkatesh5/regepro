import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { createPromotionOffer, listBusinessPromotions, redeemPromotion, reversePromotion, updatePromotionStatus } from "@/lib/promotion.functions";
import { formatDiscountLabel, MODULE_PROMOTION_REGISTRY, promotionsToCsv, type DiscountType, type PromotionKind } from "@/lib/promotion-engine";
import { useBusinessLocale, type ModuleProps } from "./common";
import { PromotionShareActions } from "@/components/shared/PromotionShareActions";
import { PromotionDetailsDialog } from "@/components/shared/PromotionDetailsDialog";
import type { Tables } from "@/integrations/supabase/types";
import { useServerFn } from "@tanstack/react-start";

const NO_VALUE_TYPES: readonly DiscountType[] = ["free_service", "bogo"];
function parseExpiryIso(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) throw new Error("Enter a valid expiry date and time.");
  return d.toISOString();
}

export function PromotionsScreen({ businessId }: ModuleProps) {
  return <BusinessPromotionsPanel businessId={businessId} />;
}

export function BusinessPromotionsPanel({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const bizLocale = useBusinessLocale(businessId);
  const fmtPaise = (paise: number) => bizLocale.format(paise / 100);
  const createOffer = useServerFn(createPromotionOffer);
  const listOffers = useServerFn(listBusinessPromotions);
  const redeemOffer = useServerFn(redeemPromotion);
  const reverseOffer = useServerFn(reversePromotion);
  const updateOfferStatus = useServerFn(updatePromotionStatus);
  const [details, setDetails] = useState<Tables<"promotion_offers"> | null>(null);
  const [mode, setMode] = useState<"single" | "random" | "sequential">("single");
  const [quantity, setQuantity] = useState("1");
  const [minPurchase, setMinPurchase] = useState("0");
  const [perCustomer, setPerCustomer] = useState("1");
  const [expires, setExpires] = useState("");
  const [customer, setCustomer] = useState("");
  const [visibility, setVisibility] = useState<"public" | "private" | "invite_only">("public");
  const [kind, setKind] = useState<PromotionKind>("voucher");
  const [code, setCode] = useState("");
  const [title, setTitle] = useState("");
  const [discountType, setDiscountType] = useState<DiscountType>("percent");
  const [discountValue, setDiscountValue] = useState("10");
  const [maxUses, setMaxUses] = useState("50");
  const [sale, setSale] = useState({ code: "", customer: "", amount: "", reference: "", module: "services" });
  const [receipt, setReceipt] = useState<{ discount: number; final: number } | null>(null);
  const retry = useRef<{ signature: string; key: string } | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["biz-promotions", businessId],
    queryFn: () => listOffers({ data: { businessId } }),
  });

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["biz-promotions", businessId] });
    void qc.invalidateQueries({ queryKey: ["promotion-history"] });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
  };

  const redeemMut = useMutation({
    mutationFn: () => {
      const amountNum = Number(sale.amount);
      if (!sale.amount.trim() || !Number.isFinite(amountNum) || amountNum < 0) {
        return Promise.reject(new Error("Enter a valid sale amount."));
      }
      const signature = JSON.stringify(sale);
      if (retry.current?.signature !== signature) retry.current = { signature, key: crypto.randomUUID() };
      return redeemOffer({ data: { code: sale.code.trim(), customerKey: sale.customer.trim(), moduleKey: sale.module, orderAmountPaise: Math.round(amountNum * 100), businessId, reference: sale.reference.trim(), idempotencyKey: retry.current.key } });
    },
    onSuccess: (result) => {
      if (!result.ok) { toast.error(result.error ?? "Could not redeem this offer."); return; }
      setReceipt({ discount: result.discount_paise ?? 0, final: result.final_amount_paise ?? 0 });
      retry.current = null;
      setSale((current) => ({ ...current, reference: "" }));
      toast.success("Redemption recorded");
      void refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const reverseMut = useMutation({
    mutationFn: (redemptionId: string) => reverseOffer({ data: { redemptionId, reason: "Business manager corrected this sale redemption" } }),
    onSuccess: (result) => { if (result.ok) { toast.success("Redemption reversed"); void refresh(); } else toast.error(result.error ?? "Could not reverse redemption."); },
    onError: (e: Error) => toast.error(e.message),
  });

  const createMut = useMutation({
    mutationFn: () =>
      createOffer({
        data: {
          scope: "business",
          businessId,
          kind,
          codePrefix: code.trim() || "OFFER10",
          codeMode: mode,
          count: mode === "single" ? 1 : Math.max(1, Math.min(1000, Math.floor(Number(quantity) || 1))),
          title: title.trim() || "Special Offer",
          discountType,
          discountValue: NO_VALUE_TYPES.includes(discountType) ? 0 : discountType === "percent" ? Math.max(0, Math.min(100, Number(discountValue) || 0)) : Math.max(0, Math.round((Number(discountValue) || 0) * 100)),
          maxUses: maxUses ? Math.max(1, Math.floor(Number(maxUses) || 1)) : null,
          applicableModules: ["shop", "bookings", "invoices", "services", "loyalty"],
          visibility,
          assignedCustomer: customer.trim(),
          minPurchasePaise: Math.max(0, Math.round((Number(minPurchase) || 0) * 100)),
          perCustomerLimit: Math.max(1, Math.floor(Number(perCustomer) || 1)),
          expiresAt: parseExpiryIso(expires),
        },
      }),
    onSuccess: (r) => { toast.success(r.regenerated ? `Code was taken — created ${r.firstCode}` : `Created ${r.firstCode}`); setCode(""); setTitle(""); refresh(); },
    onError: (e: Error) => toast.error(e.message),
  });

  const statusMut = useMutation({
    mutationFn: (p: { offerId: string; status?: "active" | "paused" | "revoked"; softDelete?: boolean }) =>
      updateOfferStatus({ data: { ...p, businessId } }),
    onSuccess: (_r, p) => { toast.success(p.softDelete ? "Offer deleted" : "Offer updated"); refresh(); },
    onError: (e: Error) => toast.error(e.message),
  });

  const exportCsv = () => {
    const csv = promotionsToCsv((data?.offers ?? []) as Record<string, unknown>[]);
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `business-${businessId}-promotions.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  if (isLoading) return <p className="text-sm text-muted-foreground">Loading promotions…</p>;
  if (isError || !data) return <div role="alert" className="space-y-2"><p className="text-sm text-destructive">{error?.message ?? "Promotions could not be loaded."}</p><Button variant="outline" onClick={() => void refetch()}>Try again</Button></div>;

  return (
    <div className="space-y-4">
      {details && <PromotionDetailsDialog offer={details} canEdit={data.canManage} currency={bizLocale.currency} onClose={() => setDetails(null)} />}
      {data && !data.vouchersEnabled && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          Voucher & coupon creation is currently paused for this business by the platform administrator.
        </div>
      )}
      {data.vouchersEnabled && data.canCreate && (
        <Card>
          <CardHeader><CardTitle className="text-base">Create Business Voucher or Coupon</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div><Label>Code mode</Label><Select value={mode} onValueChange={(v) => setMode(v as typeof mode)}><SelectTrigger aria-label="Business code mode"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="single">Single</SelectItem><SelectItem value="random">Bulk random</SelectItem><SelectItem value="sequential">Bulk sequential</SelectItem></SelectContent></Select></div>
            {mode !== "single" && <div><Label>Quantity</Label><Input aria-label="Voucher quantity" type="number" min={1} max={1000} value={quantity} onChange={(e) => setQuantity(e.target.value)} /></div>}
            <div><Label>Visibility</Label><Select value={visibility} onValueChange={(v) => setVisibility(v as typeof visibility)}><SelectTrigger aria-label="Business voucher visibility"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="public">Public</SelectItem><SelectItem value="private">Private</SelectItem><SelectItem value="invite_only">Customer-specific</SelectItem></SelectContent></Select></div>
            <div><Label>Assigned customer</Label><Input aria-label="Business assigned customer" value={customer} onChange={(e) => setCustomer(e.target.value)} maxLength={160} /></div>
            <div><Label>Minimum purchase ({bizLocale.symbol})</Label><Input aria-label="Business minimum purchase" type="number" min={0} value={minPurchase} onChange={(e) => setMinPurchase(e.target.value)} /></div>
            <div><Label>Per-customer limit</Label><Input aria-label="Business per-customer limit" type="number" min={1} value={perCustomer} onChange={(e) => setPerCustomer(e.target.value)} /></div>
            <div><Label>Expiry</Label><Input aria-label="Business offer expiry" type="datetime-local" value={expires} onChange={(e) => setExpires(e.target.value)} /></div>
            <div><Label htmlFor="biz-promo-type">Type</Label><Select value={kind} onValueChange={(v) => setKind(v as PromotionKind)}><SelectTrigger id="biz-promo-type"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="voucher">Voucher</SelectItem><SelectItem value="coupon">Coupon</SelectItem></SelectContent></Select></div>
            <div><Label htmlFor="biz-promo-code">Code</Label><Input id="biz-promo-code" maxLength={24} value={code} onChange={(e) => setCode(e.target.value)} placeholder="SAVE15" /></div>
            <div><Label htmlFor="biz-promo-title">Title</Label><Input id="biz-promo-title" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Weekend 15% Off" /></div>
            <div><Label htmlFor="biz-promo-discount">Discount</Label><Select value={discountType} onValueChange={(v) => setDiscountType(v as DiscountType)}><SelectTrigger id="biz-promo-discount"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="percent">Percent (%)</SelectItem><SelectItem value="fixed">Fixed ({bizLocale.symbol})</SelectItem><SelectItem value="free_service">Free service</SelectItem><SelectItem value="bogo">Buy 1 Get 1</SelectItem></SelectContent></Select></div>
            <div><Label htmlFor="biz-promo-value">{NO_VALUE_TYPES.includes(discountType) ? "Discount value" : discountType === "percent" ? "Percent" : `Amount (${bizLocale.symbol})`}</Label><Input id="biz-promo-value" type="number" min={0} max={discountType === "percent" ? 100 : undefined} disabled={NO_VALUE_TYPES.includes(discountType)} value={NO_VALUE_TYPES.includes(discountType) ? "0" : discountValue} placeholder={NO_VALUE_TYPES.includes(discountType) ? "Applied automatically" : undefined} onChange={(e) => setDiscountValue(e.target.value)} /></div>
            <div><Label htmlFor="biz-promo-max">Max Uses</Label><Input id="biz-promo-max" type="number" min={1} value={maxUses} onChange={(e) => setMaxUses(e.target.value)} /></div>
            <div className="sm:col-span-3"><Button onClick={() => createMut.mutate()} disabled={createMut.isPending}>{createMut.isPending ? "Creating…" : "Create Offer"}</Button></div>
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader className="flex flex-row flex-wrap gap-2 items-center justify-between">
          <CardTitle className="text-base">Your Vouchers & Coupons ({data?.offers?.length ?? 0})</CardTitle>
          {data.canExport && <Button size="sm" variant="outline" onClick={exportCsv}>Export CSV</Button>}
        </CardHeader>
        <CardContent>
          {isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : (data?.offers ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No offers created yet.</p> : (
            <div className="space-y-2">
              {(data?.offers ?? []).map((o) => (
                <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-2 text-sm">
                  <div className="min-w-0 flex-1 break-words">
                    <span className="font-mono font-semibold">{o.code}</span> · {o.title} ({formatDiscountLabel(o.discount_type as DiscountType, o.discount_value)})
                    <div className="text-xs text-muted-foreground">{o.used_count}{o.max_uses ? `/${o.max_uses}` : ""} redeemed · {o.claimed_count} claimed · {o.status}</div>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <PromotionShareActions offer={o} />
                    <Button size="sm" variant="outline" onClick={() => setDetails(o)}>Details &amp; history</Button>
                    {data.canManage && (o.status === "active" ? <Button size="sm" variant="outline" disabled={statusMut.isPending} onClick={() => statusMut.mutate({ offerId: o.id, status: "paused" })}>Pause</Button> : o.status === "paused" ? <Button size="sm" variant="outline" disabled={statusMut.isPending} onClick={() => statusMut.mutate({ offerId: o.id, status: "active" })}>Resume</Button> : null)}
                    {!data.canManage && data.canApprove && ["draft", "pending", "scheduled", "paused"].includes(o.status) && <Button size="sm" variant="outline" disabled={statusMut.isPending} onClick={() => statusMut.mutate({ offerId: o.id, status: "active" })}>Approve activation</Button>}
                    {data.canManage && <Button size="sm" variant="destructive" disabled={statusMut.isPending} onClick={() => { if (window.confirm(`Delete offer ${o.code}? It can no longer be redeemed or shared. Past redemptions are kept.`)) statusMut.mutate({ offerId: o.id, softDelete: true }); }}>Delete</Button>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      {data.canRedeem && <section className="space-y-3">
        <h3 className="text-base font-semibold">Record sale redemption</h3>
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); redeemMut.mutate(); }}>
          <div><Label htmlFor="redeem-code">Offer code</Label><Input id="redeem-code" required maxLength={60} value={sale.code} onChange={(event) => setSale({ ...sale, code: event.target.value })} /></div>
          <div><Label htmlFor="redeem-customer">Customer email or phone</Label><Input id="redeem-customer" required minLength={3} maxLength={160} value={sale.customer} onChange={(event) => setSale({ ...sale, customer: event.target.value })} /></div>
          <div><Label htmlFor="redeem-amount">Sale amount ({bizLocale.symbol})</Label><Input id="redeem-amount" required type="number" min={0} step="0.01" value={sale.amount} onChange={(event) => setSale({ ...sale, amount: event.target.value })} /></div>
          <div><Label htmlFor="redeem-reference">Sale reference</Label><Input id="redeem-reference" required maxLength={120} value={sale.reference} onChange={(event) => setSale({ ...sale, reference: event.target.value })} /></div>
          <div><Label htmlFor="redeem-module">Sale category</Label><Select value={sale.module} onValueChange={(module) => setSale({ ...sale, module })}><SelectTrigger id="redeem-module"><SelectValue /></SelectTrigger><SelectContent>{MODULE_PROMOTION_REGISTRY.filter((module) => ["services", "shop", "bookings", "invoices", "loyalty"].includes(module.key)).map((module) => <SelectItem key={module.key} value={module.key}>{module.name}</SelectItem>)}</SelectContent></Select></div>
          <div className="self-end"><Button type="submit" disabled={redeemMut.isPending}>{redeemMut.isPending ? "Recording…" : "Record redemption"}</Button></div>
        </form>
        {receipt && <p role="status" className="text-sm">Discount {fmtPaise(receipt.discount)} · Final amount {fmtPaise(receipt.final)}</p>}
      </section>}
      <section className="space-y-2">
        <h3 className="text-base font-semibold">Redemption history ({data.redemptions.length})</h3>
        {(() => {
          const codeByOffer = new Map(data.offers.map((o) => [o.id, o.code]));
          return data.redemptions.length === 0 ? <p className="text-sm text-muted-foreground">No redemptions recorded.</p> : <div className="max-h-96 overflow-auto divide-y divide-border">{data.redemptions.map((redemption) => <div key={redemption.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"><div className="min-w-0 flex-1 break-all"><p className="font-medium">{codeByOffer.get(redemption.offer_id) ? <span className="font-mono mr-2">{codeByOffer.get(redemption.offer_id)}</span> : null}{redemption.reference} · {fmtPaise(redemption.discount_paise)} off</p><p className="text-muted-foreground">{redemption.customer_key} · {redemption.status}</p></div>{data.canManage && redemption.status === "applied" && <Button variant="outline" size="sm" disabled={reverseMut.isPending} onClick={() => reverseMut.mutate(redemption.id)}>Reverse</Button>}</div>)}</div>;
        })()}
      </section>
    </div>
  );
}