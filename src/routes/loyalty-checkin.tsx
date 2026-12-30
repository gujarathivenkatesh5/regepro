import { useEffect, useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import jsQR from "jsqr";
import { z } from "zod";
import {
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Flame,
  Gift,
  Loader2,
  QrCode,
  RotateCw,
  ShieldAlert,
  Sparkles,
  Stamp,
  UserCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { parseCounterScanCode } from "@/lib/loyalty-counter-qr";
import { claimLoyaltyCounterQr } from "@/lib/loyalty-counter-qr.functions";
import { PremisesLocationGate } from "@/components/shared/PremisesLocationGate";
import { captureDeviceGps, type CapturedGps } from "@/lib/device-location";
import { playNotificationSound } from "@/lib/notification-sound";

const GUEST_STORAGE_KEY = "rgp_loyalty_checkin_guest";

type SavedCheckInGuest = { name: string; phone: string };
type ErrorKind = "already_claimed" | "expired" | "cooldown" | "generic";
type ClaimDoneState = {
  kind: "stamp" | "spin" | "challenge";
  message: string;
  programLabel: string;
  cardUrl?: string;
  rewardUnlocked?: boolean;
  stamps?: number;
  required?: number;
  rewardsAvailable?: number;
  visits?: number;
  streak?: number;
};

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

function extractScannedCode(raw: string): string | null {
  const direct = parseCounterScanCode(raw);
  if (direct) return raw.trim();
  try {
    const u = new URL(raw);
    const param = u.searchParams.get("c");
    if (param && parseCounterScanCode(param)) return param.trim();
  } catch {
    // not a URL
  }
  return null;
}

function lastFourDigits(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return (digits || phone).slice(-4);
}

function CounterQrScannerDialog({
  onClose,
  onCode,
}: {
  onClose: () => void;
  onCode: (code: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;
  const [problem, setProblem] = useState("");

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer = 0;
    let finished = false;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setProblem("Camera not available in this browser. Point your phone camera app at the counter screen.");
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment" } })
      .then((s) => {
        stream = s;
        if (!videoRef.current) return;
        videoRef.current.srcObject = s;
        void videoRef.current.play();
        timer = window.setInterval(() => {
          const v = videoRef.current;
          if (finished || !v || !ctx || v.videoWidth === 0) return;
          canvas.width = v.videoWidth;
          canvas.height = v.videoHeight;
          ctx.drawImage(v, 0, 0);
          const hit = jsQR(
            ctx.getImageData(0, 0, canvas.width, canvas.height).data,
            canvas.width,
            canvas.height,
          );
          if (hit?.data) {
            const code = extractScannedCode(hit.data);
            if (code) {
              finished = true;
              onCodeRef.current(code);
            }
          }
        }, 300);
      })
      .catch(() => {
        setProblem("Camera permission denied or unavailable. Use your phone camera app to scan the counter QR.");
      });
    return () => {
      window.clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Scan live counter QR</DialogTitle>
          <DialogDescription>
            Point your camera at the fresh rotating QR code shown on the store counter display.
          </DialogDescription>
        </DialogHeader>
        {problem ? (
          <p className="rounded-xl border border-border bg-surface-alt p-3 text-sm text-muted-foreground">
            {problem}
          </p>
        ) : (
          <video ref={videoRef} className="aspect-video w-full rounded-xl bg-black object-cover" muted playsInline />
        )}
      </DialogContent>
    </Dialog>
  );
}

function LoyaltyCheckInPage() {
  const { c } = Route.useSearch();
  const navigate = useNavigate();
  const claim = useServerFn(claimLoyaltyCounterQr);
  const validCode = c ? parseCounterScanCode(c) : null;

  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [savedGuest, setSavedGuest] = useState<SavedCheckInGuest | null>(null);
  const [coords, setCoords] = useState<CapturedGps | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<ErrorKind | null>(null);
  const [retryCountdown, setRetryCountdown] = useState(0);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [done, setDone] = useState<ClaimDoneState | null>(null);
  const phoneInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(GUEST_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<SavedCheckInGuest>;
      if (typeof parsed.phone === "string" && parsed.phone.replace(/\D/g, "").length >= 6) {
        const guest = {
          name: typeof parsed.name === "string" ? parsed.name.trim() : "",
          phone: parsed.phone.trim(),
        };
        setSavedGuest(guest);
        setPhone((prev) => prev || guest.phone);
        setName((prev) => prev || guest.name);
      }
    } catch {
      // ignore invalid saved JSON
    }
  }, []);

  useEffect(() => {
    if (errorKind !== "expired" && errorKind !== "already_claimed") {
      setRetryCountdown(0);
      return;
    }
    setRetryCountdown(30);
    const timer = window.setInterval(() => {
      setRetryCountdown((prev) => (prev <= 1 ? 30 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [errorKind]);

  async function performClaim(targetPhone: string, targetName: string) {
    if (!c) return;
    setBusy(true);
    setError(null);
    setErrorKind(null);
    try {
      let latestCoords = coords;
      if (!latestCoords) {
        latestCoords = await captureDeviceGps();
        setCoords(latestCoords);
      }
      const r = await claim({
        data: { code: c, phone: targetPhone, name: targetName, coords: latestCoords },
      });
      if (!r.ok) {
        setErrorKind("already_claimed");
        setError(
          r.reason === "already_claimed"
            ? "This QR code was already claimed with this mobile number. Please wait for the next rotating code on the counter screen."
            : "Could not collect reward. Please scan again.",
        );
        return;
      }
      const remembered: SavedCheckInGuest = {
        name: targetName.trim(),
        phone: targetPhone.trim(),
      };
      setSavedGuest(remembered);
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(remembered));
        } catch {
          // ignore storage quota errors
        }
      }
      void playNotificationSound("loyalty");
      setDone({
        kind: r.kind,
        message: r.message,
        programLabel: r.programLabel,
        ...("cardUrl" in r && r.cardUrl ? { cardUrl: r.cardUrl } : {}),
        ...("rewardUnlocked" in r && r.rewardUnlocked ? { rewardUnlocked: r.rewardUnlocked } : {}),
        ...("stamps" in r && typeof r.stamps === "number" ? { stamps: r.stamps } : {}),
        ...("required" in r && typeof r.required === "number" ? { required: r.required } : {}),
        ...("rewardsAvailable" in r && typeof r.rewardsAvailable === "number"
          ? { rewardsAvailable: r.rewardsAvailable }
          : {}),
        ...("visits" in r && typeof r.visits === "number" ? { visits: r.visits } : {}),
        ...("streak" in r && typeof r.streak === "number" ? { streak: r.streak } : {}),
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Could not collect reward. Please scan again.";
      setError(msg);
      if (/expired|fresh code|invalid qr/i.test(msg)) {
        setErrorKind("expired");
      } else if (/already checked in|cooldown|cooling down|try again after/i.test(msg)) {
        setErrorKind("cooldown");
      } else {
        setErrorKind("generic");
      }
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void performClaim(phone, name);
  }

  function resetToAnotherNumber() {
    setSavedGuest(null);
    setPhone("");
    setName("");
    setError(null);
    setErrorKind(null);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.removeItem(GUEST_STORAGE_KEY);
      } catch {
        /* ignore */
      }
    }
    window.setTimeout(() => phoneInputRef.current?.focus(), 0);
  }

  function handleScannedNewCode(newCode: string) {
    setScannerOpen(false);
    setError(null);
    setErrorKind(null);
    setDone(null);
    void navigate({ to: "/loyalty-checkin", search: { c: newCode }, replace: true });
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-background pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] text-foreground">
      <Card className="w-full max-w-md border-border shadow-sm">
        {!validCode ? (
          <CardContent className="space-y-4 p-6 text-center">
            <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
              <ShieldAlert className="size-6" />
            </div>
            <h1 className="font-display text-xl font-bold">Scan the live counter QR</h1>
            <p className="text-sm text-muted-foreground">
              This link is missing or malformed. Point your phone camera at the rotating QR code on
              the store counter screen.
            </p>
            <Button type="button" variant="hero" className="w-full" onClick={() => setScannerOpen(true)}>
              <Camera /> Scan new QR
            </Button>
          </CardContent>
        ) : done ? (
          <CardContent className="space-y-4 p-6 text-center">
            <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-success/15 text-success">
              {done.rewardUnlocked || (done.rewardsAvailable ?? 0) > 0 ? (
                <Gift className="size-7" />
              ) : done.kind === "challenge" ? (
                <Flame className="size-7" />
              ) : (
                <CheckCircle2 className="size-7" />
              )}
            </div>
            <Badge variant="secondary">{done.programLabel}</Badge>
            <h1 className="font-display text-2xl font-bold">
              {done.rewardUnlocked ? "Reward unlocked!" : "Checked in!"}
            </h1>
            <p className="text-sm text-muted-foreground">{done.message}</p>

            {(done.rewardUnlocked || (done.rewardsAvailable ?? 0) > 0) && (
              <div className="flex items-center justify-center gap-2 rounded-xl border border-success/40 bg-success-container/60 px-3.5 py-2.5 text-xs font-semibold text-foreground">
                <Sparkles className="size-4 shrink-0 text-success" aria-hidden />
                <span>
                  {(done.rewardsAvailable ?? 0) > 0
                    ? `${done.rewardsAvailable} reward${done.rewardsAvailable === 1 ? "" : "s"} ready to claim on your card!`
                    : "Reward ready to redeem at the counter!"}
                </span>
              </div>
            )}

            {done.kind === "stamp" &&
              typeof done.stamps === "number" &&
              typeof done.required === "number" && (() => {
                const req = Math.max(1, done.required);
                const filled = Math.min(req, Math.max(0, done.stamps));
                const pct = Math.min(100, Math.round((filled / req) * 100));
                const gridCount = req <= 20 ? req : 10;
                const gridFilled =
                  req <= 20 ? filled : Math.round((filled / req) * gridCount);
                return (
                  <div className="space-y-3 rounded-2xl border border-border bg-surface-alt/60 p-4 text-left">
                    <div className="flex items-center justify-between text-xs font-medium tabular-nums">
                      <span>Stamp progress</span>
                      <span>
                        {filled} / {req} stamps
                      </span>
                    </div>
                    <div
                      className="h-2.5 w-full overflow-hidden rounded-full bg-background"
                      role="progressbar"
                      aria-valuenow={filled}
                      aria-valuemin={0}
                      aria-valuemax={req}
                    >
                      <div
                        className="h-full rounded-full bg-primary transition-[width] duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div
                      className="flex flex-wrap justify-center gap-1.5 pt-1"
                      aria-label={`${filled} of ${req} stamps collected`}
                    >
                      {Array.from({ length: gridCount }, (_, i) => {
                        const active = i < gridFilled;
                        return (
                          <span
                            key={i}
                            className={`grid size-7 place-items-center rounded-full border text-[11px] font-semibold tabular-nums ${
                              active
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border bg-background text-muted-foreground"
                            }`}
                          >
                            {active ? <Check className="size-3.5" aria-hidden /> : i + 1}
                          </span>
                        );
                      })}
                    </div>
                    <p className="text-center text-xs text-muted-foreground tabular-nums">
                      {Math.max(0, req - filled) === 0
                        ? "Full card reached!"
                        : `${req - filled} more stamp${req - filled === 1 ? "" : "s"} until your next reward`}
                    </p>
                  </div>
                );
              })()}

            {done.kind === "spin" && typeof done.visits === "number" && (
              <div className="space-y-1.5 rounded-2xl border border-border bg-surface-alt/60 p-4">
                <div className="flex items-center justify-center gap-2 text-xs font-medium text-muted-foreground">
                  <RotateCw className="size-3.5 text-primary" aria-hidden /> Spin-to-Win balance
                </div>
                <p className="font-display text-3xl font-bold tabular-nums">
                  {done.visits} visit{done.visits === 1 ? "" : "s"}
                </p>
                <p className="text-xs text-muted-foreground">
                  Open your digital card to spin the wheel when eligible.
                </p>
              </div>
            )}

            {done.kind === "challenge" && typeof done.streak === "number" && (
              <div className="flex flex-col items-center gap-2 rounded-2xl border border-border bg-surface-alt/60 p-4">
                <Badge variant="warning" className="gap-1.5 px-3 py-1 text-xs tabular-nums">
                  <Flame className="size-3.5" aria-hidden /> {done.streak} day streak
                </Badge>
                <p className="text-xs text-muted-foreground">
                  Keep checking in on the counter QR to maintain your challenge streak.
                </p>
              </div>
            )}

            {done.cardUrl && (
              <Button asChild variant="hero" className="w-full">
                <Link to={done.cardUrl}>
                  <Stamp /> Open my digital loyalty card
                </Link>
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
            <CardContent className="space-y-4">
              {savedGuest && (
                <div className="space-y-2 rounded-2xl border border-primary/30 bg-primary/5 p-3">
                  <p className="text-xs font-medium text-muted-foreground">Welcome back</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="hero"
                      className="w-full sm:w-auto sm:min-w-[12rem] sm:flex-1"
                      disabled={busy}
                      onClick={() => void performClaim(savedGuest.phone, savedGuest.name)}
                    >
                      <UserCheck className="size-4" />
                      Claim as {savedGuest.name || "Returning guest"} (••••{lastFourDigits(savedGuest.phone)})
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={resetToAnotherNumber}
                    >
                      Use another number
                    </Button>
                  </div>
                </div>
              )}

              <form onSubmit={onSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="lc-phone">Mobile number</Label>
                  <Input
                    ref={phoneInputRef}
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
                  <div
                    role="alert"
                    className="space-y-2.5 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
                  >
                    <p>{error}</p>
                    {(errorKind === "already_claimed" ||
                      errorKind === "expired" ||
                      errorKind === "cooldown") && (
                      <div className="space-y-2 border-t border-destructive/20 pt-2 text-xs text-foreground">
                        <p className="flex items-center gap-1.5 text-muted-foreground tabular-nums">
                          <Clock className="size-3.5 shrink-0 text-primary" aria-hidden />
                          {errorKind === "cooldown"
                            ? "Cooldown protects each visit. Try again after the waiting period, or check in with another mobile number."
                            : `Counter QR refreshes automatically (next rotation cycle ~${retryCountdown}s). Scan the latest code shown on the screen.`}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setScannerOpen(true)}
                          >
                            <Camera className="size-3.5" /> Scan new QR
                          </Button>
                          {errorKind === "already_claimed" && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={resetToAnotherNumber}
                            >
                              Use another number
                            </Button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
                <Button type="submit" variant="hero" className="w-full" disabled={busy}>
                  {busy && <Loader2 className="size-4 animate-spin" />} Claim now
                </Button>
              </form>
            </CardContent>
          </>
        )}
      </Card>

      {scannerOpen && (
        <CounterQrScannerDialog
          onClose={() => setScannerOpen(false)}
          onCode={handleScannedNewCode}
        />
      )}
    </main>
  );
}
