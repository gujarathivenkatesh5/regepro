import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CheckCircle2, Plus, RefreshCw, Wrench } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/manage/shared";
import {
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
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const loadFn = useServerFn(getOpsWorkspace);
  const saveFn = useServerFn(saveIndustryRecord);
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
          amount: Number(amount) || 0,
          notes: notes.trim(),
        },
      });
      setTitle("");
      setAmount("");
      setNotes("");
      toast.success("Job card created");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["ops-suite", businessId] }),
        qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] }),
        qc.invalidateQueries({ queryKey: ["role-calendar", businessId] }),
      ]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not create job");
    } finally {
      setBusy(null);
    }
  }

  async function move(id: string, status: "in_progress" | "approved" | "completed" | "cancelled") {
    setBusy(id);
    try {
      await statusFn({ data: { businessId, id, status } });
      toast.success(`Job moved to ${status.replace("_", " ")}`);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["ops-suite", businessId] }),
        qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] }),
        qc.invalidateQueries({ queryKey: ["role-calendar", businessId] }),
      ]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update job");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <SectionCard
        title="Service jobs & work-order board"
        description="Kanban workbench for technicians, repair bays, field visits, and service teams."
        actions={
          <Button size="sm" variant="outline" onClick={() => void q.refetch()}>
            <RefreshCw className="size-3.5" /> Refresh
          </Button>
        }
      >
        {q.error && (
          <div role="alert" className="alert-clear-error border mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-xs">
            <span>{q.error instanceof Error ? q.error.message : "Could not load service dispatch board."}</span>
            <Button size="sm" variant="outline" onClick={() => void q.refetch()}>Retry</Button>
          </div>
        )}
        <div className="mb-3 grid gap-2 rounded-xl border border-border bg-muted/20 p-3 md:grid-cols-6">
          <select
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
            placeholder="Short note"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <Button variant="hero" disabled={!title.trim() || busy === "add"} onClick={() => void addJob()}>
            <Plus className="size-3.5" /> Add job
          </Button>
        </div>

        <div className="mb-4 flex flex-wrap gap-1.5">
          <Button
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
                        </div>
                        <p className="text-muted-foreground">
                          <span className="capitalize">{j.industry_key}</span> ·{" "}
                          {bizLocale.format(Number(j.amount))}
                        </p>
                        {j.meta?.["notes"] && (
                          <p className="text-muted-foreground">{String(j.meta["notes"])}</p>
                        )}
                        {next && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 w-full text-xs"
                            disabled={busy === j.id}
                            onClick={() => void move(j.id, next)}
                          >
                            <CheckCircle2 className="size-3" /> Move to{" "}
                            {LANES.find((l) => l.id === next)?.label}
                          </Button>
                        )}
                      </article>
                    );
                  })
                )}
              </div>
            );
          })}
        </div>
      </SectionCard>
    </div>
  );
}
