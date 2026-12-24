import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { getPublicBusinessTheme } from "@/lib/public-review.functions";
import { routeBusinessKey } from "@/lib/route-business-key";
import { businessThemeHeadScripts } from "@/lib/theme";
import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { BedDouble, CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { getRoomAvailability, getStayPage, requestStay } from "@/lib/operations-public.functions";
import { nights, stayTotal } from "@/lib/operations";
import { NotAvailable, PublicShell, formatMoney } from "@/components/operations/PublicShell";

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

const iso = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

function StayPage() {
  const data = Route.useLoaderData();
  const { businessId } = Route.useParams();
  const resolvedId = ("resolvedBusinessId" in data ? data.resolvedBusinessId : null) ?? businessId;
  const money = (n: number) => formatMoney(n, data?.business?.currency || "INR");
  useBusinessPageTheme(resolvedId, data?.businessTheme);
  const availFn = useServerFn(getRoomAvailability);
  const send = useServerFn(requestStay);
  const [checkIn, setCheckIn] = useState(iso(1));
  const [checkOut, setCheckOut] = useState(iso(2));
  const [pick, setPick] = useState<string | null>(null);
  const [rooms, setRooms] = useState(1);
  const [guests, setGuests] = useState(2);
  const [form, setForm] = useState({ name: "", phone: "", email: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const n = nights(checkIn, checkOut);
  const {
    data: avail = [],
    isFetching,
    error,
  } = useQuery({
    queryKey: ["rooms", resolvedId, checkIn, checkOut],
    enabled: !!data.business && n > 0 && n <= 60,
    queryFn: () => availFn({ data: { businessId: resolvedId, from: checkIn, to: checkOut } }),
  });
  if (!data.business) return <NotAvailable text="This business page isn't available right now." />;
  const room = avail.find((a) => a.room_type_id === pick);

  async function submit() {
    if (!room) return;
    setBusy(true);
    try {
      await send({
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
      setDone(true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not send");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <PublicShell business={data.business} title="Stay enquiry">
        <div className="glass space-y-2 rounded-2xl p-6 text-center">
          <CheckCircle2 className="mx-auto size-10 text-primary" />
          <h2 className="font-display text-2xl font-bold">Enquiry sent</h2>
          <p className="text-muted-foreground">
            {data.business.name} will contact you to confirm your stay. Rooms are held only after
            they confirm.
          </p>
        </div>
      </PublicShell>
    );
  }

  return (
    <PublicShell business={data.business} title="Rooms & availability">
      <div className="space-y-5">
        <div className="glass grid gap-3 rounded-2xl p-4 sm:grid-cols-4">
          <div>
            <Label htmlFor="s-in">Check-in</Label>
            <Input
              id="s-in"
              type="date"
              min={iso(0)}
              value={checkIn}
              onChange={(e) => {
                setCheckIn(e.target.value);
                if (e.target.value >= checkOut)
                  setCheckOut(
                    new Date(Date.parse(e.target.value) + 86400000).toISOString().slice(0, 10),
                  );
              }}
            />
          </div>
          <div>
            <Label htmlFor="s-out">Check-out</Label>
            <Input
              id="s-out"
              type="date"
              min={checkIn}
              value={checkOut}
              onChange={(e) => setCheckOut(e.target.value)}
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
              onChange={(e) => setRooms(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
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
              onChange={(e) => setGuests(Math.max(1, Math.min(200, Number(e.target.value) || 1)))}
            />
          </div>
        </div>
        {n <= 0 ? (
          <p role="alert" className="text-destructive">Check-out must be after check-in.</p>
        ) : isFetching ? (
          <p className="text-muted-foreground">Checking rooms…</p>
        ) : error ? (
          <p role="alert" className="text-destructive">{(error as Error).message}</p>
        ) : avail.length === 0 ? (
          <p className="text-muted-foreground">No rooms are listed yet.</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {avail.map((a) => {
              const fits = a.free >= rooms && a.capacity * rooms >= guests;
              return (
                <li key={a.room_type_id}>
                  <button
                    type="button"
                    aria-pressed={pick === a.room_type_id}
                    disabled={!fits}
                    onClick={() => setPick(a.room_type_id)}
                    className={`glass w-full overflow-hidden rounded-2xl p-3 text-left disabled:opacity-50 ${pick === a.room_type_id ? "ring-2 ring-primary" : ""}`}
                  >
                    {a.image_url && (
                      <img
                        src={a.image_url}
                        alt={a.name}
                        loading="lazy"
                        className="mb-2 aspect-[16/9] w-full rounded-xl object-cover"
                      />
                    )}
                    <p className="flex items-center gap-2 font-medium">
                      <BedDouble className="size-4" /> {a.name}
                    </p>
                    <p className="text-sm text-muted-foreground tabular-nums">
                      Up to {a.capacity} guests · {money(a.base_rate)} / night
                    </p>
                    <p className="text-sm tabular-nums">
                      {a.free > 0 ? `${a.free} free for these dates` : "Fully booked"}
                    </p>
                    {a.description && (
                      <p className="mt-1 text-xs text-muted-foreground">{a.description}</p>
                    )}
                    {fits && (
                      <p className="mt-1 text-sm font-semibold tabular-nums">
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
          <section className="glass space-y-3 rounded-2xl p-4">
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
              variant="hero"
              disabled={
                busy || form.name.trim().length < 2 || form.phone.replace(/\D/g, "").length < 8
              }
              onClick={submit}
            >
              {busy && <Loader2 className="animate-spin" />} Send enquiry
            </Button>
          </section>
        )}
      </div>
    </PublicShell>
  );
}
