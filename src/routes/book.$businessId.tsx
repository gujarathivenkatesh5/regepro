import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { getPublicBusinessTheme } from "@/lib/public-review.functions";
import { routeBusinessKey } from "@/lib/route-business-key";
import { businessThemeHeadScripts } from "@/lib/theme";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CalendarCheck, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PublicShell, Unavailable, publicHead } from "@/components/public/PublicShell";
import { NextVisitLoopCard } from "@/components/public/NextVisitLoopCard";
import { bookAppointment, getBookingBusy, getBookingLoad, getBookingPage } from "@/lib/ops-public.functions";
import { guestsBooked, hoursFor, isBlocked, placesLeft, slotCapacity, usesGuestCapacity } from "@/lib/capacity-rules";
import { Link } from "@tanstack/react-router";
import { daySlots, overlaps, weekdayOf, zonedToUtcIso } from "@/lib/ops-rules";
import { formatMoney } from "@/lib/crm-rules";

export const Route = createFileRoute("/book/$businessId")({
  staticData: { sitemap: false },
  loader: async ({ params }) => {
    const resolvedId = await routeBusinessKey(params.businessId);
    if (!resolvedId) return null;
    const [page, businessTheme] = await Promise.all([
      getBookingPage({ data: { businessId: resolvedId } }),
      getPublicBusinessTheme({ data: { id: resolvedId } }).catch(() => null),
    ]);
    return page ? { ...page, businessTheme, resolvedBusinessId: resolvedId } : null;
  },
  head: ({ loaderData }) => ({
    ...publicHead(loaderData ? `Book an appointment — ${loaderData.name}` : "Book an appointment", "Pick a service and a free time to book online."),
    scripts: businessThemeHeadScripts(loaderData?.businessTheme),
  }),
  component: BookPage,
});

function safeTimeZone(raw: string | null | undefined): string {
  const candidate = raw?.trim() || "Asia/Kolkata";
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: candidate });
    return candidate;
  } catch {
    return "UTC";
  }
}
function todayIn(tz: string) {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
  } catch {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "UTC" }).format(new Date());
  }
}
function addDays(d: string, n: number) { return new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10); }

function BookPage() {
  const page = Route.useLoaderData();
  const { businessId } = Route.useParams();
  const resolvedId = page?.resolvedBusinessId ?? businessId;
  useBusinessPageTheme(resolvedId, page?.businessTheme);
  const busyFn = useServerFn(getBookingBusy);
  const bookFn = useServerFn(bookAppointment);
  const loadFn = useServerFn(getBookingLoad);
  const [guests, setGuests] = useState(2);
  const tz = safeTimeZone(page?.timezone);
  const [service, setService] = useState(page?.services[0]?.name ?? "");
  const [resource, setResource] = useState<string>("");
  const [date, setDate] = useState(() => todayIn(tz));
  const [slot, setSlot] = useState("");
  const [f, setF] = useState({ name: "", phone: "", email: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<{ number: string; cancel_token: string } | null>(null);
  const prevBusinessIdRef = useRef(businessId);
  useEffect(() => {
    if (prevBusinessIdRef.current === businessId) return;
    prevBusinessIdRef.current = businessId;
    setService(page?.services[0]?.name ?? "");
    setResource("");
    setDate(todayIn(tz));
    setSlot("");
    setGuests(2);
    setF({ name: "", phone: "", email: "", notes: "" });
    setDone(null);
    setErr("");
  }, [businessId, page, tz]);
  const minutes = page?.services.find((s) => s.name === service)?.minutes || page?.slot_minutes || 30;
  const dayStartIso = page ? zonedToUtcIso(date, "00:00", tz) : "";
  const dayEndIso = dayStartIso ? new Date(Date.parse(dayStartIso) + 36 * 3_600_000).toISOString() : "";
  const busyQ = useQuery({
    queryKey: ["busy", resolvedId, date], enabled: !!page && !!dayStartIso,
    queryFn: () => busyFn({ data: { businessId: resolvedId, from: dayStartIso, to: dayEndIso } }),
  });
  const guestMode = !!page && usesGuestCapacity(page);
  const loadQ = useQuery({
    queryKey: ["load", resolvedId, date], enabled: guestMode && !!dayStartIso,
    queryFn: () => loadFn({ data: { businessId: resolvedId, from: dayStartIso, to: dayEndIso } }),
  });
  const left = (t: string) => {
    if (!page || !guestMode) return null;
    const s = Date.parse(zonedToUtcIso(date, t, tz));
    return placesLeft(slotCapacity(page, date, t), guestsBooked(loadQ.data ?? [], s, s + minutes * 60000, page.buffer_minutes ?? 0));
  };
  const availLoading = busyQ.isLoading || (guestMode && loadQ.isLoading);
  const availError = busyQ.isError || (guestMode && loadQ.isError);
  const slots = useMemo(() => {
    if (!page || availLoading || availError) return [];
    const hrs = hoursFor({ open_hours: page.open_hours, special_days: page.special_days ?? [] }, date, weekdayOf(date));
    const all = hrs ? daySlots(hrs, page.slot_minutes, minutes) : [];
    const cals: (string | null)[] = resource ? [resource] : page.resources.length ? page.resources.map((r) => r.id) : [null];
    return all.filter((t) => {
      const s = Date.parse(zonedToUtcIso(date, t, tz)); const e = s + minutes * 60000;
      if (s < Date.now() + 15 * 60000) return false;
      if (isBlocked(page.blocks ?? [], s, e)) return false;
      if (guestMode) { const l = left(t); return l === null || l >= guests; }
      return cals.some((c) => !(busyQ.data ?? []).some((b) => (b.resource_id ?? null) === c && overlaps(s, e, Date.parse(b.starts_at), Date.parse(b.ends_at))));
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, date, minutes, resource, busyQ.data, loadQ.data, guests, tz, availLoading, availError]);
  if (!page) return <Unavailable what="Online booking" />;
  const p = page;
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr("");
    if (!slot) { setErr("Pick a time"); return; }
    const trimmedName = f.name.trim();
    const trimmedPhone = f.phone.trim();
    if (!trimmedName) { setErr("Enter your name."); return; }
    if (trimmedPhone.length < 8) { setErr("Enter a valid mobile number (at least 8 characters)."); return; }
    setBusy(true);
    try {
      const s = Date.parse(zonedToUtcIso(date, slot, tz)); const en = s + minutes * 60000;
      const free = resource || p.resources.find((r) => !(busyQ.data ?? []).some((b) => b.resource_id === r.id && overlaps(s, en, Date.parse(b.starts_at), Date.parse(b.ends_at))))?.id || null;
      const r = await bookFn({ data: { businessId: resolvedId, resource: guestMode ? null : free, starts: new Date(s).toISOString(), service, name: trimmedName, phone: trimmedPhone, email: f.email.trim(), notes: f.notes, guests: guestMode ? guests : 1 } });
      setDone(r);
    } catch (x) { setErr(x instanceof Error ? x.message : "Couldn't book"); void busyQ.refetch(); void loadQ.refetch(); }
    setBusy(false);
  }
  if (done) return (
    <PublicShell title={p.name}>
      <div className="glass rounded-2xl p-6 text-center"><CalendarCheck className="mx-auto h-10 w-10 text-primary" /><p className="mt-2 text-lg font-semibold">{p.require_confirmation ? "Request sent" : "You're booked"}</p>
        <p className="text-sm text-muted-foreground tabular-nums">Booking {done.number} · {date} at {slot}{guestMode ? ` · ${guests} guests` : ""}. {p.require_confirmation ? "The business will confirm with you." : ""}</p>{p.deposit_note && <p className="mt-2 text-sm">{p.deposit_note}</p>}
        <p className="mt-3 text-sm">Need to cancel? <Link className="underline" to="/booking/$token" params={{ token: done.cancel_token }}>Keep this link</Link> — it lets you cancel and frees the place.</p></div>
      <NextVisitLoopCard businessId={resolvedId} hideBookLink />
    </PublicShell>
  );
  return (
    <PublicShell title={p.name} subtitle="Book an appointment">
      <form onSubmit={submit} className="glass grid gap-4 rounded-2xl p-5">
        {p.note && <p className="text-sm text-muted-foreground">{p.note}</p>}
        {p.services.length > 0 && (
          <div className="grid gap-2"><p className="text-sm font-medium">Service</p>
            <div className="grid gap-2 sm:grid-cols-2">{p.services.map((s) => <button type="button" key={s.name} aria-pressed={service === s.name} onClick={() => { setService(s.name); setSlot(""); }} className={`rounded-xl border px-3 py-2 text-left text-sm ${service === s.name ? "border-primary bg-primary/10" : "border-border"}`}><span className="font-medium">{s.name}</span><span className="block text-xs text-muted-foreground tabular-nums">{s.minutes} min{s.price ? ` · ${formatMoney(s.price, p.currency || "INR")}` : ""}</span></button>)}</div></div>
        )}
        {p.resources.length > 1 && (
          <div className="grid gap-1.5"><Label htmlFor="bk-res">With</Label>
            <select id="bk-res" className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={resource} onChange={(e) => { setResource(e.target.value); setSlot(""); }}><option value="">Anyone available</option>{p.resources.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
        )}
        {guestMode && (
          <div className="grid gap-1.5"><Label htmlFor="bk-guests">Guests</Label>
            <Input id="bk-guests" type="number" min={1} max={p.max_guests} value={guests} onChange={(e) => { setGuests(Math.min(p.max_guests, Math.max(1, Number(e.target.value) || 1))); setSlot(""); }} />
            <p className="text-xs text-muted-foreground tabular-nums">Up to {p.max_guests} guests per booking.</p></div>
        )}
        <div className="grid gap-1.5"><Label htmlFor="bk-date">Date</Label><Input id="bk-date" type="date" min={todayIn(tz)} max={addDays(todayIn(tz), p.days_ahead)} value={date} onChange={(e) => { setDate(e.target.value); setSlot(""); }} /></div>
        <div className="grid gap-2"><p className="text-sm font-medium">Free times</p>
          {availLoading ? <Loader2 className="animate-spin" /> : availError ? (
            <div role="alert" className="flex items-center gap-3 text-sm text-destructive">
              <span>Couldn't check available times right now.</span>
              <Button type="button" variant="outline" size="sm" onClick={() => { void busyQ.refetch(); if (guestMode) void loadQ.refetch(); }}>Retry</Button>
            </div>
          ) : slots.length === 0 ? <p className="text-sm text-muted-foreground">No free times on this day. Try another date.</p> : (
            <div className="flex flex-wrap gap-2">{slots.map((t) => { const l = left(t); return <button type="button" key={t} aria-pressed={slot === t} onClick={() => setSlot(t)} className={`rounded-lg border px-3 py-1.5 text-sm tabular-nums ${slot === t ? "border-primary bg-primary text-primary-foreground" : "border-border"}`}>{t}{l !== null && <span className="ml-1 text-xs opacity-80">· {l} left</span>}</button>; })}</div>
          )}</div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5"><Label htmlFor="bk-name">Your name</Label><Input id="bk-name" required maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div className="grid gap-1.5"><Label htmlFor="bk-phone">Mobile</Label><Input id="bk-phone" required minLength={8} inputMode="tel" maxLength={30} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
          <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="bk-email">Email (optional)</Label><Input id="bk-email" type="email" maxLength={200} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
          <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="bk-notes">Anything we should know?</Label><Textarea id="bk-notes" rows={2} maxLength={1000} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
        </div>
        {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
        <Button type="submit" variant="hero" disabled={busy || availLoading || availError || !slot} className="tabular-nums">{busy ? <Loader2 className="animate-spin" /> : <CalendarCheck />} Book {slot && `${date} ${slot}`}</Button>
        <p className="text-center text-xs text-muted-foreground">Times are shown in the business's local time.</p>
      </form>
    </PublicShell>
  );
}
