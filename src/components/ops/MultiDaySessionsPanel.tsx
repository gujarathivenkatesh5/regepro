import { useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  CalendarDays,
  Check,
  Copy,
  Pencil,
  Plus,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { CopyOrderReviewLinkButton } from "@/components/ops/OrderReviewLinkButton";
import { PriceListPicker, useBusinessPriceList } from "@/components/crm/PriceListPicker";
import { useBusinessLocale } from "./common";
import { supabase } from "@/integrations/supabase/client";
import { getCategorySpecialisation } from "@/lib/business-category-specialisation";
import { errorMessage } from "@/lib/db";
import { emitLiveSync } from "@/lib/live-sync";
import { inferItemTypeFromSource, type PriceItem } from "@/lib/quote-rules";
import {
  ALL_SUGGESTED_SERVICE_ROLES,
  extractSessionCategoryTeams,
  mergeCategoryTeamsIntoSessionFields,
  normalizeCategoryTeams,
  type CategoryTeamAssignment,
  type SessionLineItem,
} from "@/lib/multi-session-quote";
import {
  addProjectDay,
  addProjectSession,
  createUniversalProject,
  deleteProjectDay,
  deleteProjectSession,
  listModuleCategories,
  listProjectTeamMembers,
  listUniversalProjects,
  loadProjectTimeline,
  updateProjectDay,
  updateProjectSession,
  updateSessionStatus,
  updateUniversalProject,
  type ProjectSessionRow,
  type ProjectSummaryRow,
} from "@/lib/customisation-engine.functions";

const splitTags = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

const PROJECT_STATUSES = ["planning", "active", "on_hold", "completed", "cancelled"] as const;
const SESSION_STATUSES = [
  "scheduled",
  "in_progress",
  "awaiting_approval",
  "completed",
  "delivered",
  "cancelled",
] as const;

type DraftCatRow = {
  id: string;
  category: string;
  staffIds: string[];
  extraNames: string;
};

type DraftSessionLine = {
  id: string;
  name: string;
  item_type: "service" | "product" | "package";
  qty: string;
  unit: string;
  price: string;
  estimated_cost: string;
  description: string;
  product_id: string | null;
};

function uidRow(): string {
  return Math.random().toString(36).slice(2, 10);
}

function normalizeSessionLineItems(raw: unknown): SessionLineItem[] {
  if (!Array.isArray(raw)) return [];
  const out: SessionLineItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const name = String(obj["name"] ?? "").trim();
    if (!name) continue;
    const kindRaw = String(obj["item_type"] ?? "").trim();
    const item_type =
      kindRaw === "product" || kindRaw === "package" ? kindRaw : "service";
    out.push({
      name: name.slice(0, 160),
      description: String(obj["description"] ?? "").trim().slice(0, 300),
      qty: Math.max(0.01, Number(obj["qty"] ?? 1) || 1),
      unit: String(obj["unit"] ?? "").trim().slice(0, 20),
      price: Math.max(0, Number(obj["price"] ?? 0) || 0),
      ...(obj["estimated_cost"] != null
        ? { estimated_cost: Math.max(0, Number(obj["estimated_cost"]) || 0) }
        : {}),
      item_type,
      product_id: typeof obj["product_id"] === "string" ? obj["product_id"] : null,
      ...(obj["service_role"] ? { service_role: String(obj["service_role"]).trim() } : {}),
    });
  }
  return out;
}

function draftLinesToSaved(rows: readonly DraftSessionLine[]): SessionLineItem[] {
  return rows
    .filter((r) => r.name.trim())
    .map((r) => ({
      name: r.name.trim().slice(0, 160),
      description: r.description.trim().slice(0, 300),
      qty: Math.max(0.01, Number(r.qty) || 1),
      unit: r.unit.trim().slice(0, 20),
      price: Math.max(0, Number(r.price) || 0),
      ...(r.estimated_cost.trim() !== ""
        ? { estimated_cost: Math.max(0, Number(r.estimated_cost) || 0) }
        : {}),
      item_type: r.item_type,
      product_id: r.product_id,
    }));
}

function savedLinesToDraft(items: readonly SessionLineItem[]): DraftSessionLine[] {
  return items.map((it) => ({
    id: uidRow(),
    name: it.name,
    item_type: it.item_type ?? "service",
    qty: String(it.qty ?? 1),
    unit: it.unit ?? "",
    price: String(it.price ?? 0),
    estimated_cost: it.estimated_cost != null ? String(it.estimated_cost) : "",
    description: it.description ?? "",
    product_id: it.product_id ?? null,
  }));
}

function SessionLineItemsEditor({
  rows,
  onChange,
  priceList,
  currency,
  onApplyTotals,
}: {
  rows: DraftSessionLine[];
  onChange: (next: DraftSessionLine[]) => void;
  priceList: readonly PriceItem[];
  currency: string;
  onApplyTotals?: (clientTotal: number, costTotal: number) => void;
}) {
  const clientSum = rows.reduce(
    (sum, r) =>
      sum +
      (r.name.trim()
        ? (Math.max(0, Number(r.qty) || 0)) * (Math.max(0, Number(r.price) || 0))
        : 0),
    0,
  );
  const costSum = rows.reduce(
    (sum, r) =>
      sum +
      (r.name.trim()
        ? (Math.max(0, Number(r.qty) || 0)) * (Math.max(0, Number(r.estimated_cost) || 0))
        : 0),
    0,
  );

  const addBlank = (kind: "service" | "product" | "package") =>
    onChange([
      ...rows,
      {
        id: uidRow(),
        name: "",
        item_type: kind,
        qty: "1",
        unit: kind === "product" ? "pcs" : kind === "package" ? "package" : "service",
        price: "",
        estimated_cost: "",
        description: "",
        product_id: null,
      },
    ]);

  const applyFromCatalog = (rowId: string, item: PriceItem) =>
    onChange(
      rows.map((r) =>
        r.id !== rowId
          ? r
          : {
              ...r,
              name: item.name,
              item_type: item.itemType ?? inferItemTypeFromSource(item.source),
              unit: item.unit || r.unit || "unit",
              price: String(item.price),
              description: item.description || r.description,
              product_id: item.productId,
            },
      ),
    );

  return (
    <div className="space-y-2 rounded-xl border border-dashed border-border bg-surface-alt/25 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          Custom Products, Services &amp; Packages ({rows.filter((r) => r.name.trim()).length})
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {priceList.length > 0 && (
            <PriceListPicker
              items={priceList}
              currency={currency}
              buttonLabel="+ From Catalog"
              onSelect={(item) =>
                onChange([
                  ...rows,
                  {
                    id: uidRow(),
                    name: item.name,
                    item_type: item.itemType ?? inferItemTypeFromSource(item.source),
                    qty: "1",
                    unit: item.unit || "unit",
                    price: String(item.price),
                    estimated_cost: "",
                    description: item.description,
                    product_id: item.productId,
                  },
                ])
              }
            />
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-7 px-2 text-xs"
            onClick={() => addBlank("service")}
          >
            <Plus className="size-3" /> Service
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-7 px-2 text-xs"
            onClick={() => addBlank("product")}
          >
            <Plus className="size-3" /> Product
          </Button>
        </div>
      </div>

      {rows.length > 0 && (
        <div className="space-y-1.5">
          {rows.map((r) => (
            <div
              key={r.id}
              className="grid gap-1.5 rounded-lg border border-border bg-card p-2 text-xs sm:grid-cols-[84px_minmax(0,1.4fr)_56px_64px_82px_82px_auto]"
            >
              <select
                aria-label="Session item type"
                className="h-8 rounded-md border border-input bg-background px-1.5 text-xs"
                value={r.item_type}
                onChange={(e) =>
                  onChange(
                    rows.map((x) =>
                      x.id === r.id
                        ? {
                            ...x,
                            item_type: e.target.value as "service" | "product" | "package",
                          }
                        : x,
                    ),
                  )
                }
              >
                <option value="service">Service</option>
                <option value="product">Product</option>
                <option value="package">Package</option>
              </select>
              <div className="flex min-w-0 items-center gap-1">
                <Input
                  className="h-8 min-w-0 flex-1 text-xs"
                  placeholder="Custom product or service *"
                  value={r.name}
                  onChange={(e) =>
                    onChange(
                      rows.map((x) =>
                        x.id === r.id ? { ...x, name: e.target.value, product_id: null } : x,
                      ),
                    )
                  }
                />
                {priceList.length > 0 && (
                  <PriceListPicker
                    items={priceList}
                    currency={currency}
                    selectedName={r.name}
                    buttonLabel=""
                    onSelect={(item) => applyFromCatalog(r.id, item)}
                  />
                )}
              </div>
              <Input
                className="h-8 text-xs tabular-nums"
                placeholder="Qty"
                inputMode="decimal"
                value={r.qty}
                onChange={(e) =>
                  onChange(rows.map((x) => (x.id === r.id ? { ...x, qty: e.target.value } : x)))
                }
              />
              <Input
                className="h-8 text-xs"
                placeholder="Unit"
                value={r.unit}
                onChange={(e) =>
                  onChange(rows.map((x) => (x.id === r.id ? { ...x, unit: e.target.value } : x)))
                }
              />
              <Input
                className="h-8 text-xs tabular-nums"
                placeholder="Rate"
                inputMode="decimal"
                value={r.price}
                onChange={(e) =>
                  onChange(rows.map((x) => (x.id === r.id ? { ...x, price: e.target.value } : x)))
                }
              />
              <Input
                className="h-8 text-xs tabular-nums"
                placeholder="Cost"
                inputMode="decimal"
                value={r.estimated_cost}
                onChange={(e) =>
                  onChange(
                    rows.map((x) =>
                      x.id === r.id ? { ...x, estimated_cost: e.target.value } : x,
                    ),
                  )
                }
              />
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-8 text-destructive"
                aria-label="Remove session item"
                onClick={() => onChange(rows.filter((x) => x.id !== r.id))}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </div>
          ))}
          {onApplyTotals && (clientSum > 0 || costSum > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-muted-foreground">
              <span>
                Items total: {Math.round(clientSum * 100) / 100} {currency}
                {costSum > 0 ? ` · Cost: ${Math.round(costSum * 100) / 100} ${currency}` : ""}
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="min-h-6 px-2 text-[11px] text-primary"
                onClick={() =>
                  onApplyTotals(
                    Math.round(clientSum * 100) / 100,
                    Math.round(costSum * 100) / 100,
                  )
                }
              >
                Apply items total to session price
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function draftRowsToCategoryTeams(rows: readonly DraftCatRow[]): CategoryTeamAssignment[] {
  return rows
    .filter((r) => r.category.trim())
    .map((r) => ({
      category: r.category.trim(),
      staffIds: [...r.staffIds],
      staffNames: splitTags(r.extraNames),
    }));
}

function categoryTeamsToDraftRows(teams: readonly CategoryTeamAssignment[]): DraftCatRow[] {
  if (teams.length === 0) return [];
  return teams.map((t) => ({
    id: uidRow(),
    category: t.category,
    staffIds: [...t.staffIds],
    extraNames: t.staffNames.filter((n) => !t.staffIds.includes(n)).join(", "),
  }));
}

function CategoryTeamEditor({
  rows,
  onChange,
  teamMembers,
  roleSuggestions,
  specializedRoles = [],
  sectorBadge,
  sectorIcon,
  title = "Category-wise team assignments",
}: {
  rows: DraftCatRow[];
  onChange: (next: DraftCatRow[]) => void;
  teamMembers: { id: string; full_name: string; role_name?: string }[];
  roleSuggestions: string[];
  specializedRoles?: readonly string[] | undefined;
  sectorBadge?: string | undefined;
  sectorIcon?: string | undefined;
  title?: string;
}) {
  const [openRowId, setOpenRowId] = useState<string | null>(null);
  const [showAllPresets, setShowAllPresets] = useState(false);
  const nameMap = useMemo(
    () => new Map(teamMembers.map((m) => [m.id, m.full_name])),
    [teamMembers],
  );

  function addOrFocusRole(role: string) {
    const clean = role.trim();
    if (!clean) return;
    const existing = rows.find((r) => r.category.trim().toLowerCase() === clean.toLowerCase());
    if (existing) {
      setOpenRowId(existing.id);
      return;
    }
    const emptyRow = rows.find((r) => !r.category.trim());
    if (emptyRow) {
      onChange(rows.map((r) => (r.id === emptyRow.id ? { ...r, category: clean } : r)));
      setOpenRowId(emptyRow.id);
      return;
    }
    const id = uidRow();
    onChange([...rows, { id, category: clean, staffIds: [], extraNames: "" }]);
    setOpenRowId(id);
  }

  const displayedPresets = showAllPresets ? roleSuggestions.slice(0, 20) : specializedRoles;

  return (
    <div className="space-y-2 rounded-xl border border-border bg-surface-alt/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
          <Users className="size-3.5 text-primary" /> {title}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {roleSuggestions.length > specializedRoles.length && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="min-h-7 px-2 text-[11px] text-muted-foreground"
              onClick={() => setShowAllPresets((v) => !v)}
            >
              {showAllPresets
                ? `Show ${sectorBadge ?? "category"} roles`
                : "Universal / studio presets"}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-7 text-xs"
            onClick={() => {
              const id = uidRow();
              onChange([...rows, { id, category: "", staffIds: [], extraNames: "" }]);
              setOpenRowId(id);
            }}
          >
            <Plus className="size-3" /> Add category team
          </Button>
        </div>
      </div>

      {displayedPresets.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-muted-foreground">
            {showAllPresets
              ? "All industry presets:"
              : `${sectorIcon ? `${sectorIcon} ` : ""}${sectorBadge ?? "Quick roles"}:`}
          </span>
          {displayedPresets.map((role) => {
            const active = rows.some((r) => r.category.trim().toLowerCase() === role.toLowerCase());
            return (
              <button
                key={role}
                type="button"
                onClick={() => addOrFocusRole(role)}
                className={`rounded-full border px-2 py-0.5 text-[11px] transition-colors ${
                  active
                    ? "border-primary bg-primary/10 font-medium text-primary"
                    : "border-dashed border-border text-muted-foreground hover:border-primary hover:text-foreground"
                }`}
              >
                + {role}
              </button>
            );
          })}
        </div>
      )}

      {rows.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">
          {specializedRoles.length > 0
            ? `Click a role chip above (${specializedRoles.slice(0, 4).join(", ")}) or add any custom category to assign staff.`
            : "Group staff per service category or custom work category."}
        </p>
      ) : (
        <div className="space-y-2">
          {rows.map((row) => {
            const pickerOpen = openRowId === row.id;
            const selectedNames = row.staffIds
              .map((id) => nameMap.get(id) ?? id)
              .filter(Boolean);
            return (
              <div key={row.id} className="space-y-2 rounded-lg border border-border bg-background p-2.5">
                <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] sm:items-center">
                  <Input
                    list="uni-role-suggestions"
                    className="h-8 text-xs"
                    placeholder={`Category / role (e.g. ${specializedRoles[0] ?? "Lead"})`}
                    value={row.category}
                    onChange={(e) =>
                      onChange(
                        rows.map((x) => (x.id === row.id ? { ...x, category: e.target.value } : x)),
                      )
                    }
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant={row.staffIds.length > 0 ? "secondary" : "outline"}
                    className="min-h-8 text-xs"
                    onClick={() => setOpenRowId(pickerOpen ? null : row.id)}
                  >
                    <Users className="size-3" />
                    {row.staffIds.length > 0
                      ? `${row.staffIds.length} staff`
                      : "Pick team"}
                  </Button>
                  <Input
                    className="h-8 text-xs"
                    placeholder="External/extra crew (optional)"
                    value={row.extraNames}
                    onChange={(e) =>
                      onChange(
                        rows.map((x) => (x.id === row.id ? { ...x, extraNames: e.target.value } : x)),
                      )
                    }
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="size-8 text-destructive"
                    aria-label="Remove category team"
                    onClick={() => onChange(rows.filter((x) => x.id !== row.id))}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>

                {selectedNames.length > 0 && !pickerOpen && (
                  <div className="flex flex-wrap gap-1">
                    {selectedNames.map((nm) => (
                      <Badge key={nm} variant="secondary" className="text-[10px]">
                        {nm}
                      </Badge>
                    ))}
                  </div>
                )}

                {pickerOpen && (
                  <div className="grid gap-1.5 rounded-md border border-border bg-card p-2 sm:grid-cols-3">
                    {teamMembers.length === 0 ? (
                      <p className="text-xs text-muted-foreground sm:col-span-3">
                        No active team members yet.
                      </p>
                    ) : (
                      teamMembers.map((m) => {
                        const checked = row.staffIds.includes(m.id);
                        return (
                          <label key={m.id} className="flex cursor-pointer items-center gap-1.5 text-xs">
                            <Checkbox
                              checked={checked}
                              onCheckedChange={() =>
                                onChange(
                                  rows.map((x) =>
                                    x.id === row.id
                                      ? {
                                          ...x,
                                          staffIds: checked
                                            ? x.staffIds.filter((id) => id !== m.id)
                                            : [...x.staffIds, m.id],
                                        }
                                      : x,
                                  ),
                                )
                              }
                            />
                            <span className="truncate">
                              {m.full_name}
                              {m.role_name ? ` (${m.role_name})` : ""}
                            </span>
                          </label>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <datalist id="uni-role-suggestions">
        {roleSuggestions.map((r) => (
          <option key={r} value={r} />
        ))}
      </datalist>
    </div>
  );
}

/**
 * Universal Multi-Day & Multi-Session Scheduling Engine:
 * Works for ANY multi-day/multi-session engagement across industries with per-category team
 * assignments, date scheduling, conflict checks, client budgets/margins, and review links.
 */
export function MultiDaySessionsPanel({
  businessId,
  preselectedProjectId,
  hideProjectSelector = false,
  canWrite = true,
  myStaffId,
  businessType,
  industryCategory,
}: {
  businessId: string;
  preselectedProjectId?: string | undefined;
  hideProjectSelector?: boolean | undefined;
  canWrite?: boolean | undefined;
  myStaffId?: string | null | undefined;
  businessType?: string | null | undefined;
  industryCategory?: string | null | undefined;
}) {
  const qc = useQueryClient();
  const locale = useBusinessLocale(businessId);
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

  const spec = useMemo(
    () =>
      getCategorySpecialisation(
        businessType ?? metaQ.data?.business_type ?? null,
        industryCategory ??
          (metaQ.data?.industry_category || metaQ.data?.custom_business_type_name || null),
      ),
    [
      businessType,
      industryCategory,
      metaQ.data?.business_type,
      metaQ.data?.industry_category,
      metaQ.data?.custom_business_type_name,
    ],
  );
  const listProjFn = useServerFn(listUniversalProjects);
  const createProjFn = useServerFn(createUniversalProject);
  const updateProjFn = useServerFn(updateUniversalProject);
  const timelineFn = useServerFn(loadProjectTimeline);
  const teamFn = useServerFn(listProjectTeamMembers);
  const catsFn = useServerFn(listModuleCategories);
  const addDayFn = useServerFn(addProjectDay);
  const updDayFn = useServerFn(updateProjectDay);
  const delDayFn = useServerFn(deleteProjectDay);
  const addSessFn = useServerFn(addProjectSession);
  const updSessDetailsFn = useServerFn(updateProjectSession);
  const delSessFn = useServerFn(deleteProjectSession);
  const updSessFn = useServerFn(updateSessionStatus);

  const projsQ = useQuery({
    queryKey: ["uni-projects", businessId],
    queryFn: () => listProjFn({ data: { businessId } }),
  });

  const teamQ = useQuery({
    queryKey: ["uni-project-team", businessId],
    queryFn: () => teamFn({ data: { businessId } }),
  });

  const modCatsQ = useQuery({
    queryKey: ["mod-cats", businessId, "projects"],
    enabled: canWrite,
    queryFn: () => catsFn({ data: { businessId, moduleKey: "projects" } }),
  });

  const { data: priceList = [] } = useBusinessPriceList(businessId, canWrite);

  const [selectedProj, setSelectedProj] = useState<string | null>(null);
  const projectId = preselectedProjectId ?? selectedProj ?? projsQ.data?.[0]?.id ?? null;
  const activeProject = useMemo(
    () => (projsQ.data ?? []).find((p) => p.id === projectId) ?? null,
    [projsQ.data, projectId],
  );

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

  const roleSuggestions = useMemo(() => {
    const customNames = (modCatsQ.data ?? []).map((c) => c.name.trim()).filter(Boolean);
    return [...new Set([...customNames, ...spec.teamRolePresets, ...ALL_SUGGESTED_SERVICE_ROLES])];
  }, [modCatsQ.data, spec.teamRolePresets]);

  const [projForm, setProjForm] = useState({
    name: "",
    start_date: "",
    due_date: "",
  });
  const [editProjModal, setEditProjModal] = useState<{
    project: ProjectSummaryRow;
    name: string;
    status: (typeof PROJECT_STATUSES)[number];
    start_date: string;
    due_date: string;
    budget: string;
    manager_staff_id: string;
    description: string;
    categoryTeams: DraftCatRow[];
  } | null>(null);

  const [dayForm, setDayForm] = useState({
    label: "",
    day_date: "",
    day_end_date: "",
    location: "",
  });
  const [editingDay, setEditingDay] = useState<{
    id: string;
    label: string;
    day_date: string;
    day_end_date: string;
    location: string;
  } | null>(null);

  const [sessForm, setSessForm] = useState({
    dayId: "",
    session_date: "",
    session_name: "",
    session_type: "",
    start_time: "09:00",
    end_time: "12:00",
    location: "",
    budget: "",
    estimated_cost: "",
    categories: "",
    staffIds: [] as string[],
    extraStaff: "",
    resources: "",
    deliverables: "",
    notes: "",
    categoryTeams: [] as DraftCatRow[],
    lineItems: [] as DraftSessionLine[],
  });
  const [teamPickerOpen, setTeamPickerOpen] = useState(false);

  const [editSession, setEditSession] = useState<{
    row: ProjectSessionRow;
    dayId: string;
    session_date: string;
    session_name: string;
    session_type: string;
    start_time: string;
    end_time: string;
    location: string;
    budget: string;
    estimated_cost: string;
    categories: string;
    staffIds: string[];
    extraStaff: string;
    resources: string;
    deliverables: string;
    notes: string;
    categoryTeams: DraftCatRow[];
    lineItems: DraftSessionLine[];
  } | null>(null);

  const activeDay = useMemo(
    () => tlQ.data?.days.find((d) => d.id === sessForm.dayId) ?? tlQ.data?.days[0] ?? null,
    [tlQ.data?.days, sessForm.dayId],
  );

  const projectCategoryTeams = useMemo(
    () => normalizeCategoryTeams(activeProject?.custom?.["category_teams"]),
    [activeProject],
  );

  const invalidateAll = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["uni-timeline", businessId, projectId] }),
      qc.invalidateQueries({ queryKey: ["role-calendar", businessId] }),
      qc.invalidateQueries({ queryKey: ["uni-projects", businessId] }),
      qc.invalidateQueries({ queryKey: ["records", "projects", businessId] }),
      qc.invalidateQueries({ queryKey: ["staff-projects", businessId] }),
      qc.invalidateQueries({ queryKey: ["staff-assigned-work", businessId] }),
      ...(projectId ? [qc.invalidateQueries({ queryKey: ["project-detail", projectId] })] : []),
    ]);
    emitLiveSync({ businessId, domains: ["calendar", "shoots", "ops", "notifications"] });
  };

  async function onCreateProject(e: FormEvent) {
    e.preventDefault();
    if (!canWrite || !projForm.name.trim()) return;
    try {
      const res = await createProjFn({
        data: {
          businessId,
          name: projForm.name.trim(),
          start_date: projForm.start_date || null,
          due_date: projForm.due_date || null,
        },
      });
      setProjForm({ name: "", start_date: "", due_date: "" });
      setSelectedProj(res.id);
      await invalidateAll();
      toast.success("Project created");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  function openProjectEdit() {
    if (!activeProject) return;
    const st = PROJECT_STATUSES.includes(activeProject.status as (typeof PROJECT_STATUSES)[number])
      ? (activeProject.status as (typeof PROJECT_STATUSES)[number])
      : "planning";
    setEditProjModal({
      project: activeProject,
      name: activeProject.name,
      status: st,
      start_date: activeProject.start_date ?? "",
      due_date: activeProject.due_date ?? "",
      budget: activeProject.budget > 0 ? String(activeProject.budget) : "",
      manager_staff_id: activeProject.manager_staff_id ?? "",
      description: activeProject.description ?? "",
      categoryTeams: categoryTeamsToDraftRows(projectCategoryTeams),
    });
  }

  async function onSaveProjectEdit(e: FormEvent) {
    e.preventDefault();
    if (!editProjModal || !editProjModal.name.trim()) return;
    try {
      await updateProjFn({
        data: {
          businessId,
          projectId: editProjModal.project.id,
          name: editProjModal.name.trim(),
          status: editProjModal.status,
          start_date: editProjModal.start_date || null,
          due_date: editProjModal.due_date || null,
          budget: Math.max(0, Number(editProjModal.budget) || 0),
          manager_staff_id: editProjModal.manager_staff_id || null,
          description: editProjModal.description.trim(),
          category_teams: draftRowsToCategoryTeams(editProjModal.categoryTeams),
        },
      });
      setEditProjModal(null);
      await invalidateAll();
      toast.success("Project dates & teams updated");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function onAddDay(e: FormEvent) {
    e.preventDefault();
    if (!projectId || !canWrite) return;
    if (
      dayForm.day_date &&
      dayForm.day_end_date &&
      dayForm.day_end_date < dayForm.day_date
    ) {
      toast.error("Day end date cannot be earlier than start date.");
      return;
    }
    const nextDayNumber =
      Math.max(0, ...(tlQ.data?.days ?? []).map((d) => Number(d.day_number ?? 0))) + 1;
    try {
      await addDayFn({
        data: {
          businessId,
          projectId,
          day_number: nextDayNumber,
          day_date: dayForm.day_date || null,
          day_end_date: dayForm.day_end_date || null,
          label: dayForm.label.trim(),
          location: dayForm.location.trim(),
        },
      });
      setDayForm({ label: "", day_date: "", day_end_date: "", location: "" });
      await invalidateAll();
      toast.success("Day / phase added");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function onSaveEditDay() {
    if (!editingDay || !editingDay.label.trim() || !canWrite) return;
    if (
      editingDay.day_date &&
      editingDay.day_end_date &&
      editingDay.day_end_date < editingDay.day_date
    ) {
      toast.error("Day end date cannot be earlier than start date.");
      return;
    }
    try {
      await updDayFn({
        data: {
          businessId,
          id: editingDay.id,
          label: editingDay.label.trim(),
          day_date: editingDay.day_date || null,
          day_end_date: editingDay.day_end_date || null,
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
    const categoryTeams = draftRowsToCategoryTeams(sessForm.categoryTeams);
    const merged = mergeCategoryTeamsIntoSessionFields({
      categoryTeams,
      categories: splitTags(sessForm.categories),
      assignedStaff: sessForm.staffIds,
      extraStaff: splitTags(sessForm.extraStaff),
    });
    const savedLineItems = draftLinesToSaved(sessForm.lineItems);
    const itemsClientTotal = savedLineItems.reduce((s, x) => s + x.qty * x.price, 0);
    const itemsCostTotal = savedLineItems.reduce(
      (s, x) => s + x.qty * (x.estimated_cost ?? 0),
      0,
    );
    const manualDeliverables = splitTags(sessForm.deliverables);
    const nextDeliverables =
      manualDeliverables.length > 0
        ? manualDeliverables
        : savedLineItems.map((it) => (it.qty > 1 ? `${it.qty}× ${it.name}` : it.name)).slice(0, 30);
    try {
      const res = await addSessFn({
        data: {
          businessId,
          projectId,
          dayId: activeDay?.id ?? null,
          dayDate: activeDay?.day_date ?? null,
          session_date: sessForm.session_date.trim() || null,
          session_number:
            Math.max(0, ...(tlQ.data?.sessions ?? []).map((s) => Number(s.session_number ?? 0))) + 1,
          session_name: sessForm.session_name.trim(),
          session_type: sessForm.session_type.trim(),
          start_time: sessForm.start_time || null,
          end_time: sessForm.end_time || null,
          location: sessForm.location.trim(),
          budget: sessForm.budget.trim() !== "" ? Number(sessForm.budget) || 0 : itemsClientTotal,
          estimated_cost:
            sessForm.estimated_cost.trim() !== ""
              ? Number(sessForm.estimated_cost) || 0
              : itemsCostTotal,
          categories: merged.categories,
          assigned_staff: merged.assignedStaff,
          category_teams: merged.categoryTeams,
          line_items: savedLineItems,
          assigned_resources: splitTags(sessForm.resources),
          deliverables: nextDeliverables,
          notes: sessForm.notes.trim(),
        },
      });
      setSessForm({
        ...sessForm,
        session_date: "",
        session_name: "",
        session_type: "",
        location: "",
        budget: "",
        estimated_cost: "",
        categories: "",
        staffIds: [],
        extraStaff: "",
        resources: "",
        deliverables: "",
        notes: "",
        categoryTeams: [],
        lineItems: [],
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

  function openEditSessionDialog(s: ProjectSessionRow) {
    const catTeams = extractSessionCategoryTeams(s);
    const knownStaffIds = new Set(teamMembers.map((m) => m.id));
    const catTeamStaffSet = new Set(catTeams.flatMap((t) => [...t.staffIds, ...t.staffNames]));
    const standaloneStaffIds = s.assigned_staff.filter(
      (id) => knownStaffIds.has(id) && !catTeamStaffSet.has(id),
    );
    const standaloneExtras = s.assigned_staff.filter(
      (nm) => !knownStaffIds.has(nm) && !catTeamStaffSet.has(nm),
    );
    const customDate =
      typeof s.custom_values?.["session_date"] === "string"
        ? (s.custom_values["session_date"] as string)
        : "";
    const lineItems = savedLinesToDraft(
      normalizeSessionLineItems(s.custom_values?.["line_items"]),
    );

    setEditSession({
      row: s,
      dayId: s.day_id ?? "",
      session_date: customDate,
      session_name: s.session_name,
      session_type: s.session_type ?? "",
      start_time: s.start_time ? s.start_time.slice(0, 5) : "",
      end_time: s.end_time ? s.end_time.slice(0, 5) : "",
      location: s.location ?? "",
      budget: s.budget > 0 ? String(s.budget) : "",
      estimated_cost: s.estimated_cost > 0 ? String(s.estimated_cost) : "",
      categories: s.categories.join(", "),
      staffIds: standaloneStaffIds,
      extraStaff: standaloneExtras.join(", "),
      resources: s.assigned_resources.join(", "),
      deliverables: s.deliverables.join(", "),
      notes: s.notes ?? "",
      categoryTeams: categoryTeamsToDraftRows(catTeams),
      lineItems,
    });
  }

  async function onDuplicateSession(s: ProjectSessionRow) {
    if (!projectId || !canWrite) return;
    const catTeams = extractSessionCategoryTeams(s);
    const customDate =
      typeof s.custom_values?.["session_date"] === "string"
        ? (s.custom_values["session_date"] as string)
        : null;
    const targetDay = tlQ.data?.days.find((d) => d.id === s.day_id) ?? null;
    const lineItems = normalizeSessionLineItems(s.custom_values?.["line_items"]);
    try {
      await addSessFn({
        data: {
          businessId,
          projectId,
          dayId: s.day_id ?? null,
          dayDate: targetDay?.day_date ?? null,
          session_date: customDate,
          session_number:
            Math.max(0, ...(tlQ.data?.sessions ?? []).map((x) => Number(x.session_number ?? 0))) + 1,
          session_name: `${s.session_name} (Copy)`.slice(0, 160),
          session_type: s.session_type ?? "",
          start_time: s.start_time ?? null,
          end_time: s.end_time ?? null,
          location: s.location ?? "",
          budget: Number(s.budget ?? 0),
          estimated_cost: Number(s.estimated_cost ?? 0),
          categories: s.categories,
          assigned_staff: s.assigned_staff,
          category_teams: catTeams,
          line_items: lineItems,
          assigned_resources: s.assigned_resources,
          deliverables: s.deliverables,
          notes: s.notes ?? "",
        },
      });
      await invalidateAll();
      toast.success("Session duplicated");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function onSaveEditSession(e: FormEvent) {
    e.preventDefault();
    if (!editSession || !editSession.session_name.trim() || !canWrite) return;
    const categoryTeams = draftRowsToCategoryTeams(editSession.categoryTeams);
    const merged = mergeCategoryTeamsIntoSessionFields({
      categoryTeams,
      categories: splitTags(editSession.categories),
      assignedStaff: editSession.staffIds,
      extraStaff: splitTags(editSession.extraStaff),
    });
    const savedLineItems = draftLinesToSaved(editSession.lineItems);
    const targetDay = tlQ.data?.days.find((d) => d.id === editSession.dayId) ?? null;
    try {
      const res = await updSessDetailsFn({
        data: {
          businessId,
          id: editSession.row.id,
          dayId: targetDay?.id ?? null,
          dayDate: targetDay?.day_date ?? null,
          session_date: editSession.session_date.trim() || null,
          session_name: editSession.session_name.trim(),
          session_type: editSession.session_type.trim(),
          start_time: editSession.start_time || null,
          end_time: editSession.end_time || null,
          location: editSession.location.trim(),
          budget: Math.max(0, Number(editSession.budget) || 0),
          estimated_cost: Math.max(0, Number(editSession.estimated_cost) || 0),
          categories: merged.categories,
          assigned_staff: merged.assignedStaff,
          category_teams: merged.categoryTeams,
          line_items: savedLineItems,
          assigned_resources: splitTags(editSession.resources),
          deliverables: splitTags(editSession.deliverables),
          notes: editSession.notes.trim(),
        },
      });
      setEditSession(null);
      await invalidateAll();
      if (res.conflicts.length > 0) {
        toast.warning(
          `Session updated — ${res.conflicts.length} scheduling conflict(s) detected!`,
        );
      } else {
        toast.success("Session updated");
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
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-surface-alt/40 px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary" className="gap-1 font-medium">
            Specialized for {spec.icon} {spec.sectorBadge}
          </Badge>
          <span className="text-muted-foreground">{spec.summary}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
          <span>{spec.projectNoun}</span>
          <span>·</span>
          <span>{spec.dayNoun}</span>
          <span>·</span>
          <span>{spec.sessionNoun}</span>
        </div>
      </div>

      {!hideProjectSelector && (
        <SectionCard
          title={`${spec.projectNoun} — Multi-day & multi-session planner`}
          description={`Schedule ${spec.dayNoun.toLowerCase()}s and ${spec.sessionNoun.toLowerCase()}s with category-wise teams, conflict checks, and live sync across dashboards.`}
        >
          {canWrite && (
            <form onSubmit={onCreateProject} className="mb-4 grid items-end gap-2.5 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
              <div className="grid gap-1">
                <Label htmlFor="ms-proj-name" className="text-[11px] font-medium text-muted-foreground">
                  {spec.projectNoun} name *
                </Label>
                <Input
                  id="ms-proj-name"
                  required
                  placeholder={`New ${spec.projectNoun.toLowerCase()} name…`}
                  value={projForm.name}
                  onChange={(e) => setProjForm({ ...projForm, name: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="ms-proj-start" className="text-[11px] font-medium text-muted-foreground">
                  Start date
                </Label>
                <Input
                  id="ms-proj-start"
                  type="date"
                  aria-label="Project start date"
                  title="Start date"
                  value={projForm.start_date}
                  onChange={(e) => setProjForm({ ...projForm, start_date: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="ms-proj-due" className="text-[11px] font-medium text-muted-foreground">
                  End / due date
                </Label>
                <Input
                  id="ms-proj-due"
                  type="date"
                  aria-label="Project due date"
                  title="End / due date"
                  value={projForm.due_date}
                  onChange={(e) => setProjForm({ ...projForm, due_date: e.target.value })}
                />
              </div>
              <Button type="submit" size="sm" variant="hero">
                <Plus /> Create {spec.projectNoun.split("/")[0]?.trim().toLowerCase() || "project"}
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
              No projects assigned or created yet — create one above or sync one from CRM → Quotations.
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

      {activeProject && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-xs">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-foreground">{activeProject.name}</span>
              <Badge variant="outline" className="text-[10px] capitalize">
                {activeProject.status.replace(/_/g, " ")}
              </Badge>
              {(activeProject.start_date || activeProject.due_date) && (
                <span className="inline-flex items-center gap-1 text-muted-foreground">
                  <CalendarDays className="size-3.5" />
                  {activeProject.start_date || "—"} → {activeProject.due_date || "—"}
                </span>
              )}
              {activeProject.manager_staff_id && (
                <Badge variant="secondary" className="text-[10px]">
                  Coordinator: {teamNameMap.get(activeProject.manager_staff_id) ?? "Assigned"}
                </Badge>
              )}
            </div>
            {projectCategoryTeams.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {projectCategoryTeams.map((ct) => {
                  const labels = [
                    ...ct.staffIds.map((id) => teamNameMap.get(id) ?? id),
                    ...ct.staffNames.filter((n) => !ct.staffIds.includes(n)),
                  ];
                  return (
                    <Badge key={ct.category} variant="secondary" className="text-[10px]">
                      {ct.category}: {labels.length > 0 ? labels.join(", ") : "Unassigned"}
                    </Badge>
                  );
                })}
              </div>
            )}
          </div>
          {canWrite && (
            <Button type="button" size="sm" variant="outline" onClick={openProjectEdit}>
              <Pencil className="size-3.5" /> Edit dates &amp; category teams
            </Button>
          )}
        </div>
      )}

      {projectId && canWrite && (
        <div className="grid gap-4 lg:grid-cols-2">
          <SectionCard title={`Days / Phases (${spec.dayNoun})`}>
            <form onSubmit={onAddDay} className="grid items-end gap-2.5 sm:grid-cols-4">
              <div className="grid gap-1">
                <Label htmlFor="ms-day-label" className="text-[11px] font-medium text-muted-foreground">
                  {spec.dayNoun} label *
                </Label>
                <Input
                  id="ms-day-label"
                  required
                  placeholder={`Label (e.g. ${spec.dayNoun} 1)`}
                  value={dayForm.label}
                  onChange={(e) => setDayForm({ ...dayForm, label: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="ms-day-date" className="text-[11px] font-medium text-muted-foreground">
                  Start date
                </Label>
                <Input
                  id="ms-day-date"
                  type="date"
                  value={dayForm.day_date}
                  onChange={(e) => setDayForm({ ...dayForm, day_date: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="ms-day-end-date" className="text-[11px] font-medium text-muted-foreground">
                  End date (optional)
                </Label>
                <Input
                  id="ms-day-end-date"
                  type="date"
                  value={dayForm.day_end_date}
                  onChange={(e) => setDayForm({ ...dayForm, day_end_date: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="ms-day-loc" className="text-[11px] font-medium text-muted-foreground">
                  Location / venue
                </Label>
                <Input
                  id="ms-day-loc"
                  placeholder="Location / venue"
                  value={dayForm.location}
                  onChange={(e) => setDayForm({ ...dayForm, location: e.target.value })}
                />
              </div>
              <Button type="submit" size="sm" variant="hero" className="sm:col-span-4 sm:w-fit">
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
                        <div className="grid flex-1 gap-1.5 sm:grid-cols-4">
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
                            type="date"
                            className="h-7 text-xs"
                            title="Optional custom end date"
                            value={editingDay.day_end_date}
                            onChange={(e) =>
                              setEditingDay({ ...editingDay, day_end_date: e.target.value })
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
                          {d.day_date
                            ? d.day_end_date && d.day_end_date !== d.day_date
                              ? ` · ${d.day_date} → ${d.day_end_date}`
                              : ` · ${d.day_date}`
                            : ""}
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
                              size="sm"
                              variant="outline"
                              className="min-h-7 px-2 text-[11px]"
                              onClick={() => {
                                setSessForm((prev) => ({
                                  ...prev,
                                  dayId: d.id,
                                  session_date: d.day_date ?? prev.session_date,
                                  location: prev.location || d.location || "",
                                }));
                                document
                                  .getElementById("ms-ses-name")
                                  ?.focus();
                              }}
                            >
                              <Plus className="size-3" /> Session
                            </Button>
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
                                  day_end_date: d.day_end_date ?? "",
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

          <SectionCard title={`Add ${spec.sessionNoun.toLowerCase()}`}>
            <form onSubmit={onAddSession} className="grid items-end gap-2.5 sm:grid-cols-2">
              <div className="grid gap-1">
                <Label htmlFor="ms-ses-day" className="text-[11px] font-medium text-muted-foreground">
                  {spec.dayNoun}
                </Label>
                <select
                  id="ms-ses-day"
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
              </div>
              <div className="grid gap-1">
                <Label htmlFor="ms-ses-date" className="text-[11px] font-medium text-muted-foreground">
                  Custom session date (optional override)
                </Label>
                <Input
                  id="ms-ses-date"
                  type="date"
                  value={sessForm.session_date}
                  onChange={(e) => setSessForm({ ...sessForm, session_date: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="ms-ses-name" className="text-[11px] font-medium text-muted-foreground">
                  {spec.sessionNoun} name *
                </Label>
                <Input
                  id="ms-ses-name"
                  required
                  placeholder={`${spec.sessionNoun} name *`}
                  value={sessForm.session_name}
                  onChange={(e) => setSessForm({ ...sessForm, session_name: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="ms-ses-type" className="text-[11px] font-medium text-muted-foreground">
                  Category / stage type
                </Label>
                <Input
                  id="ms-ses-type"
                  placeholder={`e.g. ${spec.multiDayBlueprintPresets[0]?.days[0]?.sessions[0]?.sessionType || "Stage / Phase"}`}
                  value={sessForm.session_type}
                  onChange={(e) => setSessForm({ ...sessForm, session_type: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="ms-ses-budget" className="text-[11px] font-medium text-muted-foreground">
                  Client price ({locale.currency})
                </Label>
                <Input
                  id="ms-ses-budget"
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder={`Client price (${locale.currency})`}
                  value={sessForm.budget}
                  onChange={(e) => setSessForm({ ...sessForm, budget: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="ms-ses-start" className="text-[11px] font-medium text-muted-foreground">
                  Start time
                </Label>
                <Input
                  id="ms-ses-start"
                  type="time"
                  value={sessForm.start_time}
                  onChange={(e) => setSessForm({ ...sessForm, start_time: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="ms-ses-end" className="text-[11px] font-medium text-muted-foreground">
                  End time
                </Label>
                <Input
                  id="ms-ses-end"
                  type="time"
                  value={sessForm.end_time}
                  onChange={(e) => setSessForm({ ...sessForm, end_time: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="ms-ses-loc" className="text-[11px] font-medium text-muted-foreground">
                  Location / room / site
                </Label>
                <Input
                  id="ms-ses-loc"
                  placeholder="Location / room / venue"
                  value={sessForm.location}
                  onChange={(e) => setSessForm({ ...sessForm, location: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="ms-ses-cost" className="text-[11px] font-medium text-muted-foreground">
                  Internal est. cost ({locale.currency})
                </Label>
                <Input
                  id="ms-ses-cost"
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder={`Internal est. cost (${locale.currency})`}
                  value={sessForm.estimated_cost}
                  onChange={(e) => setSessForm({ ...sessForm, estimated_cost: e.target.value })}
                />
              </div>

              <div className="sm:col-span-2">
                <SessionLineItemsEditor
                  rows={sessForm.lineItems}
                  onChange={(next) => setSessForm({ ...sessForm, lineItems: next })}
                  priceList={priceList}
                  currency={locale.currency}
                  onApplyTotals={(cTotal, estTotal) =>
                    setSessForm((prev) => ({
                      ...prev,
                      budget: cTotal > 0 ? String(cTotal) : prev.budget,
                      estimated_cost: estTotal > 0 ? String(estTotal) : prev.estimated_cost,
                    }))
                  }
                />
              </div>

              <div className="sm:col-span-2">
                <CategoryTeamEditor
                  rows={sessForm.categoryTeams}
                  onChange={(next) => setSessForm({ ...sessForm, categoryTeams: next })}
                  teamMembers={teamMembers}
                  roleSuggestions={roleSuggestions}
                  specializedRoles={spec.teamRolePresets}
                  sectorBadge={spec.sectorBadge}
                  sectorIcon={spec.icon}
                />
              </div>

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
                      ? `${sessForm.staffIds.length} additional staff`
                      : "Additional general team"}
                  </Button>
                  <Input
                    className="flex-1"
                    placeholder="Extra category tags (optional, comma separated)"
                    value={sessForm.categories}
                    onChange={(e) => setSessForm({ ...sessForm, categories: e.target.value })}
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

              <div className="grid gap-1">
                <Label htmlFor="ms-ses-res" className="text-[11px] font-medium text-muted-foreground">
                  Assigned resources / kits
                </Label>
                <Input
                  id="ms-ses-res"
                  placeholder="Resources, rooms or kits (comma separated)"
                  value={sessForm.resources}
                  onChange={(e) => setSessForm({ ...sessForm, resources: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="ms-ses-deliv" className="text-[11px] font-medium text-muted-foreground">
                  Deliverables / outcomes
                </Label>
                <Input
                  id="ms-ses-deliv"
                  placeholder="Deliverables (comma separated)"
                  value={sessForm.deliverables}
                  onChange={(e) => setSessForm({ ...sessForm, deliverables: e.target.value })}
                />
              </div>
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
            canWrite ? (
              <CopyOrderReviewLinkButton
                businessId={businessId}
                orderId={projectId}
                source="projects"
                orderLabel="Schedule"
                className="h-8"
              />
            ) : undefined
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
                const customSessionDate =
                  typeof s.custom_values?.["session_date"] === "string"
                    ? (s.custom_values["session_date"] as string)
                    : "";
                const sessionLineItems = normalizeSessionLineItems(s.custom_values?.["line_items"]);
                const catTeams = extractSessionCategoryTeams(s);
                const catStaffSet = new Set(
                  catTeams.flatMap((t) => [...t.staffIds, ...t.staffNames]),
                );
                const uncategorizedStaff = s.assigned_staff.filter((st) => !catStaffSet.has(st));
                const isMineOnSession = Boolean(
                  myStaffId &&
                    (s.assigned_staff.includes(myStaffId) ||
                      catTeams.some((ct) => ct.staffIds.includes(myStaffId))),
                );
                const canUpdateSession = canWrite || isMineOnSession;

                return (
                  <div
                    key={s.id}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border bg-surface-alt/40 p-3.5 text-sm"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p className="font-semibold">
                        {day
                          ? `Day ${day.day_number} (${day.label}${day.day_date ? ` · ${day.day_date}` : ""}) · `
                          : ""}
                        {s.session_name}{" "}
                        {customSessionDate && customSessionDate !== (day?.day_date ?? "") && (
                          <Badge variant="secondary" className="ml-1 text-[10px]">
                            {customSessionDate}
                          </Badge>
                        )}
                        <Badge variant="outline" className="ml-1 text-[10px] capitalize">
                          {s.status.replace(/_/g, " ")}
                        </Badge>
                        {isMineOnSession && !canWrite && (
                          <Badge variant="default" className="ml-1 text-[10px]">
                            Assigned to you
                          </Badge>
                        )}
                        {s.client_approved && (
                          <Badge className="ml-1 text-[10px]">Client Approved</Badge>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {s.start_time ?? "—"} – {s.end_time ?? "—"}
                        {s.location ? ` · ${s.location}` : ""}
                        {canWrite && Number(s.budget) > 0 ? ` · ${locale.format(Number(s.budget))}` : ""}
                      </p>
                      {sessionLineItems.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {sessionLineItems.map((it, idx) => (
                            <Badge key={`${it.name}-${idx}`} variant="outline" className="text-[11px]">
                              {it.item_type && it.item_type !== "service" ? `[${it.item_type}] ` : ""}
                              {it.qty > 1 ? `${it.qty}× ` : ""}
                              {it.name}
                              {canWrite && it.price > 0 ? ` · ${locale.format(it.qty * it.price)}` : ""}
                            </Badge>
                          ))}
                        </div>
                      )}

                      {catTeams.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {catTeams.map((ct) => {
                            const names = [
                              ...ct.staffIds.map((id) => teamNameMap.get(id) ?? id),
                              ...ct.staffNames.filter((nm) => !ct.staffIds.includes(nm)),
                            ];
                            return (
                              <Badge key={ct.category} variant="secondary" className="text-[11px]">
                                {ct.category}: {names.length > 0 ? names.join(", ") : "Open role"}
                              </Badge>
                            );
                          })}
                        </div>
                      )}

                      <div className="flex flex-wrap gap-1">
                        {s.categories
                          .filter((c) => !catTeams.some((t) => t.category.toLowerCase() === c.toLowerCase()))
                          .map((c) => (
                            <Badge key={`c-${c}`} variant="secondary" className="text-[10px]">
                              {c}
                            </Badge>
                          ))}
                        {s.deliverables.map((dl) => (
                          <Badge key={`d-${dl}`} variant="outline" className="text-[10px]">
                            {dl}
                          </Badge>
                        ))}
                        {uncategorizedStaff.map((st) => (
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
                      {s.notes && (
                        <p className="text-xs text-muted-foreground">{s.notes}</p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {canUpdateSession && (
                        <select
                          aria-label={`Status for ${s.session_name}`}
                          className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                          value={s.status}
                          onChange={(e) =>
                            void updSessFn({
                              data: { businessId, id: s.id, status: e.target.value },
                            })
                              .then(() => {
                                toast.success("Session status updated");
                                return invalidateAll();
                              })
                              .catch((err) => toast.error(errorMessage(err)))
                          }
                        >
                          {SESSION_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {st.replace(/_/g, " ")}
                            </option>
                          ))}
                        </select>
                      )}
                      {canWrite && (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => openEditSessionDialog(s)}
                          >
                            <Pencil className="size-3.5" /> Edit
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => void onDuplicateSession(s)}
                          >
                            <Copy className="size-3.5" /> Duplicate
                          </Button>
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

      {editProjModal && (
        <Dialog open onOpenChange={(o) => !o && setEditProjModal(null)}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>Edit project dates &amp; category teams</DialogTitle>
              <DialogDescription>
                Update coordinator, schedule dates, status, and multi-category team members. Syncs live to all assigned team calendars &amp; dashboards.
              </DialogDescription>
            </DialogHeader>
            <form id="edit-proj-form" onSubmit={onSaveProjectEdit} className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5 sm:col-span-2">
                <Label htmlFor="ep-name">Project name *</Label>
                <Input
                  id="ep-name"
                  required
                  value={editProjModal.name}
                  onChange={(e) => setEditProjModal({ ...editProjModal, name: e.target.value })}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ep-status">Status</Label>
                <select
                  id="ep-status"
                  className="h-9 rounded-md border border-input bg-background px-2 text-sm capitalize"
                  value={editProjModal.status}
                  onChange={(e) =>
                    setEditProjModal({
                      ...editProjModal,
                      status: e.target.value as (typeof PROJECT_STATUSES)[number],
                    })
                  }
                >
                  {PROJECT_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ep-mgr">Coordinator / Lead</Label>
                <select
                  id="ep-mgr"
                  className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                  value={editProjModal.manager_staff_id}
                  onChange={(e) =>
                    setEditProjModal({ ...editProjModal, manager_staff_id: e.target.value })
                  }
                >
                  <option value="">(Unassigned)</option>
                  {teamMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.full_name}
                      {m.role_name ? ` · ${m.role_name}` : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ep-start">Start date</Label>
                <Input
                  id="ep-start"
                  type="date"
                  value={editProjModal.start_date}
                  onChange={(e) => setEditProjModal({ ...editProjModal, start_date: e.target.value })}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ep-due">Due / end date</Label>
                <Input
                  id="ep-due"
                  type="date"
                  value={editProjModal.due_date}
                  onChange={(e) => setEditProjModal({ ...editProjModal, due_date: e.target.value })}
                />
              </div>
              <div className="grid gap-1.5 sm:col-span-2">
                <Label htmlFor="ep-budget">Budget ({locale.currency})</Label>
                <Input
                  id="ep-budget"
                  type="number"
                  min={0}
                  step="0.01"
                  value={editProjModal.budget}
                  onChange={(e) => setEditProjModal({ ...editProjModal, budget: e.target.value })}
                />
              </div>
              <div className="sm:col-span-2">
                <CategoryTeamEditor
                  title="Project-wide category teams"
                  rows={editProjModal.categoryTeams}
                  onChange={(next) => setEditProjModal({ ...editProjModal, categoryTeams: next })}
                  teamMembers={teamMembers}
                  roleSuggestions={roleSuggestions}
                  specializedRoles={spec.teamRolePresets}
                  sectorBadge={spec.sectorBadge}
                  sectorIcon={spec.icon}
                />
              </div>
              <div className="grid gap-1.5 sm:col-span-2">
                <Label htmlFor="ep-desc">Description / notes</Label>
                <Textarea
                  id="ep-desc"
                  rows={2}
                  value={editProjModal.description}
                  onChange={(e) =>
                    setEditProjModal({ ...editProjModal, description: e.target.value })
                  }
                />
              </div>
            </form>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setEditProjModal(null)}>
                Cancel
              </Button>
              <Button type="submit" form="edit-proj-form" variant="hero">
                Save project
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {editSession && (
        <Dialog open onOpenChange={(o) => !o && setEditSession(null)}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>Edit session &amp; category teams</DialogTitle>
              <DialogDescription>
                Update session date/day, timing, deliverables, resources, and per-category crew assignments.
              </DialogDescription>
            </DialogHeader>
            <form id="edit-session-form" onSubmit={onSaveEditSession} className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="es-day">Day / phase</Label>
                <select
                  id="es-day"
                  className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                  value={editSession.dayId}
                  onChange={(e) => setEditSession({ ...editSession, dayId: e.target.value })}
                >
                  <option value="">(Unassigned day)</option>
                  {(tlQ.data?.days ?? []).map((d) => (
                    <option key={d.id} value={d.id}>
                      Day {d.day_number}: {d.label}
                      {d.day_date ? ` (${d.day_date})` : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="es-name">Session name *</Label>
                <Input
                  id="es-name"
                  required
                  value={editSession.session_name}
                  onChange={(e) => setEditSession({ ...editSession, session_name: e.target.value })}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="es-date">Custom session date (optional override)</Label>
                <Input
                  id="es-date"
                  type="date"
                  value={editSession.session_date}
                  onChange={(e) => setEditSession({ ...editSession, session_date: e.target.value })}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="es-type">Type</Label>
                <Input
                  id="es-type"
                  value={editSession.session_type}
                  onChange={(e) => setEditSession({ ...editSession, session_type: e.target.value })}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="es-loc">Location / venue</Label>
                <Input
                  id="es-loc"
                  value={editSession.location}
                  onChange={(e) => setEditSession({ ...editSession, location: e.target.value })}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="es-start">Start time</Label>
                <Input
                  id="es-start"
                  type="time"
                  value={editSession.start_time}
                  onChange={(e) => setEditSession({ ...editSession, start_time: e.target.value })}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="es-end">End time</Label>
                <Input
                  id="es-end"
                  type="time"
                  value={editSession.end_time}
                  onChange={(e) => setEditSession({ ...editSession, end_time: e.target.value })}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="es-budget">Client price ({locale.currency})</Label>
                <Input
                  id="es-budget"
                  type="number"
                  min={0}
                  step="0.01"
                  value={editSession.budget}
                  onChange={(e) => setEditSession({ ...editSession, budget: e.target.value })}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="es-cost">Est. internal cost ({locale.currency})</Label>
                <Input
                  id="es-cost"
                  type="number"
                  min={0}
                  step="0.01"
                  value={editSession.estimated_cost}
                  onChange={(e) =>
                    setEditSession({ ...editSession, estimated_cost: e.target.value })
                  }
                />
              </div>
              <div className="sm:col-span-2">
                <SessionLineItemsEditor
                  rows={editSession.lineItems}
                  onChange={(next) => setEditSession({ ...editSession, lineItems: next })}
                  priceList={priceList}
                  currency={locale.currency}
                  onApplyTotals={(cTotal, estTotal) =>
                    setEditSession((prev) =>
                      prev
                        ? {
                            ...prev,
                            budget: cTotal > 0 ? String(cTotal) : prev.budget,
                            estimated_cost: estTotal > 0 ? String(estTotal) : prev.estimated_cost,
                          }
                        : null,
                    )
                  }
                />
              </div>
              <div className="sm:col-span-2">
                <CategoryTeamEditor
                  rows={editSession.categoryTeams}
                  onChange={(next) => setEditSession({ ...editSession, categoryTeams: next })}
                  teamMembers={teamMembers}
                  roleSuggestions={roleSuggestions}
                  specializedRoles={spec.teamRolePresets}
                  sectorBadge={spec.sectorBadge}
                  sectorIcon={spec.icon}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="es-res">Resources / gear</Label>
                <Input
                  id="es-res"
                  value={editSession.resources}
                  onChange={(e) => setEditSession({ ...editSession, resources: e.target.value })}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="es-deliv">Deliverables</Label>
                <Input
                  id="es-deliv"
                  value={editSession.deliverables}
                  onChange={(e) => setEditSession({ ...editSession, deliverables: e.target.value })}
                />
              </div>
              <div className="grid gap-1.5 sm:col-span-2">
                <Label htmlFor="es-notes">Notes</Label>
                <Textarea
                  id="es-notes"
                  rows={2}
                  value={editSession.notes}
                  onChange={(e) => setEditSession({ ...editSession, notes: e.target.value })}
                />
              </div>
            </form>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setEditSession(null)}>
                Cancel
              </Button>
              <Button type="submit" form="edit-session-form" variant="hero">
                Save session
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
