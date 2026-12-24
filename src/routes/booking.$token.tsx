import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { CalendarX, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PublicShell, publicHead } from "@/components/public/PublicShell";
import { cancelBooking, lookupBooking } from "@/lib/ops-public.functions";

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

function BookingPage() {
  const b = Route.useLoaderData();
  const { token } = Route.useParams();
  const cancel = useServerFn(cancelBooking);
  const [status, setStatus] = useState(b?.status ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    setStatus(b?.status ?? "");
    setBusy(false);
    setErr("");
  }, [b, token]);
  if (!b) return <PublicShell title="Booking not found"><p className="glass rounded-2xl p-6 text-center text-sm text-muted-foreground">This link doesn't match a booking.</p></PublicShell>;
  const when = formatBookingTime(b.starts_at, b.timezone);
  const active = ["requested", "confirmed"].includes(status) && Date.parse(b.starts_at) > Date.now();
  async function doCancel() {
    if (!confirm("Cancel this booking?")) return;
    setBusy(true); setErr("");
    try { const r = await cancel({ data: { token } }); setStatus(r.status); } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't cancel"); }
    setBusy(false);
  }
  return (
    <PublicShell title={b.business} subtitle={`Booking ${b.number}`}>
      <div className="glass grid gap-3 rounded-2xl p-6 text-sm">
        <p className="tabular-nums"><span className="text-muted-foreground">When:</span> {when}</p>
        {b.service && <p><span className="text-muted-foreground">Service:</span> {b.service}</p>}
        <p className="tabular-nums"><span className="text-muted-foreground">Guests:</span> {b.guests}</p>
        <p><span className="text-muted-foreground">Status:</span> <span className="font-medium capitalize">{status.replace("_", " ")}</span></p>
        {err && <p role="alert" className="text-destructive">{err}</p>}
        {active && <Button variant="destructive" disabled={busy} onClick={() => void doCancel()}>{busy ? <Loader2 className="animate-spin" /> : <CalendarX />} Cancel booking</Button>}
        {status === "cancelled" && <p className="text-muted-foreground">This booking is cancelled and the place has been freed.</p>}
      </div>
    </PublicShell>
  );
}
