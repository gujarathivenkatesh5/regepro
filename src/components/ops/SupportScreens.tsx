import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { draftTicketReply } from "@/lib/studio.functions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { downloadCsv, SectionCard, SimpleSelect, Stat } from "@/components/manage/shared";
import {
  cellText,
  opts,
  RecordForm,
  RecordTable,
  useRefOptions,
  type Field,
  type Opt,
  type RefMaps,
  type Row,
} from "@/components/module/RecordTable";
import { has, StatusBadge, type ModuleProps } from "./common";
import { db, errorMessage } from "@/lib/db";
import { readAllPages } from "@/lib/complete-read";
import { emitLiveSync } from "@/lib/live-sync";
import { supabase } from "@/integrations/supabase/client";
import { DEFAULT_SLA, ticketOverdue, type SlaSettings } from "@/lib/ops-rules";
import { invitationOrigin } from "@/lib/public-origin";

const PRIORITY = opts([
  ["low", "Low"],
  ["normal", "Normal"],
  ["high", "High"],
  ["urgent", "Urgent"],
]);
const STATUS = opts([
  ["open", "Open"],
  ["pending", "Waiting on customer"],
  ["resolved", "Resolved"],
  ["closed", "Closed"],
]);
const CHANNEL = opts([
  ["manual", "Manual"],
  ["phone", "Phone"],
  ["email", "Email"],
  ["walk_in", "Walk-in"],
  ["whatsapp", "WhatsApp"],
  ["portal", "Help page"],
  ["web", "Website"],
]);

type QuickTicketFilter = "all" | "unassigned" | "overdue" | "urgent" | "pending";

type CustomFieldDef = {
  key: string;
  label: string;
  field_type: string;
  options: string[];
  required: boolean;
};

type KbArticleOpt = {
  id: string;
  title: string;
  category: string;
  body: string;
};

function toTicketInput(f: Field, v: unknown): string | string[] {
  if (f.type === "images") return Array.isArray(v) ? v.map((x) => String(x)).filter(Boolean) : [];
  if (v === null || v === undefined) return f.type === "ref" || f.type === "select" ? "__none__" : "";
  if (f.type === "tags") return Array.isArray(v) ? v.join(", ") : String(v);
  return String(v);
}

function fromTicketInput(f: Field, s: string | boolean | string[]): unknown {
  if (f.type === "bool") return !!s;
  if (f.type === "images") {
    return Array.isArray(s)
      ? s.map((x) => x.trim()).filter(Boolean)
      : String(s)
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean);
  }
  const str = String(s);
  if (f.type === "ref" || f.type === "select") return str === "__none__" ? null : str;
  if (f.type === "number" || f.type === "money")
    return str.trim() === "" ? (f.required ? 0 : null) : Number(str);
  if (f.type === "date") return str || null;
  if (f.type === "tags")
    return str
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
  return str.trim();
}

function formatDurationMs(absMs: number): string {
  const totalMin = Math.max(0, Math.floor(absMs / 60_000));
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

function slaCountdownInfo(
  dueAt: unknown,
  status: string,
  resolvedAt: unknown,
  nowMs: number,
): { label: string; variant: "destructive" | "warning" | "info" | "secondary" | "success" } | null {
  if (typeof dueAt !== "string" || !dueAt) return null;
  const dueMs = Date.parse(dueAt);
  if (Number.isNaN(dueMs)) return null;

  if (!["open", "pending"].includes(status)) {
    if (typeof resolvedAt === "string" && resolvedAt) {
      const resMs = Date.parse(resolvedAt);
      if (!Number.isNaN(resMs)) {
        return resMs <= dueMs
          ? { label: "SLA met", variant: "success" }
          : { label: "Resolved past SLA", variant: "secondary" };
      }
    }
    return { label: "SLA closed", variant: "secondary" };
  }

  const diff = dueMs - nowMs;
  if (diff < 0) {
    return {
      label: `Overdue by ${formatDurationMs(-diff)}`,
      variant: "destructive",
    };
  }
  return {
    label: `Due in ${formatDurationMs(diff)}`,
    variant: diff <= 3_600_000 ? "warning" : "info",
  };
}

export function TicketsScreen({
  businessId,
  perms,
  myStaffId,
}: ModuleProps & { myStaffId?: string | undefined }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState<Row | null>(null);
  const [editRow, setEditRow] = useState<Row | "new" | null>(null);
  const [q, setQ] = useState("");
  const [quickFilter, setQuickFilter] = useState<QuickTicketFilter>("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [page, setPage] = useState(0);
  const write = has(perms, "support.manage");

  useEffect(() => setPage(0), [q, quickFilter, statusFilter, priorityFilter, businessId]);

  const fields = useMemo<Field[]>(
    () => [
      { key: "number", label: "No.", list: true, form: false },
      {
        key: "subject",
        label: "Subject",
        required: true,
        list: true,
        render: (r) => (
          <span className={ticketOverdue(r as never) ? "font-medium text-destructive" : ""}>
            {String(r["subject"])}
          </span>
        ),
      },
      { key: "name", label: "Customer name", required: true, list: true },
      { key: "phone", label: "Phone", type: "phone" },
      { key: "email", label: "Email", type: "email" },
      {
        key: "customer_id",
        label: "Linked customer",
        type: "ref",
        ref: { table: "customers", label: "name" },
      },
      {
        key: "priority",
        label: "Priority",
        type: "select",
        options: PRIORITY,
        required: true,
        list: true,
        default: "normal",
      },
      {
        key: "status",
        label: "Status",
        type: "select",
        options: STATUS,
        required: true,
        list: true,
        default: "open",
      },
      {
        key: "channel",
        label: "Came in by",
        type: "select",
        options: CHANNEL,
        required: true,
        default: "manual",
      },
      {
        key: "assignee_staff_id",
        label: "Assigned to",
        type: "ref",
        ref: { table: "staff_members", label: "full_name" },
        list: true,
      },
      { key: "due_at", label: "Due", type: "datetime", list: true, form: false },
      { key: "description", label: "Details", type: "textarea" },
    ],
    [],
  );

  const ticketsKey = ["records", "support_tickets", businessId, null];
  const ticketsQ = useQuery({
    queryKey: ticketsKey,
    queryFn: () =>
      readAllPages<Row>((from, to) =>
        db
          .from("support_tickets")
          .select("*")
          .eq("business_id", businessId)
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to),
      ),
  });
  const refSpecs = useMemo(
    () => fields.flatMap((f) => (f.type === "ref" && f.ref ? [f.ref] : [])),
    [fields],
  );
  const refs = useRefOptions(businessId, refSpecs);
  const customQ = useQuery({
    queryKey: ["custom_fields", businessId, "support_tickets"],
    queryFn: async () => {
      const { data, error } = await db
        .from("custom_fields")
        .select("key, label, field_type, options, required")
        .eq("business_id", businessId)
        .eq("entity", "support_tickets")
        .order("position");
      if (error) throw new Error(error.message);
      return (data ?? []) as CustomFieldDef[];
    },
  });

  const refMaps: RefMaps = useMemo(() => {
    const m: RefMaps = {};
    for (const f of fields) {
      if (f.type === "ref" && f.ref) {
        m[f.key] = new Map(
          (refs.data?.[`${f.ref.table}.${f.ref.label}`] ?? []).map((o) => [o.value, o.label]),
        );
      }
    }
    return m;
  }, [refs.data, fields]);

  const allTickets = useMemo(() => ticketsQ.data ?? [], [ticketsQ.data]);
  const counts = useMemo(
    () => ({
      all: allTickets.length,
      unassigned: allTickets.filter((r) => !r["assignee_staff_id"]).length,
      overdue: allTickets.filter((r) => ticketOverdue(r as never)).length,
      urgent: allTickets.filter((r) => String(r["priority"] ?? "") === "urgent").length,
      pending: allTickets.filter((r) => String(r["status"] ?? "") === "pending").length,
    }),
    [allTickets],
  );

  const filteredTickets = useMemo(() => {
    const term = q.trim().toLowerCase();
    return allTickets.filter((r) => {
      if (quickFilter === "unassigned" && r["assignee_staff_id"]) return false;
      if (quickFilter === "overdue" && !ticketOverdue(r as never)) return false;
      if (quickFilter === "urgent" && String(r["priority"] ?? "") !== "urgent") return false;
      if (quickFilter === "pending" && String(r["status"] ?? "") !== "pending") return false;
      if (statusFilter !== "all" && String(r["status"] ?? "") !== statusFilter) return false;
      if (priorityFilter !== "all" && String(r["priority"] ?? "") !== priorityFilter) return false;
      if (term) {
        const hit = ["number", "subject", "name", "email", "phone"].some((k) =>
          String(r[k] ?? "")
            .toLowerCase()
            .includes(term),
        );
        if (!hit) return false;
      }
      return true;
    });
  }, [allTickets, quickFilter, statusFilter, priorityFilter, q]);

  const reloadTickets = () => {
    void qc.invalidateQueries({ queryKey: ticketsKey });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
    void qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] });
  };

  if (open) {
    return (
      <TicketDetail
        businessId={businessId}
        perms={perms}
        myStaffId={myStaffId}
        ticket={open}
        onBack={() => setOpen(null)}
      />
    );
  }

  const listFields = fields.filter((f) => f.list);
  const csatRows = allTickets.filter((x) => x["csat"]);
  const avgCsat = csatRows.length
    ? (csatRows.reduce((a, x) => a + Number(x["csat"]), 0) / csatRows.length).toFixed(1)
    : "—";

  const quickPills: { id: QuickTicketFilter; label: string; count: number }[] = [
    { id: "all", label: "All", count: counts.all },
    { id: "unassigned", label: "Unassigned", count: counts.unassigned },
    { id: "overdue", label: "Overdue", count: counts.overdue },
    { id: "urgent", label: "Urgent", count: counts.urgent },
    { id: "pending", label: "Waiting on customer", count: counts.pending },
  ];

  return (
    <div className="grid gap-4">
      <SectionCard
        title="Customer help page"
        description="Customers send requests and read your help articles here. Each ticket gets a private link for replies."
        actions={
          <Button asChild size="sm" variant="glass">
            <a href={`/support/${businessId}`} target="_blank" rel="noreferrer">
              <ExternalLink /> Open help page
            </a>
          </Button>
        }
      >
        <SupportSettings businessId={businessId} owner={perms.all} />
      </SectionCard>

      {ticketsQ.error || refs.error || customQ.error ? (
        <SectionCard title="Tickets">
          <p className="text-sm text-destructive">
            {errorMessage(ticketsQ.error ?? refs.error ?? customQ.error)}
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              void ticketsQ.refetch();
              void refs.refetch();
              void customQ.refetch();
            }}
          >
            Retry
          </Button>
        </SectionCard>
      ) : ticketsQ.isLoading ? (
        <div className="glass h-48 animate-pulse rounded-2xl" />
      ) : (
        <div className="grid min-w-0 gap-4 [&>*]:min-w-0">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat
              label="Open"
              value={allTickets.filter((r) => ["open", "pending"].includes(String(r["status"]))).length}
            />
            <Stat label="Overdue" value={counts.overdue} />
            <Stat
              label="Resolved"
              value={
                allTickets.filter((r) => ["resolved", "closed"].includes(String(r["status"])))
                  .length
              }
            />
            <Stat label="Avg rating" value={avgCsat} />
          </div>

          <SectionCard
            title="Tickets"
            description="Due times follow your response targets. Overdue tickets are flagged."
            actions={
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={ticketsQ.isFetching}
                  aria-label="Refresh Tickets"
                  onClick={reloadTickets}
                >
                  <RefreshCw className={ticketsQ.isFetching ? "animate-spin" : undefined} /> Refresh
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="glass"
                  disabled={!filteredTickets.length}
                  onClick={() =>
                    downloadCsv(
                      `support_tickets_${businessId}.csv`,
                      fields.map((f) => f.label),
                      filteredTickets.map((r) =>
                        fields.map((f) =>
                          f.type === "ref"
                            ? (refMaps[f.key]?.get(String(r[f.key])) ?? "")
                            : Array.isArray(r[f.key])
                              ? (r[f.key] as unknown[]).join("; ")
                              : (r[f.key] ?? ""),
                        ),
                      ),
                    )
                  }
                >
                  CSV
                </Button>
                {write && (
                  <Button
                    type="button"
                    size="sm"
                    variant="hero"
                    onClick={() => setEditRow("new")}
                  >
                    <Plus /> New ticket
                  </Button>
                )}
              </>
            }
          >
            <div className="mb-3 flex flex-wrap gap-1.5">
              {quickPills.map((p) => (
                <Button
                  key={p.id}
                  type="button"
                  size="sm"
                  variant={quickFilter === p.id ? "default" : "outline"}
                  className="rounded-pill"
                  onClick={() => setQuickFilter(p.id)}
                >
                  {p.label}
                  <span className="ml-1 text-xs opacity-80">({p.count})</span>
                </Button>
              ))}
            </div>

            <div className="mb-4 flex flex-wrap gap-2">
              <div className="relative min-w-48 flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  className="pl-9"
                  placeholder="Search ticket no., subject, customer, email or phone"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  aria-label="Search Tickets"
                />
              </div>
              <SimpleSelect
                id="flt-support_tickets-status"
                className="w-44"
                value={statusFilter}
                onChange={setStatusFilter}
                options={[{ value: "all", label: "Any status" }, ...STATUS]}
              />
              <SimpleSelect
                id="flt-support_tickets-priority"
                className="w-44"
                value={priorityFilter}
                onChange={setPriorityFilter}
                options={[{ value: "all", label: "Any priority" }, ...PRIORITY]}
              />
            </div>

            {filteredTickets.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-3 py-8 text-center">
                <p className="text-sm text-muted-foreground">
                  {allTickets.length ? "Nothing matches." : "Nothing here yet."}
                </p>
                {allTickets.length ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setQ("");
                      setQuickFilter("all");
                      setStatusFilter("all");
                      setPriorityFilter("all");
                    }}
                  >
                    Clear filters
                  </Button>
                ) : write ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="hero"
                    onClick={() => setEditRow("new")}
                  >
                    <Plus /> New ticket
                  </Button>
                ) : null}
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full min-w-[600px] text-sm">
                  <thead className="bg-secondary/40 text-left text-xs text-muted-foreground">
                    <tr>
                      {listFields.map((f) => (
                        <th key={f.key} className="px-3 py-2 font-medium">
                          {f.label}
                        </th>
                      ))}
                      <th className="w-px" />
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTickets.slice(page * 50, page * 50 + 50).map((r) => (
                      <tr key={r.id} className="border-t border-border align-top">
                        {listFields.map((f, i) => (
                          <td key={f.key} className="px-3 py-2">
                            {i === 0 ? (
                              <Button
                                type="button"
                                variant="link"
                                className="h-auto p-0 text-left font-medium"
                                onClick={() => setOpen(r)}
                              >
                                {cellText(f, r, refMaps)}
                              </Button>
                            ) : (
                              cellText(f, r, refMaps)
                            )}
                          </td>
                        ))}
                        <td className="whitespace-nowrap px-2 py-1.5 text-right">
                          {write && (
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              aria-label="Edit"
                              onClick={() => setEditRow(r)}
                            >
                              <Pencil />
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {filteredTickets.length > 50 && (
              <div className="mt-3 flex items-center justify-end gap-3 text-sm">
                <Button
                  type="button"
                  variant="outline"
                  disabled={page === 0}
                  onClick={() => setPage((current) => current - 1)}
                >
                  Previous
                </Button>
                <span>
                  Page {page + 1} of {Math.ceil(filteredTickets.length / 50)} ·{" "}
                  {filteredTickets.length} records
                </span>
                <Button
                  type="button"
                  variant="outline"
                  disabled={(page + 1) * 50 >= filteredTickets.length}
                  onClick={() => setPage((current) => current + 1)}
                >
                  Next
                </Button>
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {editRow && (
        <TicketEditorDialog
          businessId={businessId}
          row={editRow === "new" ? null : editRow}
          fields={fields}
          refOptions={refs.data ?? {}}
          custom={customQ.data ?? []}
          canWrite={write}
          onClose={() => setEditRow(null)}
          onSaved={reloadTickets}
        />
      )}

      <RecordTable
        businessId={businessId}
        table="kb_articles"
        title="Help articles"
        description="Published articles appear on your help page and can be inserted directly into ticket replies."
        canWrite={write}
        order={{ column: "position", ascending: true }}
        onChanged={() => void qc.invalidateQueries({ queryKey: ["kb-published", businessId] })}
        stats={(rows) => [
          { label: "Total articles", value: rows.length },
          { label: "Published", value: rows.filter((r) => Boolean(r["published"])).length },
          { label: "Drafts", value: rows.filter((r) => !r["published"]).length },
          {
            label: "Categories",
            value: new Set(
              rows.map((r) => String(r["category"] ?? "").trim()).filter(Boolean),
            ).size,
          },
        ]}
        fields={[
          { key: "title", label: "Question / title", required: true, list: true },
          { key: "category", label: "Category", list: true },
          { key: "published", label: "Published", type: "bool", list: true },
          { key: "position", label: "Order", type: "number", default: 0 },
          { key: "body", label: "Answer", type: "textarea", max: 20000 },
        ]}
      />
    </div>
  );
}

function TicketEditorDialog({
  businessId,
  row,
  fields,
  refOptions,
  custom,
  canWrite,
  onClose,
  onSaved,
}: {
  businessId: string;
  row: Row | null;
  fields: Field[];
  refOptions: Record<string, Opt[]>;
  custom: CustomFieldDef[];
  canWrite: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [values, setValues] = useState<Record<string, string | boolean | string[]>>(() => {
    const v: Record<string, string | boolean | string[]> = {};
    for (const f of fields) {
      const raw = row ? row[f.key] : f.default;
      v[f.key] = f.type === "bool" ? !!raw : toTicketInput(f, raw);
    }
    return v;
  });
  const [cv, setCv] = useState<Record<string, string | boolean>>(
    () => (row?.["custom"] as Record<string, string | boolean>) ?? {},
  );
  const [busy, setBusy] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    const out: Record<string, unknown> = {};
    for (const f of fields) {
      if (f.form === false || f.readOnly) continue;
      const val = fromTicketInput(f, values[f.key] ?? "");
      if (f.required && (val === null || val === "")) {
        toast.error(`${f.label} is required`);
        return;
      }
      out[f.key] = val;
    }
    for (const c of custom) {
      if (c.required && (cv[c.key] === undefined || cv[c.key] === "")) {
        toast.error(`${c.label} is required`);
        return;
      }
    }
    out["custom"] = cv;
    setBusy(true);
    const res = row
      ? await db
          .from("support_tickets")
          .update(out)
          .eq("id", row.id)
          .eq("business_id", businessId)
      : await db.from("support_tickets").insert({ ...out, business_id: businessId });
    setBusy(false);
    if (res.error) {
      toast.error(errorMessage(res.error));
      return;
    }
    toast.success(row ? "Saved" : "Added");
    emitLiveSync({ businessId, domains: ["ops", "calendar"] });
    onSaved();
    onClose();
  }

  async function remove() {
    if (!row || busy || !confirm("Delete this record?")) return;
    setBusy(true);
    const { error } = await db
      .from("support_tickets")
      .delete()
      .eq("id", row.id)
      .eq("business_id", businessId);
    setBusy(false);
    if (error) toast.error(errorMessage(error));
    else {
      toast.success("Deleted");
      emitLiveSync({ businessId, domains: ["ops", "calendar"] });
      onSaved();
      onClose();
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{row ? "Edit — Tickets" : "New ticket — Tickets"}</DialogTitle>
          <DialogDescription>
            Due times follow your response targets. Fields marked * are required.
          </DialogDescription>
        </DialogHeader>
        <form id="rf-support_tickets" onSubmit={save}>
          <RecordForm
            fields={fields}
            values={values}
            onChange={(k, v) => setValues((s) => ({ ...s, [k]: v }))}
            refOptions={refOptions}
            idPrefix="rf-support_tickets"
            businessId={businessId}
            custom={custom}
            customValues={cv}
            onCustomChange={(k, v) => setCv((s) => ({ ...s, [k]: v }))}
          />
        </form>
        <DialogFooter className="gap-2">
          {row && canWrite && (
            <Button
              type="button"
              variant="ghost"
              className="mr-auto text-destructive"
              disabled={busy}
              onClick={remove}
            >
              <Trash2 /> Delete
            </Button>
          )}
          <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="rf-support_tickets" variant="hero" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SupportSettings({ businessId, owner }: { businessId: string; owner: boolean }) {
  const qc = useQueryClient();
  const { data, error, refetch } = useQuery({
    queryKey: ["support-settings", businessId],
    queryFn: async () => {
      const { data: row, error: e } = await db
        .from("support_settings")
        .select("*")
        .eq("business_id", businessId)
        .maybeSingle();
      if (e) throw e;
      return (
        (row as (SlaSettings & { portal_enabled: boolean }) | null) ?? {
          ...DEFAULT_SLA,
          portal_enabled: true,
        }
      );
    },
  });
  const [s, setS] = useState<(SlaSettings & { portal_enabled: boolean }) | null>(null);
  useEffect(() => {
    setS(null);
  }, [businessId]);
  const v = s ?? data;
  if (error)
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-2 text-sm text-destructive"
      >
        <span>{errorMessage(error)}</span>
        <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
          Retry
        </Button>
      </div>
    );
  if (!v) return null;
  async function save() {
    const { error: upErr } = await db
      .from("support_settings")
      .upsert({ business_id: businessId, ...v });
    if (upErr) toast.error(errorMessage(upErr));
    else {
      toast.success("Saved");
      void qc.invalidateQueries({ queryKey: ["support-settings", businessId] });
    }
  }
  const field = (k: keyof SlaSettings, label: string) => (
    <div className="grid gap-1.5">
      <Label htmlFor={`sla-${k}`}>{label}</Label>
      <Input
        id={`sla-${k}`}
        inputMode="numeric"
        disabled={!owner}
        value={v[k]}
        onChange={(e) => setS({ ...v, [k]: Number(e.target.value) || 1 })}
      />
    </div>
  );
  return (
    <div className="grid gap-3">
      <label className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm">
        Help page accepts requests
        <Switch
          className="shrink-0"
          disabled={!owner}
          checked={v.portal_enabled}
          onCheckedChange={(c) => setS({ ...v, portal_enabled: c })}
        />
      </label>
      <p className="text-sm font-medium">Response targets (hours)</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {field("sla_urgent_hours", "Urgent")}
        {field("sla_high_hours", "High")}
        {field("sla_normal_hours", "Normal")}
        {field("sla_low_hours", "Low")}
      </div>
      {owner && (
        <Button
          type="button"
          size="sm"
          variant="glass"
          className="justify-self-start"
          onClick={save}
        >
          Save
        </Button>
      )}
    </div>
  );
}

function TicketDetail({
  businessId,
  perms,
  myStaffId,
  ticket,
  onBack,
}: ModuleProps & { myStaffId?: string | undefined; ticket: Row; onBack: () => void }) {
  const qc = useQueryClient();
  const key = ["ticket", ticket.id];
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: key,
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    queryFn: async () => {
      const [t, m] = await Promise.all([
        db.from("support_tickets").select("*").eq("id", ticket.id).maybeSingle(),
        db.from("ticket_messages").select("*").eq("ticket_id", ticket.id).order("created_at"),
      ]);
      if (t.error) throw t.error;
      if (m.error) throw m.error;
      return { t: (t.data ?? ticket) as Row, msgs: (m.data ?? []) as Row[] };
    },
  });

  const kbQ = useQuery({
    queryKey: ["kb-published", businessId],
    queryFn: async () => {
      const { data: rows, error: kbErr } = await db
        .from("kb_articles")
        .select("id, title, category, body")
        .eq("business_id", businessId)
        .eq("published", true)
        .order("position", { ascending: true })
        .order("title", { ascending: true });
      if (kbErr) throw kbErr;
      return (rows ?? []) as KbArticleOpt[];
    },
  });

  const meQ = useQuery({
    queryKey: ["my-staff-id", businessId],
    enabled: !myStaffId,
    queryFn: async () => {
      const { data: u } = await supabase.auth.getUser();
      const uid = u.user?.id;
      if (!uid) return null;
      const { data: row } = await db
        .from("staff_members")
        .select("id")
        .eq("business_id", businessId)
        .eq("user_id", uid)
        .eq("status", "active")
        .is("deleted_at", null)
        .is("archived_at", null)
        .maybeSingle();
      return (row as { id?: string } | null)?.id ?? null;
    },
  });

  const [body, setBody] = useState("");
  const [internal, setInternal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [kbOpen, setKbOpen] = useState(false);
  const [kbSearch, setKbSearch] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const draft = useServerFn(draftTicketReply);

  const t = data?.t ?? ticket;
  const ticketStatus = String(t["status"] ?? "open");
  const ticketDueAt = t["due_at"];
  const resolvedStaffId = myStaffId ?? meQ.data ?? null;
  const isAssignee = Boolean(resolvedStaffId && t["assignee_staff_id"] === resolvedStaffId);
  const canAct = has(perms, "support.manage") || has(perms, "support.view") || isAssignee;

  useEffect(() => {
    setNowMs(Date.now());
    if (!["open", "pending"].includes(ticketStatus)) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, [ticketStatus, ticketDueAt]);

  const slaBadge = slaCountdownInfo(t["due_at"], ticketStatus, t["resolved_at"], nowMs);

  const filteredKb = useMemo(() => {
    const articles = kbQ.data ?? [];
    const term = kbSearch.trim().toLowerCase();
    if (!term) return articles;
    return articles.filter((a) =>
      `${a.title} ${a.category} ${a.body}`.toLowerCase().includes(term),
    );
  }, [kbQ.data, kbSearch]);

  function insertKbArticle(article: KbArticleOpt) {
    const snippet = [article.title.trim(), article.body.trim()].filter(Boolean).join("\n");
    setBody((prev) => {
      const base = prev.trim();
      const combined = base ? `${base}\n\n${snippet}` : snippet;
      return combined.slice(0, 5000);
    });
    setInternal(false);
    setKbOpen(false);
    setKbSearch("");
    toast.success(`Inserted "${article.title}"`);
  }

  async function aiDraft() {
    setDrafting(true);
    try {
      setBody(await draft({ data: { businessId, ticketId: ticket.id } }));
      setInternal(false);
      toast.success("Draft written — check it before sending");
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setDrafting(false);
  }

  async function send(markResolved = false) {
    const trimmed = body.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      const { error: msgErr } = await db.from("ticket_messages").insert({
        business_id: businessId,
        ticket_id: ticket.id,
        author_kind: "staff",
        author_name: "",
        body: trimmed,
        internal,
      });
      if (msgErr) {
        toast.error(errorMessage(msgErr));
        return;
      }
      if (markResolved) {
        const { error: resErr } = await db
          .from("support_tickets")
          .update({ status: "resolved" })
          .eq("id", ticket.id)
          .eq("business_id", businessId);
        if (resErr) {
          toast.error(`Reply sent, but failed to mark resolved: ${errorMessage(resErr)}`);
        } else {
          toast.success("Reply sent and ticket marked resolved");
        }
      } else {
        toast.success(internal ? "Internal note added" : "Reply sent");
      }
      setBody("");
      void qc.invalidateQueries({ queryKey: key });
      void qc.invalidateQueries({ queryKey: ["records", "support_tickets", businessId] });
      void qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] });
      void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
    } finally {
      setBusy(false);
    }
  }

  async function setField(patch: Record<string, unknown>) {
    const { error: updErr } = await db
      .from("support_tickets")
      .update(patch)
      .eq("id", ticket.id)
      .eq("business_id", businessId);
    if (updErr) toast.error(errorMessage(updErr));
    else {
      void qc.invalidateQueries({ queryKey: key });
      void qc.invalidateQueries({ queryKey: ["records", "support_tickets", businessId] });
      void qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] });
      void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
    }
  }

  const link =
    typeof window !== "undefined"
      ? `${invitationOrigin()}/ticket/${String(t["portal_token"])}`
      : "";

  return (
    <div className="grid gap-4">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft /> All tickets
        </Button>
        <h2 className="min-w-0 break-words font-display text-xl font-bold">
          {[t["number"], t["subject"]].filter(Boolean).map(String).join(" · ") || "Ticket"}
        </h2>
        <StatusBadge value={ticketStatus} />
        {slaBadge && (
          <Badge variant={slaBadge.variant} className="tabular-nums">
            <Clock className="mr-1 size-3" />
            {slaBadge.label}
          </Badge>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-sm"
        >
          <span>{errorMessage(error)}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
            Retry
          </Button>
        </div>
      )}

      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
        <SectionCard
          title="Conversation"
          actions={
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>Auto-refreshes every 15s</span>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="Refresh conversation"
                disabled={isFetching}
                onClick={() => void refetch()}
              >
                <RefreshCw className={isFetching ? "animate-spin" : undefined} />
              </Button>
            </div>
          }
        >
          {t["description"] ? (
            <p className="mb-3 whitespace-pre-wrap break-words rounded-xl bg-secondary/40 p-3 text-sm">
              {String(t["description"])}
            </p>
          ) : null}
          <ul className="flex min-w-0 flex-col gap-2">
            {(data?.msgs ?? []).map((m) => (
              <li
                key={m.id}
                className={`min-w-0 overflow-hidden rounded-xl p-3 text-sm ${
                  m["internal"]
                    ? "border border-dashed border-border"
                    : m["author_kind"] === "staff"
                      ? "bg-primary/10"
                      : "bg-secondary/50"
                }`}
              >
                <p className="truncate text-xs text-muted-foreground">
                  {m["author_kind"] === "staff"
                    ? "Team"
                    : String(m["author_name"] || "Customer")}
                  {m["internal"] ? " · internal note" : ""} ·{" "}
                  {new Date(String(m["created_at"])).toLocaleString()}
                </p>
                <p className="whitespace-pre-wrap break-words">{String(m["body"] ?? "")}</p>
              </li>
            ))}
          </ul>
          {canAct && (
            <div className="mt-3 grid gap-2">
              <Textarea
                aria-label="Reply"
                rows={3}
                maxLength={5000}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Write a reply…"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-sm">
                  <Switch
                    className="shrink-0"
                    checked={internal}
                    onCheckedChange={setInternal}
                  />{" "}
                  Internal note (customer can't see)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <Popover open={kbOpen} onOpenChange={setKbOpen}>
                    <PopoverTrigger asChild>
                      <Button type="button" variant="glass">
                        <BookOpen /> Insert KB Article
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="end" className="w-80 p-3">
                      <div className="grid gap-2">
                        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          Published help articles
                        </p>
                        <div className="relative">
                          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                          <Input
                            className="h-8 pl-8 text-xs"
                            placeholder="Filter articles…"
                            value={kbSearch}
                            onChange={(e) => setKbSearch(e.target.value)}
                          />
                        </div>
                        {kbQ.isLoading ? (
                          <p className="py-2 text-xs text-muted-foreground">Loading articles…</p>
                        ) : filteredKb.length === 0 ? (
                          <p className="py-2 text-xs text-muted-foreground">
                            {(kbQ.data?.length ?? 0) === 0
                              ? "No published help articles yet."
                              : "No matching articles."}
                          </p>
                        ) : (
                          <ul className="grid max-h-60 gap-1 overflow-y-auto">
                            {filteredKb.map((a) => (
                              <li key={a.id}>
                                <button
                                  type="button"
                                  onClick={() => insertKbArticle(a)}
                                  className="w-full rounded-lg border border-transparent px-2.5 py-2 text-left text-xs transition-colors hover:border-border hover:bg-surface-alt"
                                >
                                  <p className="font-medium text-foreground">{a.title}</p>
                                  {a.category && (
                                    <p className="text-[11px] text-muted-foreground">
                                      {a.category}
                                    </p>
                                  )}
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </PopoverContent>
                  </Popover>

                  {has(perms, "ai.use") && (
                    <Button
                      type="button"
                      variant="glass"
                      disabled={drafting}
                      onClick={() => void aiDraft()}
                    >
                      {drafting ? <Loader2 className="animate-spin" /> : <Sparkles />} AI draft
                    </Button>
                  )}

                  <Button
                    type="button"
                    variant="glass"
                    disabled={busy || !body.trim()}
                    onClick={() => void send(true)}
                  >
                    {busy ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Send &amp; Mark
                    Resolved
                  </Button>

                  <Button
                    type="button"
                    variant="hero"
                    disabled={busy || !body.trim()}
                    onClick={() => void send(false)}
                  >
                    {busy ? <Loader2 className="animate-spin" /> : <Send />} Send
                  </Button>
                </div>
              </div>
            </div>
          )}
        </SectionCard>
        <div className="grid min-w-0 content-start gap-3">
          {canAct && (
            <SimpleSelect
              id="tk-status"
              label="Status"
              value={ticketStatus}
              onChange={(v) => void setField({ status: v })}
              options={STATUS}
            />
          )}
          {has(perms, "support.manage") && (
            <SimpleSelect
              id="tk-pri"
              label="Priority"
              value={String(t["priority"] ?? "normal")}
              onChange={(v) => void setField({ priority: v })}
              options={PRIORITY}
            />
          )}
          <div className="min-w-0 overflow-hidden rounded-xl border border-border p-3 text-sm">
            <p className="truncate font-medium">{String(t["name"] || "Unnamed")}</p>
            {[t["phone"], t["email"]].filter(Boolean).length > 0 && (
              <p className="break-all text-muted-foreground">
                {[t["phone"], t["email"]].filter(Boolean).join(" · ")}
              </p>
            )}
            {t["due_at"] ? (
              <p className="mt-1 text-xs">Due {new Date(String(t["due_at"])).toLocaleString()}</p>
            ) : null}
            {t["csat"] ? (
              <p className="mt-1 text-xs">Customer rating {String(t["csat"])}/5</p>
            ) : null}
          </div>
          {link && (
            <Button
              type="button"
              variant="glass"
              size="sm"
              onClick={() => {
                void navigator.clipboard.writeText(link).then(
                  () => toast.success("Customer link copied"),
                  () => toast.error("Could not copy link"),
                );
              }}
            >
              Copy customer&apos;s ticket link
            </Button>
          )}
        </div>
      </div>
      <Stat label="Messages" value={data?.msgs.length ?? 0} />
    </div>
  );
}
