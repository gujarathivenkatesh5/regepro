import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
  Megaphone,
  Plus,
  RefreshCw,
  SkipForward,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { SectionCard, Stat } from "@/components/manage/shared";
import { RecordTable, opts, type Row } from "@/components/module/RecordTable";
import { has, StatusBadge, useCurrency, type ModuleProps } from "./common";
import { db, errorMessage } from "@/lib/db";
import { emitLiveSync } from "@/lib/live-sync";
import { WEEKDAYS } from "@/lib/people-rules";
import { invitationOrigin } from "@/lib/public-origin";

const APPT_STATUS = opts([
  ["requested", "Requested"],
  ["confirmed", "Confirmed"],
  ["checked_in", "Checked in"],
  ["completed", "Completed"],
  ["cancelled", "Cancelled"],
  ["no_show", "No-show"],
  ["waitlist", "Waitlist"],
]);
const dayStr = (d: Date) =>
  new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

type ResourceOpt = {
  id: string;
  name: string;
  kind: string;
  staff_id: string | null;
};

export function AppointmentsScreen({ businessId, perms }: ModuleProps) {
  const write = has(perms, "bookings.manage");
  const currency = useCurrency(businessId);
  const [day, setDay] = useState(dayStr(new Date()));
  const [resourceFilter, setResourceFilter] = useState<string>("all");
  const qc = useQueryClient();

  useEffect(() => {
    setResourceFilter("all");
  }, [businessId]);

  const { data, error, refetch } = useQuery({
    queryKey: ["appt-day", businessId, day],
    queryFn: async () => {
      const start = new Date(`${day}T00:00:00`);
      const end = new Date(start.getTime() + 86_400_000);
      const [a, r] = await Promise.all([
        db
          .from("appointments")
          .select("*")
          .eq("business_id", businessId)
          .gte("starts_at", start.toISOString())
          .lt("starts_at", end.toISOString())
          .order("starts_at"),
        db
          .from("resources")
          .select("id, name, kind, staff_id")
          .eq("business_id", businessId)
          .eq("active", true)
          .order("name"),
      ]);
      if (a.error) throw a.error;
      if (r.error) throw r.error;
      return {
        appts: (a.data ?? []) as Row[],
        res: (r.data ?? []) as ResourceOpt[],
      };
    },
  });

  function syncCalendarAndPulse() {
    void qc.invalidateQueries({ queryKey: ["appt-day", businessId] });
    void qc.invalidateQueries({ queryKey: ["records", "appointments", businessId] });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
    void qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] });
    emitLiveSync({ businessId, domains: ["bookings", "calendar", "ops", "notifications"] });
  }

  async function setStatus(row: Row, status: string) {
    const { error } = await db
      .from("appointments")
      .update({ status })
      .eq("id", row.id)
      .eq("business_id", businessId);
    if (error) toast.error(errorMessage(error));
    else syncCalendarAndPulse();
  }

  const shift = (n: number) =>
    setDay(dayStr(new Date(new Date(`${day}T12:00:00`).getTime() + n * 86_400_000)));

  const filteredAppts = (data?.appts ?? []).filter((a) => {
    if (resourceFilter === "all") return true;
    if (resourceFilter === "none") return !a["resource_id"];
    return String(a["resource_id"] ?? "") === resourceFilter;
  });

  const cols: ResourceOpt[] = [
    ...(data?.res ?? []),
    { id: "", name: "No calendar", kind: "", staff_id: null },
  ].filter((c) => {
    if (resourceFilter === "none") return c.id === "";
    if (resourceFilter !== "all") return c.id === resourceFilter;
    return c.id !== "" || filteredAppts.some((a) => !a["resource_id"]);
  });

  return (
    <div className="grid gap-4">
      <SectionCard
        title="Day calendar"
        description="Appointments for the chosen day, one column per staff member, doctor, room or piece of equipment."
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              aria-label="Filter by staff, doctor, or room calendar"
              className="h-9 rounded-md border border-border bg-background px-2 text-xs"
              value={resourceFilter}
              onChange={(e) => setResourceFilter(e.target.value)}
            >
              <option value="all">All calendars</option>
              <option value="none">No calendar assigned</option>
              {(data?.res ?? []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                  {r.kind ? ` · ${r.kind}` : ""}
                </option>
              ))}
            </select>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="Previous day"
              onClick={() => shift(-1)}
            >
              <ChevronLeft />
            </Button>
            <Input
              type="date"
              aria-label="Day"
              className="w-40"
              value={day}
              onChange={(e) => setDay(e.target.value)}
            />
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="Next day"
              onClick={() => shift(1)}
            >
              <ChevronRight />
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
              <RefreshCw className="size-3.5" /> Refresh
            </Button>
          </div>
        }
      >
        {error ? (
          <div
            role="alert"
            className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-4 text-sm"
          >
            <span>{errorMessage(error)}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
              Retry
            </Button>
          </div>
        ) : !data ? (
          <div className="h-24 animate-pulse rounded-xl bg-secondary/40" />
        ) : filteredAppts.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {data.appts.length === 0
              ? "No appointments on this day."
              : "No appointments match this calendar filter."}
          </p>
        ) : (
          <div
            className="grid gap-3"
            style={{
              gridTemplateColumns: `repeat(${Math.max(1, cols.length)}, minmax(200px, 1fr))`,
              overflowX: "auto",
            }}
          >
            {cols.map((c) => (
              <div key={c.id || "none"} className="grid content-start gap-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {c.name}
                  {c.kind ? ` · ${c.kind}` : ""}
                </p>
                {filteredAppts
                  .filter((a) => String(a["resource_id"] ?? "") === c.id)
                  .map((a) => {
                    const statusVal = String(a["status"]);
                    return (
                      <div key={a.id} className="rounded-xl border border-border bg-card p-2.5 text-sm">
                        <p className="font-medium tabular-nums">
                          {new Date(String(a["starts_at"])).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                          –
                          {new Date(String(a["ends_at"])).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </p>
                        <p>
                          {String(a["customer_name"])}
                          {a["customer_phone"] ? ` · ${String(a["customer_phone"])}` : ""}
                        </p>
                        {Boolean(a["service_name"]) && (
                          <p className="text-xs text-muted-foreground">
                            {String(a["service_name"] || "")}
                          </p>
                        )}
                        <div className="mt-1.5 flex flex-wrap items-center gap-1">
                          <StatusBadge value={statusVal} />
                          <Badge variant="outline">
                            {c.name}
                            {c.kind ? ` · ${c.kind}` : ""}
                          </Badge>
                          {a["source"] === "online" && (
                            <span className="text-[11px] text-muted-foreground">online</span>
                          )}
                        </div>
                        {write && (
                          <div className="mt-2 flex flex-wrap gap-1">
                            {statusVal === "requested" && (
                              <Button
                                type="button"
                                size="sm"
                                variant="glass"
                                onClick={() => void setStatus(a, "confirmed")}
                              >
                                Confirm
                              </Button>
                            )}
                            {["confirmed", "requested"].includes(statusVal) && (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => void setStatus(a, "checked_in")}
                              >
                                Check in
                              </Button>
                            )}
                            {["confirmed", "checked_in"].includes(statusVal) && (
                              <Button
                                type="button"
                                size="sm"
                                variant="glass"
                                onClick={() => void setStatus(a, "completed")}
                              >
                                Done
                              </Button>
                            )}
                            {["confirmed", "requested"].includes(statusVal) && (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => void setStatus(a, "no_show")}
                              >
                                No-show
                              </Button>
                            )}
                            {["requested", "confirmed", "checked_in"].includes(statusVal) && (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="text-destructive hover:text-destructive"
                                onClick={() => void setStatus(a, "cancelled")}
                              >
                                Cancel
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            ))}
          </div>
        )}
      </SectionCard>
      <RecordTable
        businessId={businessId}
        table="appointments"
        title="All appointments"
        currency={currency}
        customEntity="appointments"
        description="The database blocks double-booking a calendar and going over the guest capacity. A manager can override the capacity only with a reason (logged)."
        canWrite={write}
        order={{ column: "starts_at" }}
        addLabel="New appointment"
        headerActions={
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              void qc.invalidateQueries({ queryKey: ["records", "appointments", businessId] });
              void refetch();
            }}
          >
            <RefreshCw className="size-3.5" /> Refresh
          </Button>
        }
        onChanged={() => {
          void qc.invalidateQueries({ queryKey: ["appt-day", businessId] });
          void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
          void qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] });
        }}
        search={["customer_name", "customer_phone", "service_name", "number"]}
        filters={[{ key: "status", label: "Status", options: APPT_STATUS }]}
        stats={(rows) => [
          {
            label: "Upcoming",
            value: rows.filter(
              (r) =>
                Date.parse(String(r["starts_at"])) > Date.now() &&
                ["requested", "confirmed"].includes(String(r["status"])),
            ).length,
          },
          {
            label: "Waiting confirmation",
            value: rows.filter((r) => r["status"] === "requested").length,
          },
          { label: "No-shows", value: rows.filter((r) => r["status"] === "no_show").length },
          { label: "Online bookings", value: rows.filter((r) => r["source"] === "online").length },
        ]}
        fields={[
          { key: "starts_at", label: "Starts", type: "datetime", required: true, list: true },
          { key: "ends_at", label: "Ends", type: "datetime", required: true },
          { key: "customer_name", label: "Customer", required: true, list: true },
          { key: "customer_phone", label: "Phone", type: "phone", list: true },
          { key: "customer_email", label: "Email", type: "email" },
          {
            key: "customer_id",
            label: "Linked customer",
            type: "ref",
            ref: { table: "customers", label: "name" },
          },
          { key: "service_name", label: "Service", list: true },
          { key: "guests", label: "Guests", type: "number", default: 1, list: true },
          {
            key: "capacity_override",
            label: "Override capacity limit (managers)",
            type: "bool",
            default: false,
          },
          {
            key: "override_reason",
            label: "Reason for override",
            help: "Required when overriding the limit",
          },
          {
            key: "resource_id",
            label: "Calendar (staff / room)",
            type: "ref",
            ref: { table: "resources", label: "name" },
            list: true,
          },
          {
            key: "status",
            label: "Status",
            type: "select",
            options: APPT_STATUS,
            required: true,
            list: true,
            default: "confirmed",
          },
          {
            key: "source",
            label: "Source",
            type: "select",
            options: opts([
              ["manual", "Manual"],
              ["phone", "Phone"],
              ["walk_in", "Walk-in"],
              ["online", "Online"],
            ]),
            default: "manual",
          },
          { key: "deposit_amount", label: "Deposit", type: "money" },
          { key: "deposit_paid", label: "Deposit received", type: "bool" },
          { key: "notes", label: "Notes", type: "textarea" },
          { key: "number", label: "No.", list: true, form: false },
        ]}
        transform={(v) =>
          Date.parse(String(v["ends_at"])) <= Date.parse(String(v["starts_at"]))
            ? "The end must be after the start"
            : v["capacity_override"] && !String(v["override_reason"] ?? "").trim()
              ? "Give a reason for overriding the limit"
              : v
        }
      />
    </div>
  );
}

export function ResourcesScreen({ businessId, perms }: ModuleProps) {
  const qc = useQueryClient();
  return (
    <RecordTable
      businessId={businessId}
      table="resources"
      title="Calendars: staff, rooms & equipment"
      description="Each calendar can be booked once at a time."
      canWrite={has(perms, "bookings.manage")}
      order={{ column: "name", ascending: true }}
      headerActions={
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => void qc.invalidateQueries({ queryKey: ["records", "resources", businessId] })}
        >
          <RefreshCw className="size-3.5" /> Refresh
        </Button>
      }
      onChanged={() => {
        void qc.invalidateQueries({ queryKey: ["appt-day", businessId] });
        void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
      }}
      fields={[
        { key: "name", label: "Name", required: true, list: true },
        {
          key: "kind",
          label: "Type",
          type: "select",
          options: opts([
            ["staff", "Staff member"],
            ["room", "Room"],
            ["equipment", "Equipment"],
            ["table", "Table"],
            ["vehicle", "Vehicle"],
          ]),
          required: true,
          list: true,
          default: "staff",
        },
        {
          key: "staff_id",
          label: "Staff member",
          type: "ref",
          ref: { table: "staff_members", label: "full_name" },
          list: true,
          help: "They see their own appointments in My work",
        },
        {
          key: "branch_id",
          label: "Branch",
          type: "ref",
          ref: { table: "branches", label: "name" },
        },
        {
          key: "bookable_online",
          label: "Can be booked online",
          type: "bool",
          default: true,
          list: true,
        },
        { key: "active", label: "Active", type: "bool", default: true },
      ]}
    />
  );
}

type Settings = {
  enabled: boolean;
  slot_minutes: number;
  days_ahead: number;
  open_hours: Record<string, [string, string]>;
  require_confirmation: boolean;
  services: { name: string; minutes: number; price: number }[];
  note: string;
  deposit_note: string;
  capacity_mode: "resource" | "guests";
  venue_capacity: number | null;
  slot_capacity: Record<string, number>;
  max_guests_per_booking: number;
  buffer_minutes: number;
};
const DEFAULT: Settings = {
  enabled: false,
  slot_minutes: 30,
  days_ahead: 30,
  open_hours: {
    "1": ["09:00", "18:00"],
    "2": ["09:00", "18:00"],
    "3": ["09:00", "18:00"],
    "4": ["09:00", "18:00"],
    "5": ["09:00", "18:00"],
    "6": ["09:00", "14:00"],
  },
  require_confirmation: true,
  services: [],
  note: "",
  deposit_note: "",
  capacity_mode: "resource",
  venue_capacity: null,
  slot_capacity: {},
  max_guests_per_booking: 20,
  buffer_minutes: 0,
};

export function BookingSettingsScreen({ businessId, perms }: ModuleProps) {
  const owner = perms.all;
  const qc = useQueryClient();
  const { data, error, refetch } = useQuery({
    queryKey: ["booking-settings", businessId],
    queryFn: async () => {
      const { data: row, error: e } = await db
        .from("booking_settings")
        .select("*")
        .eq("business_id", businessId)
        .maybeSingle();
      if (e) throw e;
      return { ...DEFAULT, ...((row as Settings | null) ?? {}) };
    },
  });
  const [slotTime, setSlotTime] = useState({ time: "12:00", guests: "" });
  const [s, setS] = useState<Settings | null>(null);
  useEffect(() => {
    setS(null);
  }, [businessId]);
  const v = s ?? data ?? null;
  const [busy, setBusy] = useState(false);
  if (error) {
    return (
      <div
        role="alert"
        className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-4 text-sm"
      >
        <span>{errorMessage(error)}</span>
        <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
          Retry
        </Button>
      </div>
    );
  }
  if (!v) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const set = (p: Partial<Settings>) => setS({ ...v, ...p });
  async function save() {
    if (!v) return;
    setBusy(true);
    const { error } = await db
      .from("booking_settings")
      .upsert({ business_id: businessId, ...v, services: v.services.filter((x) => x.name.trim()) });
    setBusy(false);
    if (error) toast.error(errorMessage(error));
    else {
      toast.success("Saved");
      void qc.invalidateQueries({ queryKey: ["booking-settings", businessId] });
    }
  }
  const link =
    typeof window !== "undefined" ? `${invitationOrigin()}/book/${businessId}` : `/book/${businessId}`;
  return (
    <SectionCard
      title="Online booking page"
      description="Customers pick a service and a free time. They only ever see free and busy times, never other people's names."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
            <RefreshCw className="size-3.5" /> Refresh
          </Button>
          <Button asChild size="sm" variant="glass">
            <a href={`/book/${businessId}`} target="_blank" rel="noreferrer">
              <ExternalLink /> Open page
            </a>
          </Button>
        </div>
      }
    >
      <div className="grid gap-4">
        <label className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm">
          Online booking is on
          <Switch
            className="shrink-0"
            disabled={!owner}
            checked={v.enabled}
            onCheckedChange={(c) => set({ enabled: c })}
          />
        </label>
        <p className="break-all text-xs text-muted-foreground">Share this link: {link}</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="grid gap-1.5">
            <Label htmlFor="bs-slot">Slot length (minutes)</Label>
            <Input
              id="bs-slot"
              inputMode="numeric"
              value={v.slot_minutes}
              onChange={(e) => set({ slot_minutes: Number(e.target.value) || 30 })}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="bs-days">Bookable days ahead</Label>
            <Input
              id="bs-days"
              inputMode="numeric"
              value={v.days_ahead}
              onChange={(e) => set({ days_ahead: Number(e.target.value) || 30 })}
            />
          </div>
          <label className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm">
            You confirm each booking
            <Switch
              className="shrink-0"
              disabled={!owner}
              checked={v.require_confirmation}
              onCheckedChange={(c) => set({ require_confirmation: c })}
            />
          </label>
        </div>
        <div>
          <p className="mb-2 text-sm font-medium">Opening hours</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {WEEKDAYS.map((d, i) => {
              const h = v.open_hours[String(i)];
              return (
                <div key={d} className="flex flex-wrap items-center gap-2 text-sm">
                  <label className="flex w-16 shrink-0 items-center gap-1">
                    <input
                      type="checkbox"
                      checked={!!h}
                      onChange={(e) => {
                        const o = { ...v.open_hours };
                        if (e.target.checked) o[String(i)] = ["09:00", "18:00"];
                        else delete o[String(i)];
                        set({ open_hours: o });
                      }}
                    />
                    {d}
                  </label>
                  {h ? (
                    <>
                      <Input
                        type="time"
                        aria-label={`${d} opens`}
                        className="min-w-0 flex-1 sm:w-28 sm:flex-none"
                        value={h[0]}
                        onChange={(e) =>
                          set({
                            open_hours: { ...v.open_hours, [String(i)]: [e.target.value, h[1]] },
                          })
                        }
                      />
                      <span>–</span>
                      <Input
                        type="time"
                        aria-label={`${d} closes`}
                        className="min-w-0 flex-1 sm:w-28 sm:flex-none"
                        value={h[1]}
                        onChange={(e) =>
                          set({
                            open_hours: { ...v.open_hours, [String(i)]: [h[0], e.target.value] },
                          })
                        }
                      />
                    </>
                  ) : (
                    <span className="text-muted-foreground">Closed</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        <div className="grid gap-3 rounded-xl border border-border p-3">
          <p className="text-sm font-medium">Guest capacity (restaurants, events, classes)</p>
          <label className="flex items-center justify-between gap-2 text-sm">
            Count guests instead of calendars
            <Switch
              className="shrink-0"
              disabled={!owner}
              checked={v.capacity_mode === "guests"}
              onCheckedChange={(c) => set({ capacity_mode: c ? "guests" : "resource" })}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="grid gap-1.5">
              <Label htmlFor="bs-venue">Total venue capacity (guests)</Label>
              <Input
                id="bs-venue"
                inputMode="numeric"
                placeholder="No limit"
                value={v.venue_capacity ?? ""}
                onChange={(e) =>
                  set({
                    venue_capacity:
                      e.target.value.trim() === ""
                        ? null
                        : Math.max(1, Number(e.target.value) || 1),
                  })
                }
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="bs-maxg">Max guests per booking</Label>
              <Input
                id="bs-maxg"
                inputMode="numeric"
                value={v.max_guests_per_booking}
                onChange={(e) =>
                  set({ max_guests_per_booking: Math.max(1, Number(e.target.value) || 1) })
                }
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="bs-buf">Buffer between bookings (minutes)</Label>
              <Input
                id="bs-buf"
                inputMode="numeric"
                value={v.buffer_minutes}
                onChange={(e) =>
                  set({ buffer_minutes: Math.min(240, Math.max(0, Number(e.target.value) || 0)) })
                }
              />
            </div>
          </div>
          <div>
            <p className="mb-1 text-xs text-muted-foreground">
              Limit for a start time (overrides the venue capacity), e.g. 12:00 → 30 guests
            </p>
            <div className="flex flex-wrap gap-2">
              {Object.entries(v.slot_capacity)
                .sort()
                .map(([t, g]) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs"
                  >
                    {t} · {g} guests
                    <button
                      type="button"
                      aria-label={`Remove ${t} limit`}
                      onClick={() => {
                        const o = { ...v.slot_capacity };
                        delete o[t];
                        set({ slot_capacity: o });
                      }}
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                ))}
            </div>
            <div className="mt-2 flex flex-wrap items-end gap-2">
              <Input
                type="time"
                aria-label="Start time"
                className="w-28"
                value={slotTime.time}
                onChange={(e) => setSlotTime({ ...slotTime, time: e.target.value })}
              />
              <Input
                inputMode="numeric"
                aria-label="Guests at that time"
                className="w-28"
                placeholder="Guests"
                value={slotTime.guests}
                onChange={(e) => setSlotTime({ ...slotTime, guests: e.target.value })}
              />
              <Button
                type="button"
                size="sm"
                variant="glass"
                disabled={
                  !slotTime.time || !(Number(slotTime.guests) >= 0) || slotTime.guests === ""
                }
                onClick={() => {
                  set({
                    slot_capacity: {
                      ...v.slot_capacity,
                      [slotTime.time]: Math.floor(Number(slotTime.guests)),
                    },
                  });
                  setSlotTime({ ...slotTime, guests: "" });
                }}
              >
                <Plus /> Add limit
              </Button>
            </div>
          </div>
        </div>
        <div>
          <p className="mb-2 text-sm font-medium">Services customers can book</p>
          <div className="grid gap-2">
            {v.services.map((x, i) => (
              <div key={i} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_100px_110px_40px]">
                <Input
                  aria-label="Service name"
                  value={x.name}
                  maxLength={120}
                  onChange={(e) =>
                    set({
                      services: v.services.map((y, j) =>
                        j === i ? { ...y, name: e.target.value } : y,
                      ),
                    })
                  }
                />
                <Input
                  aria-label="Minutes"
                  inputMode="numeric"
                  value={x.minutes}
                  onChange={(e) =>
                    set({
                      services: v.services.map((y, j) =>
                        j === i ? { ...y, minutes: Number(e.target.value) || 30 } : y,
                      ),
                    })
                  }
                />
                <Input
                  aria-label="Price"
                  inputMode="decimal"
                  value={x.price}
                  onChange={(e) =>
                    set({
                      services: v.services.map((y, j) =>
                        j === i ? { ...y, price: Number(e.target.value) || 0 } : y,
                      ),
                    })
                  }
                />
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label="Remove service"
                  onClick={() => set({ services: v.services.filter((_, j) => j !== i) })}
                >
                  <X />
                </Button>
              </div>
            ))}
            <Button
              type="button"
              size="sm"
              variant="glass"
              className="justify-self-start"
              onClick={() =>
                set({ services: [...v.services, { name: "", minutes: v.slot_minutes, price: 0 }] })
              }
            >
              <Plus /> Add service (name · minutes · price)
            </Button>
          </div>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="bs-note">Note shown on the booking page</Label>
          <Textarea
            id="bs-note"
            rows={2}
            maxLength={1000}
            value={v.note}
            onChange={(e) => set({ note: e.target.value })}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="bs-dep">Deposit note (paid at the business)</Label>
          <Input
            id="bs-dep"
            maxLength={300}
            value={v.deposit_note}
            onChange={(e) => set({ deposit_note: e.target.value })}
          />
        </div>
        {owner && (
          <Button
            type="button"
            variant="hero"
            className="justify-self-start"
            disabled={busy}
            onClick={() => void save()}
          >
            {busy && <Loader2 className="animate-spin" />} Save booking settings
          </Button>
        )}
      </div>
    </SectionCard>
  );
}

export function QueueScreen({ businessId, perms }: ModuleProps) {
  const write = has(perms, "queue.manage");
  const qc = useQueryClient();
  const { data, error, refetch } = useQuery({
    queryKey: ["queue", businessId],
    refetchInterval: 10_000,
    queryFn: async () => {
      const today = dayStr(new Date());
      const [c, t] = await Promise.all([
        db.from("queue_counters").select("*").eq("business_id", businessId).order("name"),
        db
          .from("queue_tokens")
          .select("*")
          .eq("business_id", businessId)
          .gte("token_date", dayStr(new Date(Date.now() - 86_400_000)))
          .order("token_no"),
      ]);
      if (c.error) throw c.error;
      if (t.error) throw t.error;
      return {
        counters: (c.data ?? []) as Row[],
        tokens: ((t.data ?? []) as Row[]).filter(
          (x) => String(x["token_date"]) >= today || x["status"] === "waiting",
        ),
      };
    },
  });
  const [busy, setBusy] = useState<string | null>(null);

  function syncQueue() {
    void qc.invalidateQueries({ queryKey: ["queue", businessId] });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
    void qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] });
  }

  async function next(counter: string) {
    setBusy(counter);
    const { data: disp, error } = await db.rpc("call_next_token", { _counter: counter });
    setBusy(null);
    if (error) toast.error(errorMessage(error));
    else toast.success(disp ? `Calling ${disp}` : "No one waiting");
    syncQueue();
  }

  async function setTokenStatus(id: string, status: "done" | "skipped") {
    const { error } = await db
      .from("queue_tokens")
      .update({ status })
      .eq("id", id)
      .eq("business_id", businessId);
    if (error) toast.error(errorMessage(error));
    else syncQueue();
  }

  return (
    <div className="grid gap-4">
      <SectionCard
        title="Queue tokens"
        description="Customers scan the QR or open the link to take a token. Put the token screen on a TV."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
              <RefreshCw className="size-3.5" /> Refresh
            </Button>
            <Button asChild size="sm" variant="glass">
              <a href={`/queue/${businessId}`} target="_blank" rel="noreferrer">
                <ExternalLink /> Take-a-token page
              </a>
            </Button>
            <Button asChild size="sm" variant="glass">
              <a href={`/queue/${businessId}/board`} target="_blank" rel="noreferrer">
                <ExternalLink /> Token screen
              </a>
            </Button>
          </div>
        }
      >
        {error ? (
          <div
            role="alert"
            className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-4 text-sm"
          >
            <span>{errorMessage(error)}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
              Retry
            </Button>
          </div>
        ) : !data ? (
          <div className="h-24 animate-pulse rounded-xl bg-secondary/40" />
        ) : data.counters.length === 0 ? (
          <p className="text-sm text-muted-foreground">Add a counter below to start.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {data.counters
              .filter((c) => c["active"])
              .map((c) => {
                const mine = data.tokens.filter((t) => t["counter_id"] === c.id);
                const now = mine.filter((t) => t["status"] === "called").at(-1);
                const waiting = mine.filter((t) => t["status"] === "waiting");
                return (
                  <div
                    key={c.id}
                    className="min-w-0 overflow-hidden rounded-2xl border border-border p-4"
                  >
                    <div className="flex min-w-0 items-center justify-between gap-2">
                      <p className="min-w-0 flex-1 truncate font-semibold">{String(c["name"])}</p>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {waiting.length} waiting
                      </span>
                    </div>
                    <p className="my-3 text-center font-mono text-4xl font-bold">
                      {now ? String(now["display"]) : "—"}
                    </p>
                    {write && (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          className="flex-1"
                          variant="hero"
                          disabled={busy === c.id}
                          onClick={() => void next(c.id)}
                        >
                          {busy === c.id ? <Loader2 className="animate-spin" /> : <Megaphone />} Call
                          next
                        </Button>
                        {now && (
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => void setTokenStatus(now.id, "done")}
                          >
                            <CheckCircle2 className="size-4" /> Mark served
                          </Button>
                        )}
                      </div>
                    )}
                    {waiting.length > 0 && (
                      <ul className="mt-3 grid min-w-0 gap-1 text-sm">
                        {waiting.slice(0, 8).map((t) => (
                          <li key={t.id} className="flex min-w-0 items-center justify-between gap-2">
                            <span className="shrink-0 font-mono">{String(t["display"])}</span>
                            <span className="min-w-0 flex-1 truncate text-muted-foreground">
                              {String(t["name"] || "")}
                            </span>
                            {write && (
                              <Button
                                type="button"
                                className="shrink-0"
                                size="icon"
                                variant="ghost"
                                aria-label={`Skip ${String(t["display"])}`}
                                onClick={() => void setTokenStatus(t.id, "skipped")}
                              >
                                <SkipForward />
                              </Button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
          </div>
        )}
      </SectionCard>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="Tokens today"
          value={data?.tokens.filter((t) => String(t["token_date"]) === dayStr(new Date())).length ?? 0}
        />
        <Stat
          label="Served today"
          value={data?.tokens.filter((t) => t["status"] === "done").length ?? 0}
        />
      </div>
      <RecordTable
        businessId={businessId}
        table="queue_counters"
        title="Counters"
        description="Each counter has its own token series (A001, B001…), restarting every day."
        canWrite={write}
        order={{ column: "name", ascending: true }}
        queryKey={["records", "queue_counters", businessId]}
        headerActions={
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              void qc.invalidateQueries({ queryKey: ["records", "queue_counters", businessId] });
              void refetch();
            }}
          >
            <RefreshCw className="size-3.5" /> Refresh
          </Button>
        }
        onChanged={syncQueue}
        fields={[
          {
            key: "name",
            label: "Counter name",
            required: true,
            list: true,
            placeholder: "e.g. Billing",
          },
          { key: "prefix", label: "Token letter(s)", required: true, list: true, default: "A", max: 3 },
          {
            key: "branch_id",
            label: "Branch",
            type: "ref",
            ref: { table: "branches", label: "name" },
            list: true,
          },
          { key: "active", label: "Open", type: "bool", default: true, list: true },
        ]}
        transform={(v) =>
          /^[A-Z]{1,3}$/.test(String(v["prefix"]).toUpperCase())
            ? { ...v, prefix: String(v["prefix"]).toUpperCase() }
            : "Token letters must be 1–3 letters A–Z"
        }
      />
    </div>
  );
}

/** Blocked periods and special days: close tonight, a private event, holiday hours or a bigger capacity on one date. */
export function BookingCalendarRulesScreen({ businessId, perms }: ModuleProps) {
  const write = has(perms, "bookings.manage");
  const qc = useQueryClient();
  const syncRules = () => {
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
    void qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] });
  };
  return (
    <div className="grid gap-4">
      <RecordTable
        businessId={businessId}
        table="booking_blocks"
        title="Blocked times"
        description="Nobody can book during these times. Existing bookings are kept."
        canWrite={write}
        order={{ column: "starts_at" }}
        addLabel="Block time"
        headerActions={
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              void qc.invalidateQueries({
                queryKey: ["records", "booking_blocks", businessId, null],
              })
            }
          >
            <RefreshCw className="size-3.5" /> Refresh
          </Button>
        }
        onChanged={syncRules}
        fields={[
          { key: "starts_at", label: "From", type: "datetime", required: true, list: true },
          { key: "ends_at", label: "Until", type: "datetime", required: true, list: true },
          { key: "reason", label: "Reason (private)", list: true },
        ]}
        transform={(v) =>
          Date.parse(String(v["ends_at"])) <= Date.parse(String(v["starts_at"]))
            ? "The end must be after the start"
            : v
        }
      />
      <RecordTable
        businessId={businessId}
        table="booking_special_days"
        title="Special days"
        description="Different hours, a different guest capacity, or closed — for one date."
        canWrite={write}
        order={{ column: "day" }}
        addLabel="Add special day"
        headerActions={
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              void qc.invalidateQueries({
                queryKey: ["records", "booking_special_days", businessId, null],
              })
            }
          >
            <RefreshCw className="size-3.5" /> Refresh
          </Button>
        }
        onChanged={syncRules}
        fields={[
          { key: "day", label: "Date", type: "date", required: true, list: true },
          { key: "closed", label: "Closed all day", type: "bool", default: false, list: true },
          {
            key: "open_time",
            label: "Opens (HH:MM)",
            list: true,
            help: "Leave empty to keep normal hours",
          },
          { key: "close_time", label: "Closes (HH:MM)", list: true },
          { key: "capacity", label: "Guest capacity that day", type: "number", list: true },
          { key: "note", label: "Note" },
        ]}
        transform={(v) => {
          const ok = (x: unknown) => x == null || x === "" || /^\d{2}:\d{2}$/.test(String(x));
          if (!ok(v["open_time"]) || !ok(v["close_time"])) return "Times must look like 09:30";
          return { ...v, open_time: v["open_time"] || null, close_time: v["close_time"] || null };
        }}
      />
    </div>
  );
}
