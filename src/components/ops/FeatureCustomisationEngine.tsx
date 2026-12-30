import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  GitBranch,
  Layers,
  Loader2,
  PackageCheck,
  Plus,
  Save,
  SlidersHorizontal,
  Tag,
  Trash2,
} from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { SectionCard } from "@/components/manage/shared";
import { type ModuleProps } from "./common";
import { errorMessage } from "@/lib/db";
import { invalidateBusinessConfig } from "@/lib/config-sync";
import {
  filterWidgetsForModels,
  MODULE_SCOPES,
  OPERATIONAL_MODELS,
  SETUP_WIZARD_STEPS,
  SMART_DASHBOARD_WIDGETS,
} from "@/lib/customisation-engine-rules";
import {
  addProjectDay,
  addProjectSession,
  addWorkflowStage,
  archiveModuleCategory,
  createUniversalProject,
  deleteWorkflowStage,
  listModuleCategories,
  listUniversalProjects,
  listWorkflowStages,
  loadCustomisationState,
  loadProjectTimeline,
  saveBusinessFeatureConfig,
  saveModuleCategory,
  seedDefaultWorkflow,
  updateSessionStatus,
  type FeaturePackageRow,
} from "@/lib/customisation-engine.functions";

const splitTags = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

/**
 * Universal Business Feature Customisation Engine:
 * 1. Dynamic Feature Packages, Operational Models, Smart Dashboard Widgets & 13-Step Setup Tracker
 * 2. Universal Multi-Day & Multi-Session Scheduling Engine (extends existing `projects`)
 * 3. Contextual Category & Subcategory Builder (strictly scoped by module)
 * 4. Dynamic Workflow Stage Builder (per module)
 */
export function FeatureCustomisationEngine({ businessId }: ModuleProps) {
  return (
    <div className="space-y-4">
      <div className="glass rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-bold">
              <SlidersHorizontal className="size-5 text-primary" /> Business Feature Customisation
              Engine
            </h2>
            <p className="text-sm text-muted-foreground">
              Adapt packages, operational models, multi-day/multi-session workflows, contextual
              categories, and custom stages to any industry without code changes.
            </p>
          </div>
          <Badge variant="secondary">Zero-Hardcode Architecture</Badge>
        </div>
      </div>

      <Tabs defaultValue="packages" className="space-y-4">
        <div className="overflow-x-auto pb-1">
          <TabsList className="min-w-full sm:min-w-0">
            <TabsTrigger value="packages">
              <PackageCheck className="size-3.5" /> Packages &amp; Dashboard
            </TabsTrigger>
            <TabsTrigger value="sessions">
              <CalendarDays className="size-3.5" /> Multi-Day &amp; Sessions
            </TabsTrigger>
            <TabsTrigger value="categories">
              <Tag className="size-3.5" /> Categories &amp; Subcategories
            </TabsTrigger>
            <TabsTrigger value="workflows">
              <GitBranch className="size-3.5" /> Workflows
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="packages">
          <PackagesAndDashboardPanel businessId={businessId} />
        </TabsContent>
        <TabsContent value="sessions">
          <MultiDaySessionsPanel businessId={businessId} />
        </TabsContent>
        <TabsContent value="categories">
          <CategoryBuilderPanel businessId={businessId} />
        </TabsContent>
        <TabsContent value="workflows">
          <WorkflowBuilderPanel businessId={businessId} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ---------- 1. Packages, Models, Widgets & 13-Step Wizard ----------
function PackagesAndDashboardPanel({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const loadFn = useServerFn(loadCustomisationState);
  const saveFn = useServerFn(saveBusinessFeatureConfig);

  const q = useQuery({
    queryKey: ["customisation-state", businessId],
    queryFn: () => loadFn({ data: { businessId } }),
  });

  const [models, setModels] = useState<string[] | null>(null);
  const [widgets, setWidgets] = useState<string[] | null>(null);
  const [pkgs, setPkgs] = useState<string[] | null>(null);
  const [steps, setSteps] = useState<number[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setModels(null);
    setWidgets(null);
    setPkgs(null);
    setSteps(null);
  }, [businessId]);

  const activeModels = models ?? q.data?.config.operational_models ?? [];
  const activeWidgets = widgets ?? q.data?.config.enabled_widgets ?? [];
  const activePkgs = pkgs ?? q.data?.config.active_package_keys ?? [];
  const doneSteps = steps ?? q.data?.config.completed_wizard_steps ?? [];

  function applyPackage(p: FeaturePackageRow) {
    const nextPkgs = activePkgs.includes(p.package_key)
      ? activePkgs.filter((k) => k !== p.package_key)
      : [...activePkgs, p.package_key];
    const nextModels = [...new Set([...activeModels, ...p.recommended_models])];
    const nextWidgets = filterWidgetsForModels(
      [...new Set([...activeWidgets, ...p.default_widgets])],
      nextModels,
    );
    setPkgs(nextPkgs);
    setModels(nextModels);
    setWidgets(nextWidgets);
    toast.success(`Applied ${p.name} template — press Save configuration to persist.`);
  }

  function toggleItem(list: string[], id: string): string[] {
    return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  }

  async function save() {
    setBusy(true);
    try {
      const res = await saveFn({
        data: {
          businessId,
          operational_models: activeModels,
          enabled_widgets: activeWidgets,
          completed_wizard_steps: doneSteps,
          active_package_keys: activePkgs,
        },
      });
      setModels(null);
      setWidgets(null);
      setPkgs(null);
      setSteps(null);
      await invalidateBusinessConfig(qc, businessId, ["customisation"]);
      toast.success(`Saved (${res.enabled_widgets.length} compatible dashboard widget(s) active).`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4">
      <SectionCard
        title="Dynamic industry feature packages"
        description="Activate one or combine multiple packages (e.g., Photography + Equipment Rental). Entitlements stay separate from user permissions."
        actions={
          <Button size="sm" variant="hero" disabled={busy || q.isLoading} onClick={save}>
            {busy ? <Loader2 className="animate-spin" /> : <Save />} Save configuration
          </Button>
        }
      >
        {q.error ? (
          <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-sm">
            <span>{errorMessage(q.error)}</span>
            <Button size="sm" variant="outline" onClick={() => void q.refetch()}>Retry</Button>
          </div>
        ) : q.isLoading ? (
          <Loader2 className="size-5 animate-spin text-primary" />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(q.data?.packages ?? []).map((p) => {
              const on = activePkgs.includes(p.package_key);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPackage(p)}
                  className={`flex flex-col justify-between gap-2 rounded-xl border p-3.5 text-left text-sm transition-colors ${
                    on
                      ? "border-primary bg-primary/10"
                      : "border-border bg-surface-alt/40 hover:bg-accent"
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold">{p.name}</span>
                      {on && <Badge className="text-[10px]">Active</Badge>}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{p.description}</p>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {p.recommended_models.slice(0, 3).map((m) => (
                      <Badge key={m} variant="outline" className="text-[10px]">
                        {m.replace(/_/g, " ")}
                      </Badge>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </SectionCard>

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard
          title="Operational models"
          description="Non-food businesses never get KOT or restaurant tables unless explicitly enabled here."
        >
          <div className="grid gap-2 sm:grid-cols-2">
            {OPERATIONAL_MODELS.map((m) => (
              <label
                key={m.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-xs"
              >
                <span>{m.label}</span>
                <Switch
                  checked={activeModels.includes(m.id)}
                  onCheckedChange={() => {
                    const next = toggleItem(activeModels, m.id);
                    setModels(next);
                    setWidgets(filterWidgetsForModels(activeWidgets, next));
                  }}
                />
              </label>
            ))}
          </div>
        </SectionCard>

        <SectionCard
          title="Smart dashboard widgets"
          description="Only compatible widgets stay active for your enabled operational models."
        >
          <div className="flex flex-wrap gap-1.5">
            {SMART_DASHBOARD_WIDGETS.map((w) => {
              const blocked =
                (w.id === "kot_queue" && !activeModels.includes("kitchen_kot")) ||
                (w.id === "tables_occupied" && !activeModels.includes("dine_in_tables"));
              const on = activeWidgets.includes(w.id) && !blocked;
              return (
                <button
                  key={w.id}
                  type="button"
                  disabled={blocked}
                  onClick={() => setWidgets(toggleItem(activeWidgets, w.id))}
                  className={`rounded-lg border px-2.5 py-1 text-xs transition-colors ${
                    blocked
                      ? "cursor-not-allowed border-dashed border-border opacity-40"
                      : on
                        ? "border-primary bg-primary/15 font-medium text-primary"
                        : "border-border text-muted-foreground hover:bg-accent"
                  }`}
                >
                  {w.label}
                </button>
              );
            })}
          </div>
        </SectionCard>
      </div>

      <SectionCard
        title="13-Step Business Customisation Checklist"
        description={`${doneSteps.length} of ${SETUP_WIZARD_STEPS.length} steps marked complete. Optional steps can be skipped and completed later.`}
      >
        <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {SETUP_WIZARD_STEPS.map((s) => {
            const done = doneSteps.includes(s.step);
            return (
              <button
                key={s.step}
                type="button"
                onClick={() =>
                  setSteps(done ? doneSteps.filter((x) => x !== s.step) : [...doneSteps, s.step])
                }
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition-colors ${
                  done
                    ? "border-success/40 bg-success/10 font-medium"
                    : "border-border bg-surface-alt/30 hover:bg-accent"
                }`}
              >
                <span>
                  {s.step}. {s.title}
                </span>
                {done ? (
                  <CheckCircle2 className="size-3.5 shrink-0 text-success" />
                ) : (
                  <span className="text-[10px] text-muted-foreground">
                    {s.optional ? "Optional" : "Core"}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </SectionCard>
    </div>
  );
}

// ---------- 2. Universal Multi-Day & Multi-Session Engine ----------
function MultiDaySessionsPanel({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const listProjFn = useServerFn(listUniversalProjects);
  const createProjFn = useServerFn(createUniversalProject);
  const timelineFn = useServerFn(loadProjectTimeline);
  const addDayFn = useServerFn(addProjectDay);
  const addSessFn = useServerFn(addProjectSession);
  const updSessFn = useServerFn(updateSessionStatus);

  const projsQ = useQuery({
    queryKey: ["uni-projects", businessId],
    queryFn: () => listProjFn({ data: { businessId } }),
  });

  const [selectedProj, setSelectedProj] = useState<string | null>(null);
  const projectId = selectedProj ?? projsQ.data?.[0]?.id ?? null;

  const tlQ = useQuery({
    queryKey: ["uni-timeline", businessId, projectId],
    enabled: Boolean(projectId),
    queryFn: () => timelineFn({ data: { businessId, projectId: projectId! } }),
  });

  const [projName, setProjName] = useState("");
  const [dayForm, setDayForm] = useState({ label: "", day_date: "", location: "" });
  const [sessForm, setSessForm] = useState({
    dayId: "",
    session_name: "",
    start_time: "09:00",
    end_time: "12:00",
    location: "",
    budget: "",
    categories: "",
    staff: "",
    resources: "",
    deliverables: "",
  });

  const activeDay = useMemo(
    () => tlQ.data?.days.find((d) => d.id === sessForm.dayId) ?? tlQ.data?.days[0] ?? null,
    [tlQ.data?.days, sessForm.dayId],
  );

  async function onCreateProject(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await createProjFn({ data: { businessId, name: projName.trim() } });
      setProjName("");
      setSelectedProj(res.id);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["uni-projects", businessId] }),
        qc.invalidateQueries({ queryKey: ["records", "projects", businessId] }),
      ]);
      toast.success("Project created");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function onAddDay(e: FormEvent) {
    e.preventDefault();
    if (!projectId) return;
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
      await qc.invalidateQueries({ queryKey: ["uni-timeline", businessId, projectId] });
      toast.success("Day added");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function onAddSession(e: FormEvent) {
    e.preventDefault();
    if (!projectId) return;
    try {
      const res = await addSessFn({
        data: {
          businessId,
          projectId,
          dayId: activeDay?.id ?? null,
          dayDate: activeDay?.day_date ?? null,
          session_number: (tlQ.data?.sessions.length ?? 0) + 1,
          session_name: sessForm.session_name.trim(),
          start_time: sessForm.start_time || null,
          end_time: sessForm.end_time || null,
          location: sessForm.location.trim(),
          budget: Number(sessForm.budget) || 0,
          categories: splitTags(sessForm.categories),
          assigned_staff: splitTags(sessForm.staff),
          assigned_resources: splitTags(sessForm.resources),
          deliverables: splitTags(sessForm.deliverables),
        },
      });
      setSessForm({
        ...sessForm,
        session_name: "",
        location: "",
        budget: "",
        categories: "",
        staff: "",
        resources: "",
        deliverables: "",
      });
      await qc.invalidateQueries({ queryKey: ["uni-timeline", businessId, projectId] });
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

  return (
    <div className="grid gap-4">
      <SectionCard
        title="Universal multi-day & multi-session planner"
        description="Reuse for multi-day weddings, salon treatment courses, semester batches, construction phases, clinic follow-ups, or restaurant events."
      >
        <form onSubmit={onCreateProject} className="mb-4 flex flex-wrap gap-2">
          <Input
            required
            className="max-w-sm"
            placeholder="New project / event / batch name…"
            value={projName}
            onChange={(e) => setProjName(e.target.value)}
          />
          <Button type="submit" size="sm" variant="hero">
            <Plus /> Create project
          </Button>
        </form>

        {projsQ.error ? (
          <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
            <span>{errorMessage(projsQ.error)}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void projsQ.refetch()}>
              Retry
            </Button>
          </div>
        ) : (projsQ.data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Create your first project above to schedule days, sessions, teams, and resources.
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

      {projectId && (
        <div className="grid gap-4 lg:grid-cols-2">
          <SectionCard title="Add day / phase">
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
                <Plus /> Add day
              </Button>
            </form>
          </SectionCard>

          <SectionCard title="Add session / activity">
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
                placeholder="Categories (comma separated)"
                value={sessForm.categories}
                onChange={(e) => setSessForm({ ...sessForm, categories: e.target.value })}
              />
              <Input
                placeholder="Staff / crew (comma separated)"
                value={sessForm.staff}
                onChange={(e) => setSessForm({ ...sessForm, staff: e.target.value })}
              />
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
          title={`Timeline (${tlQ.data?.days.length ?? 0} day(s) · ${tlQ.data?.sessions.length ?? 0} session(s))`}
        >
          {tlQ.error ? (
            <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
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
                      </p>
                      <div className="flex flex-wrap gap-1">
                        {s.categories.map((c) => (
                          <Badge key={`c-${c}`} variant="secondary" className="text-[10px]">
                            {c}
                          </Badge>
                        ))}
                        {s.assigned_staff.map((st) => (
                          <Badge key={`s-${st}`} variant="outline" className="text-[10px]">
                            Staff: {st}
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
                      <select
                        aria-label={`Status for ${s.session_name}`}
                        className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                        value={s.status}
                        onChange={(e) =>
                          void updSessFn({
                            data: { businessId, id: s.id, status: e.target.value },
                          })
                            .then(() =>
                              qc.invalidateQueries({
                                queryKey: ["uni-timeline", businessId, projectId],
                              }),
                            )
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
                            .then(() =>
                              qc.invalidateQueries({
                                queryKey: ["uni-timeline", businessId, projectId],
                              }),
                            )
                            .catch((err) => toast.error(errorMessage(err)))
                        }
                      >
                        {s.client_approved ? "Approved" : "Approve"}
                      </Button>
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

// ---------- 3. Contextual Category & Subcategory Builder ----------
function CategoryBuilderPanel({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const listFn = useServerFn(listModuleCategories);
  const saveFn = useServerFn(saveModuleCategory);
  const archiveFn = useServerFn(archiveModuleCategory);
  const [moduleKey, setModuleKey] = useState("projects");
  const [f, setF] = useState({
    name: "",
    parent_id: "",
    color: "#26D9E8",
    default_price: "",
    default_duration_min: "",
    description: "",
  });

  const q = useQuery({
    queryKey: ["mod-cats", businessId, moduleKey],
    queryFn: () => listFn({ data: { businessId, moduleKey } }),
  });

  const cats = q.data ?? [];
  const roots = cats.filter((c) => !c.parent_id);

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await saveFn({
        data: {
          businessId,
          module_key: moduleKey,
          parent_id: f.parent_id || null,
          name: f.name.trim(),
          description: f.description.trim(),
          color: f.color,
          default_price: Number(f.default_price) || 0,
          default_duration_min: Number(f.default_duration_min) || 0,
        },
      });
      setF({ ...f, name: "", default_price: "", default_duration_min: "", description: "" });
      await qc.invalidateQueries({ queryKey: ["mod-cats", businessId, moduleKey] });
      toast.success("Category saved (isolated to this module)");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <SectionCard
      title="Contextual category & subcategory builder"
      description="Categories are strictly scoped to the selected module — photography event categories never leak into restaurant food menus."
    >
      <div className="mb-4 flex flex-wrap gap-1.5">
        {MODULE_SCOPES.map((m) => (
          <Button
            key={m.key}
            size="sm"
            variant={moduleKey === m.key ? "hero" : "outline"}
            onClick={() => setModuleKey(m.key)}
          >
            {m.label}
          </Button>
        ))}
      </div>

      <form
        onSubmit={submit}
        className="mb-4 grid gap-2.5 rounded-xl border border-dashed border-border p-3.5 sm:grid-cols-4"
      >
        <Input
          required
          placeholder="Category / subcategory name *"
          value={f.name}
          onChange={(e) => setF({ ...f, name: e.target.value })}
        />
        <select
          aria-label="Parent category"
          className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-background px-2 text-sm"
          value={roots.some((r) => r.id === f.parent_id) ? f.parent_id : ""}
          onChange={(e) => setF({ ...f, parent_id: e.target.value })}
        >
          <option value="">Top-level category</option>
          {roots.map((r) => (
            <option key={r.id} value={r.id}>
              Subcategory of: {r.name}
            </option>
          ))}
        </select>
        <Input
          inputMode="decimal"
          placeholder="Default price"
          value={f.default_price}
          onChange={(e) => setF({ ...f, default_price: e.target.value })}
        />
        <div className="flex gap-2">
          <Input
            type="color"
            className="h-9 w-12 p-1"
            value={f.color}
            onChange={(e) => setF({ ...f, color: e.target.value })}
          />
          <Button type="submit" variant="hero" className="flex-1">
            <Plus /> Add
          </Button>
        </div>
      </form>

      {q.error ? (
        <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
          <span>{errorMessage(q.error)}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>
            Retry
          </Button>
        </div>
      ) : cats.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No custom categories in <b>{moduleKey}</b> yet.
        </p>
      ) : (
        <div className="space-y-2">
          {cats.map((c) => {
            const parent = c.parent_id ? cats.find((x) => x.id === c.parent_id) : null;
            return (
              <div
                key={c.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface-alt/40 px-3 py-2 text-sm"
              >
                <span className="flex items-center gap-2">
                  <span className="size-3 rounded-full" style={{ backgroundColor: c.color }} />
                  <span className="font-medium">{c.name}</span>
                  {parent && (
                    <Badge variant="outline" className="text-[10px]">
                      {parent.name}
                    </Badge>
                  )}
                  {c.default_price > 0 && (
                    <span className="text-xs text-muted-foreground">{c.default_price}</span>
                  )}
                </span>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Archive category"
                  onClick={() => {
                    if (window.confirm(`Archive "${c.name}"?`)) {
                      void archiveFn({ data: { businessId, id: c.id } })
                        .then(() =>
                          qc.invalidateQueries({ queryKey: ["mod-cats", businessId, moduleKey] }),
                        )
                        .catch((err) => toast.error(errorMessage(err)));
                    }
                  }}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </SectionCard>
  );
}

// ---------- 4. Dynamic Workflow Builder ----------
function WorkflowBuilderPanel({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const listFn = useServerFn(listWorkflowStages);
  const seedFn = useServerFn(seedDefaultWorkflow);
  const addFn = useServerFn(addWorkflowStage);
  const delFn = useServerFn(deleteWorkflowStage);
  const [moduleKey, setModuleKey] = useState("projects");
  const [label, setLabel] = useState("");
  const [color, setColor] = useState("#3b82f6");
  const [approval, setApproval] = useState(false);
  const [notify, setNotify] = useState(false);

  const q = useQuery({
    queryKey: ["cwf-stages", businessId, moduleKey],
    queryFn: () => listFn({ data: { businessId, moduleKey } }),
  });

  async function onAdd(e: FormEvent) {
    e.preventDefault();
    try {
      await addFn({
        data: {
          businessId,
          moduleKey,
          label: label.trim(),
          color,
          requires_approval: approval,
          notify_customer: notify,
          sort_order: (q.data?.length ?? 0) + 1,
        },
      });
      setLabel("");
      setApproval(false);
      setNotify(false);
      await qc.invalidateQueries({ queryKey: ["cwf-stages", businessId, moduleKey] });
      toast.success("Workflow stage added");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <SectionCard
      title="Dynamic workflow stage builder"
      description="Define custom operational stages, approval gates, and customer notifications for each module."
      actions={
        (q.data ?? []).length === 0 ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              void seedFn({ data: { businessId, moduleKey } })
                .then(() =>
                  qc.invalidateQueries({ queryKey: ["cwf-stages", businessId, moduleKey] }),
                )
                .catch((err) => toast.error(errorMessage(err)))
            }
          >
            <Layers className="size-3.5" /> Seed 8 default stages
          </Button>
        ) : undefined
      }
    >
      <div className="mb-4 flex flex-wrap gap-1.5">
        {MODULE_SCOPES.map((m) => (
          <Button
            key={m.key}
            size="sm"
            variant={moduleKey === m.key ? "hero" : "outline"}
            onClick={() => setModuleKey(m.key)}
          >
            {m.label}
          </Button>
        ))}
      </div>

      <form
        onSubmit={onAdd}
        className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-border p-3"
      >
        <Input
          required
          className="max-w-xs"
          placeholder="Stage label (e.g. Album Proofing)"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
        <Input
          type="color"
          className="h-9 w-12 p-1"
          value={color}
          onChange={(e) => setColor(e.target.value)}
        />
        <label className="flex items-center gap-1.5 text-xs">
          <Switch className="shrink-0" checked={approval} onCheckedChange={setApproval} /> Requires approval
        </label>
        <label className="flex items-center gap-1.5 text-xs">
          <Switch className="shrink-0" checked={notify} onCheckedChange={setNotify} /> Notify customer
        </label>
        <Button type="submit" size="sm" variant="hero">
          <Plus /> Add stage
        </Button>
      </form>

      {q.error ? (
        <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
          <span>{errorMessage(q.error)}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>
            Retry
          </Button>
        </div>
      ) : (q.data ?? []).length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <AlertTriangle className="size-4 text-warning" /> No stages configured yet for{" "}
          <b>{moduleKey}</b>. Seed defaults or add your own stages above.
        </p>
      ) : (
        <ol className="space-y-2">
          {q.data!.map((s, idx) => (
            <li
              key={s.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface-alt/40 px-3 py-2 text-sm"
            >
              <span className="flex items-center gap-2">
                <Label className="font-mono text-xs text-muted-foreground">{idx + 1}.</Label>
                <span className="size-3 rounded-full" style={{ backgroundColor: s.color }} />
                <span className="font-medium">{s.label}</span>
                {s.requires_approval && (
                  <Badge variant="outline" className="text-[10px]">
                    Approval gate
                  </Badge>
                )}
                {s.notify_customer && (
                  <Badge variant="secondary" className="text-[10px]">
                    Notify customer
                  </Badge>
                )}
              </span>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Delete stage"
                onClick={() => {
                  if (window.confirm(`Remove workflow stage "${s.label}"?`)) {
                    void delFn({ data: { businessId, id: s.id } })
                      .then(() =>
                        qc.invalidateQueries({ queryKey: ["cwf-stages", businessId, moduleKey] }),
                      )
                      .catch((err) => toast.error(errorMessage(err)));
                  }
                }}
              >
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ol>
      )}
    </SectionCard>
  );
}
