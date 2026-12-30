import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Columns3,
  Copy,
  ExternalLink,
  List,
  Loader2,
  Megaphone,
  MessageCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  SkipForward,
  Ticket,
  Users,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SectionCard, SimpleSelect, Stat } from "@/components/manage/shared";
import { RecordTable, opts, type Row } from "@/components/module/RecordTable";
import { ShareLink } from "@/components/operations/ShareLink";
import { copyText } from "@/components/review/copy-text";
import { has, StatusBadge, useBusinessCategoryMeta, useBusinessLocale, type ModuleProps } from "./common";
import { customerWordForContext } from "@/lib/feature-registry";
import { db, errorMessage } from "@/lib/db";
import { emitLiveSync } from "@/lib/live-sync";
import { WEEKDAYS } from "@/lib/people-rules";
import { invitationOrigin } from "@/lib/public-origin";
import { whatsappReminder } from "@/lib/operations";
import { daySlots, localDateYmd, weekdayOf, zonedToUtcIso } from "@/lib/ops-rules";
import { hoursFor, type SpecialDay } from "@/lib/capacity-rules";
import { playNotificationSound, unlockNotificationAudio } from "@/lib/notification-sound";

const APPT_STATUS = opts([
  ["requested", "Requested"],
  ["confirmed", "Confirmed"],
  ["checked_in", "Checked in"],
  ["completed", "Completed"],
  ["cancelled", "Cancelled"],
  ["no_show", "No-show"],
  ["waitlist", "Waitlist"],
]);

function shiftYmd(ymd: string, deltaDays: number): string {
  const ms = Date.parse(`${ymd}T12:00:00Z`);
  if (!Number.isFinite(ms)) return ymd;
  return new Date(ms + deltaDays * 86_400_000).toISOString().slice(0, 10);
}

function formatTimeInTz(iso: string, timeZone: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat([], {
      hour: "2-digit",
      minute: "2-digit",
      timeZone,
    }).format(dt);
  } catch {
    return dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
}

function formatDurationMs(avgMs: number | null): string {
  if (avgMs === null || !Number.isFinite(avgMs)) return "—";
  const mins = avgMs / 60_000;
  if (mins > 0 && mins < 1) return "< 1 min";
  return `${Math.round(mins)} min`;
}

const QUEUE_CHIME_KEY = "rgp:queue-call-chime";

function readQueueChimePref(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(QUEUE_CHIME_KEY) === "1";
  } catch {
    return false;
  }
}

function writeQueueChimePref(on: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(QUEUE_CHIME_KEY, on ? "1" : "0");
  } catch {
    // Private browsing / quota exceeded
  }
}

type ResourceOpt = {
  id: string;
  name: string;
  kind: string;
  staff_id: string | null;
};

export function AppointmentsScreen({ businessId, perms, timezone }: ModuleProps) {
  const write = has(perms, "bookings.manage");
  const locale = useBusinessLocale(businessId);
  const catMeta = useBusinessCategoryMeta(businessId);
  const currency = locale.currency;
  const tz = timezone || locale.timezone || "UTC";
  const todayStr = localDateYmd(new Date(), tz);
  const [day, setDay] = useState(() => localDateYmd(new Date(), timezone || locale.timezone));
  const dayEditedRef = useRef(false);
  const [resourceFilter, setResourceFilter] = useState<string>("all");
  const [viewMode, setViewMode] = useState<"columns" | "timeline">("columns");
  const [quickBookResource, setQuickBookResource] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const qc = useQueryClient();

  useEffect(() => {
    setResourceFilter("all");
    dayEditedRef.current = false;
    setDay(localDateYmd(new Date(), tz));
  }, [businessId, tz]);

  useEffect(() => {
    if (!dayEditedRef.current) {
      setDay(todayStr);
    }
  }, [todayStr]);

  const { data, error, refetch } = useQuery({
    queryKey: ["appt-day", businessId, day, tz],
    queryFn: async () => {
      const startIso = zonedToUtcIso(day, "00:00", tz);
      const endIso = zonedToUtcIso(shiftYmd(day, 1), "00:00", tz);
      const [a, r] = await Promise.all([
        db
          .from("appointments")
          .select("*")
          .eq("business_id", businessId)
          .gte("starts_at", startIso)
          .lt("starts_at", endIso)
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

  function updateDay(next: string) {
    dayEditedRef.current = true;
    setDay(next);
  }

  const shift = (n: number) => updateDay(shiftYmd(day, n));

  const filteredAppts = useMemo(
    () =>
      (data?.appts ?? []).filter((a) => {
        if (resourceFilter === "all") return true;
        if (resourceFilter === "none") return !a["resource_id"];
        return String(a["resource_id"] ?? "") === resourceFilter;
      }),
    [data?.appts, resourceFilter],
  );

  const cols: ResourceOpt[] = useMemo(
    () =>
      [
        ...(data?.res ?? []),
        { id: "", name: "No calendar", kind: "", staff_id: null },
      ].filter((c) => {
        if (resourceFilter === "none") return c.id === "";
        if (resourceFilter !== "all") return c.id === resourceFilter;
        return c.id !== "" || filteredAppts.some((a) => !a["resource_id"]);
      }),
    [data?.res, resourceFilter, filteredAppts],
  );

  const resourceNameMap = useMemo(() => {
    const m = new Map<string, ResourceOpt>();
    for (const r of data?.res ?? []) m.set(r.id, r);
    return m;
  }, [data?.res]);

  async function copyCancelLink(token: string) {
    const url = `${invitationOrigin()}/booking/${token}`;
    if (await copyText(url)) toast.success("Customer cancel link copied");
    else toast.error("Could not copy customer cancel link");
  }

  function renderAppointmentActions(a: Row, compact?: boolean) {
    const statusVal = String(a["status"]);
    const phone = String(a["customer_phone"] ?? "");
    const customerName = String(a["customer_name"] ?? "there");
    const serviceName = String(a["service_name"] ?? "").trim();
    const startLabel = formatTimeInTz(String(a["starts_at"]), tz);
    const cancelToken = typeof a["cancel_token"] === "string" ? a["cancel_token"] : "";
    const waText = `Hi ${customerName}, reminder for your ${serviceName || "appointment"}${locale.businessName ? ` at ${locale.businessName}` : ""} on ${day} at ${startLabel}.`;
    const waUrl = phone
      ? whatsappReminder(phone, waText, locale.country || locale.countryIso)
      : null;

    return (
      <div className="mt-2 flex flex-wrap gap-1">
        {write && statusVal === "requested" && (
          <Button
            type="button"
            size="sm"
            variant="glass"
            onClick={() => void setStatus(a, "confirmed")}
          >
            Confirm
          </Button>
        )}
        {write && ["confirmed", "requested"].includes(statusVal) && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => void setStatus(a, "checked_in")}
          >
            Check in
          </Button>
        )}
        {write && ["confirmed", "checked_in"].includes(statusVal) && (
          <Button
            type="button"
            size="sm"
            variant="glass"
            onClick={() => void setStatus(a, "completed")}
          >
            Done
          </Button>
        )}
        {write && ["confirmed", "requested"].includes(statusVal) && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => void setStatus(a, "no_show")}
          >
            No-show
          </Button>
        )}
        {write && ["requested", "confirmed", "checked_in"].includes(statusVal) && (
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
        {waUrl && (
          <Button type="button" asChild size="sm" variant="ghost">
            <a
              href={waUrl}
              target="_blank"
              rel="noreferrer"
              aria-label={`Send WhatsApp reminder to ${customerName}`}
            >
              <MessageCircle className="size-3.5" aria-hidden />
              {!compact && "WhatsApp"}
            </a>
          </Button>
        )}
        {cancelToken && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-label={`Copy cancel link for ${customerName}`}
            onClick={() => void copyCancelLink(cancelToken)}
          >
            <Copy className="size-3.5" aria-hidden />
            {!compact && "Cancel link"}
          </Button>
        )}
      </div>
    );
  }

  function renderGuestBadge(a: Row) {
    const guests = Number(a["guests"] ?? 1);
    if (!(guests > 1)) return null;
    return (
      <Badge variant="secondary" className="gap-1">
        <Users className="size-3" aria-hidden />
        {guests} guests
      </Badge>
    );
  }

  const calendarResourceWords =
    catMeta.defaultIndustryKey === "salon"
      ? "stylist, chair or therapy room"
      : catMeta.defaultIndustryKey === "clinic"
        ? "doctor, clinician or consultation room"
        : catMeta.defaultIndustryKey === "gym"
          ? "trainer, studio or coach"
          : catMeta.defaultIndustryKey === "automobile"
            ? "service advisor, technician or bay"
            : "staff member, room or resource";

  return (
    <div className="grid gap-4">
      <SectionCard
        title="Day calendar"
        description={`Appointments for the chosen day (${tz}), one column per ${calendarResourceWords}.`}
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <div
              role="group"
              aria-label="Calendar view mode"
              className="inline-flex rounded-md border border-border bg-background p-0.5"
            >
              <Button
                type="button"
                size="sm"
                variant={viewMode === "columns" ? "secondary" : "ghost"}
                className="min-h-7 px-2 text-xs"
                aria-pressed={viewMode === "columns"}
                onClick={() => setViewMode("columns")}
              >
                <Columns3 className="size-3.5" aria-hidden /> Columns
              </Button>
              <Button
                type="button"
                size="sm"
                variant={viewMode === "timeline" ? "secondary" : "ghost"}
                className="min-h-7 px-2 text-xs"
                aria-pressed={viewMode === "timeline"}
                onClick={() => setViewMode("timeline")}
              >
                <List className="size-3.5" aria-hidden /> Timeline
              </Button>
            </div>
            <select
              aria-label="Filter by resource or staff calendar"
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
              onChange={(e) => updateDay(e.target.value)}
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
            <Button
              type="button"
              size="sm"
              variant={day === todayStr ? "secondary" : "outline"}
              disabled={day === todayStr}
              onClick={() => updateDay(todayStr)}
            >
              <Calendar className="size-3.5" aria-hidden /> Today
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
              <RefreshCw className="size-3.5" aria-hidden /> Refresh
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
        ) : viewMode === "timeline" ? (
          filteredAppts.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-6 text-center text-sm text-muted-foreground">
              <p>
                {data.appts.length === 0
                  ? "No appointments on this day."
                  : "No appointments match this calendar filter."}
              </p>
              {write && (
                <Button
                  type="button"
                  size="sm"
                  variant="glass"
                  onClick={() =>
                    setQuickBookResource({
                      id: resourceFilter !== "all" && resourceFilter !== "none" ? resourceFilter : "",
                      name:
                        resourceFilter !== "all" && resourceFilter !== "none"
                          ? (resourceNameMap.get(resourceFilter)?.name ?? "Calendar")
                          : "Appointment",
                    })
                  }
                >
                  <Plus className="size-3.5" aria-hidden /> Quick book
                </Button>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-border rounded-xl border border-border">
              {filteredAppts.map((a) => {
                const statusVal = String(a["status"]);
                const resId = String(a["resource_id"] ?? "");
                const res = resId ? resourceNameMap.get(resId) : undefined;
                return (
                  <li
                    key={a.id}
                    className="flex flex-col gap-2 px-4 py-3 text-sm sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 font-medium tabular-nums">
                          <Clock className="size-3.5 text-muted-foreground" aria-hidden />
                          {formatTimeInTz(String(a["starts_at"]), tz)}–
                          {formatTimeInTz(String(a["ends_at"]), tz)}
                        </span>
                        <span className="font-medium">
                          {String(a["customer_name"])}
                          {a["customer_phone"] ? ` · ${String(a["customer_phone"])}` : ""}
                        </span>
                        <StatusBadge value={statusVal} />
                        {renderGuestBadge(a)}
                        <Badge variant="outline">
                          {res ? `${res.name}${res.kind ? ` · ${res.kind}` : ""}` : "No calendar"}
                        </Badge>
                        {a["source"] === "online" && (
                          <span className="text-[11px] text-muted-foreground">online</span>
                        )}
                      </div>
                      {Boolean(a["service_name"]) && (
                        <p className="text-xs text-muted-foreground">
                          {String(a["service_name"] || "")}
                        </p>
                      )}
                    </div>
                    <div className="shrink-0">{renderAppointmentActions(a)}</div>
                  </li>
                );
              })}
            </ul>
          )
        ) : cols.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-6 text-center text-sm text-muted-foreground">
            <p>
              {data.appts.length === 0
                ? "No appointments on this day."
                : "No appointments match this calendar filter."}
            </p>
            {write && (
              <Button
                type="button"
                size="sm"
                variant="glass"
                onClick={() => setQuickBookResource({ id: "", name: "Appointment" })}
              >
                <Plus className="size-3.5" aria-hidden /> Quick book
              </Button>
            )}
          </div>
        ) : (
          <div
            className="grid gap-3"
            style={{
              gridTemplateColumns: `repeat(${Math.max(1, cols.length)}, minmax(220px, 1fr))`,
              overflowX: "auto",
            }}
          >
            {cols.map((c) => {
              const colAppts = filteredAppts.filter((a) => String(a["resource_id"] ?? "") === c.id);
              return (
                <div key={c.id || "none"} className="grid content-start gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="min-w-0 truncate text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {c.name}
                      {c.kind ? ` · ${c.kind}` : ""}
                    </p>
                    {write && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="min-h-7 shrink-0 px-2 text-xs"
                        aria-label={`Quick book for ${c.name}`}
                        onClick={() => setQuickBookResource({ id: c.id, name: c.name })}
                      >
                        <Plus className="size-3" aria-hidden /> Quick book
                      </Button>
                    )}
                  </div>
                  {colAppts.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
                      No appointments
                    </div>
                  ) : (
                    colAppts.map((a) => {
                      const statusVal = String(a["status"]);
                      return (
                        <div
                          key={a.id}
                          className="rounded-xl border border-border bg-card p-2.5 text-sm"
                        >
                          <p className="font-medium tabular-nums">
                            {formatTimeInTz(String(a["starts_at"]), tz)}–
                            {formatTimeInTz(String(a["ends_at"]), tz)}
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
                            {renderGuestBadge(a)}
                            <Badge variant="outline">
                              {c.name}
                              {c.kind ? ` · ${c.kind}` : ""}
                            </Badge>
                            {a["source"] === "online" && (
                              <span className="text-[11px] text-muted-foreground">online</span>
                            )}
                          </div>
                          {renderAppointmentActions(a)}
                        </div>
                      );
                    })
                  )}
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>
      {quickBookResource && (
        <QuickBookDialog
          businessId={businessId}
          day={day}
          timezone={tz}
          resources={data?.res ?? []}
          initialResourceId={quickBookResource.id}
          onClose={() => setQuickBookResource(null)}
          onSaved={syncCalendarAndPulse}
        />
      )}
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
            <RefreshCw className="size-3.5" aria-hidden /> Refresh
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

function QuickBookDialog({
  businessId,
  day,
  timezone,
  resources,
  initialResourceId,
  onClose,
  onSaved,
}: {
  businessId: string;
  day: string;
  timezone: string;
  resources: ResourceOpt[];
  initialResourceId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const catMeta = useBusinessCategoryMeta(businessId);
  const custWord = customerWordForContext({
    businessType: catMeta.businessType,
    industryCategory: catMeta.industryCategory,
  }).one;
  const servicePlaceholder =
    catMeta.defaultIndustryKey === "salon"
      ? "e.g. Haircut, Facial, Bridal trial"
      : catMeta.defaultIndustryKey === "clinic"
        ? "e.g. General consultation, Dental checkup"
        : catMeta.defaultIndustryKey === "automobile"
          ? "e.g. Periodic service, Brake check"
          : catMeta.defaultIndustryKey === "gym"
            ? "e.g. PT assessment, Trial class"
            : catMeta.businessType === "photography_videography"
              ? "e.g. Portrait shoot, Pre-wedding slot"
              : "e.g. Consultation, Standard service";
  const settingsQ = useQuery({
    queryKey: ["booking-settings-quick", businessId],
    queryFn: async () => {
      const { data, error } = await db
        .from("booking_settings")
        .select("slot_minutes, services")
        .eq("business_id", businessId)
        .maybeSingle();
      if (error) throw error;
      return (data as {
        slot_minutes?: number;
        services?: { name: string; minutes: number; price: number }[];
      } | null) ?? null;
    },
  });

  const [f, setF] = useState({
    resourceId: initialResourceId,
    date: day,
    startTime: "10:00",
    durationMinutes: "30",
    customerName: "",
    customerPhone: "",
    serviceName: "",
    guests: "1",
    status: "confirmed",
    notes: "",
  });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const sm = settingsQ.data?.slot_minutes;
    if (sm && sm > 0) {
      setF((prev) => ({ ...prev, durationMinutes: String(sm) }));
    }
  }, [settingsQ.data?.slot_minutes]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!f.customerName.trim()) {
      toast.error("Customer name is required");
      return;
    }
    if (!/^\d{2}:\d{2}$/.test(f.startTime)) {
      toast.error("Choose a valid start time");
      return;
    }
    const dur = Math.max(5, Math.min(720, Math.round(Number(f.durationMinutes) || 30)));
    const guests = Math.max(1, Math.round(Number(f.guests) || 1));
    const startsAt = zonedToUtcIso(f.date, f.startTime, timezone);
    const endsAt = new Date(Date.parse(startsAt) + dur * 60_000).toISOString();
    setBusy(true);
    const { error } = await db.from("appointments").insert({
      business_id: businessId,
      resource_id: f.resourceId || null,
      starts_at: startsAt,
      ends_at: endsAt,
      customer_name: f.customerName.trim(),
      customer_phone: f.customerPhone.trim(),
      service_name: f.serviceName.trim(),
      guests,
      status: f.status,
      source: "manual",
      notes: f.notes.trim(),
    });
    setBusy(false);
    if (error) {
      toast.error(errorMessage(error));
      return;
    }
    toast.success("Appointment booked");
    onSaved();
    onClose();
  }

  const services = settingsQ.data?.services ?? [];

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Quick book appointment</DialogTitle>
          <DialogDescription>
            Book directly into a calendar for {day} ({timezone}).
          </DialogDescription>
        </DialogHeader>
        <form id="quick-book-form" onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <SimpleSelect
            id="qb-res"
            label="Calendar"
            value={f.resourceId || "__none__"}
            onChange={(val) => setF({ ...f, resourceId: val === "__none__" ? "" : val })}
            options={[
              { value: "__none__", label: "No specific calendar" },
              ...resources.map((r) => ({
                value: r.id,
                label: r.kind ? `${r.name} · ${r.kind}` : r.name,
              })),
            ]}
          />
          <div className="grid gap-1.5">
            <Label htmlFor="qb-date">Date</Label>
            <Input
              id="qb-date"
              type="date"
              required
              value={f.date}
              onChange={(e) => setF({ ...f, date: e.target.value })}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="qb-time">Start time</Label>
            <Input
              id="qb-time"
              type="time"
              required
              value={f.startTime}
              onChange={(e) => setF({ ...f, startTime: e.target.value })}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="qb-dur">Duration (minutes)</Label>
            <Input
              id="qb-dur"
              inputMode="numeric"
              value={f.durationMinutes}
              onChange={(e) => setF({ ...f, durationMinutes: e.target.value })}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="qb-name">{custWord} name *</Label>
            <Input
              id="qb-name"
              required
              maxLength={120}
              value={f.customerName}
              onChange={(e) => setF({ ...f, customerName: e.target.value })}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="qb-phone">Phone</Label>
            <Input
              id="qb-phone"
              type="tel"
              maxLength={30}
              value={f.customerPhone}
              onChange={(e) => setF({ ...f, customerPhone: e.target.value })}
            />
          </div>
          {services.length > 0 && (
            <SimpleSelect
              id="qb-svc-pick"
              label="Preset service"
              className="sm:col-span-2"
              value={services.some((s) => s.name === f.serviceName) ? f.serviceName : "__custom__"}
              onChange={(val) => {
                if (val === "__custom__") return;
                const svc = services.find((s) => s.name === val);
                setF({
                  ...f,
                  serviceName: val,
                  durationMinutes: svc ? String(svc.minutes || 30) : f.durationMinutes,
                });
              }}
              options={[
                { value: "__custom__", label: "Custom service" },
                ...services
                  .filter((s) => s.name.trim())
                  .map((s) => ({ value: s.name, label: `${s.name} (${s.minutes} min)` })),
              ]}
            />
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="qb-svc">Service</Label>
            <Input
              id="qb-svc"
              maxLength={160}
              placeholder={servicePlaceholder}
              value={f.serviceName}
              onChange={(e) => setF({ ...f, serviceName: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="grid gap-1.5">
              <Label htmlFor="qb-guests">Guests</Label>
              <Input
                id="qb-guests"
                inputMode="numeric"
                value={f.guests}
                onChange={(e) => setF({ ...f, guests: e.target.value })}
              />
            </div>
            <SimpleSelect
              id="qb-status"
              label="Status"
              value={f.status}
              onChange={(val) => setF({ ...f, status: val })}
              options={opts([
                ["confirmed", "Confirmed"],
                ["requested", "Requested"],
              ])}
            />
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="qb-notes">Notes</Label>
            <Textarea
              id="qb-notes"
              rows={2}
              maxLength={500}
              value={f.notes}
              onChange={(e) => setF({ ...f, notes: e.target.value })}
            />
          </div>
        </form>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="quick-book-form" variant="hero" disabled={busy}>
            {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Plus aria-hidden />} Book
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
          <RefreshCw className="size-3.5" aria-hidden /> Refresh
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

export function BookingSettingsScreen({ businessId, perms, timezone }: ModuleProps) {
  const owner = perms.all;
  const locale = useBusinessLocale(businessId);
  const tz = timezone || locale.timezone || "UTC";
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
  const specialDaysQ = useQuery({
    queryKey: ["booking-special-days-preview", businessId],
    queryFn: async () => {
      const { data: rows, error: e } = await db
        .from("booking_special_days")
        .select("day, closed, open_time, close_time, capacity")
        .eq("business_id", businessId);
      if (e) throw e;
      return ((rows ?? []) as {
        day: string;
        closed: boolean;
        open_time: string | null;
        close_time: string | null;
        capacity: number | null;
      }[]).map<SpecialDay>((r) => ({
        day: r.day,
        closed: r.closed,
        open: r.open_time,
        close: r.close_time,
        capacity: r.capacity,
      }));
    },
  });
  const [slotTime, setSlotTime] = useState({ time: "12:00", guests: "" });
  const [s, setS] = useState<Settings | null>(null);
  useEffect(() => {
    setS(null);
  }, [businessId]);
  const v = s ?? data ?? null;
  const [busy, setBusy] = useState(false);

  const todayYmd = localDateYmd(new Date(), tz);
  const tomorrowYmd = shiftYmd(todayYmd, 1);

  const slotPreview = useMemo(() => {
    if (!v) return { today: { hrs: null as [string, string] | null, slots: [] as string[] }, tomorrow: { hrs: null as [string, string] | null, slots: [] as string[] } };
    const specialDays = specialDaysQ.data ?? [];
    const todayHrs = hoursFor(
      { open_hours: v.open_hours, special_days: specialDays },
      todayYmd,
      weekdayOf(todayYmd),
    );
    const tomorrowHrs = hoursFor(
      { open_hours: v.open_hours, special_days: specialDays },
      tomorrowYmd,
      weekdayOf(tomorrowYmd),
    );
    return {
      today: { hrs: todayHrs, slots: daySlots(todayHrs, v.slot_minutes) },
      tomorrow: { hrs: tomorrowHrs, slots: daySlots(tomorrowHrs, v.slot_minutes) },
    };
  }, [v, specialDaysQ.data, todayYmd, tomorrowYmd]);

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
  return (
    <SectionCard
      title="Online booking page"
      description="Customers pick a service and a free time. They only ever see free and busy times, never other people's names."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
            <RefreshCw className="size-3.5" aria-hidden /> Refresh
          </Button>
          <Button asChild size="sm" variant="glass">
            <a href={`/book/${businessId}`} target="_blank" rel="noreferrer">
              <ExternalLink aria-hidden /> Open page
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
        <ShareLink path={`/book/${businessId}`} label="Booking link" fileName={`book-${businessId}`} />
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="grid gap-1.5">
            <Label htmlFor="bs-slot">Slot length (minutes)</Label>
            <Input
              id="bs-slot"
              inputMode="numeric"
              disabled={!owner}
              value={v.slot_minutes}
              onChange={(e) => set({ slot_minutes: Number(e.target.value) || 30 })}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="bs-days">Bookable days ahead</Label>
            <Input
              id="bs-days"
              inputMode="numeric"
              disabled={!owner}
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
                      disabled={!owner}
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
                        disabled={!owner}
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
                        disabled={!owner}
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
        <div className="grid gap-3 rounded-xl border border-border bg-surface-alt/50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium">Preview available slots (Today &amp; Tomorrow)</p>
            <span className="text-xs text-muted-foreground">
              {v.slot_minutes} min intervals · {tz}
            </span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              { label: `Today (${todayYmd})`, data: slotPreview.today },
              { label: `Tomorrow (${tomorrowYmd})`, data: slotPreview.tomorrow },
            ].map((item) => (
              <div key={item.label} className="rounded-lg border border-border bg-card p-3">
                <div className="mb-2 flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-foreground">{item.label}</span>
                  <span className="tabular-nums text-muted-foreground">
                    {item.data.hrs
                      ? `${item.data.hrs[0]} – ${item.data.hrs[1]} · ${item.data.slots.length} slots`
                      : "Closed"}
                  </span>
                </div>
                {item.data.slots.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No slots generated for this day.</p>
                ) : (
                  <div className="flex flex-wrap gap-1">
                    {item.data.slots.slice(0, 18).map((slot) => (
                      <Badge key={slot} variant="outline" className="font-mono text-[11px] tabular-nums">
                        {slot}
                      </Badge>
                    ))}
                    {item.data.slots.length > 18 && (
                      <Badge variant="secondary" className="text-[11px]">
                        +{item.data.slots.length - 18} more
                      </Badge>
                    )}
                  </div>
                )}
              </div>
            ))}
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
                disabled={!owner}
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
                disabled={!owner}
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
                disabled={!owner}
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
                      disabled={!owner}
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
                disabled={!owner}
                value={slotTime.time}
                onChange={(e) => setSlotTime({ ...slotTime, time: e.target.value })}
              />
              <Input
                inputMode="numeric"
                aria-label="Guests at that time"
                className="w-28"
                placeholder="Guests"
                disabled={!owner}
                value={slotTime.guests}
                onChange={(e) => setSlotTime({ ...slotTime, guests: e.target.value })}
              />
              <Button
                type="button"
                size="sm"
                variant="glass"
                disabled={
                  !owner || !slotTime.time || !(Number(slotTime.guests) >= 0) || slotTime.guests === ""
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
                <Plus aria-hidden /> Add limit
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
                  disabled={!owner}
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
                  disabled={!owner}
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
                  disabled={!owner}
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
                  disabled={!owner}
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
              disabled={!owner}
              className="justify-self-start"
              onClick={() =>
                set({ services: [...v.services, { name: "", minutes: v.slot_minutes, price: 0 }] })
              }
            >
              <Plus aria-hidden /> Add service (name · minutes · price)
            </Button>
          </div>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="bs-note">Note shown on the booking page</Label>
          <Textarea
            id="bs-note"
            rows={2}
            maxLength={1000}
            disabled={!owner}
            value={v.note}
            onChange={(e) => set({ note: e.target.value })}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="bs-dep">Deposit note (paid at the business)</Label>
          <Input
            id="bs-dep"
            maxLength={300}
            disabled={!owner}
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
            {busy && <Loader2 className="animate-spin" aria-hidden />} Save booking settings
          </Button>
        )}
      </div>
    </SectionCard>
  );
}

export function QueueScreen({ businessId, perms, timezone }: ModuleProps) {
  const write = has(perms, "queue.manage");
  const locale = useBusinessLocale(businessId);
  const tz = timezone || locale.timezone || "UTC";
  const today = localDateYmd(new Date(), tz);
  const yesterday = shiftYmd(today, -1);
  const qc = useQueryClient();
  const [chimeOn, setChimeOn] = useState<boolean>(() => readQueueChimePref());
  const [walkIn, setWalkIn] = useState<Record<string, { name: string; phone: string }>>({});
  const [issuingCounter, setIssuingCounter] = useState<string | null>(null);
  const [recallingId, setRecallingId] = useState<string | null>(null);

  const { data, error, refetch } = useQuery({
    queryKey: ["queue", businessId, today],
    refetchInterval: 10_000,
    queryFn: async () => {
      const [c, t] = await Promise.all([
        db.from("queue_counters").select("*").eq("business_id", businessId).order("name"),
        db
          .from("queue_tokens")
          .select("*")
          .eq("business_id", businessId)
          .gte("token_date", yesterday)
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

  function toggleChime() {
    const next = !chimeOn;
    setChimeOn(next);
    writeQueueChimePref(next);
    if (next) {
      void unlockNotificationAudio().then(() =>
        playNotificationSound("notification", { force: true }),
      );
    }
  }

  async function next(counter: string) {
    setBusy(counter);
    const { data: disp, error } = await db.rpc("call_next_token", { _counter: counter });
    setBusy(null);
    if (error) toast.error(errorMessage(error));
    else {
      toast.success(disp ? `Calling ${disp}` : "No one waiting");
      if (disp && chimeOn) {
        void playNotificationSound("notification", { force: true });
      }
    }
    syncQueue();
  }

  async function recallToken(row: Row) {
    setRecallingId(row.id);
    const { error } = await db
      .from("queue_tokens")
      .update({ called_at: new Date().toISOString() })
      .eq("id", row.id)
      .eq("business_id", businessId);
    setRecallingId(null);
    if (error) {
      toast.error(errorMessage(error));
      return;
    }
    if (chimeOn) {
      void playNotificationSound("notification", { force: true });
    }
    toast.success(`Recalling ${String(row["display"])}`);
    syncQueue();
  }

  async function setTokenStatus(id: string, status: "done" | "skipped") {
    const patch =
      status === "done" ? { status, done_at: new Date().toISOString() } : { status };
    const { error } = await db
      .from("queue_tokens")
      .update(patch)
      .eq("id", id)
      .eq("business_id", businessId);
    if (error) toast.error(errorMessage(error));
    else syncQueue();
  }

  async function issueWalkInToken(counter: Row) {
    const entry = walkIn[counter.id] ?? { name: "", phone: "" };
    setIssuingCounter(counter.id);
    try {
      const rpcRes = await db.rpc("take_queue_token", {
        _business_id: businessId,
        _counter: counter.id,
        _name: entry.name.trim(),
        _phone: entry.phone.trim(),
      });
      if (!rpcRes.error && rpcRes.data) {
        const res = rpcRes.data as { token: string; ahead: number; counter: string };
        toast.success(`Issued token ${res.token} (${res.ahead} ahead)`);
        setWalkIn((prev) => ({ ...prev, [counter.id]: { name: "", phone: "" } }));
        syncQueue();
        return;
      }
      const msg = errorMessage(rpcRes.error);
      const canFallbackInsert =
        msg.toLowerCase().includes("not open") || msg.toLowerCase().includes("too many tokens");
      if (!canFallbackInsert) {
        toast.error(msg);
        return;
      }
      const latest = await db
        .from("queue_tokens")
        .select("token_no")
        .eq("business_id", businessId)
        .eq("counter_id", counter.id)
        .eq("token_date", today)
        .order("token_no", { ascending: false })
        .limit(1);
      if (latest.error) {
        toast.error(errorMessage(latest.error));
        return;
      }
      const maxNo = Number(
        (latest.data?.[0] as { token_no?: number } | undefined)?.token_no ?? 0,
      );
      const nextNo = maxNo + 1;
      const prefix = String(counter["prefix"] ?? "A").toUpperCase() || "A";
      const display = `${prefix}${String(nextNo).padStart(3, "0")}`;
      const ins = await db.from("queue_tokens").insert({
        business_id: businessId,
        counter_id: counter.id,
        token_date: today,
        token_no: nextNo,
        display,
        name: entry.name.trim(),
        phone: entry.phone.trim(),
        status: "waiting",
      });
      if (ins.error) {
        toast.error(errorMessage(ins.error));
        return;
      }
      toast.success(`Issued walk-in token ${display}`);
      setWalkIn((prev) => ({ ...prev, [counter.id]: { name: "", phone: "" } }));
      syncQueue();
    } finally {
      setIssuingCounter(null);
    }
  }

  const queueMetrics = useMemo(() => {
    const todayTokens = (data?.tokens ?? []).filter((t) => String(t["token_date"]) === today);
    const waitSamples: number[] = [];
    const serviceSamples: number[] = [];
    for (const t of todayTokens) {
      const createdMs = Date.parse(String(t["created_at"] ?? ""));
      const calledMs = t["called_at"] ? Date.parse(String(t["called_at"])) : Number.NaN;
      const doneMs = t["done_at"] ? Date.parse(String(t["done_at"])) : Number.NaN;
      if (Number.isFinite(createdMs) && Number.isFinite(calledMs) && calledMs >= createdMs) {
        waitSamples.push(calledMs - createdMs);
      }
      if (Number.isFinite(calledMs) && Number.isFinite(doneMs) && doneMs >= calledMs) {
        serviceSamples.push(doneMs - calledMs);
      }
    }
    const avgWaitMs = waitSamples.length
      ? waitSamples.reduce((a, b) => a + b, 0) / waitSamples.length
      : null;
    const avgServiceMs = serviceSamples.length
      ? serviceSamples.reduce((a, b) => a + b, 0) / serviceSamples.length
      : null;
    return {
      totalToday: todayTokens.length,
      servedToday: todayTokens.filter((t) => t["status"] === "done").length,
      avgWaitMs,
      waitSampleCount: waitSamples.length,
      avgServiceMs,
      serviceSampleCount: serviceSamples.length,
    };
  }, [data?.tokens, today]);

  return (
    <div className="grid gap-4">
      <SectionCard
        title="Queue tokens"
        description="Customers scan the QR or open the link to take a token. Put the token screen on a TV."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant={chimeOn ? "secondary" : "outline"}
              aria-pressed={chimeOn}
              onClick={toggleChime}
            >
              {chimeOn ? (
                <Volume2 className="size-3.5 text-primary" aria-hidden />
              ) : (
                <VolumeX className="size-3.5" aria-hidden />
              )}
              Call chime {chimeOn ? "on" : "off"}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
              <RefreshCw className="size-3.5" aria-hidden /> Refresh
            </Button>
            <Button asChild size="sm" variant="glass">
              <a href={`/queue/${businessId}`} target="_blank" rel="noreferrer">
                <ExternalLink aria-hidden /> Take-a-token page
              </a>
            </Button>
            <Button asChild size="sm" variant="glass">
              <a href={`/queue/${businessId}/board`} target="_blank" rel="noreferrer">
                <ExternalLink aria-hidden /> Token screen
              </a>
            </Button>
          </div>
        }
      >
        <div className="mb-4">
          <ShareLink
            path={`/queue/${businessId}`}
            label="Take-a-token link"
            fileName={`queue-${businessId}`}
          />
        </div>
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
                const entry = walkIn[c.id] ?? { name: "", phone: "" };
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
                          className="min-w-[7.5rem] flex-1"
                          variant="hero"
                          disabled={busy === c.id}
                          onClick={() => void next(c.id)}
                        >
                          {busy === c.id ? (
                            <Loader2 className="animate-spin" aria-hidden />
                          ) : (
                            <Megaphone aria-hidden />
                          )}{" "}
                          Call next
                        </Button>
                        {now && (
                          <>
                            <Button
                              type="button"
                              variant="outline"
                              disabled={recallingId === now.id}
                              onClick={() => void recallToken(now)}
                            >
                              {recallingId === now.id ? (
                                <Loader2 className="size-4 animate-spin" aria-hidden />
                              ) : (
                                <RotateCcw className="size-4" aria-hidden />
                              )}{" "}
                              Recall
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => void setTokenStatus(now.id, "done")}
                            >
                              <CheckCircle2 className="size-4" aria-hidden /> Mark served
                            </Button>
                          </>
                        )}
                      </div>
                    )}
                    {write && (
                      <form
                        className="mt-3 flex flex-wrap items-center gap-1.5 rounded-xl border border-border/70 bg-surface-alt/60 p-2"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void issueWalkInToken(c);
                        }}
                      >
                        <Input
                          aria-label={`Walk-in name for ${String(c["name"])}`}
                          placeholder="Walk-in name (optional)"
                          maxLength={80}
                          className="h-8 min-w-[130px] flex-1 bg-background text-xs"
                          value={entry.name}
                          onChange={(e) =>
                            setWalkIn((prev) => ({
                              ...prev,
                              [c.id]: { ...entry, name: e.target.value },
                            }))
                          }
                        />
                        <Input
                          aria-label={`Walk-in phone for ${String(c["name"])}`}
                          placeholder="Mobile (optional)"
                          inputMode="tel"
                          maxLength={30}
                          className="h-8 w-32 bg-background text-xs"
                          value={entry.phone}
                          onChange={(e) =>
                            setWalkIn((prev) => ({
                              ...prev,
                              [c.id]: { ...entry, phone: e.target.value },
                            }))
                          }
                        />
                        <Button
                          type="submit"
                          size="sm"
                          variant="glass"
                          className="min-h-8 text-xs"
                          disabled={issuingCounter === c.id}
                        >
                          {issuingCounter === c.id ? (
                            <Loader2 className="size-3.5 animate-spin" aria-hidden />
                          ) : (
                            <Ticket className="size-3.5" aria-hidden />
                          )}{" "}
                          Issue walk-in token
                        </Button>
                      </form>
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
        <Stat label="Tokens today" value={queueMetrics.totalToday} />
        <Stat label="Served today" value={queueMetrics.servedToday} />
        <Stat
          label="Avg wait time"
          value={formatDurationMs(queueMetrics.avgWaitMs)}
          hint={
            queueMetrics.waitSampleCount > 0
              ? `From ${queueMetrics.waitSampleCount} called tokens`
              : "No called tokens yet"
          }
        />
        <Stat
          label="Avg service duration"
          value={formatDurationMs(queueMetrics.avgServiceMs)}
          hint={
            queueMetrics.serviceSampleCount > 0
              ? `From ${queueMetrics.serviceSampleCount} served tokens`
              : "No served tokens yet"
          }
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
            <RefreshCw className="size-3.5" aria-hidden /> Refresh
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
    void qc.invalidateQueries({ queryKey: ["booking-special-days-preview", businessId] });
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
            <RefreshCw className="size-3.5" aria-hidden /> Refresh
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
            <RefreshCw className="size-3.5" aria-hidden /> Refresh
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
