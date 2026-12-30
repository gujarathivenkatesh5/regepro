import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, Plus, Trash2 } from "lucide-react";
import {
  deleteRoomTypeForStaff,
  listRoomWorkspaceForStaff,
  saveRoomReservationForStaff,
  saveRoomTypeForStaff,
  updateRoomReservationStatusForStaff,
} from "@/lib/ops-suite.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { freeByNight, nights, STAY_LABELS, stayTotal, type StayStatus } from "@/lib/operations";
import { ShareLink, errMsg } from "./ShareLink";
import { useBusinessLocale } from "@/components/ops/common";
import { MediaUploader } from "@/components/media/MediaUploader";

const today = () => new Date().toISOString().slice(0, 10);

/** Room types, 14-day availability and reservations / enquiries. */
export function RoomsTab({
  businessId,
  hideHeading = false,
}: {
  businessId: string;
  hideHeading?: boolean;
}) {
  const qc = useQueryClient();
  const bizLocale = useBusinessLocale(businessId);
  const fmt = bizLocale.format;
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState<"open" | "all">("open");
  const from = today();
  const listRoomsFn = useServerFn(listRoomWorkspaceForStaff);
  const updateStayStatusFn = useServerFn(updateRoomReservationStatusForStaff);
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ["ops", "rooms", businessId],
    queryFn: () => listRoomsFn({ data: { businessId, sinceDays: 60 } }),
  });
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["ops", "rooms", businessId] });
    void qc.invalidateQueries({ queryKey: ["ops-suite", businessId] });
    void qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
  };
  const setStatus = useMutation({
    mutationFn: (p: { id: string; status: StayStatus }) =>
      updateStayStatusFn({ data: { businessId, id: p.id, status: p.status } }),
    onSuccess: invalidate,
    onError: (e) => toast.error(errMsg(e)),
  });
  if (error) return <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-sm"><span>Could not load rooms and reservations.</span><Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button></div>;
  if (isLoading || !data) return <p className="text-muted-foreground">Loading…</p>;
  const days = Array.from({ length: 14 }, (_, i) =>
    new Date(Date.parse(`${from}T00:00:00Z`) + i * 86400000).toISOString().slice(0, 10),
  );
  const shown = data.res.filter(
    (r) =>
      filter === "all" ||
      (r.status !== "cancelled" && r.status !== "checked_out" && r.check_out >= from),
  );

  return (
    <div className="space-y-5">
      <div>
        {!hideHeading && <h2 className="text-2xl font-bold">Rooms &amp; reservations</h2>}
        <p className={hideHeading ? "text-sm text-muted-foreground" : "text-muted-foreground"}>
          Guests check free rooms and send enquiries. Rooms are held only once you confirm.
        </p>
      </div>
      <ShareLink
        path={`/stay/${businessId}`}
        label="Room availability page"
        fileName={`rooms-${businessId}`}
      />
      <RoomTypes businessId={businessId} types={data.types} onChange={invalidate} />
      {data.types.length > 0 && (
        <section className="glass overflow-x-auto rounded-2xl p-3">
          <p className="mb-2 font-medium">Free rooms — next 14 nights</p>
          <table className="w-full min-w-[720px] text-center text-xs">
            <thead>
              <tr>
                <th className="text-left">Room type</th>
                {days.map((d) => (
                  <th key={d} className="px-1 font-normal text-muted-foreground">
                    {new Date(`${d}T00:00:00Z`).toLocaleDateString(bizLocale.locale, {
                      day: "numeric",
                      month: "short",
                      timeZone: "UTC",
                    })}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.types.map((t) => {
                const free = freeByNight(
                  t.rooms_count,
                  from,
                  14,
                  data.res.filter((r) => r.room_type_id === t.id),
                );
                return (
                  <tr key={t.id} className="border-t border-border/50">
                    <td className="py-1 text-left font-medium">{t.name}</td>
                    {free.map((n, i) => (
                      <td key={i} className={n <= 0 ? "font-semibold text-destructive" : ""}>
                        {n}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-lg font-semibold">Reservations &amp; enquiries</p>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant={filter === "open" ? "hero" : "glass"}
              onClick={() => setFilter("open")}
            >
              Current &amp; upcoming
            </Button>
            <Button
              type="button"
              size="sm"
              variant={filter === "all" ? "hero" : "glass"}
              onClick={() => setFilter("all")}
            >
              All
            </Button>
            <Button
              type="button"
              size="sm"
              variant="glass"
              disabled={!data.types.length}
              onClick={() => setAdding(true)}
            >
              <Plus /> Add reservation
            </Button>
          </div>
        </div>
        {shown.length === 0 ? (
          <p className="glass rounded-2xl p-4 text-sm text-muted-foreground">Nothing here yet.</p>
        ) : (
          <ul className="space-y-2">
            {shown.map((r) => (
              <li
                key={r.id}
                className="glass flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3 text-sm"
              >
                <div>
                  <p className="font-medium">
                    {r.guest_name} · {data.types.find((t) => t.id === r.room_type_id)?.name} ×{" "}
                    {r.rooms}
                  </p>
                  <p className="text-muted-foreground">
                    {r.check_in} → {r.check_out} ({nights(r.check_in, r.check_out)} nights) ·{" "}
                    {r.guests} guests · {fmt(Number(r.total))}{" "}
                    {r.guest_phone && (
                      <>
                        ·{" "}
                        <a className="underline" href={`tel:${r.guest_phone}`}>
                          {r.guest_phone}
                        </a>
                      </>
                    )}
                  </p>
                  {r.note && <p className="text-xs text-muted-foreground">{r.note}</p>}
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={r.status === "enquiry" ? "default" : "secondary"}>
                    {STAY_LABELS[r.status as StayStatus]}
                  </Badge>
                  <Select
                    value={r.status}
                    onValueChange={(v) => setStatus.mutate({ id: r.id, status: v as StayStatus })}
                  >
                    <SelectTrigger className="h-8 w-36">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(STAY_LABELS) as StayStatus[]).map((s) => (
                        <SelectItem key={s} value={s}>
                          {STAY_LABELS[s]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      {adding && (
        <AddReservation
          businessId={businessId}
          types={data.types}
          onClose={() => {
            setAdding(false);
            invalidate();
          }}
        />
      )}
    </div>
  );
}

type RoomType = {
  id: string;
  name: string;
  capacity: number;
  rooms_count: number;
  base_rate: number;
  is_active: boolean;
  description: string;
  image_url?: string;
};

function RoomTypes({
  businessId,
  types,
  onChange,
}: {
  businessId: string;
  types: RoomType[];
  onChange: () => void;
}) {
  const bizLocale = useBusinessLocale(businessId);
  const saveRoomTypeFn = useServerFn(saveRoomTypeForStaff);
  const deleteRoomTypeFn = useServerFn(deleteRoomTypeForStaff);
  const [f, setF] = useState({ name: "", capacity: "2", rooms: "1", rate: "", image_url: "" });
  const add = useMutation({
    mutationFn: () =>
      saveRoomTypeFn({
        data: {
          businessId,
          name: f.name.trim(),
          capacity: Math.max(1, Math.min(20, Number(f.capacity) || 2)),
          rooms_count: Math.max(0, Math.min(1000, Number(f.rooms) || 1)),
          base_rate: Math.max(0, Number(f.rate) || 0),
          ...(f.image_url.trim() ? { image_url: f.image_url.trim().slice(0, 1000) } : {}),
          position: types.length,
        },
      }),
    onSuccess: () => {
      setF({ name: "", capacity: "2", rooms: "1", rate: "", image_url: "" });
      onChange();
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const upd = useMutation({
    mutationFn: async (p: {
      id: string;
      patch?: Partial<Pick<RoomType, "is_active" | "rooms_count" | "base_rate" | "image_url">>;
      remove?: boolean;
    }) => {
      if (p.remove) {
        await deleteRoomTypeFn({ data: { businessId, id: p.id } });
        return;
      }
      await saveRoomTypeFn({
        data: {
          businessId,
          id: p.id,
          ...(p.patch?.is_active !== undefined ? { is_active: p.patch.is_active } : {}),
          ...(p.patch?.rooms_count !== undefined ? { rooms_count: p.patch.rooms_count } : {}),
          ...(p.patch?.base_rate !== undefined ? { base_rate: p.patch.base_rate } : {}),
          ...(p.patch?.image_url !== undefined ? { image_url: p.patch.image_url } : {}),
        },
      });
    },
    onSuccess: onChange,
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <section className="space-y-2">
      <p className="text-lg font-semibold">Room types</p>
      <div className="glass grid gap-3 rounded-2xl p-3">
        <div className="grid gap-2 sm:grid-cols-[1fr_100px_100px_120px_auto] sm:items-end">
          <div>
            <Label htmlFor="rt-name">Room type</Label>
            <Input
              id="rt-name"
              value={f.name}
              onChange={(e) => setF({ ...f, name: e.target.value })}
              placeholder="e.g. Deluxe double"
              maxLength={120}
            />
          </div>
          <div>
            <Label htmlFor="rt-cap">Guests</Label>
            <Input
              id="rt-cap"
              type="number"
              min={1}
              max={20}
              value={f.capacity}
              onChange={(e) => setF({ ...f, capacity: e.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="rt-rooms">Rooms</Label>
            <Input
              id="rt-rooms"
              type="number"
              min={0}
              max={1000}
              value={f.rooms}
              onChange={(e) => setF({ ...f, rooms: e.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="rt-rate">{bizLocale.symbol} / night</Label>
            <Input
              id="rt-rate"
              type="number"
              min={0}
              value={f.rate}
              onChange={(e) => setF({ ...f, rate: e.target.value })}
            />
          </div>
          <Button
            type="button"
            variant="hero"
            disabled={!f.name.trim() || add.isPending}
            onClick={() => add.mutate()}
          >
            <Plus /> Add
          </Button>
        </div>
        <MediaUploader
          businessId={businessId}
          category="gallery"
          label="Room photo (optional)"
          value={f.image_url || ""}
          onUploaded={(a) => setF({ ...f, image_url: a.url })}
          onClear={() => setF({ ...f, image_url: "" })}
        />
      </div>
      {types.length > 0 && (
        <ul className="space-y-2">
          {types.map((t) => (
            <li key={t.id} className="glass grid gap-2 rounded-xl p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2.5">
                  {t.image_url && (
                    <img
                      src={t.image_url}
                      alt=""
                      className="size-10 shrink-0 rounded-lg border border-border object-cover"
                    />
                  )}
                  <span>
                    <b>{t.name}</b> · up to {t.capacity} guests
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <Input
                    key={`rooms-${t.id}-${t.rooms_count}`}
                    type="number"
                    className="h-8 w-20 tabular-nums"
                    defaultValue={t.rooms_count}
                    aria-label="Rooms"
                    onBlur={(e) =>
                      Number(e.target.value) !== t.rooms_count &&
                      upd.mutate({
                        id: t.id,
                        patch: { rooms_count: Math.max(0, Number(e.target.value) || 0) },
                      })
                    }
                  />{" "}
                  rooms
                  <Input
                    key={`rate-${t.id}-${t.base_rate}`}
                    type="number"
                    className="h-8 w-24 tabular-nums"
                    defaultValue={Number(t.base_rate)}
                    aria-label="Rate per night"
                    onBlur={(e) =>
                      Number(e.target.value) !== Number(t.base_rate) &&
                      upd.mutate({
                        id: t.id,
                        patch: { base_rate: Math.max(0, Number(e.target.value) || 0) },
                      })
                    }
                  />{" "}
                  {bizLocale.symbol}
                  <Switch
                    className="shrink-0"
                    checked={t.is_active}
                    onCheckedChange={(v) => upd.mutate({ id: t.id, patch: { is_active: v } })}
                    aria-label={`${t.name} bookable`}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label="Delete"
                    onClick={() =>
                      confirm(`Delete ${t.name}?`) && upd.mutate({ id: t.id, remove: true })
                    }
                  >
                    <Trash2 />
                  </Button>
                </span>
              </div>
              <MediaUploader
                businessId={businessId}
                category="gallery"
                label={t.image_url ? "Replace room photo" : "Add room photo"}
                value={t.image_url || ""}
                onUploaded={(a) => upd.mutate({ id: t.id, patch: { image_url: a.url } })}
                onClear={() => upd.mutate({ id: t.id, patch: { image_url: "" } })}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function AddReservation({
  businessId,
  types,
  onClose,
}: {
  businessId: string;
  types: RoomType[];
  onClose: () => void;
}) {
  const bizLocale = useBusinessLocale(businessId);
  const [f, setF] = useState({
    type: types[0]?.id ?? "",
    checkIn: today(),
    checkOut: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    rooms: 1,
    guests: 2,
    name: "",
    phone: "",
    status: "confirmed" as StayStatus,
  });
  const saveReservationFn = useServerFn(saveRoomReservationForStaff);
  const t = types.find((x) => x.id === f.type);
  const save = useMutation({
    mutationFn: () =>
      saveReservationFn({
        data: {
          businessId,
          room_type_id: f.type,
          check_in: f.checkIn,
          check_out: f.checkOut,
          rooms: f.rooms,
          guests: f.guests,
          guest_name: f.name.trim(),
          guest_phone: f.phone.trim(),
          rate: Number(t?.base_rate ?? 0),
          status: f.status,
          source: "manual",
        },
      }),
    onSuccess: () => {
      toast.success("Reservation added");
      onClose();
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add reservation</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          <div>
            <Label>Room type</Label>
            <Select value={f.type} onValueChange={(v) => setF({ ...f, type: v })}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {types.map((x) => (
                  <SelectItem key={x.id} value={x.id}>
                    {x.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="ar-in">Check-in</Label>
              <Input
                id="ar-in"
                type="date"
                value={f.checkIn}
                onChange={(e) => setF({ ...f, checkIn: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="ar-out">Check-out</Label>
              <Input
                id="ar-out"
                type="date"
                value={f.checkOut}
                onChange={(e) => setF({ ...f, checkOut: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="ar-rooms">Rooms</Label>
              <Input
                id="ar-rooms"
                type="number"
                min={1}
                value={f.rooms}
                onChange={(e) => setF({ ...f, rooms: Math.max(1, Number(e.target.value) || 1) })}
              />
            </div>
            <div>
              <Label htmlFor="ar-guests">Guests</Label>
              <Input
                id="ar-guests"
                type="number"
                min={1}
                value={f.guests}
                onChange={(e) => setF({ ...f, guests: Math.max(1, Number(e.target.value) || 1) })}
              />
            </div>
            <div>
              <Label htmlFor="ar-name">Guest name</Label>
              <Input
                id="ar-name"
                value={f.name}
                onChange={(e) => setF({ ...f, name: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="ar-phone">Phone</Label>
              <Input
                id="ar-phone"
                value={f.phone}
                onChange={(e) => setF({ ...f, phone: e.target.value })}
              />
            </div>
          </div>
          <div>
            <Label>Status</Label>
            <Select value={f.status} onValueChange={(v) => setF({ ...f, status: v as StayStatus })}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(STAY_LABELS) as StayStatus[]).map((s) => (
                  <SelectItem key={s} value={s}>
                    {STAY_LABELS[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {t && nights(f.checkIn, f.checkOut) > 0 && (
            <p className="text-sm">
              Total: <b>{bizLocale.format(stayTotal(Number(t.base_rate), f.rooms, f.checkIn, f.checkOut))}</b>
            </p>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="hero"
            disabled={!f.name.trim() || nights(f.checkIn, f.checkOut) <= 0 || save.isPending}
            onClick={() => save.mutate()}
          >
            {save.isPending && <Loader2 className="animate-spin" />} Add
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
