import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { CalendarX, Loader2, Printer, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PublicShell, publicHead } from "@/components/public/PublicShell";
import { cancelBooking, lookupBooking, type BookingLookup } from "@/lib/ops-public.functions";

export const Route = createFileRoute("/booking/$token")({
  staticData: { sitemap: false },
  loader: ({ params }) => lookupBooking({ data: { token: params.token } }).catch(() => null),
  head: () => publicHead("Your booking", "See or cancel your booking."),
  component: BookingPage,
});

function formatBookingTime(iso: string, timeZone: string | null) {
  const dt = new Date(iso);
  const tz = timeZone?.trim() || "Asia/Kolkata";
  try {
    return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: tz }).format(dt);
  } catch {
    return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(dt);
  }
}

function statusBadgeVariant(status: string): "success" | "warning" | "destructive" | "outline" {
  switch (status) {
    case "confirmed":
    case "completed":
      return "success";
    case "requested":
      return "warning";
    case "cancelled":
    case "no_show":
      return "destructive";
    default:
      return "outline";
  }
}

function BookingPage() {
  const initialBooking = Route.useLoaderData();
  const { token } = Route.useParams();
  const qc = useQueryClient();
  const lookup = useServerFn(lookupBooking);
  const cancel = useServerFn(cancelBooking);
  const { data: b, isFetching, isError, refetch } = useQuery({
    queryKey: ["public-booking", token],
    queryFn: () => lookup({ data: { token } }),
    initialData: initialBooking,
    staleTime: 15_000,
    retry: false,
    refetchInterval: (query) => {
      const current = query.state.data;
      if (!current) return false;
      return ["requested", "confirmed"].includes(current.status) &&
        Date.parse(current.starts_at) > Date.now()
        ? 30_000
        : false;
    },
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: "always",
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    setBusy(false);
    setErr("");
  }, [token]);
  if (!b) return <PublicShell title="Booking not found"><p className="glass rounded-2xl p-6 text-center text-sm text-muted-foreground">This link doesn't match a booking.</p></PublicShell>;
  const status = b.status;
  const when = formatBookingTime(b.starts_at, b.timezone);
  const active = ["requested", "confirmed"].includes(status) && Date.parse(b.starts_at) > Date.now();
  async function doCancel() {
    if (!confirm("Cancel this booking?")) return;
    setBusy(true); setErr("");
    try {
      const r = await cancel({ data: { token } });
      qc.setQueryData<BookingLookup>(["public-booking", token], (prev) =>
        prev ? { ...prev, status: r.status } : prev,
      );
      void refetch({ cancelRefetch: false });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't cancel");
    }
    setBusy(false);
  }
  return (
    <PublicShell title={b.business} subtitle={`Booking ${b.number}`}>
      <div className="glass grid gap-3 rounded-2xl p-6 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
          <Badge variant={statusBadgeVariant(status)} className="capitalize">
            {status.replace("_", " ")}
          </Badge>
          <div className="print:hidden flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-8 text-xs"
              disabled={isFetching}
              onClick={() => void refetch({ cancelRefetch: false })}
            >
              <RefreshCw className={isFetching ? "animate-spin" : undefined} /> {isFetching ? "Refreshing…" : "Refresh"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-8 text-xs"
              onClick={() => window.print()}
            >
              <Printer /> Print / Save pass
            </Button>
          </div>
        </div>
        <p className="tabular-nums"><span className="text-muted-foreground">When:</span> {when}</p>
        {b.service && <p><span className="text-muted-foreground">Service:</span> {b.service}</p>}
        <p className="tabular-nums"><span className="text-muted-foreground">Guests:</span> {b.guests}</p>
        {isError && (
          <p role="status" className="text-xs text-destructive">Couldn&apos;t check for live updates right now. Showing your last loaded booking details.</p>
        )}
        {err && <p role="alert" className="text-destructive">{err}</p>}
        {active && (
          <div className="print:hidden grid gap-2 pt-1">
            <p className="text-xs text-muted-foreground">Need to reschedule? Contact the business directly or cancel below to free your slot.</p>
            <Button type="button" variant="destructive" disabled={busy} onClick={() => void doCancel()}>
              {busy ? <Loader2 className="animate-spin" /> : <CalendarX />} Cancel booking
            </Button>
          </div>
        )}
        {status === "cancelled" && <p className="text-muted-foreground">This booking is cancelled and the place has been freed.</p>}
      </div>
    </PublicShell>
  );
}
