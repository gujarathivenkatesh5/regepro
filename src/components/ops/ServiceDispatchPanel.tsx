import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CheckCircle2, Pencil, Plus, RefreshCw, Trash2, Wrench, XCircle } from "lucide-react";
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
import {
  deleteIndustryRecord,
  getOpsWorkspace,
  saveIndustryRecord,
  updateIndustryRecordStatus,
} from "@/lib/ops-suite.functions";
import { INDUSTRY_MODULES, type IndustryKey } from "@/lib/ops-suite-rules";
import { useBusinessLocale } from "./common";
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

/**
 * Service Jobs, Repairs & Field Work-Order Board for technicians, workshops,
 * salons, clinics, auto service centres, jewellery repairs, and service teams.
 */
export function ServiceJobsScreen({ businessId }: ModuleScreenProps) {
  const qc = useQueryClient();
  const bizLocale = useBusinessLocale(businessId);
  const [industry, setIndustry] = useState<IndustryKey | "all">("all");
  const [newInd, setNewInd] = useState<IndustryKey>("services");
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [editJob, setEditJob] = useState<{
    id: string;
    industryKey: IndustryKey;
    recordType: string;
    title: string;
    amount: string;
    dueDate: string;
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

  const jobs = (q.data?.industryRecords ?? []).filter((r) => {
    if (r.industry_key === "hotel" && r.record_type === "housekeeping") return false;
    if (r.status === "cancelled") return false;
    if (industry !== "all" && r.industry_key !== industry) return false;
    return true;
  });

  async function invalidateAll() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["ops-suite", businessId] }),
      qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] }),
      qc.invalidateQueries({ queryKey: ["role-calendar", businessId] }),
    ]);
  }

  async function addJob() {
    if (!title.trim()) return;
    setBusy("add");
    try {
      const def = INDUSTRY_MODULES.find((m) => m.key === newInd);
      await saveFn({
        data: {
          businessId,
          industryKey: newInd,
          recordType: def?.recordTypes[0]?.key ?? "work_order",
          title: title.trim(),
          amount: Math.max(0, Number(amount) || 0),
          dueDate: dueDate || null,
          notes: notes.trim(),
        },
      });
      setTitle("");
      setAmount("");
      setDueDate("");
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
          amount: Math.max(0, Number(editJob.amount) || 0),
          dueDate: editJob.dueDate || null,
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
        description="Kanban workbench for technicians, repair bays, field visits, and service teams."
        actions={
          <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>
            <RefreshCw className="size-3.5" /> Refresh
          </Button>
        }
      >
        {q.error && (
          <div role="alert" className="alert-clear-error border mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-xs">
            <span>{q.error instanceof Error ? q.error.message : "Could not load service dispatch board."}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>Retry</Button>
          </div>
        )}
        <div className="mb-3 grid gap-2 rounded-xl border border-border bg-muted/20 p-3 md:grid-cols-7">
          <select
            aria-label="Job industry"
            className="h-9 rounded-md border border-border bg-background px-2 text-xs"
            value={newInd}
            onChange={(e) => setNewInd(e.target.value as IndustryKey)}
          >
            {INDUSTRY_MODULES.map((m) => (
              <option key={m.key} value={m.key}>
                {m.title}
              </option>
            ))}
          </select>
          <Input
            className="md:col-span-2"
            placeholder="Job card title / vehicle / customer"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <Input
            type="number"
            min={0}
            placeholder={`Estimate (${bizLocale.symbol})`}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <Input
            type="date"
            aria-label="Due date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />
          <Input
            placeholder="Short note"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <Button type="button" variant="hero" disabled={!title.trim() || busy === "add"} onClick={() => void addJob()}>
            <Plus className="size-3.5" /> Add job
          </Button>
        </div>

        <div className="mb-4 flex flex-wrap gap-1.5">
          <Button
            type="button"
            size="sm"
            variant={industry === "all" ? "secondary" : "ghost"}
            className="h-7 text-xs"
            onClick={() => setIndustry("all")}
          >
            All ({jobs.length})
          </Button>
          {INDUSTRY_MODULES.filter((m) =>
            (q.data?.industryRecords ?? []).some((r) => r.industry_key === m.key),
          ).map((m) => (
            <Button
              type="button"
              key={m.key}
              size="sm"
              variant={industry === m.key ? "secondary" : "ghost"}
              className="h-7 text-xs"
              onClick={() => setIndustry(m.key)}
            >
              {m.title}
            </Button>
          ))}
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
                    const noteText = typeof j.meta?.["notes"] === "string" ? j.meta["notes"] : "";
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
                              className="h-7 px-1.5"
                              aria-label={`Edit ${j.title}`}
                              disabled={busy === j.id}
                              onClick={() =>
                                setEditJob({
                                  id: j.id,
                                  industryKey: j.industry_key,
                                  recordType: j.record_type,
                                  title: j.title,
                                  amount: String(j.amount ?? 0),
                                  dueDate: j.due_date ?? "",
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
                              className="h-7 px-1.5 text-destructive hover:text-destructive"
                              aria-label={`Delete ${j.title}`}
                              disabled={busy === j.id}
                              onClick={() => setDeleteTarget({ id: j.id, title: j.title })}
                            >
                              <Trash2 className="size-3" />
                            </Button>
                          </div>
                        </div>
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
                              className="h-7 flex-1 text-xs"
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
                            className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive"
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
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Job Card</DialogTitle>
            <DialogDescription>
              Update industry, job type, title, estimate, due date, or notes.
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
                  <Label htmlFor="edit-job-type">Job type</Label>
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
                <Label htmlFor="edit-job-title">Job title / vehicle / customer</Label>
                <Input
                  id="edit-job-title"
                  maxLength={120}
                  value={editJob.title}
                  onChange={(e) => setEditJob({ ...editJob, title: e.target.value })}
                />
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
                  <Label htmlFor="edit-job-due">Due date</Label>
                  <Input
                    id="edit-job-due"
                    type="date"
                    aria-label="Due date"
                    value={editJob.dueDate}
                    onChange={(e) => setEditJob({ ...editJob, dueDate: e.target.value })}
                  />
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="edit-job-notes">Notes</Label>
                <Textarea
                  id="edit-job-notes"
                  rows={3}
                  maxLength={400}
                  value={editJob.notes}
                  onChange={(e) => setEditJob({ ...editJob, notes: e.target.value })}
                />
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
              disabled={
                !editJob?.title.trim() || (editJob !== null && busy === editJob.id)
              }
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
