import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { claimPublicOffer, getPublicOffer } from "@/lib/promotion.functions";
import { formatDiscountLabel, promotionIsExhausted, type DiscountType } from "@/lib/promotion-engine";
import { useServerFn } from "@tanstack/react-start";
import { recordPromotionView } from "@/lib/promotion-sharing.functions";
import { z } from "zod";
import { PlatformSupportCta } from "@/components/brand/BrandContact";
import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { PremisesLocationGate } from "@/components/shared/PremisesLocationGate";
import { captureDeviceGps, type CapturedGps } from "@/lib/device-location";
import { playNotificationSound } from "@/lib/notification-sound";

export const Route = createFileRoute("/offer/$code")({
  staticData: { sitemap: false },
  validateSearch: z.object({ src: z.string().max(40).optional() }),
  head: ({ params }) => ({
    meta: [
      { title: `Claim Offer ${params.code} | ReviewGeniePro` },
      { name: "description", content: `View and claim promotional voucher or coupon ${params.code}.` },
      { property: "og:title", content: `Claim Offer ${params.code} | ReviewGeniePro` },
      { property: "og:description", content: `View and claim promotional voucher or coupon ${params.code}.` },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PublicOfferPage,
});

function PublicOfferPage() {
  const { code } = Route.useParams();
  const { src } = Route.useSearch();
  const recordView = useServerFn(recordPromotionView);
  useEffect(() => { void recordView({ data: { code, source: src ?? "" } }).catch(() => undefined); }, [code, src, recordView]);
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [coords, setCoords] = useState<CapturedGps | null>(null);
  const [claimedCode, setClaimedCode] = useState<string | null>(null);

  useEffect(() => { setClaimedCode(null); setName(""); setContact(""); }, [code]);
  const { data: offer, isLoading, isError, refetch } = useQuery({
    queryKey: ["public-offer", code],
    queryFn: () => getPublicOffer({ data: { code } }),
  });
  useBusinessPageTheme(offer?.business_id ?? null);
  const nowMs = Date.now();
  const isInactive = offer ? offer.status !== "active" : false;
  const startsAtMs = offer?.starts_at ? Date.parse(offer.starts_at) : NaN;
  const notStarted = offer ? Number.isFinite(startsAtMs) && startsAtMs > nowMs : false;
  const expiresAtMs = offer?.expires_at ? Date.parse(offer.expires_at) : NaN;
  const expired = offer ? Number.isFinite(expiresAtMs) && expiresAtMs <= nowMs : false;
  const exhausted = offer ? promotionIsExhausted(offer) : false;

  const claimMut = useMutation({
    mutationFn: async () => {
      let latestCoords = coords;
      if (offer?.business_id) {
        try {
          latestCoords = await captureDeviceGps({ enableHighAccuracy: true, maximumAgeMs: 5_000, timeoutMs: 10_000 });
          setCoords(latestCoords);
        } catch (gpsErr) {
          if (!latestCoords || (gpsErr instanceof Error && gpsErr.message.toLowerCase().includes("blocked"))) {
            throw gpsErr;
          }
        }
      }
      return claimPublicOffer({
        data: {
          code,
          claimantKey: contact.trim(),
          claimantName: name.trim(),
          claimantContact: contact.trim(),
          coords: latestCoords ?? null,
        },
      });
    },
    onSuccess: (res) => {
      if (res.ok) {
        setClaimedCode(res.code ?? code);
        void playNotificationSound("loyalty");
        toast.success("Offer claimed successfully!");
      } else {
        toast.error(res.error ?? "Could not claim this offer.");
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <main className="min-h-dvh bg-background pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] flex flex-col items-center justify-center gap-6">
      <Card className="w-full max-w-lg">
        <CardHeader>
          <p className="text-xs uppercase tracking-wider text-muted-foreground">{offer?.businessName ?? "Promotional Offer"}</p>
          <CardTitle className="text-2xl break-words">{isLoading ? "Loading offer…" : isError ? "Offer unavailable" : offer ? offer.title : "Offer not found"}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {isError && <div role="alert" className="space-y-2"><p className="text-sm text-destructive">The offer could not be loaded.</p><Button type="button" variant="outline" onClick={() => void refetch()}>Try again</Button></div>}
          {!isLoading && !isError && !offer && (
            <p className="text-sm text-muted-foreground">This voucher or coupon code is invalid, expired, or no longer available.</p>
          )}
          {offer && (
            <>
              <div className="rounded-lg border border-border bg-muted/40 p-4 text-center space-y-1">
                <div className="text-3xl font-bold text-primary tabular-nums">{formatDiscountLabel(offer.discount_type as DiscountType, offer.discount_value, offer.currency, offer.locale)}</div>
                <div className="font-mono text-sm font-semibold tracking-wider break-all">{offer.code}</div>
                {offer.campaign_name && <div className="text-xs text-muted-foreground">{offer.campaign_name}</div>}
              </div>
              {offer.description && <p className="text-sm text-muted-foreground">{offer.description}</p>}
              <div className="text-xs text-muted-foreground space-y-1 tabular-nums">
                {offer.min_purchase_paise > 0 && <div>Minimum purchase: {new Intl.NumberFormat(offer.locale || "en-IN", { style: "currency", currency: offer.currency || "INR", minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(offer.min_purchase_paise / 100)}</div>}
                {offer.expires_at && <div>Valid until: {new Date(offer.expires_at).toLocaleDateString(offer.locale || "en-IN")}</div>}
                {offer.terms && <div>Terms: {offer.terms}</div>}
              </div>
              {isInactive ? (
                <p role="status" className="text-sm text-muted-foreground">This offer is currently inactive or unavailable.</p>
              ) : notStarted ? (
                <p role="status" className="text-sm text-muted-foreground tabular-nums">
                  This offer hasn&apos;t started yet. Available from {new Date(offer.starts_at!).toLocaleDateString(offer.locale || "en-IN")}.
                </p>
              ) : expired ? (
                <p role="status" className="text-sm text-muted-foreground">This offer has expired.</p>
              ) : exhausted ? (
                <p role="status" className="text-sm text-muted-foreground">This offer has reached its redemption limit.</p>
              ) : claimedCode ? (
                <div className="rounded-lg border border-primary/40 bg-primary/10 p-4 text-center space-y-2">
                  <p className="text-sm font-medium">Your voucher is ready to use!</p>
                  <Button type="button" size="sm" className="max-w-full h-auto whitespace-normal break-all" onClick={async () => { try { await navigator.clipboard.writeText(claimedCode); toast.success("Code copied"); } catch { toast.error("Could not copy. Your code is shown above."); } }}>Copy Code: {claimedCode}</Button>
                </div>
              ) : (
                <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); claimMut.mutate(); }}>
                  <div><Label htmlFor="claim-name">Your name</Label><Input id="claim-name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="Optional" /></div>
                  <div><Label htmlFor="claim-contact">Email or phone number</Label><Input id="claim-contact" required minLength={3} maxLength={120} value={contact} onChange={(e) => setContact(e.target.value)} placeholder="you@example.com or 9876543210" /></div>
                  {offer.business_id && (
                    <PremisesLocationGate
                      compact
                      title="Store premises verification required"
                      description="Confirm you are inside the business premises to claim this offer."
                      coords={coords}
                      onCaptured={setCoords}
                    />
                  )}
                  <Button type="submit" className="w-full" disabled={claimMut.isPending}>{claimMut.isPending ? "Claiming…" : "Claim Voucher"}</Button>
                </form>
              )}
            </>
          )}
        </CardContent>
      </Card>
      <PlatformSupportCta />
    </main>
  );
}
