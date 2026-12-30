import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { getPublicBusinessTheme } from "@/lib/public-review.functions";
import { routeBusinessKey } from "@/lib/route-business-key";
import { businessThemeHeadScripts } from "@/lib/theme";
import { useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  ArrowDown,
  BedDouble,
  Calendar,
  CheckCircle2,
  Loader2,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { getRoomAvailability, getStayPage, requestStay } from "@/lib/operations-public.functions";
import { nights, stayTotal } from "@/lib/operations";
import { localDateYmd } from "@/lib/ops-rules";
import { NotAvailable, PublicShell, formatMoney } from "@/components/operations/PublicShell";
import { NextVisitLoopCard } from "@/components/public/NextVisitLoopCard";

// Public room availability + stay enquiry. Enquiries don't hold rooms until the business confirms them.
export const Route = createFileRoute("/stay/$businessId")({
  staticData: { sitemap: false },
  loader: async ({ params }) => {
    const resolvedId = await routeBusinessKey(params.businessId);
    if (!resolvedId) return { business: null, rooms: [], businessTheme: null, resolvedBusinessId: null };
    const [stay, businessTheme] = await Promise.all([
      getStayPage({ data: { businessId: resolvedId } }),
      getPublicBusinessTheme({ data: { id: resolvedId } }).catch(() => null),
    ]);
    return { ...stay, businessTheme, resolvedBusinessId: resolvedId };
  },
  head: ({ loaderData }) => {
    const n = loaderData?.business?.name ?? "Rooms";
    const t = `Rooms & availability — ${n}`;
    const d = `Check free rooms at ${n} and send a booking enquiry.`;
    return {
      meta: [
        { title: t },
        { name: "description", content: d },
        { property: "og:title", content: t },
        { property: "og:description", content: d },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary" },
      ],
      scripts: businessThemeHeadScripts(loaderData?.businessTheme),
    };
  },
  component: StayPage,
});

function addIsoDays(ymd: string, offset: number): string {
  return new Date(Date.parse(`${ymd}T12:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
}

type SubmittedStay = {
  id: string;
  roomName: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  rooms: number;
  guests: number;
  total: number;
  name: string;
  phone: string;
  email: string;
  note: string;
};

function StayPage() {
  const data = Route.useLoaderData();
  const { businessId } = Route.useParams();
  const resolvedId = ("resolvedBusinessId" in data ? data.resolvedBusinessId : null) ?? businessId;
  const money = (n: number) => formatMoney(n, data?.business?.currency || "INR");
  useBusinessPageTheme(resolvedId, data?.businessTheme);
  const availFn = useServerFn(getRoomAvailability);
  const send = useServerFn(requestStay);

  const today = localDateYmd();
  const presets = useMemo(() => {
    const dow = new Date(`${today}T12:00:00Z`).getUTCDay();
    const daysToFriday = (5 - dow + 7) % 7;
    const friday = addIsoDays(today, daysToFriday);
    return [
      { id: "tonight", label: "Tonight", checkIn: today, checkOut: addIsoDays(today, 1) },
      {
        id: "tomorrow",
        label: "Tomorrow (1 night)",
        checkIn: addIsoDays(today, 1),
        checkOut: addIsoDays(today, 2),
      },
      {
        id: "weekend",
        label: "Weekend (2 nights)",
        checkIn: friday,
        checkOut: addIsoDays(friday, 2),
      },
    ];
  }, [today]);

  const [checkIn, setCheckIn] = useState(() => addIsoDays(today, 1));
  const [checkOut, setCheckOut] = useState(() => addIsoDays(today, 2));
  const [pick, setPick] = useState<string | null>(null);
  const [rooms, setRooms] = useState(1);
  const [guests, setGuests] = useState(2);
  const [form, setForm] = useState({ name: "", phone: "", email: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState<SubmittedStay | null>(null);
  const formRef = useRef<HTMLElement | null>(null);

  const n = nights(checkIn, checkOut);
  const {
    data: avail = [],
    isFetching,
    error,
    refetch,
  } = useQuery({
    queryKey: ["rooms", resolvedId, checkIn, checkOut],
    enabled: !!data.business && n > 0 && n <= 60,
    queryFn: () => availFn({ data: { businessId: resolvedId, from: checkIn, to: checkOut } }),
  });
  if (!data.business) return <NotAvailable text="This business page isn't available right now." />;

  const pickedRoom = avail.find((a) => a.room_type_id === pick);
  const pickedFits = Boolean(
    pickedRoom && pickedRoom.free >= rooms && pickedRoom.capacity * rooms >= guests,
  );
  const room = pickedFits ? pickedRoom : undefined;

  async function submit() {
    if (!room) return;
    setBusy(true);
    try {
      const res = await send({
        data: {
          businessId: resolvedId,
          roomTypeId: room.room_type_id,
          checkIn,
          checkOut,
          rooms,
          guests,
          ...form,
        },
      });
      setSubmitted({
        id: res.id,
        roomName: room.name,
        checkIn,
        checkOut,
        nights: n,
        rooms,
        guests,
        total: stayTotal(room.base_rate, rooms, checkIn, checkOut),
        name: form.name.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        note: form.note.trim(),
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not send");
    } finally {
      setBusy(false);
    }
  }

  if (submitted) {
    return (
      <PublicShell business={data.business} title="Stay enquiry">
        <div className="space-y-4">
          <div className="glass space-y-4 rounded-2xl p-6 text-center">
            <CheckCircle2 className="mx-auto size-10 text-primary" />
            <div>
              <h2 className="font-display text-2xl font-bold">Enquiry sent</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {data.business.name} will contact you to confirm your stay. Rooms are held only after
                they confirm.
              </p>
            </div>

            <div className="grid gap-2 rounded-xl border border-border bg-surface-alt/60 p-4 text-left text-sm tabular-nums">
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Room</span>
                <span className="font-medium text-foreground">{submitted.roomName}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Dates</span>
                <span className="font-medium text-foreground">
                  {submitted.checkIn} to {submitted.checkOut} ({submitted.nights} night
                  {submitted.nights === 1 ? "" : "s"})
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Party</span>
                <span className="font-medium text-foreground">
                  {submitted.rooms} room{submitted.rooms === 1 ? "" : "s"} · {submitted.guests} guest
                  {submitted.guests === 1 ? "" : "s"}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Estimated total</span>
                <span className="font-semibold text-foreground">{money(submitted.total)}</span>
              </div>
              <div className="flex justify-between gap-2 border-t border-border/60 pt-2 text-xs">
                <span className="text-muted-foreground">Guest</span>
                <span className="text-foreground">
                  {submitted.name} · {submitted.phone}
                </span>
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setSubmitted(null);
                setPick(null);
                void refetch();
              }}
            >
              <RotateCcw className="size-4" /> Check other dates
            </Button>
          </div>
          <NextVisitLoopCard businessId={resolvedId} />
        </div>
      </PublicShell>
    );
  }

  return (
    <PublicShell business={data.business} title="Rooms & availability">
      <div className="space-y-5">
        <div className="glass space-y-3 rounded-2xl p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Calendar className="size-3.5 text-primary" aria-hidden /> Quick dates:
            </span>
            {presets.map((p) => {
              const active = checkIn === p.checkIn && checkOut === p.checkOut;
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setCheckIn(p.checkIn);
                    setCheckOut(p.checkOut);
                    setPick(null);
                  }}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-foreground hover:border-primary/50"
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            <div>
              <Label htmlFor="s-in">Check-in</Label>
              <Input
                id="s-in"
                type="date"
                min={today}
                value={checkIn}
                onChange={(e) => {
                  const nextIn = e.target.value;
                  setCheckIn(nextIn);
                  setPick(null);
                  if (nextIn >= checkOut) {
                    setCheckOut(addIsoDays(nextIn, 1));
                  }
                }}
              />
            </div>
            <div>
              <Label htmlFor="s-out">Check-out</Label>
              <Input
                id="s-out"
                type="date"
                min={addIsoDays(checkIn, 1)}
                value={checkOut}
                onChange={(e) => {
                  setCheckOut(e.target.value);
                  setPick(null);
                }}
              />
            </div>
            <div>
              <Label htmlFor="s-rooms">Rooms</Label>
              <Input
                id="s-rooms"
                type="number"
                min={1}
                max={50}
                value={rooms}
                onChange={(e) => {
                  setRooms(Math.max(1, Math.min(50, Number(e.target.value) || 1)));
                  setPick(null);
                }}
              />
            </div>
            <div>
              <Label htmlFor="s-guests">Guests</Label>
              <Input
                id="s-guests"
                type="number"
                min={1}
                max={200}
                value={guests}
                onChange={(e) => {
                  setGuests(Math.max(1, Math.min(200, Number(e.target.value) || 1)));
                  setPick(null);
                }}
              />
            </div>
          </div>
        </div>

        {n <= 0 ? (
          <p role="alert" className="text-destructive">
            Check-out must be after check-in.
          </p>
        ) : n > 60 ? (
          <p role="alert" className="text-destructive">
            Please select up to 60 nights per enquiry.
          </p>
        ) : isFetching ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Checking rooms…
          </div>
        ) : error ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-destructive/35 bg-destructive/10 p-4 text-sm text-destructive"
          >
            <span>{(error as Error).message || "Could not load rooms right now."}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
              <RefreshCw className="size-3.5" /> Retry
            </Button>
          </div>
        ) : avail.length === 0 ? (
          <p className="text-muted-foreground">No rooms are listed yet.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {avail.map((a) => {
              const soldOut = a.free <= 0;
              const notEnoughRooms = !soldOut && a.free < rooms;
              const minRoomsNeeded = Math.ceil(guests / Math.max(1, a.capacity));
              const totalCapacity = a.capacity * rooms;
              const overCapacity = !soldOut && !notEnoughRooms && totalCapacity < guests;
              const fits = !soldOut && !notEnoughRooms && !overCapacity;

              const statusBadge = soldOut ? (
                <Badge variant="destructive">Sold out</Badge>
              ) : notEnoughRooms ? (
                <Badge variant="warning">Only {a.free} free</Badge>
              ) : overCapacity ? (
                <Badge variant="warning">Needs {minRoomsNeeded}+ rooms</Badge>
              ) : (
                <Badge variant={a.free === 1 ? "warning" : "success"}>{a.free} free</Badge>
              );

              const reasonText = soldOut
                ? "Sold out for selected dates"
                : notEnoughRooms
                  ? `Only ${a.free} room${a.free === 1 ? "" : "s"} free for selected dates (selected ${rooms})`
                  : overCapacity
                    ? `Fits ${totalCapacity} guest${totalCapacity === 1 ? "" : "s"} — select ${minRoomsNeeded}+ rooms for ${guests} guests`
                    : `${a.free} free for selected dates · fits up to ${totalCapacity} guest${totalCapacity === 1 ? "" : "s"}`;

              return (
                <li key={a.room_type_id}>
                  <button
                    type="button"
                    aria-pressed={pick === a.room_type_id}
                    disabled={!fits}
                    onClick={() => setPick(a.room_type_id)}
                    className={`glass flex h-full w-full flex-col justify-between overflow-hidden rounded-2xl p-3.5 text-left transition-all disabled:cursor-not-allowed disabled:opacity-75 ${
                      pick === a.room_type_id
                        ? "ring-2 ring-primary"
                        : fits
                          ? "hover:border-primary/40"
                          : ""
                    }`}
                  >
                    <div>
                      {a.image_url && (
                        <img
                          src={a.image_url}
                          alt={a.name}
                          loading="lazy"
                          className="mb-2.5 aspect-[16/9] w-full rounded-xl object-cover"
                        />
                      )}
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <p className="flex items-center gap-2 font-medium">
                          <BedDouble className="size-4 shrink-0 text-primary" /> {a.name}
                        </p>
                        {statusBadge}
                      </div>
                      <p className="mt-1 text-sm text-muted-foreground tabular-nums">
                        Up to {a.capacity} guest{a.capacity === 1 ? "" : "s"} / room ·{" "}
                        {money(a.base_rate)} / night
                      </p>
                      <p
                        className={`mt-1 text-xs tabular-nums ${
                          fits ? "text-foreground/90" : "font-medium text-destructive"
                        }`}
                      >
                        {reasonText}
                      </p>
                      {a.description && (
                        <p className="mt-1.5 text-xs text-muted-foreground">{a.description}</p>
                      )}
                    </div>
                    {fits && (
                      <p className="mt-2.5 border-t border-border/60 pt-2 text-sm font-semibold tabular-nums">
                        {money(stayTotal(a.base_rate, rooms, checkIn, checkOut))} for {n} night
                        {n > 1 ? "s" : ""}
                      </p>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {room && (
          <>
            <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/40 bg-card/95 p-3.5 shadow-lg backdrop-blur">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">{room.name}</p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {rooms} room{rooms === 1 ? "" : "s"} · {guests} guest{guests === 1 ? "" : "s"} · {n}{" "}
                  night{n === 1 ? "" : "s"} ·{" "}
                  <span className="font-semibold text-foreground">
                    {money(stayTotal(room.base_rate, rooms, checkIn, checkOut))}
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button type="button" size="sm" variant="ghost" onClick={() => setPick(null)}>
                  Change
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="hero"
                  onClick={() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
                >
                  <ArrowDown className="size-3.5" /> Enter details
                </Button>
              </div>
            </div>

            <section ref={formRef} className="glass space-y-3 rounded-2xl p-4 scroll-mt-4">
              <h2 className="font-semibold">Your details</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="g-name">Name</Label>
                  <Input
                    id="g-name"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    maxLength={80}
                  />
                </div>
                <div>
                  <Label htmlFor="g-phone">Phone</Label>
                  <Input
                    id="g-phone"
                    type="tel"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    maxLength={20}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label htmlFor="g-email">Email (optional)</Label>
                  <Input
                    id="g-email"
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label htmlFor="g-note">Requests (optional)</Label>
                  <Textarea
                    id="g-note"
                    rows={2}
                    value={form.note}
                    onChange={(e) => setForm({ ...form, note: e.target.value })}
                    maxLength={500}
                  />
                </div>
              </div>
              <Button
                type="button"
                variant="hero"
                disabled={
                  busy || form.name.trim().length < 2 || form.phone.replace(/\D/g, "").length < 8
                }
                onClick={submit}
              >
                {busy && <Loader2 className="animate-spin" />} Send enquiry
              </Button>
            </section>
          </>
        )}
      </div>
    </PublicShell>
  );
}
