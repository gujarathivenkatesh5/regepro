import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowUpRight,
  Box,
  CalendarRange,
  Download,
  Eye,
  FileText,
  Layers,
  Link2,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Wrench,
  X,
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
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { SectionCard } from "@/components/manage/shared";
import { BrandIcon } from "@/components/icons/BrandIcon";
import { MediaUploader } from "@/components/media/MediaUploader";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import {
  allocateAssetOrKit,
  deleteAssetAllocation,
  deleteAssetKit,
  deleteBusinessAsset,
  deleteBusinessDocument,
  deleteMaintenanceLog,
  getUniversalWorkspace,
  linkShootToProject,
  logAssetMaintenance,
  saveAssetKit,
  saveBusinessAsset,
  saveBusinessDocument,
  transitionAllocationStatus,
  updateDocumentStatus,
  type AssetKitRow,
  type BusinessAssetRow,
  type BusinessDocumentRow,
} from "@/lib/universal-ops.functions";
import {
  getBlueprintAssetHints,
  getDocumentExpiryState,
  INDUSTRY_BLUEPRINTS,
  mergeBlueprintsForCategories,
} from "@/lib/universal-ops-rules";
import { getCategorySpecialisation } from "@/lib/business-category-specialisation";
import { resolveOwnerSubTabDisplay } from "@/lib/workspace-hubs";
import { has, useBusinessCategoryMeta, useBusinessLocale } from "./common";
import type { ModuleScreenProps } from "./registry";

type SubTab = "blueprints" | "assets" | "allocations" | "documents" | "shoots";

const ASSET_STATUS_OPTIONS = [
  { value: "available", label: "Available" },
  { value: "reserved", label: "Reserved" },
  { value: "allocated", label: "Allocated" },
  { value: "in_use", label: "In use" },
  { value: "returned", label: "Returned" },
  { value: "under_maintenance", label: "Under maintenance" },
  { value: "damaged", label: "Damaged" },
  { value: "missing", label: "Missing" },
  { value: "retired", label: "Retired" },
] as const;

type AssetStatus = (typeof ASSET_STATUS_OPTIONS)[number]["value"];

const DOC_KIND_OPTIONS = [
  { value: "contract", label: "Contract" },
  { value: "agreement", label: "Agreement" },
  { value: "quotation", label: "Quotation" },
  { value: "work_order", label: "Work Order" },
  { value: "job_card", label: "Job Card" },
  { value: "call_sheet", label: "Call Sheet" },
  { value: "shot_list", label: "Shot List" },
  { value: "warranty", label: "Warranty" },
  { value: "certificate", label: "Certificate" },
  { value: "license", label: "License" },
  { value: "service_report", label: "Service Report" },
  { value: "delivery_proof", label: "Proof of Delivery" },
  { value: "design_proof", label: "Design Proof" },
  { value: "rental_agreement", label: "Rental Agreement" },
  { value: "other", label: "Other" },
] as const;

type DocKind = (typeof DOC_KIND_OPTIONS)[number]["value"];
type DocStatus = "draft" | "sent" | "approved" | "signed" | "expired" | "archived";

interface EditAssetState {
  id: string;
  assetCode: string;
  name: string;
  category: string;
  serialNumber: string;
  brand: string;
  model: string;
  storageLocation: string;
  purchaseValue: string;
  warrantyUntil: string;
  status: AssetStatus;
  conditionNote: string;
  imageUrl: string;
  nfcTagId: string;
}

interface EditKitState {
  id: string;
  name: string;
  description: string;
  assetIds: string[];
  active: boolean;
}

interface EditDocumentState {
  id: string;
  docKind: DocKind;
  title: string;
  projectId: string | null;
  customerId: string | null;
  mediaAssetId: string | null;
  uploadedFilename: string;
  expiresOn: string;
  notes: string;
}

type DeleteTarget =
  | { kind: "asset"; id: string; label: string }
  | { kind: "kit"; id: string; label: string }
  | { kind: "allocation"; id: string; label: string }
  | { kind: "maintenance"; id: string; label: string }
  | { kind: "document"; id: string; label: string };

const VALID_INDUSTRY_KEYS = new Set(INDUSTRY_BLUEPRINTS.map((bp) => bp.key));

function industryStorageKey(businessId: string): string {
  return `rgp_universal_industries:${businessId}`;
}

function sanitizeIndustries(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [
    ...new Set(raw.filter((k): k is string => typeof k === "string" && VALID_INDUSTRY_KEYS.has(k))),
  ];
}

function hasStoredIndustries(businessId: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = window.localStorage.getItem(industryStorageKey(businessId));
    if (!raw) return false;
    return sanitizeIndustries(JSON.parse(raw)).length > 0;
  } catch {
    return false;
  }
}

function readStoredIndustries(businessId: string, fallback: string[]): string[] {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(industryStorageKey(businessId));
    if (!raw) return fallback;
    const parsed = sanitizeIndustries(JSON.parse(raw));
    return parsed.length > 0 ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function writeStoredIndustries(businessId: string, next: string[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(industryStorageKey(businessId), JSON.stringify(next));
  } catch {
    // Ignore storage errors in restricted environments
  }
}

function normalizeAssetStatus(status: string): AssetStatus {
  return ASSET_STATUS_OPTIONS.some((o) => o.value === status)
    ? (status as AssetStatus)
    : "available";
}

function normalizeDocKind(kind: string): DocKind {
  return DOC_KIND_OPTIONS.some((o) => o.value === kind) ? (kind as DocKind) : "other";
}

export function UniversalOpsWorkspace({
  businessId,
  perms,
  onNavigate,
}: {
  businessId: string;
  perms?: ModuleScreenProps["perms"];
  onNavigate?: ((tab: string) => void) | undefined;
}) {
  const canToggleBlueprints = !perms || perms.all;
  const canWriteOps =
    !perms ||
    perms.all ||
    has(
      perms,
      "projects.manage",
      "shoots.manage",
      "service_jobs.manage",
      "inventory.manage",
      "rooms.manage",
      "bookings.manage",
    );
  const qc = useQueryClient();
  const locale = useBusinessLocale(businessId);
  const catMeta = useBusinessCategoryMeta(businessId);
  const [tab, setTab] = useState<SubTab>("blueprints");
  const [selectedIndustries, setSelectedIndustries] = useState<string[]>(() =>
    readStoredIndustries(businessId, catMeta.defaultBlueprintKeys),
  );
  const userToggledIndustriesRef = useRef(false);
  const hasDbIndustriesRef = useRef(false);
  const defaultBlueprintKeysRef = useRef(catMeta.defaultBlueprintKeys);
  defaultBlueprintKeysRef.current = catMeta.defaultBlueprintKeys;
  const [busy, setBusy] = useState(false);
  const [mediaBusyId, setMediaBusyId] = useState<string | null>(null);
  const [assetSearch, setAssetSearch] = useState("");
  const [assetStatusFilter, setAssetStatusFilter] = useState<"all" | AssetStatus>("all");

  const defaultBpSig = defaultBlueprintKeysRef.current.join(",");
  useEffect(() => {
    if (
      catMeta.businessType &&
      !userToggledIndustriesRef.current &&
      !hasDbIndustriesRef.current &&
      !hasStoredIndustries(businessId)
    ) {
      const next = defaultBlueprintKeysRef.current;
      setSelectedIndustries((prev) =>
        prev.length === next.length && prev.every((k, i) => k === next[i]) ? prev : next,
      );
    }
  }, [businessId, catMeta.businessType, defaultBpSig]);

  useEffect(() => {
    userToggledIndustriesRef.current = false;
    hasDbIndustriesRef.current = false;
    setSelectedIndustries(readStoredIndustries(businessId, defaultBlueprintKeysRef.current));
    let cancelled = false;
    void (async () => {
      try {
        const { data: row, error } = await supabase
          .from("businesses")
          .select("tool_overrides")
          .eq("id", businessId)
          .maybeSingle();
        if (cancelled || error || userToggledIndustriesRef.current || !row?.tool_overrides) return;
        const raw = row.tool_overrides;
        if (raw && typeof raw === "object" && !Array.isArray(raw)) {
          const saved = sanitizeIndustries((raw as Record<string, unknown>)["universal_industries"]);
          if (saved.length > 0) {
            hasDbIndustriesRef.current = true;
            setSelectedIndustries(saved);
            writeStoredIndustries(businessId, saved);
          }
        }
      } catch {
        // Best-effort sync: ignore when Supabase client or network is unavailable (e.g. unit tests)
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [businessId]);

  const loadFn = useServerFn(getUniversalWorkspace);
  const saveAssetFn = useServerFn(saveBusinessAsset);
  const deleteAssetFn = useServerFn(deleteBusinessAsset);
  const saveKitFn = useServerFn(saveAssetKit);
  const deleteKitFn = useServerFn(deleteAssetKit);
  const allocFn = useServerFn(allocateAssetOrKit);
  const transFn = useServerFn(transitionAllocationStatus);
  const deleteAllocFn = useServerFn(deleteAssetAllocation);
  const maintFn = useServerFn(logAssetMaintenance);
  const deleteMaintFn = useServerFn(deleteMaintenanceLog);
  const docFn = useServerFn(saveBusinessDocument);
  const docStatusFn = useServerFn(updateDocumentStatus);
  const deleteDocFn = useServerFn(deleteBusinessDocument);
  const linkShootFn = useServerFn(linkShootToProject);

  const q = useQuery({
    queryKey: ["universal-ops", businessId],
    queryFn: () => loadFn({ data: { businessId } }),
  });

  const d = q.data;
  const assets = d?.assets ?? [];
  const kits = d?.kits ?? [];
  const activeKits = kits.filter((k) => k.active);
  const assetById = new Map(assets.map((a) => [a.id, a]));
  const projectById = new Map((d?.projects ?? []).map((p) => [p.id, p]));
  const shootById = new Map((d?.shoots ?? []).map((s) => [s.id, s]));
  const staffById = new Map((d?.staff ?? []).map((s) => [s.id, s]));
  const merged = mergeBlueprintsForCategories(selectedIndustries);
  const assetHints = getBlueprintAssetHints(selectedIndustries);
  const categorySpec = getCategorySpecialisation(catMeta.businessType, catMeta.industryCategory);
  const categoryEditedRef = useRef(false);
  const [showAllBlueprints, setShowAllBlueprints] = useState(false);

  const orderedBlueprints = useMemo(() => {
    const matchedKeys = new Set(catMeta.defaultBlueprintKeys);
    const activeKeys = new Set(selectedIndustries);
    return [...INDUSTRY_BLUEPRINTS].sort((a, b) => {
      const aScore = (matchedKeys.has(a.key) ? 0 : activeKeys.has(a.key) ? 1 : 2);
      const bScore = (matchedKeys.has(b.key) ? 0 : activeKeys.has(b.key) ? 1 : 2);
      return aScore - bScore;
    });
  }, [catMeta.defaultBlueprintKeys, selectedIndustries]);

  const visibleBlueprints = useMemo(() => {
    if (showAllBlueprints || !catMeta.businessType || catMeta.businessType === "custom") {
      return orderedBlueprints;
    }
    const matchedKeys = new Set([...catMeta.defaultBlueprintKeys, ...selectedIndustries]);
    const focused = orderedBlueprints.filter((bp) => matchedKeys.has(bp.key));
    return focused.length > 0 ? focused : orderedBlueprints;
  }, [
    showAllBlueprints,
    catMeta.businessType,
    catMeta.defaultBlueprintKeys,
    selectedIndustries,
    orderedBlueprints,
  ]);

  const assetTerm = assetSearch.trim().toLowerCase();
  const filteredAssets = assets.filter((a) => {
    if (assetStatusFilter !== "all" && a.status !== assetStatusFilter) return false;
    if (!assetTerm) return true;
    return [
      a.asset_code,
      a.name,
      a.category,
      a.serial_number,
      a.brand,
      a.model,
      a.storage_location,
    ].some((v) => v.toLowerCase().includes(assetTerm));
  });

  const expiryAlerts = useMemo(() => {
    const items: {
      id: string;
      tab: SubTab;
      kind: "warranty" | "maintenance" | "document";
      label: string;
      date: string;
      state: "expired" | "expiring_soon";
    }[] = [];
    for (const a of d?.assets ?? []) {
      const state = getDocumentExpiryState(a.warranty_until, 30);
      if (state === "expired" || state === "expiring_soon") {
        items.push({
          id: `war-${a.id}`,
          tab: "assets",
          kind: "warranty",
          label: `${a.asset_code} · ${a.name} warranty`,
          date: a.warranty_until ?? "",
          state,
        });
      }
    }
    for (const ml of d?.maintenanceLogs ?? []) {
      const state = getDocumentExpiryState(ml.next_due_date, 30);
      if (state === "expired" || state === "expiring_soon") {
        const asset = (d?.assets ?? []).find((x) => x.id === ml.asset_id);
        items.push({
          id: `mnt-${ml.id}`,
          tab: "allocations",
          kind: "maintenance",
          label: `${asset ? `${asset.asset_code} ` : ""}${ml.log_kind} due`,
          date: ml.next_due_date ?? "",
          state,
        });
      }
    }
    for (const doc of d?.documents ?? []) {
      if (doc.status === "archived") continue;
      const state = getDocumentExpiryState(doc.expires_on, 30);
      if (state === "expired" || state === "expiring_soon") {
        items.push({
          id: `doc-${doc.id}`,
          tab: "documents",
          kind: "document",
          label: `${doc.title}`,
          date: doc.expires_on ?? "",
          state,
        });
      }
    }
    return items;
  }, [d?.assets, d?.documents, d?.maintenanceLogs]);

  const [assetForm, setAssetForm] = useState({
    assetCode: "",
    name: "",
    category: assetHints.defaultCategory,
    serialNumber: "",
    brand: "",
    model: "",
    storageLocation: "",
    purchaseValue: "",
    warrantyUntil: "",
    imageUrl: "",
  });

  useEffect(() => {
    if (!categoryEditedRef.current) {
      setAssetForm((prev) => ({ ...prev, category: assetHints.defaultCategory }));
    }
  }, [assetHints.defaultCategory]);
  const [kitName, setKitName] = useState("");
  const [kitDescription, setKitDescription] = useState("");
  const [kitAssets, setKitAssets] = useState<string[]>([]);
  const [allocForm, setAllocForm] = useState({
    mode: "asset" as "asset" | "kit",
    targetId: "",
    projectId: "",
    shootId: "",
    staffId: "",
    purpose: "",
    startAt: new Date().toISOString().slice(0, 16),
    endAt: new Date(Date.now() + 4 * 3600_000).toISOString().slice(0, 16),
    depositAmount: "0",
  });
  const [maintForm, setMaintForm] = useState({
    assetId: "",
    logKind: "maintenance" as "maintenance" | "inspection" | "damage" | "calibration" | "repair",
    summary: "",
    cost: "0",
  });
  const [docForm, setDocForm] = useState({
    docKind: "contract" as DocKind,
    title: "",
    projectId: "",
    expiresOn: "",
    mediaAssetId: "",
    notes: "",
  });

  const [editAsset, setEditAsset] = useState<EditAssetState | null>(null);
  const [editKit, setEditKit] = useState<EditKitState | null>(null);
  const [editDoc, setEditDoc] = useState<EditDocumentState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);

  async function run(fn: () => Promise<unknown>, ok: string) {
    if (!canWriteOps) {
      toast.error("Read-only access — ask a manager to make changes.");
      return;
    }
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["universal-ops", businessId] }),
        qc.invalidateQueries({ queryKey: ["ops", "shoots", businessId] }),
        qc.invalidateQueries({ queryKey: ["records", "projects", businessId] }),
        qc.invalidateQueries({ queryKey: ["role-calendar", businessId] }),
        qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] }),
      ]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Operation failed");
    } finally {
      setBusy(false);
    }
  }

  async function syncIndustriesToDb(next: string[]) {
    if (!canToggleBlueprints) return;
    try {
      const { data: row, error } = await supabase
        .from("businesses")
        .select("tool_overrides")
        .eq("id", businessId)
        .maybeSingle();
      if (error) return;
      const prev =
        row?.tool_overrides &&
        typeof row.tool_overrides === "object" &&
        !Array.isArray(row.tool_overrides)
          ? (row.tool_overrides as Record<string, unknown>)
          : {};
      await supabase
        .from("businesses")
        .update({ tool_overrides: { ...prev, universal_industries: next } as NonNullable<Json> })
        .eq("id", businessId);
    } catch {
      // Best-effort sync; localStorage persists across navigation without blocking mocked tests
    }
  }

  function toggleIndustry(key: string) {
    userToggledIndustriesRef.current = true;
    setSelectedIndustries((prev) => {
      const next = prev.includes(key)
        ? prev.length > 1
          ? prev.filter((k) => k !== key)
          : prev
        : [...prev, key];
      writeStoredIndustries(businessId, next);
      void syncIndustriesToDb(next);
      return next;
    });
  }

  async function openOrDownloadDocMedia(doc: BusinessDocumentRow, mode: "preview" | "download") {
    if (!doc.media_asset_id) return;
    setMediaBusyId(doc.id);
    try {
      const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
      if (sessionErr) throw sessionErr;
      const token = sessionData.session?.access_token;
      if (!token) throw new Error("Sign in again to access private documents.");
      const res = await fetch(`/api/media/${doc.media_asset_id}?variant=orig`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const msg = await res.text().catch(() => "");
        throw new Error(msg || `Could not open attached file (${res.status})`);
      }
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      if (mode === "preview") {
        const win = window.open(objectUrl, "_blank", "noopener,noreferrer");
        if (!win) {
          const a = document.createElement("a");
          a.href = objectUrl;
          a.download = doc.title || "document";
          a.click();
        }
      } else {
        const a = document.createElement("a");
        a.href = objectUrl;
        const ext = blob.type.split("/")[1]?.split(";")[0];
        const safeBase = (doc.title || "document").replace(/[^\w.-]+/g, "_");
        a.download = ext && !safeBase.includes(".") ? `${safeBase}.${ext}` : safeBase;
        a.click();
      }
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not load attached document");
    } finally {
      setMediaBusyId(null);
    }
  }

  function openEditAsset(a: BusinessAssetRow) {
    setEditAsset({
      id: a.id,
      assetCode: a.asset_code,
      name: a.name,
      category: a.category,
      serialNumber: a.serial_number,
      brand: a.brand,
      model: a.model,
      storageLocation: a.storage_location,
      purchaseValue: String(a.purchase_value ?? 0),
      warrantyUntil: a.warranty_until ?? "",
      status: normalizeAssetStatus(a.status),
      conditionNote: a.condition_note,
      imageUrl: a.image_url,
      nfcTagId: a.nfc_tag_id,
    });
  }

  function openEditKit(k: AssetKitRow) {
    setEditKit({
      id: k.id,
      name: k.name,
      description: k.description,
      assetIds: [...k.assetIds],
      active: k.active,
    });
  }

  function openEditDoc(doc: BusinessDocumentRow) {
    setEditDoc({
      id: doc.id,
      docKind: normalizeDocKind(doc.doc_kind),
      title: doc.title,
      projectId: doc.project_id,
      customerId: doc.customer_id,
      mediaAssetId: doc.media_asset_id,
      uploadedFilename: "",
      expiresOn: doc.expires_on ?? "",
      notes: doc.notes,
    });
  }

  function confirmDeleteItem() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    if (target.kind === "asset") {
      return run(
        () =>
          deleteAssetFn({ data: { businessId, id: target.id } }).then(() => {
            setKitAssets((prev) => prev.filter((id) => id !== target.id));
            if (allocForm.mode === "asset" && allocForm.targetId === target.id) {
              setAllocForm((prev) => ({ ...prev, targetId: "" }));
            }
            if (maintForm.assetId === target.id) {
              setMaintForm((prev) => ({ ...prev, assetId: "" }));
            }
            setDeleteTarget(null);
          }),
        `Asset "${target.label}" deleted`,
      );
    }
    if (target.kind === "kit") {
      return run(
        () =>
          deleteKitFn({ data: { businessId, id: target.id } }).then(() => {
            if (allocForm.mode === "kit" && allocForm.targetId === target.id) {
              setAllocForm((prev) => ({ ...prev, targetId: "" }));
            }
            setDeleteTarget(null);
          }),
        `Equipment kit "${target.label}" deleted`,
      );
    }
    if (target.kind === "allocation") {
      return run(
        () =>
          deleteAllocFn({ data: { businessId, id: target.id } }).then(() => setDeleteTarget(null)),
        "Allocation removed",
      );
    }
    if (target.kind === "maintenance") {
      return run(
        () =>
          deleteMaintFn({ data: { businessId, id: target.id } }).then(() => setDeleteTarget(null)),
        "Maintenance log entry deleted",
      );
    }
    return run(
      () =>
        deleteDocFn({ data: { businessId, id: target.id } }).then(() => setDeleteTarget(null)),
      `Document "${target.label}" deleted`,
    );
  }

  return (
    <div className="space-y-4">
      {q.error && (
        <div
          role="alert"
          className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-xs"
        >
          <span>
            {q.error instanceof Error ? q.error.message : "Could not load operations workspace."}
          </span>
          <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>
            Retry
          </Button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: "blueprints" as const, label: "Industry Blueprints", icon: Layers },
            { id: "assets" as const, label: `${assetHints.itemLabelPlural} (${assets.length})`, icon: Box },
            { id: "allocations" as const, label: "Allocations & Maintenance", icon: CalendarRange },
            { id: "documents" as const, label: "Contracts & Documents", icon: FileText },
            ...(assetHints.showShootsLinker || (d?.shoots ?? []).length > 0
              ? [{ id: "shoots" as const, label: "Shoot → Project Links", icon: Link2 }]
              : []),
          ]
        ).map(({ id, label, icon: Icon }) => (
          <Button
            key={id}
            type="button"
            size="sm"
            variant={tab === id ? "hero" : "outline"}
            onClick={() => setTab(id)}
          >
            <Icon className="size-4" /> {label}
          </Button>
        ))}
      </div>

      {expiryAlerts.length > 0 && (
        <div
          role="status"
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-xs ${
            expiryAlerts.some((item) => item.state === "expired")
              ? "border-destructive/35 bg-destructive-container/60"
              : "border-warning/35 bg-warning-container/60"
          }`}
        >
          <div className="flex min-w-0 items-center gap-2">
            <AlertTriangle
              className={`size-4 shrink-0 ${
                expiryAlerts.some((item) => item.state === "expired")
                  ? "text-destructive"
                  : "text-warning"
              }`}
              aria-hidden
            />
            <div className="min-w-0">
              <p className="font-semibold text-foreground">
                Warranties, Maintenance &amp; Contracts Expiring Soon ({expiryAlerts.length})
              </p>
              <p className="text-muted-foreground">
                {expiryAlerts
                  .slice(0, 3)
                  .map((item) => `${item.label} (${item.state === "expired" ? "expired" : "due"} ${item.date})`)
                  .join(" · ")}
                {expiryAlerts.length > 3 ? ` · +${expiryAlerts.length - 3} more` : ""}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(["warranty", "maintenance", "document"] as const).map((kind) => {
              const first = expiryAlerts.find((item) => item.kind === kind);
              if (!first) return null;
              const count = expiryAlerts.filter((item) => item.kind === kind).length;
              const label =
                kind === "warranty"
                  ? `Warranties (${count})`
                  : kind === "maintenance"
                    ? `Maintenance (${count})`
                    : `Contracts (${count})`;
              return (
                <Button
                  key={kind}
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-7 px-2.5 text-[11px]"
                  onClick={() => setTab(first.tab)}
                >
                  {label}
                </Button>
              );
            })}
          </div>
        </div>
      )}

      {/* ---------- INDUSTRY BLUEPRINTS (MULTI-CATEGORY WORKSPACE COMPOSER) ---------- */}
      {tab === "blueprints" && (
        <div className="space-y-4">
          <SectionCard
            title="Industry Blueprints — Multi-Division Composer"
            description="Blueprints configure your asset categories, operational workflow stages, and quick-launch module shortcuts. Enable extra divisions below only if your business operates across multiple industries."
            actions={
              orderedBlueprints.length > visibleBlueprints.length || showAllBlueprints ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setShowAllBlueprints((v) => !v)}
                >
                  <Layers className="size-3.5" aria-hidden />
                  {showAllBlueprints
                    ? "Show my division(s) only"
                    : `Browse all 24 blueprints (+${orderedBlueprints.length - visibleBlueprints.length})`}
                </Button>
              ) : undefined
            }
          >
            <div className="mb-3 rounded-xl border border-border bg-surface-alt/50 px-3 py-2 text-xs text-muted-foreground">
              <strong className="text-foreground">What Blueprints do:</strong> Selecting your active
              industry division(s) automatically pre-fills{" "}
              <span className="font-medium text-foreground">Equipment &amp; Asset Categories</span>,
              displays your end-to-end{" "}
              <span className="font-medium text-foreground">Workflow Stages</span>, and links straight
              to your business&apos;s relevant tools.
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {visibleBlueprints.map((bp) => {
                const active = selectedIndustries.includes(bp.key);
                const isPrimary = catMeta.defaultBlueprintKeys.includes(bp.key);
                return (
                  <button
                    key={bp.key}
                    type="button"
                    onClick={() => toggleIndustry(bp.key)}
                    className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                      active
                        ? "border-primary bg-primary/10"
                        : "border-border bg-card hover:border-primary/40"
                    }`}
                  >
                    <BrandIcon name={bp.icon} label={bp.label} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-sm font-semibold">{bp.label}</p>
                        {isPrimary && (
                          <Badge variant="secondary" className="text-[10px]">
                            Primary
                          </Badge>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground">{bp.group}</p>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-4 grid gap-3 rounded-xl border border-border bg-muted/20 p-4 text-xs md:grid-cols-2 xl:grid-cols-4">
              <div>
                <p className="mb-1.5 font-semibold">Workflow Stages</p>
                <div className="flex flex-wrap gap-1">
                  {merged.workflowStages.map((st, idx) => (
                    <Badge key={st} variant="outline" className="text-[11px]">
                      {idx + 1}. {st}
                    </Badge>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-1.5 font-semibold">Tracked Workspace Areas</p>
                <div className="flex flex-wrap gap-1">
                  {merged.dashboardCards.map((c) => (
                    <Badge key={c} variant="outline">
                      {c}
                    </Badge>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-1.5 font-semibold">Asset &amp; Equipment Categories</p>
                <div className="flex flex-wrap gap-1">
                  {merged.assetCategories.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => {
                        categoryEditedRef.current = true;
                        setAssetForm((prev) => ({ ...prev, category: c }));
                        setTab("assets");
                      }}
                      className="inline-flex items-center gap-1 rounded-full border border-border bg-secondary/50 px-2.5 py-0.5 text-[11px] font-medium text-secondary-foreground transition hover:border-primary hover:bg-primary/10 hover:text-primary"
                      title={`Add ${c} in ${assetHints.itemLabelPlural}`}
                    >
                      + {c}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-1.5 font-semibold">Quick-Launch Tools</p>
                <div className="flex flex-wrap gap-1">
                  {merged.modules.map((m) => {
                    const disp = resolveOwnerSubTabDisplay(m, {
                      businessType: catMeta.businessType,
                      industryCategory: catMeta.industryCategory,
                    });
                    return onNavigate ? (
                      <button
                        key={m}
                        type="button"
                        onClick={() => onNavigate(m)}
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 text-[11px] font-medium text-foreground transition-colors hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {disp.label}
                        <ArrowUpRight className="size-2.5" aria-hidden />
                      </button>
                    ) : (
                      <Badge key={m} variant="outline" className="text-[11px]">
                        {disp.label}
                      </Badge>
                    );
                  })}
                </div>
              </div>
            </div>
          </SectionCard>
        </div>
      )}

      {/* ---------- EQUIPMENT, ASSETS & KITS ---------- */}
      {tab === "assets" && (
        <div className="space-y-4">
          <SectionCard
            title={`Add ${assetHints.itemLabelSingular}`}
            description={`Track individual items (${merged.assetCategories.slice(0, 6).join(", ")}) with serial numbers, warranty dates, and allocation locking.`}
          >
            <datalist id="uni-asset-categories">
              {merged.assetCategories.map((cat) => (
                <option key={cat} value={cat} />
              ))}
            </datalist>
            <div className="grid gap-3 md:grid-cols-4">
              <div className="grid gap-1">
                <Label htmlFor="uni-asset-code" className="text-[11px] font-medium text-muted-foreground">
                  Asset code *
                </Label>
                <Input
                  id="uni-asset-code"
                  placeholder={`e.g. ${assetHints.assetCodeExample}`}
                  value={assetForm.assetCode}
                  onChange={(e) => setAssetForm({ ...assetForm, assetCode: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="uni-asset-name" className="text-[11px] font-medium text-muted-foreground">
                  {assetHints.itemLabelSingular} name *
                </Label>
                <Input
                  id="uni-asset-name"
                  placeholder={`e.g. ${assetHints.assetNameExample}`}
                  value={assetForm.name}
                  onChange={(e) => setAssetForm({ ...assetForm, name: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="uni-asset-category" className="text-[11px] font-medium text-muted-foreground">
                  Category
                </Label>
                <Input
                  id="uni-asset-category"
                  list="uni-asset-categories"
                  placeholder={assetHints.defaultCategory}
                  value={assetForm.category}
                  onChange={(e) => {
                    categoryEditedRef.current = true;
                    setAssetForm({ ...assetForm, category: e.target.value });
                  }}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="uni-asset-serial" className="text-[11px] font-medium text-muted-foreground">
                  Serial number
                </Label>
                <Input
                  id="uni-asset-serial"
                  placeholder="Serial / chassis no."
                  value={assetForm.serialNumber}
                  onChange={(e) => setAssetForm({ ...assetForm, serialNumber: e.target.value })}
                />
              </div>
            </div>
            {merged.assetCategories.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-muted-foreground">Blueprint categories:</span>
                {merged.assetCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      categoryEditedRef.current = true;
                      setAssetForm({ ...assetForm, category: cat });
                    }}
                    className={`rounded-full border px-2 py-0.5 text-[11px] transition-colors ${
                      assetForm.category.toLowerCase() === cat.toLowerCase()
                        ? "border-primary bg-primary/10 font-medium text-primary"
                        : "border-border bg-card text-muted-foreground hover:border-primary hover:text-foreground"
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}
            <div className="mt-3 grid gap-3 md:grid-cols-5">
              <div className="grid gap-1">
                <Label htmlFor="uni-asset-brand" className="text-[11px] font-medium text-muted-foreground">
                  Brand (optional)
                </Label>
                <Input
                  id="uni-asset-brand"
                  placeholder="Brand / make"
                  value={assetForm.brand}
                  onChange={(e) => setAssetForm({ ...assetForm, brand: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="uni-asset-model" className="text-[11px] font-medium text-muted-foreground">
                  Model (optional)
                </Label>
                <Input
                  id="uni-asset-model"
                  placeholder="Model number"
                  value={assetForm.model}
                  onChange={(e) => setAssetForm({ ...assetForm, model: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="uni-asset-loc" className="text-[11px] font-medium text-muted-foreground">
                  Storage location
                </Label>
                <Input
                  id="uni-asset-loc"
                  placeholder="Locker, cabinet, bay or branch"
                  value={assetForm.storageLocation}
                  onChange={(e) => setAssetForm({ ...assetForm, storageLocation: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="uni-asset-val" className="text-[11px] font-medium text-muted-foreground">
                  Purchase value ({locale.symbol})
                </Label>
                <Input
                  id="uni-asset-val"
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="0.00"
                  value={assetForm.purchaseValue}
                  onChange={(e) => setAssetForm({ ...assetForm, purchaseValue: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="uni-asset-war" className="text-[11px] font-medium text-muted-foreground">
                  Warranty expiry date
                </Label>
                <Input
                  id="uni-asset-war"
                  type="date"
                  title="Warranty until"
                  value={assetForm.warrantyUntil}
                  onChange={(e) => setAssetForm({ ...assetForm, warrantyUntil: e.target.value })}
                />
              </div>
            </div>
            <div className="mt-3">
              <MediaUploader
                businessId={businessId}
                category="general"
                label={`Upload ${assetHints.itemLabelSingular.toLowerCase()} photo (optional)`}
                value={assetForm.imageUrl}
                onUploaded={(a) => setAssetForm({ ...assetForm, imageUrl: a.url })}
                onClear={() => setAssetForm({ ...assetForm, imageUrl: "" })}
              />
            </div>
            <Button
              type="button"
              className="mt-3"
              variant="hero"
              disabled={busy || !canWriteOps || !assetForm.assetCode.trim() || !assetForm.name.trim()}
              onClick={() =>
                void run(
                  () =>
                    saveAssetFn({
                      data: {
                        businessId,
                        assetCode: assetForm.assetCode.trim(),
                        name: assetForm.name.trim(),
                        category: assetForm.category,
                        serialNumber: assetForm.serialNumber,
                        brand: assetForm.brand,
                        model: assetForm.model,
                        storageLocation: assetForm.storageLocation,
                        purchaseValue: Number(assetForm.purchaseValue) || 0,
                        warrantyUntil: assetForm.warrantyUntil || null,
                        imageUrl: assetForm.imageUrl,
                      },
                    }).then(() => {
                      categoryEditedRef.current = false;
                      setAssetForm({
                        assetCode: "",
                        name: "",
                        category: assetHints.defaultCategory,
                        serialNumber: "",
                        brand: "",
                        model: "",
                        storageLocation: "",
                        purchaseValue: "",
                        warrantyUntil: "",
                        imageUrl: "",
                      });
                    }),
                  "Asset added to registry",
                )
              }
            >
              <Plus className="size-4" /> Save Asset
            </Button>
          </SectionCard>

          <SectionCard
            title={`Registered Equipment / Assets (${assets.length})`}
            description="Every tracked item with serial details, condition, warranty, and quick edit or removal."
          >
            {assets.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                No equipment registered yet. Add your first asset above.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-48 flex-1">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
                    <Input
                      aria-label="Search assets"
                      placeholder="Search code, name, category, serial, brand, location…"
                      className="h-8 pl-8 pr-7 text-xs"
                      value={assetSearch}
                      onChange={(e) => setAssetSearch(e.target.value)}
                    />
                    {assetSearch && (
                      <button
                        type="button"
                        aria-label="Clear asset search"
                        onClick={() => setAssetSearch("")}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      >
                        <X className="size-3.5" />
                      </button>
                    )}
                  </div>
                  <select
                    aria-label="Filter assets by status"
                    className="h-8 rounded-md border border-border bg-background px-2 text-xs"
                    value={assetStatusFilter}
                    onChange={(e) => setAssetStatusFilter(e.target.value as "all" | AssetStatus)}
                  >
                    <option value="all">All statuses</option>
                    {ASSET_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                {(assetTerm || assetStatusFilter !== "all") && (
                  <p className="text-[11px] text-muted-foreground">
                    Showing {filteredAssets.length} of {assets.length} assets
                  </p>
                )}
                {filteredAssets.length === 0 ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-border p-4 text-xs text-muted-foreground">
                    <span>No assets match your search or status filter.</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setAssetSearch("");
                        setAssetStatusFilter("all");
                      }}
                    >
                      Clear filters
                    </Button>
                  </div>
                ) : (
                  <div className="grid gap-2.5 md:grid-cols-2">
                    {filteredAssets.map((a) => {
                      const brandModel = [a.brand, a.model].filter(Boolean).join(" ");
                      return (
                        <div
                          key={a.id}
                          className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border bg-card p-3 text-xs"
                        >
                          <div className="flex min-w-0 flex-1 items-start gap-3">
                            {a.image_url ? (
                              <img
                                src={a.image_url}
                                alt={a.name}
                                className="size-12 shrink-0 rounded-lg border border-border bg-surface-alt object-cover"
                              />
                            ) : (
                              <div className="grid size-12 shrink-0 place-items-center rounded-lg border border-border bg-surface-alt text-muted-foreground">
                                <Box className="size-5" />
                              </div>
                            )}
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Badge variant="secondary" className="font-mono text-[10px]">
                                  {a.asset_code}
                                </Badge>
                                <span className="truncate text-sm font-semibold">{a.name}</span>
                                <Badge variant="outline" className="capitalize">
                                  {a.status.replace(/_/g, " ")}
                                </Badge>
                              </div>
                              <p className="text-muted-foreground">
                                {a.category}
                                {a.serial_number ? ` · S/N ${a.serial_number}` : ""}
                                {brandModel ? ` · ${brandModel}` : ""}
                              </p>
                              {(a.storage_location ||
                                a.purchase_value > 0 ||
                                a.warranty_until ||
                                a.condition_note) && (
                                <p className="text-[11px] text-muted-foreground">
                                  {[
                                    a.storage_location ? `Location: ${a.storage_location}` : "",
                                    a.purchase_value > 0 ? locale.format(a.purchase_value) : "",
                                    a.warranty_until ? `Warranty until ${a.warranty_until}` : "",
                                    a.condition_note,
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </p>
                              )}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busy || !canWriteOps}
                              onClick={() => openEditAsset(a)}
                            >
                              <Pencil className="size-3.5" /> Edit
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="text-destructive hover:text-destructive"
                              disabled={busy || !canWriteOps}
                              onClick={() =>
                                setDeleteTarget({
                                  kind: "asset",
                                  id: a.id,
                                  label: `${a.asset_code} · ${a.name}`,
                                })
                              }
                            >
                              <Trash2 className="size-3.5" /> Delete
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </SectionCard>

          <SectionCard
            title={`Equipment Kits (${kits.length})`}
            description={`Group multiple items (e.g. ${assetHints.kitNameExample}) so booking reserves every component together and blocks overlaps.`}
          >
            <div className="space-y-3">
              <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto]">
                <div className="grid gap-1">
                  <Label htmlFor="uni-kit-name" className="text-[11px] font-medium text-muted-foreground">
                    Kit name *
                  </Label>
                  <Input
                    id="uni-kit-name"
                    placeholder={`e.g. ${assetHints.kitNameExample}`}
                    value={kitName}
                    onChange={(e) => setKitName(e.target.value)}
                  />
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="uni-kit-desc" className="text-[11px] font-medium text-muted-foreground">
                    Description (optional)
                  </Label>
                  <Input
                    id="uni-kit-desc"
                    placeholder="Contents or usage notes"
                    value={kitDescription}
                    onChange={(e) => setKitDescription(e.target.value)}
                  />
                </div>
                <Button
                  type="button"
                  variant="hero"
                  disabled={busy || !canWriteOps || !kitName.trim() || kitAssets.length === 0}
                  onClick={() =>
                    void run(
                      () =>
                        saveKitFn({
                          data: {
                            businessId,
                            name: kitName.trim(),
                            description: kitDescription.trim(),
                            assetIds: kitAssets,
                          },
                        }).then(() => {
                          setKitName("");
                          setKitDescription("");
                          setKitAssets([]);
                        }),
                      "Equipment kit created",
                    )
                  }
                >
                  Save Kit ({kitAssets.length})
                </Button>
              </div>

              <div className="grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-3">
                {assets.map((a) => {
                  const checked = kitAssets.includes(a.id);
                  return (
                    <label
                      key={a.id}
                      className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border p-3 ${
                        checked ? "border-primary bg-primary/10" : "border-border bg-card"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setKitAssets((p) =>
                              e.target.checked ? [...p, a.id] : p.filter((x) => x !== a.id),
                            )
                          }
                        />
                        <div className="min-w-0">
                          <p className="truncate font-semibold">
                            {a.asset_code} · {a.name}
                          </p>
                          <p className="text-muted-foreground">{a.category}</p>
                        </div>
                      </div>
                      <Badge variant="outline" className="capitalize">
                        {a.status.replace(/_/g, " ")}
                      </Badge>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="mt-5 border-t border-border pt-4">
              <h4 className="mb-3 text-sm font-semibold">Saved Equipment Kits</h4>
              {kits.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                  No equipment kits yet. Select assets above and click Save Kit.
                </p>
              ) : (
                <div className="grid gap-2.5 md:grid-cols-2">
                  {kits.map((k) => {
                    const memberLabels = k.assetIds
                      .map((aid) => {
                        const asset = assetById.get(aid);
                        return asset ? `${asset.asset_code} · ${asset.name}` : aid;
                      })
                      .filter(Boolean);
                    return (
                      <div
                        key={k.id}
                        className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-card p-3 text-xs"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-semibold">{k.name}</span>
                              <Badge variant={k.active ? "success" : "secondary"}>
                                {k.active ? "Active" : "Inactive"}
                              </Badge>
                              <Badge variant="outline">
                                {k.assetIds.length}{" "}
                                {k.assetIds.length === 1 ? "member" : "members"}
                              </Badge>
                            </div>
                            {k.description && (
                              <p className="text-muted-foreground">{k.description}</p>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busy || !canWriteOps}
                              onClick={() => openEditKit(k)}
                            >
                              <Pencil className="size-3.5" /> Edit
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="text-destructive hover:text-destructive"
                              disabled={busy || !canWriteOps}
                              onClick={() =>
                                setDeleteTarget({ kind: "kit", id: k.id, label: k.name })
                              }
                            >
                              <Trash2 className="size-3.5" /> Delete
                            </Button>
                          </div>
                        </div>
                        {memberLabels.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {memberLabels.map((lbl) => (
                              <Badge key={lbl} variant="secondary" className="text-[10px]">
                                {lbl}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </SectionCard>
        </div>
      )}

      {/* ---------- CONFLICT-CHECKED ALLOCATIONS & MAINTENANCE ---------- */}
      {tab === "allocations" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <SectionCard
            title="Reserve / Checkout Equipment (Overlap-Protected)"
            description="Server blocks double-booking any single asset or component inside a kit."
          >
            <div className="grid gap-3 text-xs">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="grid gap-1">
                  <Label htmlFor="uni-alloc-mode" className="text-[11px] font-medium text-muted-foreground">
                    Allocation mode
                  </Label>
                  <select
                    id="uni-alloc-mode"
                    aria-label="Allocation mode"
                    className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2"
                    value={allocForm.mode}
                    onChange={(e) =>
                      setAllocForm({
                        ...allocForm,
                        mode: e.target.value as "asset" | "kit",
                        targetId: "",
                      })
                    }
                  >
                    <option value="asset">Single {assetHints.itemLabelSingular}</option>
                    <option value="kit">Full Equipment Kit</option>
                  </select>
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="uni-alloc-target" className="text-[11px] font-medium text-muted-foreground">
                    {allocForm.mode === "asset" ? `Select ${assetHints.itemLabelSingular.toLowerCase()} *` : "Select kit *"}
                  </Label>
                  <select
                    id="uni-alloc-target"
                    aria-label={allocForm.mode === "asset" ? "Select asset" : "Select equipment kit"}
                    className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2"
                    value={
                      (allocForm.mode === "asset"
                        ? assets.some((a) => a.id === allocForm.targetId)
                        : activeKits.some((k) => k.id === allocForm.targetId))
                        ? allocForm.targetId
                        : ""
                    }
                    onChange={(e) => setAllocForm({ ...allocForm, targetId: e.target.value })}
                  >
                    <option value="">Select...</option>
                    {allocForm.mode === "asset"
                      ? assets.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.asset_code} · {a.name}
                          </option>
                        ))
                      : activeKits.map((k) => (
                          <option key={k.id} value={k.id}>
                            {k.name} ({k.assetIds.length} items)
                          </option>
                        ))}
                  </select>
                </div>
              </div>
              <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="min-w-0">
                  <Label htmlFor="uni-alloc-start" className="text-[11px] font-medium text-muted-foreground">
                    Checkout / start time
                  </Label>
                  <Input
                    id="uni-alloc-start"
                    type="datetime-local"
                    value={allocForm.startAt}
                    onChange={(e) => setAllocForm({ ...allocForm, startAt: e.target.value })}
                  />
                </div>
                <div className="min-w-0">
                  <Label htmlFor="uni-alloc-end" className="text-[11px] font-medium text-muted-foreground">
                    Expected return time
                  </Label>
                  <Input
                    id="uni-alloc-end"
                    type="datetime-local"
                    value={allocForm.endAt}
                    onChange={(e) => setAllocForm({ ...allocForm, endAt: e.target.value })}
                  />
                </div>
              </div>
              <div className={`grid gap-2 ${assetHints.showShootsLinker || (d?.shoots ?? []).length > 0 ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
                <div className="grid gap-1">
                  <Label htmlFor="uni-alloc-proj" className="text-[11px] font-medium text-muted-foreground">
                    Link {categorySpec.projectNoun.toLowerCase()} (optional)
                  </Label>
                  <select
                    id="uni-alloc-proj"
                    aria-label="Link project (optional)"
                    className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2"
                    value={(d?.projects ?? []).some((p) => p.id === allocForm.projectId) ? allocForm.projectId : ""}
                    onChange={(e) => setAllocForm({ ...allocForm, projectId: e.target.value })}
                  >
                    <option value="">{categorySpec.projectNoun} (optional)</option>
                    {(d?.projects ?? []).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                {(assetHints.showShootsLinker || (d?.shoots ?? []).length > 0) && (
                  <div className="grid gap-1">
                    <Label htmlFor="uni-alloc-shoot" className="text-[11px] font-medium text-muted-foreground">
                      Link shoot (optional)
                    </Label>
                    <select
                      id="uni-alloc-shoot"
                      aria-label="Link shoot (optional)"
                      className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2"
                      value={(d?.shoots ?? []).some((s) => s.id === allocForm.shootId) ? allocForm.shootId : ""}
                      onChange={(e) => setAllocForm({ ...allocForm, shootId: e.target.value })}
                    >
                      <option value="">Shoot (optional)</option>
                      {(d?.shoots ?? []).map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.title}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="grid gap-1">
                  <Label htmlFor="uni-alloc-staff" className="text-[11px] font-medium text-muted-foreground">
                    Assigned team member (optional)
                  </Label>
                  <select
                    id="uni-alloc-staff"
                    aria-label="Assign staff (optional)"
                    className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2"
                    value={(d?.staff ?? []).some((st) => st.id === allocForm.staffId) ? allocForm.staffId : ""}
                    onChange={(e) => setAllocForm({ ...allocForm, staffId: e.target.value })}
                  >
                    <option value="">Staff (optional)</option>
                    {(d?.staff ?? []).map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.full_name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid gap-1">
                <Label htmlFor="uni-alloc-purpose" className="text-[11px] font-medium text-muted-foreground">
                  Purpose / location / client
                </Label>
                <Input
                  id="uni-alloc-purpose"
                  placeholder="Purpose / Venue / Client"
                  value={allocForm.purpose}
                  onChange={(e) => setAllocForm({ ...allocForm, purpose: e.target.value })}
                />
              </div>
              <Button
                type="button"
                variant="hero"
                disabled={busy || !canWriteOps || !allocForm.targetId}
                onClick={() =>
                  void run(
                    () =>
                      allocFn({
                        data: {
                          businessId,
                          assetId: allocForm.mode === "asset" ? allocForm.targetId : null,
                          kitId: allocForm.mode === "kit" ? allocForm.targetId : null,
                          projectId: allocForm.projectId || null,
                          shootId: allocForm.shootId || null,
                          staffId: allocForm.staffId || null,
                          purpose: allocForm.purpose,
                          startAt: new Date(allocForm.startAt).toISOString(),
                          endAt: new Date(allocForm.endAt).toISOString(),
                          depositAmount: Number(allocForm.depositAmount) || 0,
                        },
                      }).then(() =>
                        setAllocForm((prev) => ({
                          ...prev,
                          targetId: "",
                          projectId: "",
                          shootId: "",
                          staffId: "",
                          purpose: "",
                        })),
                      ),
                    "Equipment reserved (no conflicts found)",
                  )
                }
              >
                Reserve Equipment
              </Button>
            </div>
            <div className="mt-3 space-y-2 text-xs">
              {(d?.allocations ?? []).map((al) => {
                const a = assetById.get(al.asset_id);
                const assetLabel = a ? `${a.asset_code} · ${a.name}` : al.asset_id;
                const linkedProj = al.project_id ? projectById.get(al.project_id)?.name : undefined;
                const linkedShoot = al.shoot_id ? shootById.get(al.shoot_id)?.title : undefined;
                const linkedStaff = al.staff_id ? staffById.get(al.staff_id)?.full_name : undefined;
                const extraParts = [
                  linkedProj ? `Project: ${linkedProj}` : "",
                  linkedShoot ? `Shoot: ${linkedShoot}` : "",
                  linkedStaff ? `Staff: ${linkedStaff}` : "",
                ].filter(Boolean);
                return (
                  <div
                    key={al.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{assetLabel}</p>
                      <p className="text-muted-foreground">
                        {al.purpose || "Allocation"} · {al.start_at.slice(0, 10)} →{" "}
                        {al.end_at.slice(0, 10)}
                      </p>
                      {extraParts.length > 0 && (
                        <p className="truncate text-[11px] text-muted-foreground">
                          {extraParts.join(" · ")}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="outline" className="capitalize">
                        {al.status.replace(/_/g, " ")}
                      </Badge>
                      {al.status === "reserved" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="hero"
                          className="min-h-6 text-[10px]"
                          disabled={busy}
                          onClick={() =>
                            void run(
                              () =>
                                transFn({
                                  data: { businessId, allocationId: al.id, status: "checked_out" },
                                }),
                              "Checked out",
                            )
                          }
                        >
                          Checkout
                        </Button>
                      )}
                      {al.status === "checked_out" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="min-h-6 text-[10px]"
                          disabled={busy}
                          onClick={() =>
                            void run(
                              () =>
                                transFn({
                                  data: { businessId, allocationId: al.id, status: "returned" },
                                }),
                              "Returned & available",
                            )
                          }
                        >
                          Return
                        </Button>
                      )}
                      {al.status !== "checked_out" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="min-h-6 px-2 text-[10px] text-destructive hover:text-destructive"
                          disabled={busy}
                          onClick={() =>
                            setDeleteTarget({
                              kind: "allocation",
                              id: al.id,
                              label: assetLabel,
                            })
                          }
                        >
                          <Trash2 className="size-3" /> Delete
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </SectionCard>

          <SectionCard
            title="Maintenance & Inspection Log"
            description="Record calibration, damage, repairs, and next service dates."
          >
            <div className="grid gap-3 text-xs">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="grid gap-1">
                  <Label htmlFor="uni-maint-asset" className="text-[11px] font-medium text-muted-foreground">
                    {assetHints.itemLabelSingular} *
                  </Label>
                  <select
                    id="uni-maint-asset"
                    aria-label="Asset for maintenance"
                    className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2"
                    value={assets.some((a) => a.id === maintForm.assetId) ? maintForm.assetId : ""}
                    onChange={(e) => setMaintForm({ ...maintForm, assetId: e.target.value })}
                  >
                    <option value="">Select asset</option>
                    {assets.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.asset_code} · {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="uni-maint-kind" className="text-[11px] font-medium text-muted-foreground">
                    Log type
                  </Label>
                  <select
                    id="uni-maint-kind"
                    aria-label="Maintenance log type"
                    className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2"
                    value={maintForm.logKind}
                    onChange={(e) =>
                      setMaintForm({
                        ...maintForm,
                        logKind: e.target.value as typeof maintForm.logKind,
                      })
                    }
                  >
                    <option value="maintenance">Maintenance</option>
                    <option value="inspection">Inspection</option>
                    <option value="damage">Damage report</option>
                    <option value="calibration">Calibration</option>
                    <option value="repair">Repair</option>
                  </select>
                </div>
              </div>
              <div className="grid gap-1">
                <Label htmlFor="uni-maint-summary" className="text-[11px] font-medium text-muted-foreground">
                  Maintenance summary *
                </Label>
                <Input
                  id="uni-maint-summary"
                  placeholder={`e.g. ${assetHints.maintenanceExample}`}
                  value={maintForm.summary}
                  onChange={(e) => setMaintForm({ ...maintForm, summary: e.target.value })}
                />
              </div>
              <Button
                type="button"
                variant="hero"
                disabled={busy || !canWriteOps || !maintForm.assetId || !maintForm.summary.trim()}
                onClick={() =>
                  void run(
                    () =>
                      maintFn({
                        data: {
                          businessId,
                          assetId: maintForm.assetId,
                          logKind: maintForm.logKind,
                          summary: maintForm.summary.trim(),
                          cost: Number(maintForm.cost) || 0,
                        },
                      }).then(() => setMaintForm({ ...maintForm, summary: "" })),
                    "Maintenance entry logged",
                  )
                }
              >
                <Wrench className="size-3.5" /> Log Entry
              </Button>
            </div>
            <div className="mt-3 space-y-2 text-xs">
              {(d?.maintenanceLogs ?? []).map((ml) => {
                const asset = assetById.get(ml.asset_id);
                return (
                  <div
                    key={ml.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-2.5"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold capitalize">
                        {ml.log_kind}: {ml.summary}
                      </p>
                      <p className="text-muted-foreground">
                        {asset ? `${asset.asset_code} · ${asset.name} · ` : ""}
                        {ml.created_at.slice(0, 10)}
                        {ml.cost > 0 ? ` · ${locale.format(ml.cost)}` : ""}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="min-h-7 px-2 text-destructive hover:text-destructive"
                      disabled={busy}
                      onClick={() =>
                        setDeleteTarget({
                          kind: "maintenance",
                          id: ml.id,
                          label: `${ml.log_kind}: ${ml.summary}`,
                        })
                      }
                    >
                      <Trash2 className="size-3.5" /> Delete
                    </Button>
                  </div>
                );
              })}
            </div>
          </SectionCard>
        </div>
      )}

      {/* ---------- CONTRACTS & DOCUMENTS VAULT ---------- */}
      {tab === "documents" && (
        <SectionCard
          title="Contracts, Agreements, Warranties & Compliance Vault"
          description="Upload private files to secure storage, track approval states, and monitor expiry reminders."
        >
          <div className="grid gap-3 text-xs md:grid-cols-4">
            <div className="grid gap-1">
              <Label htmlFor="uni-doc-kind" className="text-[11px] font-medium text-muted-foreground">
                Document type
              </Label>
              <select
                id="uni-doc-kind"
                aria-label="Document type"
                className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2"
                value={docForm.docKind}
                onChange={(e) => setDocForm({ ...docForm, docKind: e.target.value as DocKind })}
              >
                {DOC_KIND_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-1 md:col-span-2">
              <Label htmlFor="uni-doc-title" className="text-[11px] font-medium text-muted-foreground">
                Document title *
              </Label>
              <Input
                id="uni-doc-title"
                placeholder={`e.g. ${assetHints.docTitleExample}`}
                value={docForm.title}
                onChange={(e) => setDocForm({ ...docForm, title: e.target.value })}
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="uni-doc-expiry" className="text-[11px] font-medium text-muted-foreground">
                Expiry / renewal date (optional)
              </Label>
              <Input
                id="uni-doc-expiry"
                type="date"
                aria-label="Document expiry date"
                value={docForm.expiresOn}
                onChange={(e) => setDocForm({ ...docForm, expiresOn: e.target.value })}
              />
            </div>
          </div>
          <div className="mt-2 grid gap-1 text-xs">
            <Label htmlFor="uni-doc-notes" className="text-[11px] font-medium text-muted-foreground">
              Notes (optional)
            </Label>
            <Input
              id="uni-doc-notes"
              placeholder="Terms, signatories or renewal instructions"
              value={docForm.notes}
              onChange={(e) => setDocForm({ ...docForm, notes: e.target.value })}
            />
          </div>
          <div className="mt-3">
            <MediaUploader
              businessId={businessId}
              category="document"
              accessType="private"
              label="Attach private document (optional)"
              onUploaded={(a) => setDocForm({ ...docForm, mediaAssetId: a.id })}
            />
          </div>
          <Button
            type="button"
            className="mt-3"
            variant="hero"
            disabled={busy || !canWriteOps || !docForm.title.trim()}
            onClick={() =>
              void run(
                () =>
                  docFn({
                    data: {
                      businessId,
                      docKind: docForm.docKind,
                      title: docForm.title.trim(),
                      mediaAssetId: docForm.mediaAssetId || null,
                      expiresOn: docForm.expiresOn || null,
                      notes: docForm.notes,
                    },
                  }).then(() =>
                    setDocForm({
                      ...docForm,
                      title: "",
                      expiresOn: "",
                      mediaAssetId: "",
                      notes: "",
                    }),
                  ),
                "Document saved privately",
              )
            }
          >
            Save Document
          </Button>
          <div className="mt-4 space-y-2 text-xs">
            {(d?.documents ?? []).map((doc) => {
              const exp = getDocumentExpiryState(doc.expires_on);
              return (
                <div
                  key={doc.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold">{doc.title}</span>
                      <Badge variant="outline" className="capitalize">
                        {doc.doc_kind.replace(/_/g, " ")}
                      </Badge>
                      {doc.media_asset_id && <Badge variant="secondary">File attached</Badge>}
                      {exp === "expired" && <Badge variant="destructive">Expired</Badge>}
                      {exp === "expiring_soon" && <Badge variant="warning">Expiring soon</Badge>}
                    </div>
                    <p className="text-muted-foreground">
                      v{doc.version}
                      {doc.expires_on ? ` · Expires ${doc.expires_on}` : ""}
                      {doc.notes ? ` · ${doc.notes}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {doc.media_asset_id && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy || mediaBusyId === doc.id}
                          onClick={() => void openOrDownloadDocMedia(doc, "preview")}
                        >
                          {mediaBusyId === doc.id ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <Eye className="size-3.5" />
                          )}
                          Preview
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy || mediaBusyId === doc.id}
                          onClick={() => void openOrDownloadDocMedia(doc, "download")}
                        >
                          <Download className="size-3.5" />
                          Download
                        </Button>
                      </>
                    )}
                    <select
                      aria-label="Document status"
                      className="h-8 rounded border border-border bg-background px-2 text-xs"
                      value={doc.status}
                      onChange={(e) =>
                        void run(
                          () =>
                            docStatusFn({
                              data: {
                                businessId,
                                id: doc.id,
                                status: e.target.value as DocStatus,
                              },
                            }),
                          "Document status updated",
                        )
                      }
                    >
                      <option value="draft">Draft</option>
                      <option value="sent">Sent</option>
                      <option value="approved">Approved</option>
                      <option value="signed">Signed</option>
                      <option value="expired">Expired</option>
                      <option value="archived">Archived</option>
                    </select>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy || !canWriteOps}
                      onClick={() => openEditDoc(doc)}
                    >
                      <Pencil className="size-3.5" /> Edit
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-destructive hover:text-destructive"
                      disabled={busy || !canWriteOps}
                      onClick={() =>
                        setDeleteTarget({ kind: "document", id: doc.id, label: doc.title })
                      }
                    >
                      <Trash2 className="size-3.5" /> Delete
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </SectionCard>
      )}

      {/* ---------- SHOOT -> PARENT PROJECT LINKER ---------- */}
      {tab === "shoots" && (
        <SectionCard
          title="Connect Shoots to Parent Projects"
          description="Group multiple shoots (pre-wedding, wedding, reception) under one parent project for unified budgets, team, equipment, and billing."
        >
          {(d?.shoots ?? []).length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              No studio shoots yet. Create shoots in the Shoots tab first.
            </p>
          ) : (
            <div className="space-y-2 text-xs">
              {d!.shoots.map((sh) => (
                <div
                  key={sh.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3"
                >
                  <div>
                    <p className="text-sm font-semibold">{sh.title}</p>
                    <p className="capitalize text-muted-foreground">
                      {sh.status.replace(/_/g, " ")}
                    </p>
                  </div>
                  <select
                    aria-label={`Parent project for ${sh.title}`}
                    className="h-8 rounded border border-border bg-background px-2 text-xs"
                    disabled={busy || !canWriteOps}
                    value={(d?.projects ?? []).some((p) => p.id === sh.project_id) ? (sh.project_id ?? "") : ""}
                    onChange={(e) =>
                      void run(
                        () =>
                          linkShootFn({
                            data: { businessId, shootId: sh.id, projectId: e.target.value || null },
                          }),
                        "Shoot linked to project",
                      )
                    }
                  >
                    <option value="">No parent project</option>
                    {(d?.projects ?? []).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      )}

      {/* ---------- EDIT ASSET DIALOG ---------- */}
      <Dialog open={editAsset !== null} onOpenChange={(o) => !o && !busy && setEditAsset(null)}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>Edit Equipment / Asset</DialogTitle>
            <DialogDescription>
              Update asset code, specs, location, warranty, status, condition notes, or photo.
            </DialogDescription>
          </DialogHeader>
          {editAsset && (
            <div className="grid gap-3 py-2 text-xs">
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="grid gap-1">
                  <Label htmlFor="edit-asset-code">Asset code</Label>
                  <Input
                    id="edit-asset-code"
                    value={editAsset.assetCode}
                    onChange={(e) => setEditAsset({ ...editAsset, assetCode: e.target.value })}
                  />
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="edit-asset-name">Name</Label>
                  <Input
                    id="edit-asset-name"
                    value={editAsset.name}
                    onChange={(e) => setEditAsset({ ...editAsset, name: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-3">
                <div className="grid gap-1">
                  <Label htmlFor="edit-asset-category">Category</Label>
                  <Input
                    id="edit-asset-category"
                    value={editAsset.category}
                    onChange={(e) => setEditAsset({ ...editAsset, category: e.target.value })}
                  />
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="edit-asset-serial">Serial number</Label>
                  <Input
                    id="edit-asset-serial"
                    value={editAsset.serialNumber}
                    onChange={(e) => setEditAsset({ ...editAsset, serialNumber: e.target.value })}
                  />
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="edit-asset-status">Status</Label>
                  <select
                    id="edit-asset-status"
                    className="h-9 rounded-md border border-border bg-background px-2 text-sm"
                    value={editAsset.status}
                    onChange={(e) =>
                      setEditAsset({ ...editAsset, status: e.target.value as AssetStatus })
                    }
                  >
                    {ASSET_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-3">
                <div className="grid gap-1">
                  <Label htmlFor="edit-asset-brand">Brand</Label>
                  <Input
                    id="edit-asset-brand"
                    value={editAsset.brand}
                    onChange={(e) => setEditAsset({ ...editAsset, brand: e.target.value })}
                  />
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="edit-asset-model">Model</Label>
                  <Input
                    id="edit-asset-model"
                    value={editAsset.model}
                    onChange={(e) => setEditAsset({ ...editAsset, model: e.target.value })}
                  />
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="edit-asset-location">Storage location</Label>
                  <Input
                    id="edit-asset-location"
                    value={editAsset.storageLocation}
                    onChange={(e) =>
                      setEditAsset({ ...editAsset, storageLocation: e.target.value })
                    }
                  />
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <div className="grid gap-1">
                  <Label htmlFor="edit-asset-value">Purchase value</Label>
                  <Input
                    id="edit-asset-value"
                    type="number"
                    min={0}
                    step="0.01"
                    value={editAsset.purchaseValue}
                    onChange={(e) => setEditAsset({ ...editAsset, purchaseValue: e.target.value })}
                  />
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="edit-asset-warranty">Warranty until</Label>
                  <Input
                    id="edit-asset-warranty"
                    type="date"
                    value={editAsset.warrantyUntil}
                    onChange={(e) => setEditAsset({ ...editAsset, warrantyUntil: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid gap-1">
                <Label htmlFor="edit-asset-condition">Condition note</Label>
                <Textarea
                  id="edit-asset-condition"
                  rows={2}
                  maxLength={400}
                  value={editAsset.conditionNote}
                  onChange={(e) => setEditAsset({ ...editAsset, conditionNote: e.target.value })}
                />
              </div>

              <MediaUploader
                businessId={businessId}
                category="general"
                label="Equipment photo"
                value={editAsset.imageUrl}
                onUploaded={(uploaded) => setEditAsset({ ...editAsset, imageUrl: uploaded.url })}
                onClear={() => setEditAsset({ ...editAsset, imageUrl: "" })}
              />
            </div>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setEditAsset(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="hero"
              disabled={busy || !editAsset?.assetCode.trim() || !editAsset.name.trim()}
              onClick={() => {
                if (!editAsset) return;
                void run(
                  () =>
                    saveAssetFn({
                      data: {
                        businessId,
                        id: editAsset.id,
                        assetCode: editAsset.assetCode.trim(),
                        name: editAsset.name.trim(),
                        category: editAsset.category.trim() || "general",
                        serialNumber: editAsset.serialNumber.trim(),
                        brand: editAsset.brand.trim(),
                        model: editAsset.model.trim(),
                        storageLocation: editAsset.storageLocation.trim(),
                        purchaseValue: Number(editAsset.purchaseValue) || 0,
                        warrantyUntil: editAsset.warrantyUntil.trim() || null,
                        status: editAsset.status,
                        conditionNote: editAsset.conditionNote.trim(),
                        imageUrl: editAsset.imageUrl,
                        nfcTagId: editAsset.nfcTagId,
                      },
                    }).then(() => setEditAsset(null)),
                  "Asset updated",
                );
              }}
            >
              Save changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ---------- EDIT KIT DIALOG ---------- */}
      <Dialog open={editKit !== null} onOpenChange={(o) => !o && !busy && setEditKit(null)}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>Edit Equipment Kit</DialogTitle>
            <DialogDescription>
              Rename this kit, update its description, toggle active state, or change included assets.
            </DialogDescription>
          </DialogHeader>
          {editKit && (
            <div className="grid gap-3 py-2 text-xs">
              <div className="grid gap-1">
                <Label htmlFor="edit-kit-name">Kit name</Label>
                <Input
                  id="edit-kit-name"
                  value={editKit.name}
                  onChange={(e) => setEditKit({ ...editKit, name: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="edit-kit-description">Description</Label>
                <Textarea
                  id="edit-kit-description"
                  rows={2}
                  maxLength={240}
                  value={editKit.description}
                  onChange={(e) => setEditKit({ ...editKit, description: e.target.value })}
                />
              </div>
              <label className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm">
                <span>Active for new reservations</span>
                <Switch
                  checked={editKit.active}
                  onCheckedChange={(checked) => setEditKit({ ...editKit, active: checked })}
                />
              </label>
              <div className="grid gap-1.5">
                <Label>Included assets ({editKit.assetIds.length} selected)</Label>
                <div className="grid max-h-56 gap-2 overflow-y-auto rounded-xl border border-border p-2 sm:grid-cols-2">
                  {assets.map((a) => {
                    const checked = editKit.assetIds.includes(a.id);
                    return (
                      <label
                        key={a.id}
                        className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border p-2 ${
                          checked ? "border-primary bg-primary/10" : "border-border bg-card"
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setEditKit({
                                ...editKit,
                                assetIds: e.target.checked
                                  ? [...editKit.assetIds, a.id]
                                  : editKit.assetIds.filter((id) => id !== a.id),
                              })
                            }
                          />
                          <div className="min-w-0">
                            <p className="truncate font-semibold">
                              {a.asset_code} · {a.name}
                            </p>
                            <p className="text-[11px] text-muted-foreground">{a.category}</p>
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setEditKit(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="hero"
              disabled={busy || !editKit?.name.trim() || editKit.assetIds.length === 0}
              onClick={() => {
                if (!editKit) return;
                void run(
                  () =>
                    saveKitFn({
                      data: {
                        businessId,
                        id: editKit.id,
                        name: editKit.name.trim(),
                        description: editKit.description.trim(),
                        assetIds: editKit.assetIds,
                        active: editKit.active,
                      },
                    }).then(() => setEditKit(null)),
                  "Equipment kit updated",
                );
              }}
            >
              Save changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ---------- EDIT DOCUMENT DIALOG ---------- */}
      <Dialog open={editDoc !== null} onOpenChange={(o) => !o && !busy && setEditDoc(null)}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>Edit Document</DialogTitle>
            <DialogDescription>
              Updating a document creates a new revision (increments version number).
            </DialogDescription>
          </DialogHeader>
          {editDoc && (
            <div className="grid gap-3 py-2 text-xs">
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="grid gap-1">
                  <Label htmlFor="edit-doc-kind">Document type</Label>
                  <select
                    id="edit-doc-kind"
                    className="h-9 rounded-md border border-border bg-background px-2 text-sm"
                    value={editDoc.docKind}
                    onChange={(e) =>
                      setEditDoc({ ...editDoc, docKind: e.target.value as DocKind })
                    }
                  >
                    {DOC_KIND_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="edit-doc-expires">Expires on</Label>
                  <Input
                    id="edit-doc-expires"
                    type="date"
                    value={editDoc.expiresOn}
                    onChange={(e) => setEditDoc({ ...editDoc, expiresOn: e.target.value })}
                  />
                </div>
              </div>
              <div className="grid gap-1">
                <Label htmlFor="edit-doc-title">Title</Label>
                <Input
                  id="edit-doc-title"
                  value={editDoc.title}
                  onChange={(e) => setEditDoc({ ...editDoc, title: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="edit-doc-notes">Notes</Label>
                <Textarea
                  id="edit-doc-notes"
                  rows={3}
                  maxLength={400}
                  value={editDoc.notes}
                  onChange={(e) => setEditDoc({ ...editDoc, notes: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">
                    {editDoc.mediaAssetId
                      ? editDoc.uploadedFilename
                        ? `New attachment: ${editDoc.uploadedFilename}`
                        : "Private attachment linked"
                      : "No file attached"}
                  </span>
                  {editDoc.mediaAssetId && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="min-h-7 text-xs text-destructive hover:text-destructive"
                      onClick={() =>
                        setEditDoc({ ...editDoc, mediaAssetId: null, uploadedFilename: "" })
                      }
                    >
                      Remove attachment
                    </Button>
                  )}
                </div>
                <MediaUploader
                  businessId={businessId}
                  category="document"
                  accessType="private"
                  label={
                    editDoc.mediaAssetId
                      ? "Replace private document (optional)"
                      : "Attach private document (optional)"
                  }
                  onUploaded={(uploaded) =>
                    setEditDoc({
                      ...editDoc,
                      mediaAssetId: uploaded.id,
                      uploadedFilename: uploaded.original_filename,
                    })
                  }
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setEditDoc(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="hero"
              disabled={busy || !editDoc?.title.trim()}
              onClick={() => {
                if (!editDoc) return;
                void run(
                  () =>
                    docFn({
                      data: {
                        businessId,
                        id: editDoc.id,
                        docKind: editDoc.docKind,
                        title: editDoc.title.trim(),
                        projectId: editDoc.projectId,
                        customerId: editDoc.customerId,
                        mediaAssetId: editDoc.mediaAssetId,
                        expiresOn: editDoc.expiresOn.trim() || null,
                        notes: editDoc.notes.trim(),
                      },
                    }).then(() => setEditDoc(null)),
                  "Document updated",
                );
              }}
            >
              Save changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ---------- DELETE CONFIRMATION DIALOG ---------- */}
      <ConfirmActionDialog
        open={deleteTarget !== null}
        onOpenChange={(o) => !o && !busy && setDeleteTarget(null)}
        destructive
        busy={busy}
        title={
          deleteTarget?.kind === "allocation"
            ? `Remove allocation for ${deleteTarget.label}?`
            : `Delete ${deleteTarget?.label ?? ""}?`
        }
        description={
          deleteTarget?.kind === "asset"
            ? "This permanently deletes the asset and its kit memberships. Deletion is blocked if it currently has reserved or checked-out allocations."
            : deleteTarget?.kind === "kit"
              ? "This deletes the equipment kit and unlinks it from past allocations without removing individual assets."
              : deleteTarget?.kind === "allocation"
                ? "This removes the allocation record and restores the asset to available if no active bookings remain."
                : deleteTarget?.kind === "maintenance"
                  ? "This permanently deletes this maintenance or inspection log entry."
                  : "This permanently deletes this document record."
        }
        confirmLabel={deleteTarget?.kind === "allocation" ? "Remove" : "Delete"}
        onConfirm={() => confirmDeleteItem()}
      />
    </div>
  );
}

export function UniversalWorkspaceScreen(props: ModuleScreenProps) {
  return (
    <UniversalOpsWorkspace
      businessId={props.businessId}
      perms={props.perms}
      onNavigate={props.onNavigate}
    />
  );
}
