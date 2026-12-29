import { useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { CheckCircle2, Gift, Loader2, QrCode, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { parseCounterScanCode } from "@/lib/loyalty-counter-qr";
import { claimLoyaltyCounterQr } from "@/lib/loyalty-counter-qr.functions";
import { PremisesLocationGate } from "@/components/shared/PremisesLocationGate";
import { captureDeviceGps, type CapturedGps } from "@/lib/device-location";
import { playNotificationSound } from "@/lib/notification-sound";

export const Route = createFileRoute("/loyalty-checkin")({
  staticData: { sitemap: false },
  validateSearch: z.object({
    c: z.string().optional().catch(undefined),
  }),
  head: () => ({
    meta: [
      { title: "Collect Loyalty Reward — ReviewGeniePro" },
      {
        name: "description",
        content: "Instant loyalty stamp, visit, or streak check-in via live counter QR.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: LoyaltyCheckInPage,
});

function LoyaltyCheckInPage() {
  const { c } = Route.useSearch();
  const claim = useServerFn(claimLoyaltyCounterQr);
  const validCode = c ? parseCounterScanCode(c) : null;

  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [coords, setCoords] = useState<CapturedGps | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{
    message: string;
    programLabel: string;
    cardUrl?: string;
    rewardUnlocked?: boolean;
  } | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!c) return;
    setBusy(true);
    setError(null);
    try {
      let latestCoords = coords;
      if (!latestCoords) {
        latestCoords = await captureDeviceGps();
        setCoords(latestCoords);
      }
      const r = await claim({ data: { code: c, phone, name, coords: latestCoords } });
      if (!r.ok) {
        setError(
          r.reason === "already_claimed"
            ? "This QR code was already claimed with this mobile number. Please wait for the next code."
            : "Could not collect reward. Please scan again.",
        );
        return;
      }
      void playNotificationSound("loyalty");
      setDone({
        message: r.message,
        programLabel: r.programLabel,
        ...("cardUrl" in r && r.cardUrl ? { cardUrl: r.cardUrl } : {}),
        ...("rewardUnlocked" in r && r.rewardUnlocked ? { rewardUnlocked: true } : {}),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not collect reward. Please scan again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-background pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] text-foreground">
      <Card className="w-full max-w-md border-border shadow-sm">
        {!validCode ? (
          <CardContent className="space-y-3 p-6 text-center">
            <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
              <ShieldAlert className="size-6" />
            </div>
            <h1 className="font-display text-xl font-bold">Scan the live counter QR</h1>
            <p className="text-sm text-muted-foreground">
              This link is missing or malformed. Point your phone camera at the rotating QR code on
              the store counter screen.
            </p>
          </CardContent>
        ) : done ? (
          <CardContent className="space-y-4 p-6 text-center">
            <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-success/15 text-success">
              {done.rewardUnlocked ? (
                <Gift className="size-7" />
              ) : (
                <CheckCircle2 className="size-7" />
              )}
            </div>
            <Badge variant="secondary">{done.programLabel}</Badge>
            <h1 className="font-display text-2xl font-bold">
              {done.rewardUnlocked ? "Reward unlocked!" : "Checked in!"}
            </h1>
            <p className="text-sm text-muted-foreground">{done.message}</p>
            {done.cardUrl && (
              <Button asChild variant="hero" className="w-full">
                <Link to={done.cardUrl}>Open my digital loyalty card</Link>
              </Button>
            )}
          </CardContent>
        ) : (
          <>
            <CardHeader className="text-center">
              <div className="mx-auto mb-2 flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <QrCode className="size-6" />
              </div>
              <CardTitle className="font-display text-2xl">Collect your loyalty point</CardTitle>
              <CardDescription>
                Enter your mobile number to claim from the live counter QR. No app needed.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={onSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="lc-phone">Mobile number</Label>
                  <Input
                    id="lc-phone"
                    type="tel"
                    required
                    placeholder="+1 555 010 1234"
                    autoComplete="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="lc-cust-name">Your name (optional for returning guests)</Label>
                  <Input
                    id="lc-cust-name"
                    maxLength={80}
                    placeholder="First name"
                    autoComplete="given-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
                <PremisesLocationGate
                  compact
                  title="Store premises verification required"
                  description="Confirm your GPS location is inside the store premises before claiming."
                  coords={coords}
                  onCaptured={setCoords}
                />
                {error && (
                  <p
                    role="alert"
                    className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                  >
                    {error}
                  </p>
                )}
                <Button type="submit" variant="hero" className="w-full" disabled={busy}>
                  {busy && <Loader2 className="size-4 animate-spin" />} Claim now
                </Button>
              </form>
            </CardContent>
          </>
        )}
      </Card>
    </main>
  );
}
