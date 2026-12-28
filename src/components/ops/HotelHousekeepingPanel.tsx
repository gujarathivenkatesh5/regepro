import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { BedDouble, CheckCircle2, Plus, RefreshCw, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import {
  getOpsWorkspace,
  saveIndustryRecord,
  updateIndustryRecordStatus,
} from "@/lib/ops-suite.functions";
import { STAY_LABELS, type StayStatus } from "@/lib/operations";
import type { ModuleScreenProps } from "./registry";

const todayStr = () => new Date().toISOString().slice(0, 10);

/**
 * Hotel Front Desk & Housekeeping Board: tracks today's check-ins, check-outs,
 * in-house guests, and room turnover tasks backed by industry_module_records.
 */
export function HousekeepingScreen({ businessId }: ModuleScreenProps) {
  const qc = useQueryClient();
  const today = todayStr();
  const [roomLabel, setRoomLabel] = useState("");
  const [taskNote, setTaskNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const loadOpsFn = useServerFn(getOpsWorkspace);
  const saveTaskFn = useServerFn(saveIndustryRecord);
  const statusTaskFn = useServerFn(updateIndustryRecordStatus);

  const opsQ = useQuery({
    queryKey: ["ops-suite", businessId],
    queryFn: () => loadOpsFn({ data: { businessId } }),
    refetchInterval: 15_000,
  });

  const staysQ = useQuery({
    queryKey: ["ops", "rooms", businessId],
    queryFn: async () => {
      const [t, r] = await Promise.all([
        supabase.from("room_types").select("id, name").eq("business_id", businessId),
        supabase
          .from("room_reservations")
          .select("id, room_type_id, guest_name, guest_phone, rooms, check_in, check_out, status")
          .eq("business_id", businessId)
          .not("status", "in", '("cancelled","checked_out")')
          .order("check_in"),
      ]);
      if (t.error) throw t.error;
      if (r.error) throw r.error;
      return { types: t.data ?? [], res: r.data ?? [] };
    },
    refetchInterval: 15_000,
  });

  const setStayStatus = useMutation({
    mutationFn: async (p: { id: string; status: StayStatus }) => {
      const { error } = await supabase
        .from("room_reservations")
        .update({ status: p.status })
        .eq("id", p.id)
        .eq("business_id", businessId);
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["ops", "rooms", businessId] });
      void qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] });
      toast.success("Stay status updated");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not update stay"),
  });

  const hkTasks = (opsQ.data?.industryRecords ?? []).filter(
    (r) => r.industry_key === "hotel" && r.record_type === "housekeeping",
  );
  const resList = staysQ.data?.res ?? [];
  const typeName = (id: string) => staysQ.data?.types.find((t) => t.id === id)?.name ?? "Room";

  const arrivals = resList.filter((r) => r.check_in === today && r.status !== "checked_in");
  const departures = resList.filter((r) => r.check_out === today && r.status === "checked_in");
  const inHouse = resList.filter((r) => r.status === "checked_in");

  async function addTask() {
    if (!roomLabel.trim()) return;
    setBusy("add");
    try {
      await saveTaskFn({
        data: {
          businessId,
          industryKey: "hotel",
          recordType: "housekeeping",
          title: roomLabel.trim(),
          notes: taskNote.trim(),
          extraTag: "turnover",
          amount: 0,
        },
      });
      setRoomLabel("");
      setTaskNote("");
      toast.success("Housekeeping task added");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["ops-suite", businessId] }),
        qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] }),
      ]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not add task");
    } finally {
      setBusy(null);
    }
  }

  async function updateTask(
    id: string,
    status: "open" | "in_progress" | "approved" | "completed" | "cancelled",
  ) {
    setBusy(id);
    try {
      await statusTaskFn({ data: { businessId, id, status } });
      toast.success("Room status updated");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["ops-suite", businessId] }),
        qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] }),
      ]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update room");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      {(opsQ.isError || staysQ.isError) && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          <span>Couldn&apos;t load all hotel room or housekeeping data.</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 text-xs"
            onClick={() => {
              if (opsQ.isError) void opsQ.refetch();
              if (staysQ.isError) void staysQ.refetch();
            }}
          >
            Retry
          </Button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Arrivals today</p>
          <p className="text-2xl font-bold tabular-nums">{arrivals.length}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Departures today</p>
          <p className="text-2xl font-bold tabular-nums">{departures.length}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">In-house guests</p>
          <p className="text-2xl font-bold tabular-nums">{inHouse.length}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Pending turnovers</p>
          <p className="text-2xl font-bold text-warning tabular-nums">
            {hkTasks.filter((t) => !["completed", "cancelled"].includes(t.status)).length}
          </p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard
          title="Today's arrivals & departures"
          description="One-tap check-in and check-out synced with Rooms & stays."
          actions={
            <Button size="sm" variant="outline" onClick={() => void staysQ.refetch()}>
              <RefreshCw className="size-3.5" /> Refresh
            </Button>
          }
        >
          {arrivals.length === 0 && departures.length === 0 ? (
            <p className="text-sm text-muted-foreground">No check-ins or check-outs scheduled today.</p>
          ) : (
            <div className="space-y-2 text-sm">
              {arrivals.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3"
                >
                  <div>
                    <p className="font-semibold">
                      <BedDouble className="mr-1 inline size-3.5 text-primary" />
                      {r.guest_name} · {typeName(r.room_type_id)} × {r.rooms}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Arrival · {STAY_LABELS[r.status as StayStatus]}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="hero"
                    disabled={setStayStatus.isPending}
                    onClick={() => setStayStatus.mutate({ id: r.id, status: "checked_in" })}
                  >
                    Check in
                  </Button>
                </div>
              ))}
              {departures.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/40 bg-warning/5 p-3"
                >
                  <div>
                    <p className="font-semibold">
                      {r.guest_name} · {typeName(r.room_type_id)} × {r.rooms}
                    </p>
                    <p className="text-xs text-muted-foreground">Departure today</p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={setStayStatus.isPending}
                    onClick={() => {
                      setStayStatus.mutate({ id: r.id, status: "checked_out" });
                      setRoomLabel(`${typeName(r.room_type_id)} — after ${r.guest_name}`);
                    }}
                  >
                    Check out
                  </Button>
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        <SectionCard
          title="Housekeeping & room turnover board"
          description="Track dirty rooms, cleaning progress, inspection, and ready rooms."
        >
          <div className="mb-3 flex flex-wrap gap-2">
            <Input
              className="flex-1"
              placeholder="Room no. / area (e.g. Room 204)"
              value={roomLabel}
              onChange={(e) => setRoomLabel(e.target.value)}
            />
            <Input
              className="flex-1"
              placeholder="Note (e.g. deep clean, linen change)"
              value={taskNote}
              onChange={(e) => setTaskNote(e.target.value)}
            />
            <Button size="sm" variant="hero" disabled={!roomLabel.trim() || busy === "add"} onClick={() => void addTask()}>
              <Plus className="size-3.5" /> Add
            </Button>
          </div>
          {hkTasks.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              No housekeeping tasks queued.
            </p>
          ) : (
            <ul className="space-y-2 text-xs">
              {hkTasks.map((t) => {
                const labelMap: Record<string, string> = {
                  open: "Dirty / Pending",
                  in_progress: "Cleaning",
                  approved: "Ready to inspect",
                  completed: "Clean & Ready",
                  cancelled: "Skipped",
                };
                const nextMap: Record<string, "in_progress" | "approved" | "completed" | null> = {
                  open: "in_progress",
                  in_progress: "approved",
                  approved: "completed",
                };
                const next = nextMap[t.status] ?? null;
                return (
                  <li
                    key={t.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3"
                  >
                    <div>
                      <p className="flex items-center gap-1.5 text-sm font-semibold">
                        <Sparkles className="size-3.5 text-primary" />
                        {t.title}
                      </p>
                      <p className="text-muted-foreground">
                        {String(t.meta?.["notes"] || t.created_at.slice(0, 10))}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={t.status === "completed" ? "default" : "secondary"}>
                        {labelMap[t.status] ?? t.status}
                      </Badge>
                      {next && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs"
                          disabled={busy === t.id}
                          onClick={() => void updateTask(t.id, next)}
                        >
                          <CheckCircle2 className="size-3" /> {labelMap[next]}
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
