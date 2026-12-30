import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  ArrowUpRight,
  Clock,
  Layers,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  UserCheck,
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
  toggleBusinessOpsModule,
  updateIndustryRecordStatus,
} from "@/lib/ops-suite.functions";
import {
  extractIndustryCustomFields,
  formatIndustryCustomFieldBadges,
  INDUSTRY_MODULES,
  resolveIndustryOpsProfile,
  resolveRecordTypeLabel,
  type IndustryKey,
} from "@/lib/ops-suite-rules";
import { industryModuleIcon } from "@/lib/nav-icons";
import { has, useBusinessCategoryMeta, useBusinessLocale } from "./common";
import type { ModuleScreenProps } from "./registry";

type RecordPriority = "urgent" | "high" | "normal" | "low";

const PRIORITY_OPTIONS: { value: RecordPriority; label: string }[] = [
  { value: "normal", label: "Normal priority" },
  { value: "high", label: "High priority" },
  { value: "urgent", label: "Urgent" },
  { value: "low", label: "Low priority" },
];

function staffLabel(s: { full_name: string; role_name?: string }) {
  return s.role_name ? `${s.full_name} · ${s.role_name}` : s.full_name;
}

function readPriority(raw: unknown): RecordPriority {
  return raw === "urgent" || raw === "high" || raw === "normal" || raw === "low" ? raw : "normal";
}

export function IndustryToolsHub({
  businessId,
  perms,
  myStaffId,
  onNavigate,
}: {
  businessId: string;
  perms?: ModuleScreenProps["perms"] | undefined;
  myStaffId?: string | undefined;
  onNavigate?: ((tab: string) => void) | undefined;
}) {
  const canToggleModule = !perms || perms.all;
  const canWriteRecords =
    !perms ||
    perms.all ||
    has(
      perms,
      "housekeeping.manage",
      "service_jobs.manage",
      "bookings.manage",
      "rooms.manage",
      "projects.manage",
      "shoots.manage",
      "inventory.manage",
      "orders.manage",
      "pos.operate",
    );
  const qc = useQueryClient();
  const bizLocale = useBusinessLocale(businessId);
  const catMeta = useBusinessCategoryMeta(businessId);
  const userPickedTabRef = useRef(false);
  const [selected, setSelected] = useState<IndustryKey>(() => catMeta.defaultIndustryKey);
  const [showAllIndustries, setShowAllIndustries] = useState(false);
  useEffect(() => {
    if (!userPickedTabRef.current && catMeta.businessType) {
      setSelected(catMeta.defaultIndustryKey);
      const nextProfile = resolveIndustryOpsProfile({
        selectedModuleKey: catMeta.defaultIndustryKey,
        defaultModuleKey: catMeta.defaultIndustryKey,
        businessType: catMeta.businessType,
        industryCategory: catMeta.industryCategory,
        customBusinessTypeName: catMeta.customBusinessTypeName,
      });
      setForm((prev) => ({
        ...prev,
        recordType: nextProfile.recordTypes[0]?.key ?? "work_order",
      }));
    }
  }, [
    catMeta.businessType,
    catMeta.industryCategory,
    catMeta.customBusinessTypeName,
    catMeta.defaultIndustryKey,
  ]);
  const orderedModules = useMemo(() => {
    const primary = INDUSTRY_MODULES.find((m) => m.key === catMeta.defaultIndustryKey);
    if (!primary) return INDUSTRY_MODULES;
    return [primary, ...INDUSTRY_MODULES.filter((m) => m.key !== primary.key)];
  }, [catMeta.defaultIndustryKey]);
  const [staffFilter, setStaffFilter] = useState<string>("all");
  const [busy, setBusy] = useState(false);

  const loadFn = useServerFn(getOpsWorkspace);
  const saveRecFn = useServerFn(saveIndustryRecord);
  const deleteRecFn = useServerFn(deleteIndustryRecord);
  const statusFn = useServerFn(updateIndustryRecordStatus);
  const toggleFn = useServerFn(toggleBusinessOpsModule);

  const q = useQuery({
    queryKey: ["ops-suite", businessId],
    queryFn: () => loadFn({ data: { businessId } }),
  });

  const def = resolveIndustryOpsProfile({
    selectedModuleKey: selected,
    defaultModuleKey: catMeta.defaultIndustryKey,
    businessType: catMeta.businessType,
    industryCategory: catMeta.industryCategory,
    customBusinessTypeName: catMeta.customBusinessTypeName,
  });
  const fieldCopy = def.fieldCopy;
  const flagMap = useMemo(
    () => new Map((q.data?.moduleFlags ?? []).map((f) => [f.module_key, f.enabled])),
    [q.data?.moduleFlags],
  );
  const isEnabled = flagMap.get(selected) ?? true;
  const recordKeysWithData = useMemo(
    () => new Set((q.data?.industryRecords ?? []).map((r) => r.industry_key)),
    [q.data?.industryRecords],
  );
  const displayedModules = useMemo(() => {
    if (showAllIndustries || !catMeta.businessType) return orderedModules;
    const focused = orderedModules.filter(
      (m) =>
        m.key === catMeta.defaultIndustryKey ||
        m.key === selected ||
        recordKeysWithData.has(m.key) ||
        flagMap.get(m.key) === true,
    );
    return focused.length > 0 ? focused : [orderedModules[0]!];
  }, [
    showAllIndustries,
    catMeta.businessType,
    catMeta.defaultIndustryKey,
    orderedModules,
    selected,
    recordKeysWithData,
    flagMap,
  ]);
  const allowIndustryPicker = catMeta.businessType === "custom";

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

  const records = (q.data?.industryRecords ?? []).filter((r) => {
    if (r.industry_key !== selected) return false;
    if (staffFilter === "unassigned" && r.staff_id) return false;
    if (staffFilter !== "all" && staffFilter !== "unassigned" && r.staff_id !== staffFilter) {
      return false;
    }
    return true;
  });

  const emptyForm = (recType: string) => ({
    recordType: recType,
    title: "",
    staffId: "",
    branchId: "",
    customerId: "",
    customerName: "",
    customerPhone: "",
    amount: "",
    dueDate: "",
    scheduledTime: "",
    location: "",
    priority: "normal" as RecordPriority,
    extraTag: "",
    notes: "",
    customFields: {} as Record<string, string>,
  });

  const [form, setForm] = useState(() => emptyForm(def.recordTypes[0]?.key ?? "work_order"));

  const [editRec, setEditRec] = useState<{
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
    priority: RecordPriority;
    extraTag: string;
    notes: string;
    customFields: Record<string, string>;
  } | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string } | null>(null);

  async function run(fn: () => Promise<unknown>, msg: string) {
    setBusy(true);
    try {
      await fn();
      toast.success(msg);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["ops-suite", businessId] }),
        qc.invalidateQueries({ queryKey: ["role-calendar", businessId] }),
        qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] }),
        qc.invalidateQueries({ queryKey: ["staff-assigned-work", businessId] }),
      ]);
      emitLiveSync({ businessId, domains: ["ops", "calendar", "notifications"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {(displayedModules.length > 1 || allowIndustryPicker) && (
        <div className="flex flex-wrap items-center gap-2">
          {displayedModules.map((m) => {
            const ModIcon = industryModuleIcon(m.key);
            const prof = resolveIndustryOpsProfile({
              selectedModuleKey: m.key,
              defaultModuleKey: catMeta.defaultIndustryKey,
              businessType: catMeta.businessType,
              industryCategory: catMeta.industryCategory,
              customBusinessTypeName: catMeta.customBusinessTypeName,
            });
            return (
              <Button
                type="button"
                key={m.key}
                size="sm"
                variant={selected === m.key ? "hero" : "outline"}
                onClick={() => {
                  userPickedTabRef.current = true;
                  setSelected(m.key);
                  setForm(emptyForm(prof.recordTypes[0]?.key ?? "general"));
                }}
              >
                <ModIcon className="size-3.5" aria-hidden /> {prof.title}
              </Button>
            );
          })}
          {allowIndustryPicker && (orderedModules.length > displayedModules.length || showAllIndustries) ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="text-xs text-muted-foreground"
              onClick={() => setShowAllIndustries((v) => !v)}
            >
              <Layers className="size-3.5" aria-hidden />
              {showAllIndustries
                ? "Focus on my industry"
                : `Browse all templates (+${orderedModules.length - displayedModules.length})`}
            </Button>
          ) : null}
        </div>
      )}

      <SectionCard
        title={def.title}
        description={def.subtitle}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>
              <RefreshCw className="size-3.5" /> Refresh
            </Button>
            {canToggleModule && (
              <Button
                type="button"
                size="sm"
                variant={isEnabled ? "outline" : "hero"}
                disabled={busy}
                onClick={() =>
                  void run(
                    () => toggleFn({ data: { businessId, moduleKey: selected, enabled: !isEnabled } }),
                    `${def.title} ${isEnabled ? "hidden" : "enabled"} for this business`,
                  )
                }
              >
                {isEnabled ? "Disable module" : "Enable module"}
              </Button>
            )}
          </div>
        }
      >
        {def.privacyNote && (
          <div className="alert-clear-warning mb-3 flex items-start gap-2 rounded-xl p-3 text-xs">
            <ShieldAlert className="mt-0.5 size-4 shrink-0" />
            <p>{def.privacyNote}</p>
          </div>
        )}

        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            {def.existingLinks.map((lnk) => (
              <Button
                type="button"
                key={lnk.tab}
                size="sm"
                variant="outline"
                className="min-h-7 py-1 text-xs"
                onClick={() => onNavigate?.(lnk.tab)}
              >
                Open {lnk.label} <ArrowUpRight className="size-3" />
              </Button>
            ))}
          </div>
          <select
            aria-label={`Filter by assigned ${fieldCopy.staffLabel.toLowerCase()}`}
            className="h-8 rounded-md border border-border bg-background px-2 text-xs"
            value={staffFilter}
            onChange={(e) => setStaffFilter(e.target.value)}
          >
            <option value="all">{fieldCopy.staffLabel}: All</option>
            <option value="unassigned">Unassigned only</option>
            {staffList.map((s) => (
              <option key={s.id} value={s.id}>
                {staffLabel(s)}
              </option>
            ))}
          </select>
        </div>

        {canWriteRecords && (
        <div className="grid items-end gap-3 rounded-xl border border-border bg-muted/20 p-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="grid gap-1">
            <Label htmlFor="ind-hub-type" className="text-[11px] font-medium text-muted-foreground">
              Record type
            </Label>
            <select
              id="ind-hub-type"
              aria-label="Record type"
              className="h-9 rounded-md border border-border bg-background px-2 text-xs"
              value={form.recordType}
              onChange={(e) => setForm({ ...form, recordType: e.target.value })}
            >
              {def.recordTypes.map((rt) => (
                <option key={rt.key} value={rt.key}>
                  {rt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-1 lg:col-span-2">
            <Label htmlFor="ind-hub-title" className="text-[11px] font-medium text-muted-foreground">
              {fieldCopy.titleFieldLabel}
            </Label>
            <Input
              id="ind-hub-title"
              placeholder={fieldCopy.titlePlaceholder}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="ind-hub-staff" className="text-[11px] font-medium text-muted-foreground">
              Assigned {fieldCopy.staffLabel.toLowerCase()}
            </Label>
            <select
              id="ind-hub-staff"
              aria-label={`Assigned ${fieldCopy.staffLabel.toLowerCase()}`}
              className="h-9 rounded-md border border-border bg-background px-2 text-xs"
              value={form.staffId}
              onChange={(e) => setForm({ ...form, staffId: e.target.value })}
            >
              <option value="">Unassigned ({fieldCopy.staffLabel.toLowerCase()})</option>
              {staffList.map((s) => (
                <option key={s.id} value={s.id}>
                  {staffLabel(s)}
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-1">
            <Label htmlFor="ind-hub-cust" className="text-[11px] font-medium text-muted-foreground">
              Saved {fieldCopy.customerLabel.toLowerCase()}
            </Label>
            <select
              id="ind-hub-cust"
              aria-label={fieldCopy.customerLabel}
              className="h-9 rounded-md border border-border bg-background px-2 text-xs"
              value={form.customerId}
              onChange={(e) => {
                const id = e.target.value;
                const found = customerMap.get(id);
                setForm({
                  ...form,
                  customerId: id,
                  ...(found ? { customerName: found.name, customerPhone: found.phone ?? "" } : {}),
                });
              }}
            >
              <option value="">Select {fieldCopy.customerLabel.toLowerCase()} (optional)</option>
              {customerList.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.phone ? ` · ${c.phone}` : ""}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-1">
            <Label htmlFor="ind-hub-cname" className="text-[11px] font-medium text-muted-foreground">
              {fieldCopy.customerLabel} name
            </Label>
            <Input
              id="ind-hub-cname"
              aria-label={`${fieldCopy.customerLabel} name`}
              placeholder={`${fieldCopy.customerLabel} name`}
              maxLength={120}
              value={form.customerName}
              onChange={(e) => setForm({ ...form, customerName: e.target.value })}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="ind-hub-phone" className="text-[11px] font-medium text-muted-foreground">
              Phone number
            </Label>
            <Input
              id="ind-hub-phone"
              aria-label={`${fieldCopy.customerLabel} phone`}
              placeholder="Phone number"
              maxLength={30}
              value={form.customerPhone}
              onChange={(e) => setForm({ ...form, customerPhone: e.target.value })}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="ind-hub-branch" className="text-[11px] font-medium text-muted-foreground">
              Branch
            </Label>
            <select
              id="ind-hub-branch"
              aria-label="Branch"
              className="h-9 rounded-md border border-border bg-background px-2 text-xs"
              value={form.branchId}
              onChange={(e) => setForm({ ...form, branchId: e.target.value })}
            >
              <option value="">All / Main branch</option>
              {branchList.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-1">
            <Label htmlFor="ind-hub-date" className="text-[11px] font-medium text-muted-foreground">
              {fieldCopy.dateFieldLabel}
            </Label>
            <Input
              id="ind-hub-date"
              type="date"
              aria-label={fieldCopy.dateFieldLabel}
              value={form.dueDate}
              onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="ind-hub-time" className="text-[11px] font-medium text-muted-foreground">
              {fieldCopy.timeFieldLabel}
            </Label>
            <Input
              id="ind-hub-time"
              type="time"
              aria-label={fieldCopy.timeFieldLabel}
              value={form.scheduledTime}
              onChange={(e) => setForm({ ...form, scheduledTime: e.target.value })}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="ind-hub-loc" className="text-[11px] font-medium text-muted-foreground">
              {fieldCopy.locationFieldLabel}
            </Label>
            <Input
              id="ind-hub-loc"
              aria-label={fieldCopy.locationFieldLabel}
              placeholder={fieldCopy.locationPlaceholder}
              maxLength={120}
              value={form.location}
              onChange={(e) => setForm({ ...form, location: e.target.value })}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="ind-hub-priority" className="text-[11px] font-medium text-muted-foreground">
              Priority
            </Label>
            <select
              id="ind-hub-priority"
              aria-label="Priority"
              className="h-9 rounded-md border border-border bg-background px-2 text-xs"
              value={form.priority}
              onChange={(e) => setForm({ ...form, priority: e.target.value as RecordPriority })}
            >
              {PRIORITY_OPTIONS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-1">
            <Label htmlFor="ind-hub-amt" className="text-[11px] font-medium text-muted-foreground">
              {fieldCopy.amountFieldLabel} ({bizLocale.symbol})
            </Label>
            <Input
              id="ind-hub-amt"
              type="number"
              min={0}
              aria-label={fieldCopy.amountPlaceholder}
              placeholder={`${fieldCopy.amountPlaceholder} (${bizLocale.symbol})`}
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="ind-hub-tag" className="text-[11px] font-medium text-muted-foreground">
              {fieldCopy.extraTagLabel}
            </Label>
            <Input
              id="ind-hub-tag"
              aria-label={fieldCopy.extraTagLabel}
              placeholder={fieldCopy.extraTagPlaceholder}
              maxLength={120}
              value={form.extraTag}
              onChange={(e) => setForm({ ...form, extraTag: e.target.value })}
            />
          </div>
          {fieldCopy.extraFields.map((cf) => (
            <div key={cf.key} className="grid gap-1">
              <Label
                htmlFor={`ind-hub-cf-${cf.key}`}
                className="text-[11px] font-medium text-muted-foreground"
              >
                {cf.label}
              </Label>
              {cf.type === "select" ? (
                <select
                  id={`ind-hub-cf-${cf.key}`}
                  aria-label={cf.label}
                  className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                  value={form.customFields[cf.key] ?? ""}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      customFields: { ...form.customFields, [cf.key]: e.target.value },
                    })
                  }
                >
                  <option value="">{cf.label} (select)</option>
                  {(cf.options ?? []).map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              ) : (
                <Input
                  id={`ind-hub-cf-${cf.key}`}
                  type={cf.type}
                  aria-label={cf.label}
                  placeholder={cf.placeholder ?? cf.label}
                  maxLength={160}
                  value={form.customFields[cf.key] ?? ""}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      customFields: { ...form.customFields, [cf.key]: e.target.value },
                    })
                  }
                />
              )}
            </div>
          ))}
          <div className="grid gap-1 sm:col-span-2 lg:col-span-3">
            <Label htmlFor="ind-hub-notes" className="text-[11px] font-medium text-muted-foreground">
              {fieldCopy.notesFieldLabel}
            </Label>
            <Input
              id="ind-hub-notes"
              aria-label="Notes or instructions"
              placeholder={fieldCopy.notesPlaceholder}
              maxLength={400}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </div>
          <Button
            type="button"
            variant="hero"
            disabled={busy || !form.title.trim()}
            onClick={() =>
              void run(
                () =>
                  saveRecFn({
                    data: {
                      businessId,
                      industryKey: selected,
                      recordType: form.recordType,
                      title: form.title.trim(),
                      branchId: form.branchId || null,
                      staffId: form.staffId || null,
                      customerId: form.customerId || null,
                      customerName: form.customerName.trim(),
                      customerPhone: form.customerPhone.trim(),
                      amount: Number(form.amount) || 0,
                      dueDate: form.dueDate || null,
                      scheduledTime: form.scheduledTime.trim(),
                      location: form.location.trim(),
                      priority: form.priority,
                      extraTag: form.extraTag.trim(),
                      notes: form.notes.trim(),
                      customFields: form.customFields,
                    },
                  }).then(() => setForm(emptyForm(form.recordType))),
                `${def.title} record added`,
              )
            }
          >
            <Plus className="size-3.5" /> Add
          </Button>
        </div>
        )}

        <div className="mt-4 space-y-2 text-xs">
          {records.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-muted-foreground">
              No {def.title.toLowerCase()} records match here. Add your first operational entry
              above.
            </p>
          ) : (
            records.map((r) => {
              const meta = r.meta ?? {};
              const tagText = typeof meta["tag"] === "string" ? meta["tag"] : "";
              const notesText = typeof meta["notes"] === "string" ? meta["notes"] : "";
              const timeText =
                typeof meta["scheduled_time"] === "string" ? meta["scheduled_time"] : "";
              const locText = typeof meta["location"] === "string" ? meta["location"] : "";
              const recPriority = readPriority(meta["priority"]);
              const linkedCust = r.customer_id ? customerMap.get(r.customer_id) : undefined;
              const custName =
                (typeof meta["customer_name"] === "string" && meta["customer_name"]) ||
                linkedCust?.name ||
                "";
              const custPhone =
                (typeof meta["customer_phone"] === "string" && meta["customer_phone"]) ||
                linkedCust?.phone ||
                "";
              const staffName = r.staff_id
                ? (staffMap.get(r.staff_id) ?? "Assigned staff")
                : "";
              const branchName = r.branch_id ? (branchMap.get(r.branch_id) ?? "") : "";
              const scheduleText = [timeText, locText].filter(Boolean).join(" · ");
              const recLabel = resolveRecordTypeLabel(r.industry_key, r.record_type, def.recordTypes);
              const customBadges = formatIndustryCustomFieldBadges(r.industry_key, meta, fieldCopy);
              const customFieldMap = extractIndustryCustomFields(meta);

              return (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold">{r.title}</span>
                      <Badge variant="outline">{recLabel}</Badge>
                      {staffName && (
                        <Badge variant="info" className="gap-1">
                          <UserCheck className="size-3" />
                          {staffName}
                        </Badge>
                      )}
                      {(recPriority === "urgent" || recPriority === "high") && (
                        <Badge variant={recPriority === "urgent" ? "destructive" : "warning"}>
                          {recPriority === "urgent" ? "Urgent" : "High"}
                        </Badge>
                      )}
                      {r.due_date && (
                        <Badge variant="secondary" className="tabular-nums">
                          Due {r.due_date}
                        </Badge>
                      )}
                      {scheduleText && (
                        <Badge variant="outline" className="gap-1 tabular-nums">
                          {timeText ? (
                            <Clock className="size-3" />
                          ) : (
                            <MapPin className="size-3" />
                          )}
                          {scheduleText}
                        </Badge>
                      )}
                      {branchName && <Badge variant="outline">{branchName}</Badge>}
                      {tagText && <Badge variant="outline">{tagText}</Badge>}
                      {customBadges.map((cb) => (
                        <Badge key={cb.label} variant="outline">
                          {cb.label}: {cb.value}
                        </Badge>
                      ))}
                    </div>
                    <p className="text-muted-foreground tabular-nums">
                      {bizLocale.format(Number(r.amount))} · {r.created_at.slice(0, 10)}
                      {custName || custPhone
                        ? ` · ${[custName, custPhone].filter(Boolean).join(" / ")}`
                        : ""}
                      {notesText ? ` · ${notesText}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      aria-label={`Status for ${r.title}`}
                      className="h-8 rounded border border-border bg-background px-2 text-xs"
                      value={r.status}
                      disabled={busy || (!canWriteRecords && !(myStaffId && r.staff_id === myStaffId))}
                      onChange={(e) =>
                        void run(
                          () =>
                            statusFn({
                              data: {
                                businessId,
                                id: r.id,
                                status: e.target.value as
                                  | "open"
                                  | "in_progress"
                                  | "approved"
                                  | "completed"
                                  | "cancelled",
                              },
                            }),
                          "Status updated",
                        )
                      }
                    >
                      <option value="open">Open</option>
                      <option value="in_progress">In progress</option>
                      <option value="approved">Approved</option>
                      <option value="completed">Completed</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                    {canWriteRecords && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="min-h-8 px-2"
                          aria-label={`Edit ${r.title}`}
                          disabled={busy}
                          onClick={() =>
                            setEditRec({
                              id: r.id,
                              industryKey: r.industry_key,
                              recordType: r.record_type,
                              title: r.title,
                              staffId: r.staff_id ?? "",
                              branchId: r.branch_id ?? "",
                              customerId: r.customer_id ?? "",
                              customerName: custName,
                              customerPhone: custPhone,
                              amount: String(r.amount ?? 0),
                              dueDate: r.due_date ?? "",
                              scheduledTime: timeText,
                              location: locText,
                              priority: recPriority,
                              extraTag: tagText,
                              notes: notesText,
                              customFields: customFieldMap,
                            })
                          }
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="min-h-8 px-2 text-destructive hover:text-destructive"
                          aria-label={`Delete ${r.title}`}
                          disabled={busy}
                          onClick={() => setDeleteTarget({ id: r.id, title: r.title })}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </SectionCard>

      {/* ---------- EDIT RECORD DIALOG ---------- */}
      <Dialog open={editRec !== null} onOpenChange={(o) => !o && setEditRec(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Edit {def.title} Record</DialogTitle>
            <DialogDescription>
              Update record type, assigned {fieldCopy.staffLabel.toLowerCase()},{" "}
              {fieldCopy.customerLabel.toLowerCase()}, schedule, location, amount, or notes.
            </DialogDescription>
          </DialogHeader>
          {editRec && (
            <div className="grid gap-3 py-2 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-ind-type">Record type</Label>
                  <select
                    id="edit-ind-type"
                    className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                    value={editRec.recordType}
                    onChange={(e) => setEditRec({ ...editRec, recordType: e.target.value })}
                  >
                    {!def.recordTypes.some((rt) => rt.key === editRec.recordType) && (
                      <option value={editRec.recordType}>
                        {editRec.recordType.replace(/_/g, " ")}
                      </option>
                    )}
                    {def.recordTypes.map((rt) => (
                      <option key={rt.key} value={rt.key}>
                        {rt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-ind-title">{fieldCopy.titleFieldLabel}</Label>
                  <Input
                    id="edit-ind-title"
                    maxLength={120}
                    value={editRec.title}
                    onChange={(e) => setEditRec({ ...editRec, title: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-ind-staff">Assigned {fieldCopy.staffLabel.toLowerCase()}</Label>
                  <select
                    id="edit-ind-staff"
                    className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                    value={editRec.staffId}
                    onChange={(e) => setEditRec({ ...editRec, staffId: e.target.value })}
                  >
                    <option value="">Unassigned</option>
                    {editRec.staffId && !staffMap.has(editRec.staffId) && (
                      <option value={editRec.staffId}>Previously assigned staff</option>
                    )}
                    {staffList.map((s) => (
                      <option key={s.id} value={s.id}>
                        {staffLabel(s)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-ind-branch">Branch</Label>
                  <select
                    id="edit-ind-branch"
                    className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                    value={editRec.branchId}
                    onChange={(e) => setEditRec({ ...editRec, branchId: e.target.value })}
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
                  <Label htmlFor="edit-ind-cust">Linked {fieldCopy.customerLabel.toLowerCase()}</Label>
                  <select
                    id="edit-ind-cust"
                    className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                    value={editRec.customerId}
                    onChange={(e) => {
                      const id = e.target.value;
                      const found = customerMap.get(id);
                      setEditRec({
                        ...editRec,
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
                  <Label htmlFor="edit-ind-cname">{fieldCopy.customerLabel} name</Label>
                  <Input
                    id="edit-ind-cname"
                    maxLength={120}
                    value={editRec.customerName}
                    onChange={(e) => setEditRec({ ...editRec, customerName: e.target.value })}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-ind-cphone">Phone</Label>
                  <Input
                    id="edit-ind-cphone"
                    maxLength={30}
                    value={editRec.customerPhone}
                    onChange={(e) => setEditRec({ ...editRec, customerPhone: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-ind-due">{fieldCopy.dateFieldLabel}</Label>
                  <Input
                    id="edit-ind-due"
                    type="date"
                    aria-label="Due date"
                    value={editRec.dueDate}
                    onChange={(e) => setEditRec({ ...editRec, dueDate: e.target.value })}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-ind-time">{fieldCopy.timeFieldLabel}</Label>
                  <Input
                    id="edit-ind-time"
                    type="time"
                    value={editRec.scheduledTime}
                    onChange={(e) => setEditRec({ ...editRec, scheduledTime: e.target.value })}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-ind-loc">{fieldCopy.locationFieldLabel}</Label>
                  <Input
                    id="edit-ind-loc"
                    maxLength={120}
                    placeholder={fieldCopy.locationPlaceholder}
                    value={editRec.location}
                    onChange={(e) => setEditRec({ ...editRec, location: e.target.value })}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-ind-priority">Priority</Label>
                  <select
                    id="edit-ind-priority"
                    className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                    value={editRec.priority}
                    onChange={(e) =>
                      setEditRec({ ...editRec, priority: e.target.value as RecordPriority })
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
                  <Label htmlFor="edit-ind-amount">{fieldCopy.amountPlaceholder} ({bizLocale.symbol})</Label>
                  <Input
                    id="edit-ind-amount"
                    type="number"
                    min={0}
                    value={editRec.amount}
                    onChange={(e) => setEditRec({ ...editRec, amount: e.target.value })}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-ind-tag">{fieldCopy.extraTagLabel}</Label>
                  <Input
                    id="edit-ind-tag"
                    maxLength={120}
                    placeholder={fieldCopy.extraTagPlaceholder}
                    value={editRec.extraTag}
                    onChange={(e) => setEditRec({ ...editRec, extraTag: e.target.value })}
                  />
                </div>
                {fieldCopy.extraFields.map((cf) => (
                  <div key={cf.key} className="grid gap-1.5">
                    <Label htmlFor={`edit-ind-cf-${cf.key}`}>{cf.label}</Label>
                    {cf.type === "select" ? (
                      <select
                        id={`edit-ind-cf-${cf.key}`}
                        className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                        value={editRec.customFields[cf.key] ?? ""}
                        onChange={(e) =>
                          setEditRec({
                            ...editRec,
                            customFields: { ...editRec.customFields, [cf.key]: e.target.value },
                          })
                        }
                      >
                        <option value="">Select…</option>
                        {(cf.options ?? []).map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <Input
                        id={`edit-ind-cf-${cf.key}`}
                        type={cf.type}
                        placeholder={cf.placeholder ?? cf.label}
                        maxLength={160}
                        value={editRec.customFields[cf.key] ?? ""}
                        onChange={(e) =>
                          setEditRec({
                            ...editRec,
                            customFields: { ...editRec.customFields, [cf.key]: e.target.value },
                          })
                        }
                      />
                    )}
                  </div>
                ))}
              </div>

              <div className="grid gap-1.5">
                <Label htmlFor="edit-ind-notes">Notes</Label>
                <Textarea
                  id="edit-ind-notes"
                  rows={2}
                  maxLength={400}
                  value={editRec.notes}
                  onChange={(e) => setEditRec({ ...editRec, notes: e.target.value })}
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditRec(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="hero"
              disabled={busy || !editRec?.title.trim()}
              onClick={() => {
                if (!editRec) return;
                void run(
                  () =>
                    saveRecFn({
                      data: {
                        id: editRec.id,
                        businessId,
                        industryKey: editRec.industryKey,
                        recordType: editRec.recordType,
                        title: editRec.title.trim(),
                        branchId: editRec.branchId || null,
                        staffId: editRec.staffId || null,
                        customerId: editRec.customerId || null,
                        customerName: editRec.customerName.trim(),
                        customerPhone: editRec.customerPhone.trim(),
                        amount: Math.max(0, Number(editRec.amount) || 0),
                        dueDate: editRec.dueDate || null,
                        scheduledTime: editRec.scheduledTime.trim(),
                        location: editRec.location.trim(),
                        priority: editRec.priority,
                        extraTag: editRec.extraTag.trim(),
                        notes: editRec.notes.trim(),
                        customFields: editRec.customFields,
                      },
                    }).then(() => setEditRec(null)),
                  `${def.title} record updated`,
                );
              }}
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
        busy={busy}
        title={`Delete "${deleteTarget?.title ?? ""}"?`}
        description="This operational record will be permanently removed."
        confirmLabel="Delete"
        onConfirm={() => {
          if (!deleteTarget) return;
          const target = deleteTarget;
          return run(
            () =>
              deleteRecFn({ data: { businessId, id: target.id } }).then(() =>
                setDeleteTarget(null),
              ),
            `"${target.title}" deleted`,
          );
        }}
      />
    </div>
  );
}

export function IndustryToolsScreen(props: ModuleScreenProps) {
  return (
    <IndustryToolsHub
      businessId={props.businessId}
      {...(props.onNavigate ? { onNavigate: props.onNavigate } : {})}
    />
  );
}
