import { useCallback, useEffect, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import QRCode from "qrcode";
import { Maximize, ShieldCheck, Sparkles, Wifi, WifiOff } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  COUNTER_DISPLAY_KEY_RE,
  COUNTER_KIND_LABEL,
  counterCodeToShow,
  needsMoreCounterCodes,
  type CounterDisplayCode,
} from "@/lib/loyalty-counter-qr";
import {
  getLoyaltyCounterDisplay,
  type LoyaltyCounterDisplay,
} from "@/lib/loyalty-counter-qr.functions";
import { publicOrigin } from "@/lib/public-origin";

export const Route = createFileRoute("/loyalty-display/$key")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Live Loyalty Counter QR — ReviewGeniePro" },
      {
        name: "description",
        content: "Live rotating QR display for instant customer loyalty stamps and check-ins.",
      },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: LoyaltyDisplayPage,
});

type DisplayState = {
  info: LoyaltyCounterDisplay | null;
  codes: CounterDisplayCode[];
  offset: number;
  status: "loading" | "ok" | "retrying" | "gone";
};

function LoyaltyDisplayPage() {
  const { key } = Route.useParams();
  const load = useServerFn(getLoyaltyCounterDisplay);
  const [state, setState] = useState<DisplayState>({
    info: null,
    codes: [],
    offset: 0,
    status: "loading",
  });
  const [now, setNow] = useState(0);
  const [qr, setQr] = useState("");
  const busy = useRef(false);
  const failedAt = useRef(0);
  const lastInactivePollMin = useRef(-1);

  const fetchCodes = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const info = COUNTER_DISPLAY_KEY_RE.test(key) ? await load({ data: { key } }) : null;
      failedAt.current = 0;
      if (!info) {
        setState({ info: null, codes: [], offset: 0, status: "gone" });
      } else {
        setState({
          info,
          codes: info.codes ?? [],
          offset: info.serverMs - Date.now(),
          status: "ok",
        });
      }
    } catch {
      failedAt.current = Date.now();
      setState((s) => ({ ...s, status: s.status === "gone" ? "gone" : "retrying" }));
    } finally {
      busy.current = false;
    }
  }, [key, load]);

  useEffect(() => {
    void fetchCodes();
  }, [fetchCodes]);

  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(tick);
  }, []);

  const serverNow = now + state.offset;
  const shown =
    state.status === "gone" || !state.info?.active || now === 0
      ? null
      : counterCodeToShow(state.codes, serverNow);
  const code = shown?.code ?? "";

  useEffect(() => {
    if (now === 0 || state.status === "loading" || state.status === "gone") return;
    if (failedAt.current && now - failedAt.current < 5000) return;
    if (state.info && !state.info.active) {
      const min = Math.floor(now / 60_000);
      if (min !== lastInactivePollMin.current) {
        lastInactivePollMin.current = min;
        void fetchCodes();
      }
      return;
    }
    if (needsMoreCounterCodes(state.codes, serverNow)) void fetchCodes();
  }, [now, serverNow, state, fetchCodes]);

  useEffect(() => {
    if (!code) {
      setQr("");
      return;
    }
    let cancelled = false;
    const scanUrl = `${publicOrigin()}/loyalty-checkin?c=${encodeURIComponent(code)}`;
    void QRCode.toDataURL(scanUrl, { width: 720, margin: 2, errorCorrectionLevel: "M" })
      .then((u) => {
        if (!cancelled) setQr(u);
      })
      .catch(() => {
        if (!cancelled) setQr("");
      });
    return () => {
      cancelled = true;
    };
  }, [code]);

  const info = state.info;
  const clock =
    info && now
      ? new Intl.DateTimeFormat("en-IN", {
          timeZone: info.timezone,
          weekday: "short",
          day: "numeric",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }).format(new Date(serverNow))
      : "";
  const online = state.status === "ok";

  return (
    <main className="grid min-h-dvh place-items-center bg-background pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] text-foreground sm:p-8">
      <div className="grid w-full max-w-xl gap-6 text-center">
        {state.status === "loading" && (
          <p className="text-muted-foreground">Loading live loyalty counter QR…</p>
        )}
        {state.status === "gone" && (
          <div className="grid gap-2 rounded-2xl border border-border bg-card p-8 shadow-sm">
            <h1 className="font-display text-2xl font-bold">
              This loyalty counter screen isn&apos;t available
            </h1>
            <p className="text-sm text-muted-foreground">
              The link was renewed or this counter was archived. Open the latest link from Loyalty
              &amp; Referrals → Loyalty Counter Live QR.
            </p>
          </div>
        )}
        {info && state.status !== "gone" && (
          <>
            <header className="grid gap-2">
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Badge variant="secondary" className="gap-1">
                  <Sparkles className="size-3 text-primary" /> {info.programLabel}
                </Badge>
                <Badge variant="outline" className="gap-1">
                  <ShieldCheck className="size-3 text-success" />{" "}
                  {COUNTER_KIND_LABEL[info.programKind]}
                </Badge>
              </div>
              <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">
                {info.business}
              </h1>
              <p className="text-sm text-muted-foreground">
                {[info.location, info.counterName].filter(Boolean).join(" · ")}
              </p>
              <p className="font-mono text-xs text-muted-foreground tabular-nums" suppressHydrationWarning>
                {clock}
              </p>
            </header>

            {!info.active ? (
              <div className="rounded-2xl border border-border bg-card p-8 shadow-sm">
                <p className="text-lg font-semibold">This loyalty counter is paused</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  It resumes automatically as soon as a manager switches it back on.
                </p>
              </div>
            ) : qr && shown ? (
              <div className="grid justify-items-center gap-4 rounded-3xl border border-border bg-card p-6 shadow-sm">
                <p className="text-sm font-medium text-muted-foreground">
                  Scan with your phone camera to collect your reward
                </p>
                <img
                  src={qr}
                  alt={`Live loyalty QR code. Refreshes every ${info.rotationSeconds} seconds.`}
                  width={720}
                  height={720}
                  className="aspect-square w-full max-w-sm rounded-2xl border border-border bg-white p-2 shadow-sm"
                />
                <div className="w-full max-w-sm space-y-2">
                  <Progress value={shown.progressPct} className="h-2" />
                  <p className="text-sm" aria-live="off">
                    Refreshes in{" "}
                    <span className="font-mono text-xl font-bold tabular-nums">
                      {shown.secondsLeft}
                    </span>
                    s · Anti-screenshot protected
                  </p>
                </div>
              </div>
            ) : (
              <div
                role="alert"
                className="rounded-2xl border border-destructive/40 bg-card p-8 shadow-sm"
              >
                <p className="text-lg font-semibold">Refreshing QR code…</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Checking internet connection. It reconnects automatically.
                </p>
              </div>
            )}

            <footer className="flex flex-wrap items-center justify-center gap-3 text-sm">
              <span
                className={`flex items-center gap-1.5 ${online ? "text-muted-foreground" : "text-destructive"}`}
                role="status"
              >
                {online ? <Wifi className="size-4" /> : <WifiOff className="size-4" />}
                {online ? "Live & connected" : "Reconnecting…"}
              </span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void document.documentElement.requestFullscreen?.().catch(() => undefined)}
              >
                <Maximize className="size-3.5" /> Full screen
              </Button>
            </footer>
          </>
        )}
      </div>
    </main>
  );
}
