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
import { has } from "./common";
import type { ModuleScreenProps } from "./registry";
import { supabase } from "@/integrations/supabase/client";
import {
  getCategorySpecialisation,
  type BusinessCategorySpecialisation,
} from "@/lib/business-category-specialisation";
import { errorMessage } from "@/lib/db";
import { invalidateBusinessConfig } from "@/lib/config-sync";
import { emitLiveSync } from "@/lib/live-sync";
import {
  filterWidgetsForModels,
  MODULE_SCOPES,
  OPERATIONAL_MODELS,
  SETUP_WIZARD_STEPS,
  SMART_DASHBOARD_WIDGETS,
} from "@/lib/customisation-engine-rules";
import { MultiDaySessionsPanel } from "./MultiDaySessionsPanel";
import {
  addWorkflowStage,
  archiveModuleCategory,
  deleteWorkflowStage,
  listModuleCategories,
  listWorkflowStages,
  loadCustomisationState,
  saveBusinessFeatureConfig,
  saveModuleCategory,
  seedDefaultWorkflow,
  type FeaturePackageRow,
} from "@/lib/customisation-engine.functions";

export type FeatureCustomisationEngineProps = ModuleScreenProps & {
  businessType?: string | null | undefined;
  industryCategory?: string | null | undefined;
};

/**
 * Universal Business Feature Customisation Engine:
 * 1. Dynamic Feature Packages, Operational Models, Smart Dashboard Widgets & 13-Step Setup Tracker
 * 2. Universal Multi-Day & Multi-Session Scheduling Engine (extends existing `projects`)
 * 3. Contextual Category & Subcategory Builder (strictly scoped by module)
 * 4. Dynamic Workflow Stage Builder (per module)
 */
export function FeatureCustomisationEngine({
  businessId,
  perms,
  myStaffId,
  businessType,
  industryCategory,
}: FeatureCustomisationEngineProps) {
  const metaQ = useQuery({
    queryKey: ["business-category-meta", businessId],
    enabled:
      Boolean(businessId) &&
      businessType === undefined &&
      industryCategory === undefined,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("businesses")
        .select("business_type, industry_category, custom_business_type_name, name")
        .eq("id", businessId)
        .maybeSingle();
      if (error) return null;
      return data;
    },
  });

  const resolvedBusinessType = businessType ?? metaQ.data?.business_type;
  const resolvedIndustryCategory =
    industryCategory ??
    (metaQ.data?.industry_category || metaQ.data?.custom_business_type_name || undefined);

  const spec = useMemo(
    () =>
      getCategorySpecialisation(
        resolvedBusinessType ?? null,
        resolvedIndustryCategory ?? null,
      ),
    [resolvedBusinessType, resolvedIndustryCategory],
  );

  const canManageConfig =
    !perms ||
    perms.all ||
    has(perms, "projects.manage") ||
    has(perms, "shoots.manage") ||
    has(perms, "bookings.manage") ||
    has(perms, "crm.manage");

  if (!canManageConfig) {
    return (
      <div className="space-y-4">
        <div className="glass rounded-2xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-xl font-bold">
                <CalendarDays className="size-5 text-primary" /> Assigned {spec.projectNoun}s &amp;{" "}
                {spec.sessionNoun}s
              </h2>
              <p className="text-sm text-muted-foreground">{spec.summary}</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="secondary">
                Specialized for {spec.icon} {spec.sectorBadge}
              </Badge>
              <Badge variant="outline">Live Team Sync</Badge>
            </div>
          </div>
        </div>
        <MultiDaySessionsPanel
          businessId={businessId}
          canWrite={false}
          myStaffId={myStaffId ?? null}
          businessType={resolvedBusinessType}
          industryCategory={resolvedIndustryCategory}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="glass rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="flex items-center gap-2 text-xl font-bold">
              <SlidersHorizontal className="size-5 text-primary" /> Business Feature Customisation
              Engine
            </h2>
            <p className="text-sm text-muted-foreground">{spec.summary}</p>
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              {spec.keyModules.map((mod) => (
                <Badge key={mod} variant="outline" className="text-[11px]">
                  {mod}
                </Badge>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="secondary">
              Specialized for {spec.icon} {spec.sectorBadge}
            </Badge>
            <Badge variant="outline">Zero-Hardcode Architecture</Badge>
          </div>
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
          <PackagesAndDashboardPanel businessId={businessId} spec={spec} />
        </TabsContent>
        <TabsContent value="sessions">
          <MultiDaySessionsPanel
            businessId={businessId}
            canWrite
            myStaffId={myStaffId ?? null}
            businessType={resolvedBusinessType}
            industryCategory={resolvedIndustryCategory}
          />
        </TabsContent>
        <TabsContent value="categories">
          <CategoryBuilderPanel businessId={businessId} spec={spec} />
        </TabsContent>
        <TabsContent value="workflows">
          <WorkflowBuilderPanel businessId={businessId} spec={spec} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ---------- 1. Packages, Models, Widgets & 13-Step Wizard ----------
function PackagesAndDashboardPanel({
  businessId,
  spec,
}: {
  businessId: string;
  spec: BusinessCategorySpecialisation;
}) {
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
      emitLiveSync({ businessId, domains: ["ops", "calendar", "shoots"] });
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
        title={`Dynamic feature packages (${spec.icon} ${spec.sectorBadge})`}
        description={`Recommended capabilities for ${spec.label}: ${spec.keyModules.join(", ")}. Activate one or combine multiple packages; entitlements stay separate from user permissions.`}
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
// Rendered via exported MultiDaySessionsPanel component.

// ---------- 3. Contextual Category & Subcategory Builder ----------
function CategoryBuilderPanel({
  businessId,
  spec,
}: {
  businessId: string;
  spec: BusinessCategorySpecialisation;
}) {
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
      emitLiveSync({ businessId, domains: ["ops", "calendar"] });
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
        className="mb-4 grid items-end gap-2.5 rounded-xl border border-dashed border-border p-3.5 sm:grid-cols-4"
      >
        <div className="grid gap-1">
          <Label htmlFor="fce-cat-name" className="text-[11px] font-medium text-muted-foreground">
            Category name *
          </Label>
          <Input
            id="fce-cat-name"
            required
            placeholder={`e.g. ${spec.teamRolePresets[0] ?? "Service"}`}
            value={f.name}
            onChange={(e) => setF({ ...f, name: e.target.value })}
          />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="fce-cat-parent" className="text-[11px] font-medium text-muted-foreground">
            Parent category
          </Label>
          <select
            id="fce-cat-parent"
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
        </div>
        <div className="grid gap-1">
          <Label htmlFor="fce-cat-price" className="text-[11px] font-medium text-muted-foreground">
            Default rate / price
          </Label>
          <Input
            id="fce-cat-price"
            inputMode="decimal"
            placeholder="0.00"
            value={f.default_price}
            onChange={(e) => setF({ ...f, default_price: e.target.value })}
          />
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="grid gap-1">
            <Label htmlFor="fce-cat-color" className="text-[11px] font-medium text-muted-foreground">
              Color
            </Label>
            <Input
              id="fce-cat-color"
              type="color"
              className="h-9 w-12 p-1"
              value={f.color}
              onChange={(e) => setF({ ...f, color: e.target.value })}
            />
          </div>
          <Button type="submit" variant="hero" className="min-w-[6rem] flex-1">
            <Plus /> Add
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 sm:col-span-4">
          <span className="text-[11px] text-muted-foreground">
            {spec.icon} {spec.sectorBadge} quick presets:
          </span>
          {spec.teamRolePresets.map((role) => (
            <button
              key={role}
              type="button"
              onClick={() => setF((prev) => ({ ...prev, name: role }))}
              className="rounded-full border border-dashed border-border px-2 py-0.5 text-[11px] text-muted-foreground hover:border-primary hover:text-foreground"
            >
              + {role}
            </button>
          ))}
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
function WorkflowBuilderPanel({
  businessId,
  spec,
}: {
  businessId: string;
  spec: BusinessCategorySpecialisation;
}) {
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
      emitLiveSync({ businessId, domains: ["ops", "calendar"] });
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
        className="mb-4 flex flex-wrap items-end gap-2.5 rounded-xl border border-dashed border-border p-3"
      >
        <div className="grid min-w-[14rem] flex-1 gap-1 sm:max-w-xs">
          <Label htmlFor="fce-stage-label" className="text-[11px] font-medium text-muted-foreground">
            Workflow stage name *
          </Label>
          <Input
            id="fce-stage-label"
            required
            placeholder={`e.g. ${spec.sessionNoun} Ready`}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="fce-stage-color" className="text-[11px] font-medium text-muted-foreground">
            Badge color
          </Label>
          <Input
            id="fce-stage-color"
            type="color"
            className="h-9 w-12 p-1"
            value={color}
            onChange={(e) => setColor(e.target.value)}
          />
        </div>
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
