import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { getPublicBusinessTheme } from "@/lib/public-review.functions";
import { routeBusinessKey } from "@/lib/route-business-key";
import { businessThemeHeadScripts } from "@/lib/theme";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  CalendarCheck,
  CalendarPlus,
  Check,
  Clock,
  Copy,
  Loader2,
  MapPin,
  Moon,
  RotateCcw,
  Sun,
  Sunrise,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { PublicShell, Unavailable, publicHead } from "@/components/public/PublicShell";
import { NextVisitLoopCard } from "@/components/public/NextVisitLoopCard";
import { bookAppointment, getBookingBusy, getBookingLoad, getBookingPage } from "@/lib/ops-public.functions";
import { getStayPage } from "@/lib/operations-public.functions";
import { guestsBooked, hoursFor, isBlocked, placesLeft, slotCapacity, usesGuestCapacity } from "@/lib/capacity-rules";
import { daySlots, overlaps, weekdayOf, zonedToUtcIso } from "@/lib/ops-rules";
import { bookingIcs } from "@/lib/operations";
import { formatMoney } from "@/lib/crm-rules";

const GUEST_STORAGE_KEY = "rgp_book_guest";

type SavedGuest = { name?: string; phone?: string; email?: string };
type BookedConfirmation = {
  number: string;
  cancel_token: string;
  startIso: string;
  endIso: string;
  date: string;
  slot: string;
  service: string;
  minutes: number;
  price: number;
  resourceName: string;
  guests: number;
};

export const Route = createFileRoute("/book/$businessId")({
  staticData: { sitemap: false },
  loader: async ({ params }) => {
    const resolvedId = await routeBusinessKey(params.businessId);
    if (!resolvedId) return null;
    const [page, businessTheme, stayMeta] = await Promise.all([
      getBookingPage({ data: { businessId: resolvedId } }),
      getPublicBusinessTheme({ data: { id: resolvedId } }).catch(() => null),
      getStayPage({ data: { businessId: resolvedId } }).catch(() => null),
    ]);
    return page
      ? {
          ...page,
          businessTheme,
          businessMeta: stayMeta?.business ?? null,
          resolvedBusinessId: resolvedId,
        }
      : null;
  },
  head: ({ loaderData }) => ({
    ...publicHead(
      loaderData ? `Book an appointment — ${loaderData.name}` : "Book an appointment",
      "Pick a service and a free time to book online.",
    ),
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

function addDays(d: string, n: number) {
  return new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

function readSavedGuest(): SavedGuest {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(GUEST_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as SavedGuest;
    return {
      name: typeof parsed.name === "string" ? parsed.name : "",
      phone: typeof parsed.phone === "string" ? parsed.phone : "",
      email: typeof parsed.email === "string" ? parsed.email : "",
    };
  } catch {
    return {};
  }
}

function writeSavedGuest(guest: SavedGuest) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(guest));
  } catch {
    // Private mode / quota exceeded
  }
}

function formatDayChip(d: string, index: number) {
  const dt = new Date(`${d}T12:00:00Z`);
  const weekday =
    index === 0
      ? "Today"
      : index === 1
        ? "Tmrw"
        : new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(dt);
  const dateLabel = new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(dt);
  return { weekday, dateLabel };
}

function BookPage() {
  const page = Route.useLoaderData();
  const { businessId } = Route.useParams();
  const resolvedId = page?.resolvedBusinessId ?? businessId;
  useBusinessPageTheme(resolvedId, page?.businessTheme);
  const busyFn = useServerFn(getBookingBusy);
  const bookFn = useServerFn(bookAppointment);
  const loadFn = useServerFn(getBookingLoad);
  const tz = safeTimeZone(page?.timezone);
  const today = todayIn(tz);

  const [guests, setGuests] = useState(2);
  const [service, setService] = useState(page?.services[0]?.name ?? "");
  const [resource, setResource] = useState<string>("");
  const [date, setDate] = useState(() => todayIn(tz));
  const [slot, setSlot] = useState("");
  const [f, setF] = useState({ name: "", phone: "", email: "", notes: "" });
  const [hasSavedGuest, setHasSavedGuest] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<BookedConfirmation | null>(null);
  const [copied, setCopied] = useState(false);

  const prevBusinessIdRef = useRef(businessId);
  const userPickedDateRef = useRef(false);
  const autoAdvancedRef = useRef(false);

  useEffect(() => {
    const saved = readSavedGuest();
    const hasAny = Boolean(saved.name || saved.phone || saved.email);
    setHasSavedGuest(hasAny);
    if (prevBusinessIdRef.current !== businessId) {
      prevBusinessIdRef.current = businessId;
      userPickedDateRef.current = false;
      autoAdvancedRef.current = false;
      setService(page?.services[0]?.name ?? "");
      setResource("");
      setDate(todayIn(tz));
      setSlot("");
      setGuests(2);
      setF({
        name: saved.name ?? "",
        phone: saved.phone ?? "",
        email: saved.email ?? "",
        notes: "",
      });
      setDone(null);
      setErr("");
      setCopied(false);
    } else if (hasAny) {
      setF((prev) => ({
        ...prev,
        name: prev.name || saved.name || "",
        phone: prev.phone || saved.phone || "",
        email: prev.email || saved.email || "",
      }));
    }
  }, [businessId, page, tz]);

  const selectedService = page?.services.find((s) => s.name === service);
  const minutes = selectedService?.minutes || page?.slot_minutes || 30;
  const maxDaysAhead = Math.max(0, page?.days_ahead ?? 30);

  const dateChips = useMemo(() => {
    if (!page) return [];
    const nowMs = Date.now();
    return Array.from({ length: 14 }, (_, i) => {
      const d = addDays(today, i);
      const hrs = hoursFor(
        { open_hours: page.open_hours, special_days: page.special_days ?? [] },
        d,
        weekdayOf(d),
      );
      const inWindow = i <= maxDaysAhead;
      const rawSlots = hrs && inWindow ? daySlots(hrs, page.slot_minutes, minutes) : [];
      const hasFutureSlot = rawSlots.some((t) => {
        const s = Date.parse(zonedToUtcIso(d, t, tz));
        if (s < nowMs + 15 * 60000) return false;
        return !isBlocked(page.blocks ?? [], s, s + minutes * 60000);
      });
      const closed = !hrs || !inWindow || rawSlots.length === 0 || !hasFutureSlot;
      const statusLabel = !inWindow
        ? "Locked"
        : !hrs || rawSlots.length === 0
          ? "Closed"
          : !hasFutureSlot
            ? i === 0
              ? "Ended"
              : "Blocked"
            : "Open";
      return {
        date: d,
        ...formatDayChip(d, i),
        closed,
        statusLabel,
      };
    });
  }, [page, today, maxDaysAhead, minutes, tz]);

  const dayStartIso = page ? zonedToUtcIso(date, "00:00", tz) : "";
  const dayEndIso = dayStartIso ? new Date(Date.parse(dayStartIso) + 36 * 3_600_000).toISOString() : "";
  const busyQ = useQuery({
    queryKey: ["busy", resolvedId, date],
    enabled: !!page && !!dayStartIso,
    queryFn: () => busyFn({ data: { businessId: resolvedId, from: dayStartIso, to: dayEndIso } }),
  });
  const guestMode = !!page && usesGuestCapacity(page);
  const loadQ = useQuery({
    queryKey: ["load", resolvedId, date],
    enabled: guestMode && !!dayStartIso,
    queryFn: () => loadFn({ data: { businessId: resolvedId, from: dayStartIso, to: dayEndIso } }),
  });

  const left = (t: string) => {
    if (!page || !guestMode) return null;
    const s = Date.parse(zonedToUtcIso(date, t, tz));
    return placesLeft(
      slotCapacity(page, date, t),
      guestsBooked(loadQ.data ?? [], s, s + minutes * 60000, page.buffer_minutes ?? 0),
    );
  };

  const availLoading = busyQ.isLoading || (guestMode && loadQ.isLoading);
  const availError = busyQ.isError || (guestMode && loadQ.isError);

  const slots = useMemo(() => {
    if (!page || availLoading || availError) return [];
    const hrs = hoursFor({ open_hours: page.open_hours, special_days: page.special_days ?? [] }, date, weekdayOf(date));
    const all = hrs ? daySlots(hrs, page.slot_minutes, minutes) : [];
    const cals: (string | null)[] = resource
      ? [resource]
      : page.resources.length
        ? page.resources.map((r) => r.id)
        : [null];
    return all.filter((t) => {
      const s = Date.parse(zonedToUtcIso(date, t, tz));
      const e = s + minutes * 60000;
      if (s < Date.now() + 15 * 60000) return false;
      if (isBlocked(page.blocks ?? [], s, e)) return false;
      if (guestMode) {
        const l = left(t);
        return l === null || l >= guests;
      }
      return cals.some(
        (c) =>
          !(busyQ.data ?? []).some(
            (b) =>
              (b.resource_id ?? null) === c &&
              overlaps(s, e, Date.parse(b.starts_at), Date.parse(b.ends_at)),
          ),
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, date, minutes, resource, busyQ.data, loadQ.data, guests, tz, availLoading, availError]);

  // Automatically jump to the next open day when today has no remaining slots.
  useEffect(() => {
    if (!page || userPickedDateRef.current || autoAdvancedRef.current || date !== today) return;
    const todayChip = dateChips[0];
    const nextOpen = dateChips.slice(1).find((c) => !c.closed);
    if (!nextOpen) return;
    if (todayChip?.closed) {
      autoAdvancedRef.current = true;
      setDate(nextOpen.date);
      setSlot("");
      return;
    }
    if (!availLoading && !availError && slots.length === 0) {
      autoAdvancedRef.current = true;
      setDate(nextOpen.date);
      setSlot("");
    }
  }, [page, date, today, dateChips, availLoading, availError, slots.length]);

  const slotGroups = useMemo(() => {
    const morning: string[] = [];
    const afternoon: string[] = [];
    const evening: string[] = [];
    for (const t of slots) {
      const hr = Number(t.slice(0, 2));
      if (hr < 12) morning.push(t);
      else if (hr < 17) afternoon.push(t);
      else evening.push(t);
    }
    return [
      { id: "morning", label: "Morning", range: "Before 12:00", icon: Sunrise, items: morning },
      { id: "afternoon", label: "Afternoon", range: "12:00 – 17:00", icon: Sun, items: afternoon },
      { id: "evening", label: "Evening", range: "17:00 onwards", icon: Moon, items: evening },
    ].filter((g) => g.items.length > 0);
  }, [slots]);

  if (!page) return <Unavailable what="Online booking" />;
  const p = page;
  const logoUrl = p.businessMeta?.logo_url?.trim() ?? "";
  const location = p.businessMeta?.location?.trim() ?? "";

  const brandMark = (
    <div className="flex flex-col items-center gap-1.5">
      {logoUrl ? (
        <img
          src={logoUrl}
          alt={p.name}
          className="size-12 rounded-2xl border border-border bg-card object-contain p-1 shadow-xs"
        />
      ) : (
        <span className="grid size-12 place-items-center rounded-2xl border border-primary/30 bg-primary/10 text-primary">
          <CalendarCheck className="size-6" aria-hidden />
        </span>
      )}
      {location && (
        <span className="inline-flex max-w-xs items-center gap-1 rounded-full border border-border bg-surface-alt/80 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
          <MapPin className="size-3 shrink-0 text-primary" aria-hidden />
          <span className="truncate">{location}</span>
        </span>
      )}
    </div>
  );

  const selectedResourceLabel = guestMode
    ? `${guests} guest${guests === 1 ? "" : "s"}`
    : resource
      ? p.resources.find((r) => r.id === resource)?.name ?? "Selected staff"
      : p.resources.length > 1
        ? "Anyone available"
        : p.resources[0]?.name ?? "";

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr("");
    if (!slot) {
      setErr("Pick a time");
      return;
    }
    const trimmedName = f.name.trim();
    const trimmedPhone = f.phone.trim();
    const trimmedEmail = f.email.trim();
    if (!trimmedName) {
      setErr("Enter your name.");
      return;
    }
    if (trimmedPhone.length < 8) {
      setErr("Enter a valid mobile number (at least 8 characters).");
      return;
    }
    setBusy(true);
    try {
      const s = Date.parse(zonedToUtcIso(date, slot, tz));
      const en = s + minutes * 60000;
      const freeId =
        resource ||
        p.resources.find(
          (r) =>
            !(busyQ.data ?? []).some(
              (b) =>
                b.resource_id === r.id &&
                overlaps(s, en, Date.parse(b.starts_at), Date.parse(b.ends_at)),
            ),
        )?.id ||
        null;
      const r = await bookFn({
        data: {
          businessId: resolvedId,
          resource: guestMode ? null : freeId,
          starts: new Date(s).toISOString(),
          service,
          name: trimmedName,
          phone: trimmedPhone,
          email: trimmedEmail,
          notes: f.notes,
          guests: guestMode ? guests : 1,
        },
      });
      writeSavedGuest({ name: trimmedName, phone: trimmedPhone, email: trimmedEmail });
      setHasSavedGuest(true);
      const chosenResName = guestMode
        ? ""
        : (resource ? p.resources.find((x) => x.id === resource)?.name : p.resources.find((x) => x.id === freeId)?.name) ?? "";
      setDone({
        number: r.number,
        cancel_token: r.cancel_token,
        startIso: new Date(s).toISOString(),
        endIso: new Date(en).toISOString(),
        date,
        slot,
        service,
        minutes,
        price: selectedService?.price ?? 0,
        resourceName: chosenResName,
        guests: guestMode ? guests : 1,
      });
      setCopied(false);
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Couldn't book");
      void busyQ.refetch();
      void loadQ.refetch();
    }
    setBusy(false);
  }

  function handleDownloadIcs() {
    if (!done) return;
    const ics = bookingIcs({
      uid: done.number,
      title: `${done.service || "Appointment"} — ${p.name}`,
      start: done.startIso,
      end: done.endIso,
      location: location || p.name,
    });
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `booking-${done.number}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success("Calendar invite downloaded.");
  }

  async function handleCopyDetails() {
    if (!done) return;
    const cancelUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}/booking/${done.cancel_token}`
        : `/booking/${done.cancel_token}`;
    const details = [
      `${p.name} — Booking ${done.number}`,
      done.service ? `Service: ${done.service} (${done.minutes} min)` : `Duration: ${done.minutes} min`,
      done.price > 0 ? `Price: ${formatMoney(done.price, p.currency || "INR")}` : "",
      done.resourceName ? `With: ${done.resourceName}` : "",
      guestMode ? `Guests: ${done.guests}` : "",
      `Date & time: ${done.date} at ${done.slot} (${tz})`,
      `Manage or cancel: ${cancelUrl}`,
    ]
      .filter(Boolean)
      .join("\n");
    try {
      await navigator.clipboard.writeText(details);
      setCopied(true);
      toast.success("Booking details & cancel link copied.");
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error("Could not copy automatically — please use the link below.");
    }
  }

  function handleBookAnother() {
    setDone(null);
    setSlot("");
    setErr("");
    setCopied(false);
    setF((prev) => ({ ...prev, notes: "" }));
    void busyQ.refetch();
    if (guestMode) void loadQ.refetch();
  }

  if (done) {
    return (
      <PublicShell title={p.name} mark={brandMark}>
        <div className="glass grid gap-4 rounded-2xl p-6 text-center">
          <div>
            <CalendarCheck className="mx-auto size-11 text-primary" />
            <p className="mt-2 text-lg font-semibold">
              {p.require_confirmation ? "Request sent" : "You're booked"}
            </p>
            <p className="mt-1 text-sm text-muted-foreground tabular-nums">
              Booking <span className="font-mono font-semibold text-foreground">{done.number}</span> ·{" "}
              {done.date} at {done.slot}
              {guestMode ? ` · ${done.guests} guests` : ""}
            </p>
            {p.require_confirmation && (
              <p className="mt-1 text-xs text-muted-foreground">The business will confirm with you shortly.</p>
            )}
          </div>

          <div className="grid gap-1.5 rounded-xl border border-border bg-surface-alt/60 p-3.5 text-left text-xs tabular-nums">
            {done.service && (
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Service</span>
                <span className="font-medium text-foreground">
                  {done.service} · {done.minutes} min
                </span>
              </div>
            )}
            {done.price > 0 && (
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Price</span>
                <span className="font-medium text-foreground">
                  {formatMoney(done.price, p.currency || "INR")}
                </span>
              </div>
            )}
            {done.resourceName && (
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">With</span>
                <span className="font-medium text-foreground">{done.resourceName}</span>
              </div>
            )}
            {p.deposit_note && (
              <p className="border-t border-border/70 pt-2 text-foreground">{p.deposit_note}</p>
            )}
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <Button type="button" variant="hero" onClick={handleDownloadIcs}>
              <CalendarPlus /> Add to Calendar (.ics)
            </Button>
            <Button type="button" variant="outline" onClick={() => void handleCopyDetails()}>
              {copied ? <Check /> : <Copy />}{" "}
              {copied ? "Copied!" : "Copy booking details & cancel link"}
            </Button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3 text-xs">
            <Link
              className="text-primary underline underline-offset-2"
              to="/booking/$token"
              params={{ token: done.cancel_token }}
            >
              View or cancel booking
            </Link>
            <Button type="button" size="sm" variant="ghost" onClick={handleBookAnother}>
              <RotateCcw className="size-3.5" /> Book another appointment
            </Button>
          </div>
        </div>
        <NextVisitLoopCard businessId={resolvedId} hideBookLink />
      </PublicShell>
    );
  }

  return (
    <PublicShell title={p.name} subtitle="Book an appointment" mark={brandMark}>
      <form onSubmit={submit} className="glass grid gap-4 rounded-2xl p-5">
        {p.note && <p className="text-sm text-muted-foreground">{p.note}</p>}

        {p.services.length > 0 && (
          <div className="grid gap-2">
            <p className="text-sm font-medium">Service</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {p.services.map((s) => (
                <button
                  type="button"
                  key={s.name}
                  aria-pressed={service === s.name}
                  onClick={() => {
                    setService(s.name);
                    setSlot("");
                  }}
                  className={`rounded-xl border px-3 py-2 text-left text-sm transition-colors ${
                    service === s.name
                      ? "border-primary bg-primary/10"
                      : "border-border hover:border-primary/40"
                  }`}
                >
                  <span className="font-medium">{s.name}</span>
                  <span className="block text-xs text-muted-foreground tabular-nums">
                    {s.minutes} min{s.price ? ` · ${formatMoney(s.price, p.currency || "INR")}` : ""}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {p.resources.length > 1 && (
          <div className="grid gap-1.5">
            <Label htmlFor="bk-res">With</Label>
            <select
              id="bk-res"
              className="h-9 rounded-md border border-input bg-background px-2 text-sm"
              value={resource}
              onChange={(e) => {
                setResource(e.target.value);
                setSlot("");
              }}
            >
              <option value="">Anyone available</option>
              {p.resources.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {guestMode && (
          <div className="grid gap-1.5">
            <Label htmlFor="bk-guests">Guests</Label>
            <Input
              id="bk-guests"
              type="number"
              min={1}
              max={p.max_guests}
              value={guests}
              onChange={(e) => {
                setGuests(Math.min(p.max_guests, Math.max(1, Number(e.target.value) || 1)));
                setSlot("");
              }}
            />
            <p className="text-xs text-muted-foreground tabular-nums">
              Up to {p.max_guests} guests per booking.
            </p>
          </div>
        )}

        <div className="grid gap-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="bk-date">Date</Label>
            <span className="text-xs text-muted-foreground tabular-nums">Next 14 days</span>
          </div>
          <div
            className="flex gap-1.5 overflow-x-auto pb-1.5"
            role="group"
            aria-label="Quick 14-day date picker"
          >
            {dateChips.map((c) => {
              const selected = date === c.date;
              return (
                <button
                  key={c.date}
                  type="button"
                  disabled={c.closed}
                  aria-pressed={selected}
                  onClick={() => {
                    userPickedDateRef.current = true;
                    setDate(c.date);
                    setSlot("");
                  }}
                  className={`flex min-w-[74px] shrink-0 flex-col items-center rounded-xl border px-2.5 py-2 text-center transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                    selected
                      ? "border-primary bg-primary text-primary-foreground shadow-xs"
                      : c.closed
                        ? "border-border/60 bg-surface-alt/40 text-muted-foreground"
                        : "border-border bg-card text-foreground hover:border-primary/50"
                  }`}
                >
                  <span className="text-[11px] font-semibold uppercase tracking-wide">
                    {c.weekday}
                  </span>
                  <span className="text-xs font-medium tabular-nums">{c.dateLabel}</span>
                  <span
                    className={`mt-0.5 text-[10px] ${
                      selected
                        ? "text-primary-foreground/85"
                        : c.closed
                          ? "text-muted-foreground"
                          : "text-primary"
                    }`}
                  >
                    {c.statusLabel}
                  </span>
                </button>
              );
            })}
          </div>
          <Input
            id="bk-date"
            type="date"
            min={today}
            max={addDays(today, maxDaysAhead)}
            value={date}
            onChange={(e) => {
              userPickedDateRef.current = true;
              setDate(e.target.value);
              setSlot("");
            }}
          />
        </div>

        <div className="grid gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium">Free times</p>
            {slots.length > 0 && (
              <Badge variant="secondary" className="tabular-nums">
                {slots.length} open
              </Badge>
            )}
          </div>
          {availLoading ? (
            <div className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Checking available times…
            </div>
          ) : availError ? (
            <div role="alert" className="flex items-center gap-3 text-sm text-destructive">
              <span>Couldn't check available times right now.</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  void busyQ.refetch();
                  if (guestMode) void loadQ.refetch();
                }}
              >
                Retry
              </Button>
            </div>
          ) : slots.length === 0 ? (
            <p className="rounded-xl border border-border/70 bg-surface-alt/40 px-3 py-2.5 text-sm text-muted-foreground">
              No free times on this day. Try another open date above.
            </p>
          ) : (
            <div className="grid gap-3">
              {slotGroups.map((group) => {
                const Icon = group.icon;
                return (
                  <div key={group.id} className="grid gap-1.5">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                        <Icon className="size-3.5 text-primary" aria-hidden />
                        {group.label}
                      </span>
                      <span>{group.range}</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {group.items.map((t) => {
                        const l = left(t);
                        return (
                          <button
                            type="button"
                            key={t}
                            aria-pressed={slot === t}
                            onClick={() => setSlot(t)}
                            className={`rounded-lg border px-3 py-1.5 text-sm tabular-nums transition-colors ${
                              slot === t
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border hover:border-primary/50"
                            }`}
                          >
                            {t}
                            {l !== null && <span className="ml-1 text-xs opacity-80">· {l} left</span>}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="col-span-full flex items-center justify-between gap-2">
            <p className="text-sm font-medium">Your details</p>
            {hasSavedGuest && (
              <button
                type="button"
                onClick={() => {
                  if (typeof window !== "undefined") {
                    try {
                      window.localStorage.removeItem(GUEST_STORAGE_KEY);
                    } catch {
                      /* ignore */
                    }
                  }
                  setHasSavedGuest(false);
                  setF((prev) => ({ ...prev, name: "", phone: "", email: "" }));
                }}
                className="text-xs text-muted-foreground underline hover:text-foreground"
              >
                Clear saved details
              </button>
            )}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="bk-name">Your name</Label>
            <Input
              id="bk-name"
              required
              autoComplete="name"
              maxLength={120}
              value={f.name}
              onChange={(e) => setF({ ...f, name: e.target.value })}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="bk-phone">Mobile</Label>
            <Input
              id="bk-phone"
              required
              minLength={8}
              inputMode="tel"
              autoComplete="tel"
              maxLength={30}
              value={f.phone}
              onChange={(e) => setF({ ...f, phone: e.target.value })}
            />
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="bk-email">Email (optional)</Label>
            <Input
              id="bk-email"
              type="email"
              autoComplete="email"
              maxLength={200}
              value={f.email}
              onChange={(e) => setF({ ...f, email: e.target.value })}
            />
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="bk-notes">Anything we should know?</Label>
            <Textarea
              id="bk-notes"
              rows={2}
              maxLength={1000}
              value={f.notes}
              onChange={(e) => setF({ ...f, notes: e.target.value })}
            />
          </div>
        </div>

        {err && (
          <p role="alert" className="text-sm text-destructive">
            {err}
          </p>
        )}

        <div className="sticky bottom-2 z-10 grid gap-2.5 rounded-xl border border-border bg-card/95 p-3 shadow-md backdrop-blur">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground tabular-nums">
            <Clock className="size-3.5 shrink-0 text-primary" aria-hidden />
            <span className="font-medium text-foreground">{selectedService?.name || "Appointment"}</span>
            <span>· {minutes} min</span>
            {selectedService && selectedService.price > 0 && (
              <span>· {formatMoney(selectedService.price, p.currency || "INR")}</span>
            )}
            {selectedResourceLabel && <span>· {selectedResourceLabel}</span>}
            <span className={slot ? "font-semibold text-primary" : ""}>
              · {date} {slot ? `at ${slot}` : "· Pick a time"}
            </span>
          </div>
          <Button
            type="submit"
            variant="hero"
            disabled={busy || availLoading || availError || !slot}
            className="w-full tabular-nums"
          >
            {busy ? <Loader2 className="animate-spin" /> : <CalendarCheck />}{" "}
            {slot ? `Confirm ${date} · ${slot}` : "Select a time to book"}
          </Button>
        </div>

        <p className="text-center text-xs text-muted-foreground">
          Times are shown in the business&apos;s local time ({tz}).
        </p>
      </form>
    </PublicShell>
  );
}
