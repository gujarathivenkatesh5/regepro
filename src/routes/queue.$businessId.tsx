import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { getPublicBusinessTheme } from "@/lib/public-review.functions";
import { routeBusinessKey } from "@/lib/route-business-key";
import { businessThemeHeadScripts } from "@/lib/theme";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  Bell,
  BellRing,
  CheckCircle2,
  Loader2,
  LogOut,
  Printer,
  RefreshCw,
  Ticket,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { PublicShell, Unavailable, publicHead } from "@/components/public/PublicShell";
import { NextVisitLoopCard } from "@/components/public/NextVisitLoopCard";
import { getQueueBoard, takeQueueToken } from "@/lib/ops-public.functions";
import { queueRefreshInterval } from "@/lib/queue-refresh";
import { localDateYmd } from "@/lib/ops-rules";
import { playNotificationSound, unlockNotificationAudio } from "@/lib/notification-sound";

type StoredQueueTicket = {
  token: string;
  ahead: number;
  initialAhead: number;
  counter: string;
  counterId: string;
  issuedAt: string;
};

function ticketStorageKey(businessId: string): string {
  return `rgp_queue_ticket_v1:${businessId}:${localDateYmd()}`;
}

function parseTokenParts(raw: string | null | undefined): { prefix: string; num: number | null } {
  const s = (raw ?? "").trim();
  const match = s.match(/^(.*?)(\d+)$/);
  if (!match) return { prefix: s.toLowerCase(), num: null };
  return {
    prefix: (match[1] ?? "").trim().toLowerCase(),
    num: Number(match[2]),
  };
}

export const Route = createFileRoute("/queue/$businessId")({
  staticData: { sitemap: false },
  loader: async ({ params }) => {
    const resolvedId = await routeBusinessKey(params.businessId);
    if (!resolvedId) return { name: "", counters: [], businessTheme: null, resolvedBusinessId: null };
    const [board, businessTheme] = await Promise.all([
      getQueueBoard({ data: { businessId: resolvedId } }),
      getPublicBusinessTheme({ data: { id: resolvedId } }).catch(() => null),
    ]);
    return { ...board, businessTheme, resolvedBusinessId: resolvedId };
  },
  head: ({ loaderData }) => ({
    ...publicHead(
      loaderData?.name ? `Take a token — ${loaderData.name}` : "Take a token",
      "Join the queue and see how many people are ahead of you.",
    ),
    scripts: businessThemeHeadScripts(loaderData?.businessTheme),
  }),
  component: QueuePage,
});

function QueuePage() {
  const initialData = Route.useLoaderData();
  const { businessId } = Route.useParams();
  const resolvedId = initialData.resolvedBusinessId ?? businessId;
  useBusinessPageTheme(resolvedId, initialData.businessTheme);
  const loadBoard = useServerFn(getQueueBoard);
  const take = useServerFn(takeQueueToken);
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ["public-queue-board", resolvedId],
    queryFn: () => loadBoard({ data: { businessId: resolvedId } }),
    enabled: Boolean(initialData.resolvedBusinessId),
    initialData: { name: initialData.name, counters: initialData.counters },
    staleTime: 5_000,
    retry: false,
    refetchInterval: (query) =>
      queueRefreshInterval(query.state.data?.counters ?? [], query.state.status === "error"),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: "always",
  });

  const [f, setF] = useState({ name: "", phone: "" });
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [tok, setTok] = useState<StoredQueueTicket | null>(null);
  const [alertOn, setAlertOn] = useState(false);

  const alertedNearRef = useRef(false);
  const alertedNowRef = useRef(false);

  useEffect(() => {
    alertedNearRef.current = false;
    alertedNowRef.current = false;
    setAlertOn(false);
    setErr("");
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(ticketStorageKey(resolvedId));
      if (!raw) {
        setTok(null);
        return;
      }
      const parsed = JSON.parse(raw) as Partial<StoredQueueTicket>;
      if (
        typeof parsed.token === "string" &&
        parsed.token &&
        typeof parsed.counterId === "string" &&
        typeof parsed.counter === "string"
      ) {
        const ahead = Number.isFinite(parsed.ahead) ? Math.max(0, Number(parsed.ahead)) : 0;
        const initialAhead = Number.isFinite(parsed.initialAhead)
          ? Math.max(ahead, Number(parsed.initialAhead))
          : ahead;
        setTok({
          token: parsed.token,
          ahead,
          initialAhead,
          counter: parsed.counter,
          counterId: parsed.counterId,
          issuedAt: typeof parsed.issuedAt === "string" ? parsed.issuedAt : new Date().toISOString(),
        });
      } else {
        setTok(null);
      }
    } catch {
      setTok(null);
    }
  }, [resolvedId]);

  const liveCounter = tok ? data.counters.find((c) => String(c.id) === tok.counterId) : undefined;
  const myParts = parseTokenParts(tok?.token);
  const nowParts = parseTokenParts(liveCounter?.now);

  const isMyTurn = Boolean(
    tok &&
      liveCounter?.now &&
      (liveCounter.now.trim().toLowerCase() === tok.token.trim().toLowerCase() ||
        (myParts.num !== null &&
          nowParts.num !== null &&
          myParts.prefix === nowParts.prefix &&
          myParts.num === nowParts.num)),
  );
  const hasPassed = Boolean(
    tok &&
      !isMyTurn &&
      myParts.num !== null &&
      nowParts.num !== null &&
      myParts.prefix === nowParts.prefix &&
      nowParts.num > myParts.num,
  );
  const turnsLeft = !tok
    ? 0
    : isMyTurn || hasPassed
      ? 0
      : myParts.num !== null &&
          nowParts.num !== null &&
          myParts.prefix === nowParts.prefix &&
          myParts.num > nowParts.num
        ? Math.max(0, myParts.num - nowParts.num - 1)
        : tok.ahead;

  useEffect(() => {
    if (!tok || !alertOn || hasPassed) return;
    if (isMyTurn && !alertedNowRef.current) {
      alertedNowRef.current = true;
      alertedNearRef.current = true;
      void playNotificationSound("notification", { force: true });
      if (typeof navigator !== "undefined") navigator.vibrate?.([150, 80, 150]);
    } else if (turnsLeft <= 2 && !alertedNearRef.current) {
      alertedNearRef.current = true;
      void playNotificationSound("notification", { force: true });
      if (typeof navigator !== "undefined") navigator.vibrate?.([150, 80, 150]);
    }
  }, [tok, alertOn, isMyTurn, hasPassed, turnsLeft]);

  if (!data.counters.length) return <Unavailable what="The queue" />;

  async function get(counter: string) {
    setBusy(counter);
    setErr("");
    try {
      const issued = await take({ data: { businessId: resolvedId, counter, name: f.name, phone: f.phone } });
      const nextTicket: StoredQueueTicket = {
        token: issued.token,
        ahead: issued.ahead,
        initialAhead: issued.ahead,
        counter: issued.counter,
        counterId: counter,
        issuedAt: new Date().toISOString(),
      };
      alertedNearRef.current = false;
      alertedNowRef.current = false;
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(ticketStorageKey(resolvedId), JSON.stringify(nextTicket));
        } catch {
          // ignore storage quota errors
        }
      }
      setTok(nextTicket);
      void refetch({ cancelRefetch: false });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't take a token");
    }
    setBusy(null);
  }

  function clearTicket() {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.removeItem(ticketStorageKey(resolvedId));
      } catch {
        /* ignore */
      }
    }
    alertedNearRef.current = false;
    alertedNowRef.current = false;
    setAlertOn(false);
    setTok(null);
  }

  if (tok) {
    const totalQueueSpan = Math.max(1, tok.initialAhead + 1);
    const progressPct =
      isMyTurn || hasPassed
        ? 100
        : turnsLeft === 0
          ? 90
          : Math.max(10, Math.min(92, Math.round(((totalQueueSpan - Math.min(totalQueueSpan - 1, turnsLeft)) / totalQueueSpan) * 100)));

    return (
      <PublicShell title={data.name}>
        <div className="glass grid gap-4 rounded-2xl p-6 text-center">
          <div>
            <div className="flex items-center justify-center gap-2">
              <p className="text-sm text-muted-foreground">{tok.counter}</p>
              {isMyTurn ? (
                <Badge variant="success">Your turn now</Badge>
              ) : hasPassed ? (
                <Badge variant="warning">Number called</Badge>
              ) : turnsLeft <= 2 ? (
                <Badge variant="warning">Almost your turn</Badge>
              ) : (
                <Badge variant="secondary">Live ticket</Badge>
              )}
            </div>
            <p className="my-2 font-mono text-6xl font-bold tabular-nums">{tok.token}</p>

            <div className="mx-auto mt-3 max-w-xs space-y-2 text-left">
              <div className="flex items-center justify-between text-xs tabular-nums">
                <span className="font-medium text-foreground">
                  {isMyTurn ? (
                    <span className="inline-flex items-center gap-1 text-success">
                      <CheckCircle2 className="size-3.5" aria-hidden /> Please head to {tok.counter}
                    </span>
                  ) : hasPassed ? (
                    "Your number has passed — check with staff"
                  ) : turnsLeft === 0 ? (
                    "You're next · 0 turns left"
                  ) : (
                    `${turnsLeft} turn${turnsLeft === 1 ? "" : "s"} left`
                  )}
                </span>
                <span className="text-muted-foreground">{progressPct}%</span>
              </div>
              <div
                className="h-2.5 w-full overflow-hidden rounded-full bg-surface-alt"
                role="progressbar"
                aria-label="Queue progress"
                aria-valuenow={progressPct}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className={`h-full rounded-full transition-[width] duration-500 ${
                    isMyTurn ? "bg-success" : "bg-primary"
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            {liveCounter && (
              <p className="mt-3 rounded-lg border border-border bg-surface-alt/70 px-3 py-1.5 text-xs text-foreground tabular-nums">
                Now serving <span className="font-mono font-semibold">{liveCounter.now ?? "—"}</span> ·{" "}
                {liveCounter.waiting} waiting
              </p>
            )}
          </div>

          <label
            htmlFor="q-alert-toggle"
            className="print:hidden flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-card/70 px-3.5 py-2.5 text-left"
          >
            <span className="flex min-w-0 items-center gap-2.5">
              {alertOn ? (
                <BellRing className="size-4 shrink-0 text-primary" aria-hidden />
              ) : (
                <Bell className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              )}
              <span className="min-w-0">
                <span className="block text-sm font-medium text-foreground">
                  Alert me when my turn is near
                </span>
                <span className="block text-xs text-muted-foreground">
                  Plays a chime &amp; vibrates at 2 turns left or when called
                </span>
              </span>
            </span>
            <Switch
              id="q-alert-toggle"
              checked={alertOn}
              onCheckedChange={(checked) => {
                setAlertOn(checked);
                if (checked) void unlockNotificationAudio();
              }}
            />
          </label>

          <p className="text-xs text-muted-foreground">
            Saved on this device for today — reloading won&apos;t lose your token.
          </p>

          {isError && (
            <p role="status" className="text-xs text-destructive">
              Couldn&apos;t refresh live queue numbers right now.
            </p>
          )}

          <div className="print:hidden flex flex-wrap justify-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isFetching}
              onClick={() => void refetch({ cancelRefetch: false })}
            >
              <RefreshCw className={isFetching ? "animate-spin" : undefined} />{" "}
              {isFetching ? "Refreshing…" : "Refresh status"}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => window.print()}>
              <Printer /> Save / Print token
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={clearTicket}>
              <LogOut /> Leave queue / clear ticket
            </Button>
          </div>
        </div>
        <NextVisitLoopCard businessId={resolvedId} className="print:hidden" />
      </PublicShell>
    );
  }

  return (
    <PublicShell title={data.name} subtitle="Take a queue token">
      <div className="glass grid gap-4 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>Live counter status auto-updates while open.</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-8 text-xs"
            disabled={isFetching}
            onClick={() => void refetch({ cancelRefetch: false })}
          >
            <RefreshCw className={isFetching ? "animate-spin" : undefined} />{" "}
            {isFetching ? "Refreshing…" : "Refresh"}
          </Button>
        </div>
        {isError && (
          <p role="status" className="text-xs text-destructive">
            Couldn&apos;t update queue counts. Showing the latest available numbers.
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="q-name">Name (optional)</Label>
            <Input
              id="q-name"
              maxLength={80}
              value={f.name}
              onChange={(e) => setF({ ...f, name: e.target.value })}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="q-phone">Mobile (optional)</Label>
            <Input
              id="q-phone"
              inputMode="tel"
              maxLength={30}
              value={f.phone}
              onChange={(e) => setF({ ...f, phone: e.target.value })}
            />
          </div>
        </div>
        {data.counters.map((c) => (
          <div key={c.id} className="flex items-center justify-between gap-2 rounded-xl border border-border p-3">
            <div>
              <p className="font-medium">{c.name}</p>
              <p className="text-xs text-muted-foreground tabular-nums">
                Now serving {c.now ?? "—"} · {c.waiting} waiting
              </p>
            </div>
            <Button type="button" variant="hero" disabled={!!busy} onClick={() => get(String(c.id))}>
              {busy === String(c.id) ? <Loader2 className="animate-spin" /> : <Ticket />} Get token
            </Button>
          </div>
        ))}
        {err && (
          <p role="alert" className="text-sm text-destructive">
            {err}
          </p>
        )}
      </div>
    </PublicShell>
  );
}
