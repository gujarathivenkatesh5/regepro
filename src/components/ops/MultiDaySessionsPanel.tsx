import { useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Check, Pencil, Plus, Trash2, Users, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/manage/shared";
import { CopyOrderReviewLinkButton } from "@/components/ops/OrderReviewLinkButton";
import { useBusinessLocale } from "./common";
import { errorMessage } from "@/lib/db";
import { emitLiveSync } from "@/lib/live-sync";
import { ALL_SUGGESTED_SERVICE_ROLES } from "@/lib/multi-session-quote";
import {
  addProjectDay,
  addProjectSession,
  createUniversalProject,
  deleteProjectDay,
  deleteProjectSession,
  listProjectTeamMembers,
  listUniversalProjects,
  loadProjectTimeline,
  updateProjectDay,
  updateSessionStatus,
} from "@/lib/customisation-engine.functions";

const splitTags = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

/**
 * Universal Multi-Day & Multi-Session Scheduling Engine:
 * Works for ANY multi-day/multi-session engagement across industries (events & weddings,
 * bridal/beauty packages, clinical care visits, interior/construction phases, training cohorts,
 * field rollouts) with real team assignment, conflict checking, budgets, and review links.
 */
export function MultiDaySessionsPanel({
  businessId,
  preselectedProjectId,
  hideProjectSelector = false,
  canWrite = true,
}: {
  businessId: string;
  preselectedProjectId?: string | undefined;
  hideProjectSelector?: boolean | undefined;
  canWrite?: boolean | undefined;
}) {
  const qc = useQueryClient();
  const locale = useBusinessLocale(businessId);
  const listProjFn = useServerFn(listUniversalProjects);
  const createProjFn = useServerFn(createUniversalProject);
  const timelineFn = useServerFn(loadProjectTimeline);
  const teamFn = useServerFn(listProjectTeamMembers);
  const addDayFn = useServerFn(addProjectDay);
  const updDayFn = useServerFn(updateProjectDay);
  const delDayFn = useServerFn(deleteProjectDay);
  const addSessFn = useServerFn(addProjectSession);
  const delSessFn = useServerFn(deleteProjectSession);
  const updSessFn = useServerFn(updateSessionStatus);

  const projsQ = useQuery({
    queryKey: ["uni-projects", businessId],
    enabled: !hideProjectSelector || !preselectedProjectId,
    queryFn: () => listProjFn({ data: { businessId } }),
  });

  const teamQ = useQuery({
    queryKey: ["uni-project-team", businessId],
    queryFn: () => teamFn({ data: { businessId } }),
  });

  const [selectedProj, setSelectedProj] = useState<string | null>(null);
  const projectId = preselectedProjectId ?? selectedProj ?? projsQ.data?.[0]?.id ?? null;

  const tlQ = useQuery({
    queryKey: ["uni-timeline", businessId, projectId],
    enabled: Boolean(projectId),
    queryFn: () => timelineFn({ data: { businessId, projectId: projectId! } }),
  });

  const teamMembers = useMemo(() => teamQ.data ?? [], [teamQ.data]);
  const teamNameMap = useMemo(
    () => new Map(teamMembers.map((m) => [m.id, m.full_name])),
    [teamMembers],
  );

  const [projName, setProjName] = useState("");
  const [dayForm, setDayForm] = useState({ label: "", day_date: "", location: "" });
  const [editingDay, setEditingDay] = useState<{
    id: string;
    label: string;
    day_date: string;
    location: string;
  } | null>(null);
  const [sessForm, setSessForm] = useState({
    dayId: "",
    session_name: "",
    session_type: "",
    start_time: "09:00",
    end_time: "12:00",
    location: "",
    budget: "",
    categories: "",
    staffIds: [] as string[],
    extraStaff: "",
    resources: "",
    deliverables: "",
  });
  const [teamPickerOpen, setTeamPickerOpen] = useState(false);

  const activeDay = useMemo(
    () => tlQ.data?.days.find((d) => d.id === sessForm.dayId) ?? tlQ.data?.days[0] ?? null,
    [tlQ.data?.days, sessForm.dayId],
  );

  const invalidateAll = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["uni-timeline", businessId, projectId] }),
      qc.invalidateQueries({ queryKey: ["role-calendar", businessId] }),
      qc.invalidateQueries({ queryKey: ["uni-projects", businessId] }),
      qc.invalidateQueries({ queryKey: ["records", "projects", businessId] }),
    ]);
    emitLiveSync({ businessId, domains: ["calendar", "shoots", "ops", "notifications"] });
  };

  async function onCreateProject(e: FormEvent) {
    e.preventDefault();
    if (!canWrite) return;
    try {
      const res = await createProjFn({ data: { businessId, name: projName.trim() } });
      setProjName("");
      setSelectedProj(res.id);
      await invalidateAll();
      toast.success("Project created");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function onAddDay(e: FormEvent) {
    e.preventDefault();
    if (!projectId || !canWrite) return;
    try {
      await addDayFn({
        data: {
          businessId,
          projectId,
          day_number: (tlQ.data?.days.length ?? 0) + 1,
          day_date: dayForm.day_date || null,
          label: dayForm.label.trim(),
          location: dayForm.location.trim(),
        },
      });
      setDayForm({ label: "", day_date: "", location: "" });
      await invalidateAll();
      toast.success("Day / phase added");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function onSaveEditDay() {
    if (!editingDay || !editingDay.label.trim() || !canWrite) return;
    try {
      await updDayFn({
        data: {
          businessId,
          id: editingDay.id,
          label: editingDay.label.trim(),
          day_date: editingDay.day_date || null,
          location: editingDay.location.trim(),
          notes: "",
        },
      });
      setEditingDay(null);
      await invalidateAll();
      toast.success("Day updated");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function onDeleteDay(id: string) {
    if (!canWrite) return;
    try {
      await delDayFn({ data: { businessId, id } });
      await invalidateAll();
      toast.success("Day removed");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function onAddSession(e: FormEvent) {
    e.preventDefault();
    if (!projectId || !canWrite) return;
    const assignedStaff = [...sessForm.staffIds, ...splitTags(sessForm.extraStaff)];
    try {
      const res = await addSessFn({
        data: {
          businessId,
          projectId,
          dayId: activeDay?.id ?? null,
          dayDate: activeDay?.day_date ?? null,
          session_number: (tlQ.data?.sessions.length ?? 0) + 1,
          session_name: sessForm.session_name.trim(),
          session_type: sessForm.session_type.trim(),
          start_time: sessForm.start_time || null,
          end_time: sessForm.end_time || null,
          location: sessForm.location.trim(),
          budget: Number(sessForm.budget) || 0,
          categories: splitTags(sessForm.categories),
          assigned_staff: assignedStaff,
          assigned_resources: splitTags(sessForm.resources),
          deliverables: splitTags(sessForm.deliverables),
        },
      });
      setSessForm({
        ...sessForm,
        session_name: "",
        session_type: "",
        location: "",
        budget: "",
        categories: "",
        staffIds: [],
        extraStaff: "",
        resources: "",
        deliverables: "",
      });
      setTeamPickerOpen(false);
      await invalidateAll();
      if (res.conflicts.length > 0) {
        toast.warning(
          `Session added — ${res.conflicts.length} scheduling conflict(s) detected on overlapping staff/resources!`,
        );
      } else {
        toast.success("Session scheduled (no conflicts)");
      }
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function onDeleteSession(id: string) {
    if (!canWrite) return;
    try {
      await delSessFn({ data: { businessId, id } });
      await invalidateAll();
      toast.success("Session deleted");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const totalBudget = (tlQ.data?.sessions ?? []).reduce((a, s) => a + Number(s.budget ?? 0), 0);
  const totalCost = (tlQ.data?.sessions ?? []).reduce(
    (a, s) => a + Number(s.estimated_cost ?? 0),
    0,
  );

  return (
    <div className="grid gap-4">
      {!hideProjectSelector && (
        <SectionCard
          title="Universal multi-day & multi-session planner"
          description="Schedule multi-day events, bridal/salon packages, clinical care plans, construction/interior phases, workshops, or field rollouts with conflict checks and calendar sync."
        >
          {canWrite && (
            <form onSubmit={onCreateProject} className="mb-4 flex flex-wrap gap-2">
              <Input
                required
                className="max-w-sm"
                placeholder="New project / event / package name…"
                value={projName}
                onChange={(e) => setProjName(e.target.value)}
              />
              <Button type="submit" size="sm" variant="hero">
                <Plus /> Create project
              </Button>
            </form>
          )}

          {projsQ.error ? (
            <div
              role="alert"
              className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm"
            >
              <span>{errorMessage(projsQ.error)}</span>
              <Button type="button" size="sm" variant="outline" onClick={() => void projsQ.refetch()}>
                Retry
              </Button>
            </div>
          ) : (projsQ.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Create your first project above — or sync one directly from a Multi-Day Quotation in
              CRM → Quotations.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {projsQ.data!.map((p) => (
                <Button
                  key={p.id}
                  type="button"
                  size="sm"
                  variant={projectId === p.id ? "hero" : "outline"}
                  onClick={() => setSelectedProj(p.id)}
                >
                  {p.name}
                </Button>
              ))}
            </div>
          )}
        </SectionCard>
      )}

      {projectId && canWrite && (
        <div className="grid gap-4 lg:grid-cols-2">
          <SectionCard title="Days / Phases">
            <form onSubmit={onAddDay} className="grid gap-2.5 sm:grid-cols-3">
              <Input
                required
                placeholder="Label (e.g. Day 1 / Phase 1)"
                value={dayForm.label}
                onChange={(e) => setDayForm({ ...dayForm, label: e.target.value })}
              />
              <Input
                type="date"
                value={dayForm.day_date}
                onChange={(e) => setDayForm({ ...dayForm, day_date: e.target.value })}
              />
              <Input
                placeholder="Location / venue"
                value={dayForm.location}
                onChange={(e) => setDayForm({ ...dayForm, location: e.target.value })}
              />
              <Button type="submit" size="sm" variant="hero" className="sm:col-span-3 sm:w-fit">
                <Plus /> Add day / phase
              </Button>
            </form>

            {(tlQ.data?.days ?? []).length > 0 && (
              <ul className="mt-3 space-y-1.5 text-xs">
                {tlQ.data!.days.map((d) => {
                  const isEditing = editingDay?.id === d.id;
                  return (
                    <li
                      key={d.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-2.5 py-2"
                    >
                      {isEditing ? (
                        <div className="grid flex-1 gap-1.5 sm:grid-cols-3">
                          <Input
                            className="h-7 text-xs"
                            value={editingDay.label}
                            onChange={(e) =>
                              setEditingDay({ ...editingDay, label: e.target.value })
                            }
                          />
                          <Input
                            type="date"
                            className="h-7 text-xs"
                            value={editingDay.day_date}
                            onChange={(e) =>
                              setEditingDay({ ...editingDay, day_date: e.target.value })
                            }
                          />
                          <Input
                            className="h-7 text-xs"
                            placeholder="Venue"
                            value={editingDay.location}
                            onChange={(e) =>
                              setEditingDay({ ...editingDay, location: e.target.value })
                            }
                          />
                        </div>
                      ) : (
                        <span className="min-w-0 flex-1">
                          <b>
                            Day {d.day_number}: {d.label}
                          </b>
                          {d.day_date ? ` · ${d.day_date}` : ""}
                          {d.location ? ` · ${d.location}` : ""}
                        </span>
                      )}
                      <div className="flex items-center gap-1">
                        {isEditing ? (
                          <>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="size-7 text-success"
                              aria-label="Save day"
                              onClick={() => void onSaveEditDay()}
                            >
                              <Check className="size-3.5" />
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="size-7"
                              aria-label="Cancel editing day"
                              onClick={() => setEditingDay(null)}
                            >
                              <X className="size-3.5" />
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="size-7"
                              aria-label={`Edit ${d.label}`}
                              onClick={() =>
                                setEditingDay({
                                  id: d.id,
                                  label: d.label,
                                  day_date: d.day_date ?? "",
                                  location: d.location ?? "",
                                })
                              }
                            >
                              <Pencil className="size-3.5" />
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="size-7 text-destructive"
                              aria-label={`Delete ${d.label}`}
                              onClick={() => void onDeleteDay(d.id)}
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </SectionCard>

          <SectionCard title="Add session / activity">
            <datalist id="uni-role-suggestions">
              {ALL_SUGGESTED_SERVICE_ROLES.map((r) => (
                <option key={r} value={r} />
              ))}
            </datalist>
            <form onSubmit={onAddSession} className="grid gap-2.5 sm:grid-cols-2">
              <select
                aria-label="Session day or phase"
                className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-background px-2 text-sm"
                value={activeDay?.id ?? ""}
                onChange={(e) => setSessForm({ ...sessForm, dayId: e.target.value })}
              >
                <option value="">(Unassigned day)</option>
                {(tlQ.data?.days ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    Day {d.day_number}: {d.label}
                    {d.day_date ? ` (${d.day_date})` : ""}
                  </option>
                ))}
              </select>
              <Input
                required
                placeholder="Session name *"
                value={sessForm.session_name}
                onChange={(e) => setSessForm({ ...sessForm, session_name: e.target.value })}
              />
              <Input
                placeholder="Type (Ceremony / Phase / Sitting)"
                value={sessForm.session_type}
                onChange={(e) => setSessForm({ ...sessForm, session_type: e.target.value })}
              />
              <Input
                type="number"
                min={0}
                step="0.01"
                placeholder={`Session value (${locale.currency})`}
                value={sessForm.budget}
                onChange={(e) => setSessForm({ ...sessForm, budget: e.target.value })}
              />
              <Input
                type="time"
                value={sessForm.start_time}
                onChange={(e) => setSessForm({ ...sessForm, start_time: e.target.value })}
              />
              <Input
                type="time"
                value={sessForm.end_time}
                onChange={(e) => setSessForm({ ...sessForm, end_time: e.target.value })}
              />
              <Input
                placeholder="Location / room"
                value={sessForm.location}
                onChange={(e) => setSessForm({ ...sessForm, location: e.target.value })}
              />
              <Input
                list="uni-role-suggestions"
                placeholder="Roles / categories (comma separated)"
                value={sessForm.categories}
                onChange={(e) => setSessForm({ ...sessForm, categories: e.target.value })}
              />
              <div className="sm:col-span-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={sessForm.staffIds.length > 0 ? "secondary" : "outline"}
                    onClick={() => setTeamPickerOpen((v) => !v)}
                  >
                    <Users className="size-3.5" />
                    {sessForm.staffIds.length > 0
                      ? `${sessForm.staffIds.length} team member(s) selected`
                      : "Assign team members"}
                  </Button>
                  <Input
                    className="flex-1"
                    placeholder="Extra/external crew names (optional, comma separated)"
                    value={sessForm.extraStaff}
                    onChange={(e) => setSessForm({ ...sessForm, extraStaff: e.target.value })}
                  />
                </div>
                {teamPickerOpen && (
                  <div className="mt-2 grid gap-1.5 rounded-lg border border-border bg-card p-2.5 sm:grid-cols-3">
                    {teamMembers.length === 0 ? (
                      <p className="text-xs text-muted-foreground sm:col-span-3">
                        No active team members yet.
                      </p>
                    ) : (
                      teamMembers.map((m) => {
                        const checked = sessForm.staffIds.includes(m.id);
                        return (
                          <label
                            key={m.id}
                            className="flex cursor-pointer items-center gap-1.5 text-xs"
                          >
                            <Checkbox
                              checked={checked}
                              onCheckedChange={() =>
                                setSessForm((prev) => ({
                                  ...prev,
                                  staffIds: checked
                                    ? prev.staffIds.filter((id) => id !== m.id)
                                    : [...prev.staffIds, m.id],
                                }))
                              }
                            />
                            <span className="truncate">{m.full_name}</span>
                          </label>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
              <Input
                placeholder="Resources / gear (comma separated)"
                value={sessForm.resources}
                onChange={(e) => setSessForm({ ...sessForm, resources: e.target.value })}
              />
              <Input
                placeholder="Deliverables (comma separated)"
                value={sessForm.deliverables}
                onChange={(e) => setSessForm({ ...sessForm, deliverables: e.target.value })}
              />
              <Button type="submit" size="sm" variant="hero" className="sm:col-span-2 sm:w-fit">
                <Plus /> Schedule session
              </Button>
            </form>
          </SectionCard>
        </div>
      )}

      {projectId && (
        <SectionCard
          title={`Multi-Day Schedule (${tlQ.data?.days.length ?? 0} day(s) · ${tlQ.data?.sessions.length ?? 0} session(s))`}
          description={
            totalBudget > 0 || totalCost > 0
              ? `Session total: ${locale.format(totalBudget)}${totalCost > 0 ? ` · Est. internal cost: ${locale.format(totalCost)}` : ""}`
              : undefined
          }
          actions={
            <CopyOrderReviewLinkButton
              businessId={businessId}
              orderId={projectId}
              source="projects"
              orderLabel="Schedule"
              className="h-8"
            />
          }
        >
          {tlQ.error ? (
            <div
              role="alert"
              className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm"
            >
              <span>{errorMessage(tlQ.error)}</span>
              <Button type="button" size="sm" variant="outline" onClick={() => void tlQ.refetch()}>
                Retry
              </Button>
            </div>
          ) : (tlQ.data?.sessions ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No sessions scheduled yet.</p>
          ) : (
            <div className="space-y-3">
              {tlQ.data!.sessions.map((s) => {
                const day = tlQ.data?.days.find((d) => d.id === s.day_id);
                return (
                  <div
                    key={s.id}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border bg-surface-alt/40 p-3.5 text-sm"
                  >
                    <div className="space-y-1">
                      <p className="font-semibold">
                        {day ? `Day ${day.day_number} (${day.label}) · ` : ""}
                        {s.session_name}{" "}
                        <Badge variant="outline" className="ml-1 text-[10px] capitalize">
                          {s.status.replace(/_/g, " ")}
                        </Badge>
                        {s.client_approved && (
                          <Badge className="ml-1 text-[10px]">Client Approved</Badge>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {s.start_time ?? "—"} – {s.end_time ?? "—"}
                        {s.location ? ` · ${s.location}` : ""}
                        {Number(s.budget) > 0 ? ` · ${locale.format(Number(s.budget))}` : ""}
                      </p>
                      <div className="flex flex-wrap gap-1">
                        {s.categories.map((c) => (
                          <Badge key={`c-${c}`} variant="secondary" className="text-[10px]">
                            {c}
                          </Badge>
                        ))}
                        {s.deliverables.map((dl) => (
                          <Badge key={`d-${dl}`} variant="outline" className="text-[10px]">
                            {dl}
                          </Badge>
                        ))}
                        {s.assigned_staff.map((st) => (
                          <Badge key={`s-${st}`} variant="outline" className="text-[10px]">
                            Team: {teamNameMap.get(st) ?? st}
                          </Badge>
                        ))}
                        {s.assigned_resources.map((r) => (
                          <Badge key={`r-${r}`} variant="outline" className="text-[10px]">
                            Gear: {r}
                          </Badge>
                        ))}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {canWrite && (
                        <>
                          <select
                            aria-label={`Status for ${s.session_name}`}
                            className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                            value={s.status}
                            onChange={(e) =>
                              void updSessFn({
                                data: { businessId, id: s.id, status: e.target.value },
                              })
                                .then(() => void invalidateAll())
                                .catch((err) => toast.error(errorMessage(err)))
                            }
                          >
                            {[
                              "scheduled",
                              "in_progress",
                              "awaiting_approval",
                              "completed",
                              "delivered",
                              "cancelled",
                            ].map((st) => (
                              <option key={st} value={st}>
                                {st.replace(/_/g, " ")}
                              </option>
                            ))}
                          </select>
                          <Button
                            type="button"
                            size="sm"
                            variant={s.client_approved ? "outline" : "ghost"}
                            onClick={() =>
                              void updSessFn({
                                data: {
                                  businessId,
                                  id: s.id,
                                  client_approved: !s.client_approved,
                                },
                              })
                                .then(() => void invalidateAll())
                                .catch((err) => toast.error(errorMessage(err)))
                            }
                          >
                            {s.client_approved ? "Approved" : "Approve"}
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="size-8 text-destructive"
                            aria-label={`Delete ${s.session_name}`}
                            onClick={() => void onDeleteSession(s.id)}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </SectionCard>
      )}
    </div>
  );
}
