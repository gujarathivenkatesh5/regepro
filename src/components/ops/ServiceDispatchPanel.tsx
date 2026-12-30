import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Calendar,
  CheckCircle2,
  Clock,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  UserCheck,
  Wrench,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmActionDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SectionCard } from "@/components/manage/shared";
import { emitLiveSync } from "@/lib/live-sync";
import {
  deleteIndustryRecord,
  getOpsWorkspace,
  saveIndustryRecord,
  updateIndustryRecordStatus,
} from "@/lib/ops-suite.functions";
import { INDUSTRY_MODULES, type IndustryKey } from "@/lib/ops-suite-rules";
import { useBusinessCategoryMeta, useBusinessLocale } from "./common";
import type { ModuleScreenProps } from "./registry";

const LANES = [
  { id: "open", label: "Queued / New" },
  { id: "in_progress", label: "In Progress" },
  { id: "approved", label: "QC / Ready" },
  { id: "completed", label: "Completed" },
] as const;

const NEXT_LANE: Record<string, "in_progress" | "approved" | "completed" | null> = {
  open: "in_progress",
  in_progress: "approved",
  approved: "completed",
};

type JobPriority = "urgent" | "high" | "normal" | "low";

const PRIORITY_OPTIONS: { value: JobPriority; label: string }[] = [
  { value: "normal", label: "Normal priority" },
  { value: "high", label: "High priority" },
  { value: "urgent", label: "Urgent" },
  { value: "low", label: "Low priority" },
];

function staffLabel(s: { full_name: string; role_name?: string }) {
  return s.role_name ? `${s.full_name} · ${s.role_name}` : s.full_name;
}

function recordTypeLabel(industryKey: IndustryKey, recordType: string) {
  const mod = INDUSTRY_MODULES.find((m) => m.key === industryKey);
  return (
    mod?.recordTypes.find((rt) => rt.key === recordType)?.label ??
    recordType.replace(/_/g, " ")
  );
}

function readPriority(raw: unknown): JobPriority {
  return raw === "urgent" || raw === "high" || raw === "normal" || raw === "low" ? raw : "normal";
}

/**
 * Service Jobs, Repairs & Field Work-Order Board for technicians, workshops,
 * salons, clinics, auto service centres, jewellery repairs, and service teams.
 */
export function ServiceJobsScreen({ businessId, onNavigate }: ModuleScreenProps) {
  const qc = useQueryClient();
  const bizLocale = useBusinessLocale(businessId);
  const catMeta = useBusinessCategoryMeta(businessId);
  const [industry, setIndustry] = useState<IndustryKey | "all">("all");
  const [staffFilter, setStaffFilter] = useState<string>("all");

  const defaultInd: IndustryKey = catMeta.defaultIndustryKey;
  const defaultType =
    INDUSTRY_MODULES.find((m) => m.key === defaultInd)?.recordTypes[0]?.key ?? "work_order";

  const [newInd, setNewInd] = useState<IndustryKey>(defaultInd);
  const [recordType, setRecordType] = useState(defaultType);
  const userPickedIndRef = useRef(false);
  useEffect(() => {
    if (!userPickedIndRef.current && catMeta.businessType) {
      setNewInd(catMeta.defaultIndustryKey);
      const nextRec =
        INDUSTRY_MODULES.find((m) => m.key === catMeta.defaultIndustryKey)?.recordTypes[0]?.key ??
        "work_order";
      setRecordType(nextRec);
    }
  }, [catMeta.businessType, catMeta.defaultIndustryKey]);
  const orderedIndustries = useMemo(() => {
    const primary = INDUSTRY_MODULES.find((m) => m.key === catMeta.defaultIndustryKey);
    if (!primary) return INDUSTRY_MODULES;
    return [primary, ...INDUSTRY_MODULES.filter((m) => m.key !== primary.key)];
  }, [catMeta.defaultIndustryKey]);
  const [title, setTitle] = useState("");
  const [staffId, setStaffId] = useState("");
  const [branchId, setBranchId] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [scheduledTime, setScheduledTime] = useState("");
  const [location, setLocation] = useState("");
  const [priority, setPriority] = useState<JobPriority>("normal");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [editJob, setEditJob] = useState<{
    id: string;
    industryKey: IndustryKey;
    recordType: string;
    title: string;
    staffId: string;
    branchId: string;
    customerId: string;
    customerName: string;
    customerPhone: string;
    amount: string;
    dueDate: string;
    scheduledTime: string;
    location: string;
    priority: JobPriority;
    notes: string;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string } | null>(null);

  const loadFn = useServerFn(getOpsWorkspace);
  const saveFn = useServerFn(saveIndustryRecord);
  const deleteFn = useServerFn(deleteIndustryRecord);
  const statusFn = useServerFn(updateIndustryRecordStatus);

  const q = useQuery({
    queryKey: ["ops-suite", businessId],
    queryFn: () => loadFn({ data: { businessId } }),
    refetchInterval: 15_000,
  });

  const staffList = useMemo(() => q.data?.staff ?? [], [q.data?.staff]);
  const customerList = useMemo(() => q.data?.customers ?? [], [q.data?.customers]);
  const branchList = useMemo(() => q.data?.branches ?? [], [q.data?.branches]);

  const staffMap = useMemo(
    () => new Map(staffList.map((s) => [s.id, staffLabel(s)])),
    [staffList],
  );
  const customerMap = useMemo(
    () => new Map(customerList.map((c) => [c.id, c])),
    [customerList],
  );
  const branchMap = useMemo(
    () => new Map(branchList.map((b) => [b.id, b.name])),
    [branchList],
  );

  const activeJobs = (q.data?.industryRecords ?? []).filter((r) => {
    if (r.industry_key === "hotel" && r.record_type === "housekeeping") return false;
    if (r.status === "cancelled") return false;
    return true;
  });

  const jobs = activeJobs.filter((r) => {
    if (industry !== "all" && r.industry_key !== industry) return false;
    if (staffFilter === "unassigned" && r.staff_id) return false;
    if (staffFilter !== "all" && staffFilter !== "unassigned" && r.staff_id !== staffFilter) {
      return false;
    }
    return true;
  });

  const createDef = INDUSTRY_MODULES.find((m) => m.key === newInd) ?? INDUSTRY_MODULES[0]!;

  async function invalidateAll() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["ops-suite", businessId] }),
      qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] }),
      qc.invalidateQueries({ queryKey: ["role-calendar", businessId] }),
    ]);
    emitLiveSync({ businessId, domains: ["ops", "calendar", "notifications"] });
  }

  async function addJob() {
    if (!title.trim()) return;
    setBusy("add");
    try {
      await saveFn({
        data: {
          businessId,
          industryKey: newInd,
          recordType: recordType || createDef.recordTypes[0]?.key || "work_order",
          title: title.trim(),
          branchId: branchId || null,
          staffId: staffId || null,
          customerId: customerId || null,
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          amount: Math.max(0, Number(amount) || 0),
          dueDate: dueDate || null,
          scheduledTime: scheduledTime.trim(),
          location: location.trim(),
          priority,
          notes: notes.trim(),
        },
      });
      setTitle("");
      setStaffId("");
      setBranchId("");
      setCustomerId("");
      setCustomerName("");
      setCustomerPhone("");
      setAmount("");
      setDueDate("");
      setScheduledTime("");
      setLocation("");
      setPriority("normal");
      setNotes("");
      toast.success("Job card created");
      await invalidateAll();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not create job");
    } finally {
      setBusy(null);
    }
  }

  async function saveJobEdit() {
    if (!editJob || !editJob.title.trim()) return;
    setBusy(editJob.id);
    try {
      await saveFn({
        data: {
          id: editJob.id,
          businessId,
          industryKey: editJob.industryKey,
          recordType: editJob.recordType,
          title: editJob.title.trim(),
          branchId: editJob.branchId || null,
          staffId: editJob.staffId || null,
          customerId: editJob.customerId || null,
          customerName: editJob.customerName.trim(),
          customerPhone: editJob.customerPhone.trim(),
          amount: Math.max(0, Number(editJob.amount) || 0),
          dueDate: editJob.dueDate || null,
          scheduledTime: editJob.scheduledTime.trim(),
          location: editJob.location.trim(),
          priority: editJob.priority,
          notes: editJob.notes.trim(),
        },
      });
      setEditJob(null);
      toast.success("Job card updated");
      await invalidateAll();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update job");
    } finally {
      setBusy(null);
    }
  }

  async function removeJob(id: string, jobTitle: string) {
    setBusy(id);
    try {
      await deleteFn({ data: { businessId, id } });
      setDeleteTarget(null);
      toast.success(`Job "${jobTitle}" deleted`);
      await invalidateAll();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not delete job");
    } finally {
      setBusy(null);
    }
  }

  async function move(id: string, status: "in_progress" | "approved" | "completed" | "cancelled") {
    setBusy(id);
    try {
      await statusFn({ data: { businessId, id, status } });
      toast.success(`Job moved to ${status.replace("_", " ")}`);
      await invalidateAll();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update job");
    } finally {
      setBusy(null);
    }
  }

  const editDef = editJob
    ? INDUSTRY_MODULES.find((m) => m.key === editJob.industryKey) ?? INDUSTRY_MODULES[0]!
    : null;

  return (
    <div className="space-y-4">
      <SectionCard
        title="Service jobs & work-order board"
        description="Kanban workbench for doctors, surgeons, technicians, repair bays, field visits, and service teams."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onNavigate?.("calendars")}
            >
              <Calendar className="size-3.5" /> Calendar
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>
              <RefreshCw className="size-3.5" /> Refresh
            </Button>
          </div>
        }
      >
        {q.error && (
          <div
            role="alert"
            className="alert-clear-error mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-xs"
          >
            <span>
              {q.error instanceof Error
                ? q.error.message
                : "Could not load service dispatch board."}
            </span>
            <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>
              Retry
            </Button>
          </div>
        )}

        <div className="mb-3 grid gap-2 rounded-xl border border-border bg-muted/20 p-3 sm:grid-cols-2 lg:grid-cols-4">
          <select
            aria-label="Job industry"
            className="h-9 rounded-md border border-border bg-background px-2 text-xs"
            value={newInd}
            onChange={(e) => {
              userPickedIndRef.current = true;
              const nextInd = e.target.value as IndustryKey;
              const nextDef = INDUSTRY_MODULES.find((m) => m.key === nextInd);
              setNewInd(nextInd);
              setRecordType(nextDef?.recordTypes[0]?.key ?? "work_order");
            }}
          >
            {orderedIndustries.map((m) => (
              <option key={m.key} value={m.key}>
                {m.title}
              </option>
            ))}
          </select>
          <select
            aria-label="Record type or procedure"
            className="h-9 rounded-md border border-border bg-background px-2 text-xs"
            value={recordType}
            onChange={(e) => setRecordType(e.target.value)}
          >
            {createDef.recordTypes.map((rt) => (
              <option key={rt.key} value={rt.key}>
                {rt.label}
              </option>
            ))}
          </select>
          <Input
            className="lg:col-span-2"
            placeholder="Job / surgery / visit title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <select
            aria-label="Assigned doctor, staff, or technician"
            className="h-9 rounded-md border border-border bg-background px-2 text-xs"
            value={staffId}
            onChange={(e) => setStaffId(e.target.value)}
          >
            <option value="">Unassigned staff / doctor</option>
            {staffList.map((s) => (
              <option key={s.id} value={s.id}>
                {staffLabel(s)}
              </option>
            ))}
          </select>
          <select
            aria-label="Patient or customer"
            className="h-9 rounded-md border border-border bg-background px-2 text-xs"
            value={customerId}
            onChange={(e) => {
              const id = e.target.value;
              setCustomerId(id);
              const found = customerMap.get(id);
              if (found) {
                setCustomerName(found.name);
                setCustomerPhone(found.phone ?? "");
              }
            }}
          >
            <option value="">Select patient / customer (optional)</option>
            {customerList.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.phone ? ` · ${c.phone}` : ""}
              </option>
            ))}
          </select>
          <Input
            aria-label="Customer or patient name"
            placeholder="Patient / customer name"
            maxLength={120}
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
          />
          <Input
            aria-label="Customer or patient phone"
            placeholder="Phone number"
            maxLength={30}
            value={customerPhone}
            onChange={(e) => setCustomerPhone(e.target.value)}
          />
          <Input
            type="date"
            aria-label="Scheduled date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />
          <Input
            type="time"
            aria-label="Scheduled time"
            value={scheduledTime}
            onChange={(e) => setScheduledTime(e.target.value)}
          />
          <Input
            aria-label="Room, OT, bay, or location"
            placeholder="Room / OT / Bay / Location"
            maxLength={120}
            value={location}
            onChange={(e) => setLocation(e.target.value)}
          />
          <select
            aria-label="Priority"
            className="h-9 rounded-md border border-border bg-background px-2 text-xs"
            value={priority}
            onChange={(e) => setPriority(e.target.value as JobPriority)}
          >
            {PRIORITY_OPTIONS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
          <select
            aria-label="Branch"
            className="h-9 rounded-md border border-border bg-background px-2 text-xs"
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
          >
            <option value="">All / Main branch</option>
            {branchList.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <Input
            type="number"
            min={0}
            placeholder={`Estimate (${bizLocale.symbol})`}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <Input
            placeholder="Short note / instructions"
            maxLength={400}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <Button
            type="button"
            variant="hero"
            disabled={!title.trim() || busy === "add"}
            onClick={() => void addJob()}
          >
            <Plus className="size-3.5" /> Add job
          </Button>
        </div>

        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            <Button
              type="button"
              size="sm"
              variant={industry === "all" ? "secondary" : "ghost"}
              className="min-h-7 text-xs"
              onClick={() => setIndustry("all")}
            >
              All ({jobs.length})
            </Button>
            {INDUSTRY_MODULES.filter((m) =>
              activeJobs.some((r) => r.industry_key === m.key),
            ).map((m) => (
              <Button
                type="button"
                key={m.key}
                size="sm"
                variant={industry === m.key ? "secondary" : "ghost"}
                className="min-h-7 text-xs"
                onClick={() => setIndustry(m.key)}
              >
                {m.title}
              </Button>
            ))}
          </div>
          <select
            aria-label="Filter by assigned staff or doctor"
            className="h-8 rounded-md border border-border bg-background px-2 text-xs"
            value={staffFilter}
            onChange={(e) => setStaffFilter(e.target.value)}
          >
            <option value="all">Assigned staff / doctor: All</option>
            <option value="unassigned">Unassigned only</option>
            {staffList.map((s) => (
              <option key={s.id} value={s.id}>
                {staffLabel(s)}
              </option>
            ))}
          </select>
        </div>

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {LANES.map((lane) => {
            const laneItems = jobs.filter((j) => j.status === lane.id);
            return (
              <div
                key={lane.id}
                className="space-y-2 rounded-2xl border border-border bg-muted/20 p-3"
              >
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {lane.label}
                  </p>
                  <Badge variant="outline" className="tabular-nums">
                    {laneItems.length}
                  </Badge>
                </div>
                {laneItems.length === 0 ? (
                  <p className="py-4 text-center text-xs text-muted-foreground">Empty</p>
                ) : (
                  laneItems.map((j) => {
                    const next = NEXT_LANE[j.status] ?? null;
                    const meta = j.meta ?? {};
                    const noteText = typeof meta["notes"] === "string" ? meta["notes"] : "";
                    const timeText =
                      typeof meta["scheduled_time"] === "string" ? meta["scheduled_time"] : "";
                    const locText = typeof meta["location"] === "string" ? meta["location"] : "";
                    const jobPriority = readPriority(meta["priority"]);
                    const linkedCust = j.customer_id ? customerMap.get(j.customer_id) : undefined;
                    const custName =
                      (typeof meta["customer_name"] === "string" && meta["customer_name"]) ||
                      linkedCust?.name ||
                      "";
                    const custPhone =
                      (typeof meta["customer_phone"] === "string" && meta["customer_phone"]) ||
                      linkedCust?.phone ||
                      "";
                    const staffName = j.staff_id
                      ? (staffMap.get(j.staff_id) ?? "Assigned staff")
                      : "";
                    const branchName = j.branch_id ? (branchMap.get(j.branch_id) ?? "") : "";
                    const scheduleSlot = [timeText, locText].filter(Boolean).join(" · ");

                    return (
                      <article
                        key={j.id}
                        className="space-y-2 rounded-xl border border-border bg-card p-3 text-xs"
                      >
                        <div className="flex items-start justify-between gap-1">
                          <span className="flex items-center gap-1 font-semibold text-foreground">
                            <Wrench className="size-3 shrink-0 text-primary" />
                            {j.title}
                          </span>
                          <div className="flex shrink-0 items-center gap-0.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="min-h-7 px-1.5"
                              aria-label={`Edit ${j.title}`}
                              disabled={busy === j.id}
                              onClick={() =>
                                setEditJob({
                                  id: j.id,
                                  industryKey: j.industry_key,
                                  recordType: j.record_type,
                                  title: j.title,
                                  staffId: j.staff_id ?? "",
                                  branchId: j.branch_id ?? "",
                                  customerId: j.customer_id ?? "",
                                  customerName: custName,
                                  customerPhone: custPhone,
                                  amount: String(j.amount ?? 0),
                                  dueDate: j.due_date ?? "",
                                  scheduledTime: timeText,
                                  location: locText,
                                  priority: jobPriority,
                                  notes: noteText,
                                })
                              }
                            >
                              <Pencil className="size-3" />
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="min-h-7 px-1.5 text-destructive hover:text-destructive"
                              aria-label={`Delete ${j.title}`}
                              disabled={busy === j.id}
                              onClick={() => setDeleteTarget({ id: j.id, title: j.title })}
                            >
                              <Trash2 className="size-3" />
                            </Button>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1">
                          <Badge variant="outline">
                            {recordTypeLabel(j.industry_key, j.record_type)}
                          </Badge>
                          {staffName && (
                            <Badge variant="info" className="gap-1">
                              <UserCheck className="size-3" />
                              {staffName}
                            </Badge>
                          )}
                          {(jobPriority === "urgent" || jobPriority === "high") && (
                            <Badge variant={jobPriority === "urgent" ? "destructive" : "warning"}>
                              {jobPriority === "urgent" ? "Urgent" : "High"}
                            </Badge>
                          )}
                          {scheduleSlot && (
                            <Badge variant="secondary" className="gap-1 tabular-nums">
                              {timeText ? (
                                <Clock className="size-3" />
                              ) : (
                                <MapPin className="size-3" />
                              )}
                              {scheduleSlot}
                            </Badge>
                          )}
                          {branchName && <Badge variant="outline">{branchName}</Badge>}
                        </div>

                        {(custName || custPhone) && (
                          <p className="text-foreground/90">
                            {[custName, custPhone].filter(Boolean).join(" · ")}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                          <span className="capitalize">{j.industry_key}</span>
                          <span>·</span>
                          <span className="tabular-nums">{bizLocale.format(Number(j.amount))}</span>
                          {j.due_date && (
                            <Badge variant="outline" className="tabular-nums">
                              Due {j.due_date}
                            </Badge>
                          )}
                        </div>
                        {noteText && <p className="text-muted-foreground">{noteText}</p>}
                        <div className="flex flex-wrap gap-1.5">
                          {next && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="min-h-7 min-w-[8.5rem] flex-1 text-xs"
                              disabled={busy === j.id}
                              onClick={() => void move(j.id, next)}
                            >
                              <CheckCircle2 className="size-3" /> Move to{" "}
                              {LANES.find((l) => l.id === next)?.label}
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="min-h-7 px-2 text-xs text-muted-foreground hover:text-destructive"
                            aria-label={`Cancel ${j.title}`}
                            disabled={busy === j.id}
                            onClick={() => void move(j.id, "cancelled")}
                          >
                            <XCircle className="size-3" /> Cancel
                          </Button>
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            );
          })}
        </div>
      </SectionCard>

      {/* ---------- EDIT JOB DIALOG ---------- */}
      <Dialog open={editJob !== null} onOpenChange={(o) => !o && setEditJob(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Edit Job Card</DialogTitle>
            <DialogDescription>
              Update procedure/type, assigned doctor/staff, patient/customer, schedule, room/bay,
              or notes.
            </DialogDescription>
          </DialogHeader>
          {editJob && editDef && (
            <div className="grid gap-3 py-2 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-job-ind">Industry</Label>
                  <select
                    id="edit-job-ind"
                    className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                    value={editJob.industryKey}
                    onChange={(e) => {
                      const nextKey = e.target.value as IndustryKey;
                      const nextDef =
                        INDUSTRY_MODULES.find((m) => m.key === nextKey) ?? INDUSTRY_MODULES[0]!;
                      const keepsType = nextDef.recordTypes.some(
                        (rt) => rt.key === editJob.recordType,
                      );
                      setEditJob({
                        ...editJob,
                        industryKey: nextKey,
                        recordType: keepsType
                          ? editJob.recordType
                          : nextDef.recordTypes[0]?.key ?? "work_order",
                      });
                    }}
                  >
                    {INDUSTRY_MODULES.map((m) => (
                      <option key={m.key} value={m.key}>
                        {m.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-job-type">Job type / procedure</Label>
                  <select
                    id="edit-job-type"
                    className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                    value={editJob.recordType}
                    onChange={(e) => setEditJob({ ...editJob, recordType: e.target.value })}
                  >
                    {!editDef.recordTypes.some((rt) => rt.key === editJob.recordType) && (
                      <option value={editJob.recordType}>
                        {editJob.recordType.replace(/_/g, " ")}
                      </option>
                    )}
                    {editDef.recordTypes.map((rt) => (
                      <option key={rt.key} value={rt.key}>
                        {rt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-1.5">
                <Label htmlFor="edit-job-title">Job title / procedure / vehicle</Label>
                <Input
                  id="edit-job-title"
                  maxLength={120}
                  value={editJob.title}
                  onChange={(e) => setEditJob({ ...editJob, title: e.target.value })}
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-job-staff">Assigned doctor / staff / technician</Label>
                  <select
                    id="edit-job-staff"
                    className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                    value={editJob.staffId}
                    onChange={(e) => setEditJob({ ...editJob, staffId: e.target.value })}
                  >
                    <option value="">Unassigned</option>
                    {editJob.staffId && !staffMap.has(editJob.staffId) && (
                      <option value={editJob.staffId}>Previously assigned staff</option>
                    )}
                    {staffList.map((s) => (
                      <option key={s.id} value={s.id}>
                        {staffLabel(s)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-job-branch">Branch</Label>
                  <select
                    id="edit-job-branch"
                    className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                    value={editJob.branchId}
                    onChange={(e) => setEditJob({ ...editJob, branchId: e.target.value })}
                  >
                    <option value="">All / Main branch</option>
                    {branchList.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-job-cust">Linked patient / customer</Label>
                  <select
                    id="edit-job-cust"
                    className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                    value={editJob.customerId}
                    onChange={(e) => {
                      const id = e.target.value;
                      const found = customerMap.get(id);
                      setEditJob({
                        ...editJob,
                        customerId: id,
                        ...(found
                          ? { customerName: found.name, customerPhone: found.phone ?? "" }
                          : {}),
                      });
                    }}
                  >
                    <option value="">Walk-in / manual</option>
                    {customerList.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.phone ? ` · ${c.phone}` : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-job-cname">Patient / customer name</Label>
                  <Input
                    id="edit-job-cname"
                    maxLength={120}
                    value={editJob.customerName}
                    onChange={(e) => setEditJob({ ...editJob, customerName: e.target.value })}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-job-cphone">Phone</Label>
                  <Input
                    id="edit-job-cphone"
                    maxLength={30}
                    value={editJob.customerPhone}
                    onChange={(e) => setEditJob({ ...editJob, customerPhone: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-job-due">Scheduled date</Label>
                  <Input
                    id="edit-job-due"
                    type="date"
                    aria-label="Due date"
                    value={editJob.dueDate}
                    onChange={(e) => setEditJob({ ...editJob, dueDate: e.target.value })}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-job-time">Scheduled time</Label>
                  <Input
                    id="edit-job-time"
                    type="time"
                    value={editJob.scheduledTime}
                    onChange={(e) => setEditJob({ ...editJob, scheduledTime: e.target.value })}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-job-loc">Room / OT / Bay / Location</Label>
                  <Input
                    id="edit-job-loc"
                    maxLength={120}
                    placeholder="e.g. OT-2, Bay 4"
                    value={editJob.location}
                    onChange={(e) => setEditJob({ ...editJob, location: e.target.value })}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-job-priority">Priority</Label>
                  <select
                    id="edit-job-priority"
                    className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                    value={editJob.priority}
                    onChange={(e) =>
                      setEditJob({ ...editJob, priority: e.target.value as JobPriority })
                    }
                  >
                    {PRIORITY_OPTIONS.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-job-amount">Estimate ({bizLocale.symbol})</Label>
                  <Input
                    id="edit-job-amount"
                    type="number"
                    min={0}
                    value={editJob.amount}
                    onChange={(e) => setEditJob({ ...editJob, amount: e.target.value })}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-job-notes">Notes</Label>
                  <Textarea
                    id="edit-job-notes"
                    rows={2}
                    maxLength={400}
                    value={editJob.notes}
                    onChange={(e) => setEditJob({ ...editJob, notes: e.target.value })}
                  />
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditJob(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="hero"
              disabled={!editJob?.title.trim() || (editJob !== null && busy === editJob.id)}
              onClick={() => void saveJobEdit()}
            >
              Save changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmActionDialog
        open={deleteTarget !== null}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        destructive
        busy={deleteTarget !== null && busy === deleteTarget.id}
        title={`Delete job "${deleteTarget?.title ?? ""}"?`}
        description="This job card will be permanently removed from your records."
        confirmLabel="Delete"
        onConfirm={() => {
          if (!deleteTarget) return;
          return removeJob(deleteTarget.id, deleteTarget.title);
        }}
      />
    </div>
  );
}
