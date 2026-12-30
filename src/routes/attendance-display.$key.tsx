import { useCallback, useEffect, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import QRCode from "qrcode";
import { Lock, MapPin, Maximize, QrCode, ShieldCheck, Smartphone, Wifi, WifiOff } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { QR_SLOT_SECONDS, codeToShow, needsMoreCodes, type DisplayCode } from "@/lib/attendance-qr";
import { getAttendanceDisplay, type AttendanceDisplay } from "@/lib/attendance-qr.functions";

export const Route = createFileRoute("/attendance-display/$key")({
  staticData: { sitemap: false },
  head: () => ({ meta: [{ title: "Attendance QR — ReviewGeniePro" }, { name: "description", content: "Live attendance QR display for staff check-in and check-out." }, { name: "robots", content: "noindex, nofollow" }] }),
  component: DisplayPage,
});

type State = { info: AttendanceDisplay | null; codes: DisplayCode[]; offset: number; status: "loading" | "ok" | "retrying" | "gone" };

function DisplayPage() {
  const { key } = Route.useParams();
  const load = useServerFn(getAttendanceDisplay);
  const [state, setState] = useState<State>({ info: null, codes: [], offset: 0, status: "loading" });
  const [now, setNow] = useState(0);
  const [qr, setQr] = useState("");
  const busy = useRef(false);
  const failedAt = useRef(0);
  const lastInactivePollMin = useRef(-1);
  const [wakeLockActive, setWakeLockActive] = useState(false);

  const toggleWakeLock = useCallback(async () => {
    try {
      const wl = (navigator as unknown as { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock;
      if (!wl) return;
      if (wakeLockActive) {
        setWakeLockActive(false);
        return;
      }
      const lock = await wl.request("screen");
      setWakeLockActive(true);
      window.addEventListener("beforeunload", () => { void lock.release().catch(() => undefined); }, { once: true });
    } catch {
      setWakeLockActive(false);
    }
  }, [wakeLockActive]);

  const fetchCodes = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const info = /^[A-Za-z0-9_-]{30,60}$/.test(key) ? await load({ data: { key } }) : null;
      failedAt.current = 0;
      if (!info) setState({ info: null, codes: [], offset: 0, status: "gone" });
      else setState({ info, codes: info.codes ?? [], offset: info.server_ms - Date.now(), status: "ok" });
    } catch {
      failedAt.current = Date.now();
      setState((s) => ({ ...s, status: s.status === "gone" ? "gone" : "retrying" }));
    } finally {
      busy.current = false;
    }
  }, [key, load]);

  useEffect(() => { void fetchCodes(); }, [fetchCodes]);
  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(tick);
  }, []);

  const serverNow = now + state.offset;
  const shown = state.status === "gone" || !state.info?.active || now === 0 ? null : codeToShow(state.codes, serverNow);
  const code = shown?.code ?? "";

  // Ask for the next batch before the codes in hand run out; after a failure, try again every 5 seconds.
  // A switched-off terminal is re-checked once a minute so it comes back by itself when switched on.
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
    if (needsMoreCodes(state.codes, serverNow)) void fetchCodes();
  }, [now, serverNow, state, fetchCodes]);

  useEffect(() => {
    if (!code) { setQr(""); return; }
    let cancelled = false;
    void QRCode.toDataURL(code, { width: 720, margin: 2, errorCorrectionLevel: "M" })
      .then((u) => { if (!cancelled) setQr(u); })
      .catch(() => { if (!cancelled) setQr(""); });
    return () => { cancelled = true; };
  }, [code]);

  const info = state.info;
  const clock = info && now ? new Intl.DateTimeFormat("en-IN", { timeZone: info.timezone, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(serverNow)) : "";
  const online = state.status === "ok";

  return (
    <main className="grid min-h-dvh place-items-center bg-background pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] text-foreground">
      <div className="grid w-full max-w-xl gap-5 text-center">
        {state.status === "loading" && <p className="text-muted-foreground">Loading the attendance QR…</p>}
        {state.status === "gone" && (
          <div className="grid gap-2 rounded-2xl border border-border bg-card p-8">
            <h1 className="font-display text-2xl font-bold">This attendance screen isn't available</h1>
            <p className="text-sm text-muted-foreground">The link was renewed or the terminal was archived. Open the new link from Attendance → QR terminals.</p>
          </div>
        )}
        {info && state.status !== "gone" && (
          <>
            <header className="grid gap-1">
              <h1 className="font-display text-3xl font-bold">{info.business}</h1>
              <p className="text-muted-foreground">{[info.location, info.terminal].filter(Boolean).join(" · ")}</p>
              <p className="font-mono text-sm tabular-nums" suppressHydrationWarning>{clock}</p>
            </header>
            {!info.active ? (
              <div className="rounded-2xl border border-border bg-card p-8"><p className="text-lg font-medium">This attendance screen is switched off</p><p className="mt-1 text-sm text-muted-foreground">It comes back by itself when a manager switches it on.</p></div>
            ) : qr && shown ? (
              <div className="grid justify-items-center gap-3 rounded-3xl border border-border bg-card p-5 shadow-sm">
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Badge variant="outline" className="gap-1"><QrCode className="size-3.5" /> Check-In &amp; Check-Out Kiosk</Badge>
                  <Badge variant="success" className="gap-1"><MapPin className="size-3.5" /> Location Verified</Badge>
                </div>
                <img src={qr} alt="Attendance QR code. It changes every 15 seconds." width={720} height={720} className="aspect-square w-full max-w-md rounded-2xl bg-white p-2" />
                <div className="w-full max-w-md space-y-1.5">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary transition-all duration-300"
                      style={{ width: `${Math.max(4, Math.min(100, (shown.secondsLeft / QR_SLOT_SECONDS) * 100))}%` }}
                    />
                  </div>
                  <p className="text-lg" aria-live="off">New code in <span className="font-mono text-2xl font-bold tabular-nums" data-testid="countdown">{shown.secondsLeft}</span> s</p>
                </div>
                <p className="flex items-center justify-center gap-1.5 text-sm text-muted-foreground"><Smartphone className="size-4 shrink-0" /> Open My work → Scan Attendance QR on your phone while inside business premises.</p>
              </div>
            ) : (
              <div role="alert" className="rounded-2xl border border-destructive/40 bg-card p-8"><p className="text-lg font-medium">The code couldn't refresh</p><p className="mt-1 text-sm text-muted-foreground">Check this screen's internet connection. It reconnects by itself — no need to reload.</p></div>
            )}
            <footer className="flex flex-wrap items-center justify-center gap-3 text-sm">
              <span className={`flex items-center gap-1 ${online ? "text-muted-foreground" : "text-destructive"}`} role="status">{online ? <Wifi className="size-4" /> : <WifiOff className="size-4" />}{online ? "Connected" : "Reconnecting…"}</span>
              <Badge variant="outline" className="gap-1"><ShieldCheck className="size-3.5 text-success" /> 15s Anti-Screenshot QR</Badge>
              {typeof navigator !== "undefined" && "wakeLock" in navigator && (
                <Button type="button" size="sm" variant={wakeLockActive ? "secondary" : "outline"} onClick={() => void toggleWakeLock()}><Lock className="size-3.5" /> {wakeLockActive ? "Screen kept awake" : "Keep screen awake"}</Button>
              )}
              <Button type="button" size="sm" variant="outline" onClick={() => void document.documentElement.requestFullscreen?.().catch(() => undefined)}><Maximize /> Full screen</Button>
            </footer>
          </>
        )}
      </div>
    </main>
  );
}
