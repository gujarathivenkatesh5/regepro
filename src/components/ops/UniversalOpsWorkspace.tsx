import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Box, CalendarRange, FileText, Layers, Link2, Plus, Wrench } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SectionCard } from "@/components/manage/shared";
import { BrandIcon } from "@/components/icons/BrandIcon";
import { MediaUploader } from "@/components/media/MediaUploader";
import {
  allocateAssetOrKit,
  getUniversalWorkspace,
  linkShootToProject,
  logAssetMaintenance,
  saveAssetKit,
  saveBusinessAsset,
  saveBusinessDocument,
  transitionAllocationStatus,
  updateDocumentStatus,
} from "@/lib/universal-ops.functions";
import {
  getDocumentExpiryState,
  INDUSTRY_BLUEPRINTS,
  mergeBlueprintsForCategories,
} from "@/lib/universal-ops-rules";
import type { ModuleScreenProps } from "./registry";

type SubTab = "blueprints" | "assets" | "allocations" | "documents" | "shoots";

export function UniversalOpsWorkspace({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<SubTab>("blueprints");
  const [selectedIndustries, setSelectedIndustries] = useState<string[]>(["photography"]);
  const [busy, setBusy] = useState(false);

  const loadFn = useServerFn(getUniversalWorkspace);
  const saveAssetFn = useServerFn(saveBusinessAsset);
  const saveKitFn = useServerFn(saveAssetKit);
  const allocFn = useServerFn(allocateAssetOrKit);
  const transFn = useServerFn(transitionAllocationStatus);
  const maintFn = useServerFn(logAssetMaintenance);
  const docFn = useServerFn(saveBusinessDocument);
  const docStatusFn = useServerFn(updateDocumentStatus);
  const linkShootFn = useServerFn(linkShootToProject);

  const q = useQuery({
    queryKey: ["universal-ops", businessId],
    queryFn: () => loadFn({ data: { businessId } }),
  });

  const d = q.data;
  const assets = d?.assets ?? [];
  const kits = d?.kits ?? [];
  const merged = mergeBlueprintsForCategories(selectedIndustries);

  const [assetForm, setAssetForm] = useState({
    assetCode: "",
    name: "",
    category: "Camera",
    serialNumber: "",
    brand: "",
    purchaseValue: "",
    imageUrl: "",
  });
  const [kitName, setKitName] = useState("");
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
    docKind: "contract" as
      | "contract"
      | "agreement"
      | "quotation"
      | "work_order"
      | "job_card"
      | "call_sheet"
      | "shot_list"
      | "warranty"
      | "certificate"
      | "license"
      | "service_report"
      | "delivery_proof"
      | "design_proof"
      | "rental_agreement"
      | "other",
    title: "",
    projectId: "",
    expiresOn: "",
    mediaAssetId: "",
    notes: "",
  });

  async function run(fn: () => Promise<unknown>, ok: string) {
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

  function toggleIndustry(key: string) {
    setSelectedIndustries((prev) =>
      prev.includes(key)
        ? prev.length > 1
          ? prev.filter((k) => k !== key)
          : prev
        : [...prev, key],
    );
  }

  return (
    <div className="space-y-4">
      {q.error && (
        <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-xs">
          <span>{q.error instanceof Error ? q.error.message : "Could not load operations workspace."}</span>
          <Button size="sm" variant="outline" onClick={() => void q.refetch()}>Retry</Button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: "blueprints", label: "24 Industry Blueprints", icon: Layers },
            { id: "assets", label: `Equipment & Kits (${assets.length})`, icon: Box },
            { id: "allocations", label: "Allocations & Maintenance", icon: CalendarRange },
            { id: "documents", label: "Contracts & Documents", icon: FileText },
            { id: "shoots", label: "Shoot → Project Links", icon: Link2 },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <Button
            key={id}
            size="sm"
            variant={tab === id ? "hero" : "outline"}
            onClick={() => setTab(id)}
          >
            <Icon className="size-4" /> {label}
          </Button>
        ))}
      </div>

      {/* ---------- 24 INDUSTRY BLUEPRINTS (MULTI-CATEGORY) ---------- */}
      {tab === "blueprints" && (
        <div className="space-y-4">
          <SectionCard
            title="Multi-Industry Workspace Composer"
            description="Select one or multiple divisions operated under this business account (e.g. Photography + Events + Printing) to merge workflows, cards, and equipment categories."
          >
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {INDUSTRY_BLUEPRINTS.map((bp) => {
                const active = selectedIndustries.includes(bp.key);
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
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{bp.label}</p>
                      <p className="text-[11px] text-muted-foreground">{bp.group}</p>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-4 grid gap-3 rounded-xl border border-border bg-muted/20 p-4 md:grid-cols-3 text-xs">
              <div>
                <p className="font-semibold mb-1.5">Merged Dashboard Cards</p>
                <div className="flex flex-wrap gap-1">
                  {merged.dashboardCards.map((c) => (
                    <Badge key={c} variant="outline">
                      {c}
                    </Badge>
                  ))}
                </div>
              </div>
              <div>
                <p className="font-semibold mb-1.5">Recommended Equipment Categories</p>
                <div className="flex flex-wrap gap-1">
                  {merged.assetCategories.map((c) => (
                    <Badge key={c} variant="secondary">
                      {c}
                    </Badge>
                  ))}
                </div>
              </div>
              <div>
                <p className="font-semibold mb-1.5">Enabled Module Keys</p>
                <div className="flex flex-wrap gap-1">
                  {merged.modules.map((m) => (
                    <Badge key={m} variant="outline" className="font-mono text-[10px]">
                      {m}
                    </Badge>
                  ))}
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
            title="Add Individually Tracked Equipment / Asset"
            description="Cameras, lenses, drones, tools, salon chairs, vehicles, CNC machines, generators, or rental units."
          >
            <div className="grid gap-2 md:grid-cols-4">
              <Input
                placeholder="Asset code (CAM-01)"
                value={assetForm.assetCode}
                onChange={(e) => setAssetForm({ ...assetForm, assetCode: e.target.value })}
              />
              <Input
                placeholder="Name (Sony FX3 Cinema)"
                value={assetForm.name}
                onChange={(e) => setAssetForm({ ...assetForm, name: e.target.value })}
              />
              <Input
                placeholder="Category"
                value={assetForm.category}
                onChange={(e) => setAssetForm({ ...assetForm, category: e.target.value })}
              />
              <Input
                placeholder="Serial number"
                value={assetForm.serialNumber}
                onChange={(e) => setAssetForm({ ...assetForm, serialNumber: e.target.value })}
              />
            </div>
            <div className="mt-3">
              <MediaUploader
                businessId={businessId}
                category="general"
                label="Upload equipment photo (optional)"
                value={assetForm.imageUrl}
                onUploaded={(a) => setAssetForm({ ...assetForm, imageUrl: a.url })}
              />
            </div>
            <Button
              className="mt-3"
              variant="hero"
              disabled={busy || !assetForm.assetCode.trim() || !assetForm.name.trim()}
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
                        purchaseValue: Number(assetForm.purchaseValue) || 0,
                        imageUrl: assetForm.imageUrl,
                      },
                    }).then(() =>
                      setAssetForm({
                        assetCode: "",
                        name: "",
                        category: "Camera",
                        serialNumber: "",
                        brand: "",
                        purchaseValue: "",
                        imageUrl: "",
                      }),
                    ),
                  "Asset added to registry",
                )
              }
            >
              <Plus className="size-4" /> Save Asset
            </Button>
          </SectionCard>

          <SectionCard
            title="Create Equipment Kit"
            description="Group multiple assets (e.g. Wedding Cinema Kit) so booking reserves every component together and blocks overlaps."
          >
            <div className="flex flex-wrap gap-2">
              <Input
                className="max-w-xs"
                placeholder="Kit name (e.g. Wedding Cinema Kit)"
                value={kitName}
                onChange={(e) => setKitName(e.target.value)}
              />
              <Button
                variant="hero"
                disabled={busy || !kitName.trim() || kitAssets.length === 0}
                onClick={() =>
                  void run(
                    () =>
                      saveKitFn({
                        data: { businessId, name: kitName.trim(), assetIds: kitAssets },
                      }).then(() => {
                        setKitName("");
                        setKitAssets([]);
                      }),
                    "Equipment kit created",
                  )
                }
              >
                Save Kit ({kitAssets.length})
              </Button>
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
              {assets.map((a) => {
                const checked = kitAssets.includes(a.id);
                return (
                  <label
                    key={a.id}
                    className={`flex items-center justify-between gap-2 rounded-xl border p-3 cursor-pointer ${
                      checked ? "border-primary bg-primary/10" : "border-border bg-card"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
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
            <div className="grid gap-2 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <select
                  className="h-9 rounded-md border border-border bg-background px-2"
                  value={allocForm.mode}
                  onChange={(e) =>
                    setAllocForm({
                      ...allocForm,
                      mode: e.target.value as "asset" | "kit",
                      targetId: "",
                    })
                  }
                >
                  <option value="asset">Single Asset</option>
                  <option value="kit">Full Equipment Kit</option>
                </select>
                <select
                  className="h-9 rounded-md border border-border bg-background px-2"
                  value={allocForm.targetId}
                  onChange={(e) => setAllocForm({ ...allocForm, targetId: e.target.value })}
                >
                  <option value="">Select...</option>
                  {allocForm.mode === "asset"
                    ? assets.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.asset_code} · {a.name}
                        </option>
                      ))
                    : kits.map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.name} ({k.assetIds.length} items)
                        </option>
                      ))}
                </select>
              </div>
              <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="min-w-0">
                  <Label className="text-[11px]">Start</Label>
                  <Input
                    type="datetime-local"
                    value={allocForm.startAt}
                    onChange={(e) => setAllocForm({ ...allocForm, startAt: e.target.value })}
                  />
                </div>
                <div className="min-w-0">
                  <Label className="text-[11px]">Return</Label>
                  <Input
                    type="datetime-local"
                    value={allocForm.endAt}
                    onChange={(e) => setAllocForm({ ...allocForm, endAt: e.target.value })}
                  />
                </div>
              </div>
              <Input
                placeholder="Purpose / Venue / Client"
                value={allocForm.purpose}
                onChange={(e) => setAllocForm({ ...allocForm, purpose: e.target.value })}
              />
              <Button
                variant="hero"
                disabled={busy || !allocForm.targetId}
                onClick={() =>
                  void run(
                    () =>
                      allocFn({
                        data: {
                          businessId,
                          assetId: allocForm.mode === "asset" ? allocForm.targetId : null,
                          kitId: allocForm.mode === "kit" ? allocForm.targetId : null,
                          purpose: allocForm.purpose,
                          startAt: new Date(allocForm.startAt).toISOString(),
                          endAt: new Date(allocForm.endAt).toISOString(),
                          depositAmount: Number(allocForm.depositAmount) || 0,
                        },
                      }),
                    "Equipment reserved (no conflicts found)",
                  )
                }
              >
                Reserve Equipment
              </Button>
            </div>
            <div className="mt-3 space-y-2 text-xs">
              {(d?.allocations ?? []).slice(0, 12).map((al) => {
                const a = assets.find((x) => x.id === al.asset_id);
                return (
                  <div
                    key={al.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-2.5"
                  >
                    <div>
                      <p className="font-semibold">{a?.name ?? al.asset_id}</p>
                      <p className="text-muted-foreground">
                        {al.purpose || "Allocation"} · {al.start_at.slice(0, 10)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="outline" className="capitalize">
                        {al.status.replace(/_/g, " ")}
                      </Badge>
                      {al.status === "reserved" && (
                        <Button
                          size="sm"
                          variant="hero"
                          className="h-6 text-[10px]"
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
                          size="sm"
                          variant="outline"
                          className="h-6 text-[10px]"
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
            <div className="grid gap-2 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <select
                  className="h-9 rounded-md border border-border bg-background px-2"
                  value={maintForm.assetId}
                  onChange={(e) => setMaintForm({ ...maintForm, assetId: e.target.value })}
                >
                  <option value="">Select asset</option>
                  {assets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
                <select
                  className="h-9 rounded-md border border-border bg-background px-2"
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
              <Input
                placeholder="Summary (e.g. Sensor cleaning)"
                value={maintForm.summary}
                onChange={(e) => setMaintForm({ ...maintForm, summary: e.target.value })}
              />
              <Button
                variant="hero"
                disabled={busy || !maintForm.assetId || !maintForm.summary.trim()}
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
              {(d?.maintenanceLogs ?? []).slice(0, 8).map((ml) => (
                <div key={ml.id} className="rounded-xl border border-border bg-card p-2.5">
                  <p className="font-semibold capitalize">
                    {ml.log_kind}: {ml.summary}
                  </p>
                  <p className="text-muted-foreground">{ml.created_at.slice(0, 10)}</p>
                </div>
              ))}
            </div>
          </SectionCard>
        </div>
      )}

      {/* ---------- CONTRACTS & DOCUMENTS VAULT ---------- */}
      {tab === "documents" && (
        <SectionCard
          title="Contracts, Call Sheets, Warranties & Compliance Vault"
          description="Upload private files to secure storage, track approval states, and monitor expiry reminders."
        >
          <div className="grid gap-2 md:grid-cols-4 text-xs">
            <select
              className="h-9 rounded-md border border-border bg-background px-2"
              value={docForm.docKind}
              onChange={(e) =>
                setDocForm({ ...docForm, docKind: e.target.value as typeof docForm.docKind })
              }
            >
              <option value="contract">Contract</option>
              <option value="agreement">Agreement</option>
              <option value="call_sheet">Call Sheet</option>
              <option value="shot_list">Shot List</option>
              <option value="job_card">Job Card</option>
              <option value="warranty">Warranty</option>
              <option value="license">License</option>
              <option value="certificate">Certificate</option>
              <option value="delivery_proof">Proof of Delivery</option>
              <option value="design_proof">Design Proof</option>
            </select>
            <Input
              className="md:col-span-2"
              placeholder="Document title"
              value={docForm.title}
              onChange={(e) => setDocForm({ ...docForm, title: e.target.value })}
            />
            <Input
              type="date"
              value={docForm.expiresOn}
              onChange={(e) => setDocForm({ ...docForm, expiresOn: e.target.value })}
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
            className="mt-3"
            variant="hero"
            disabled={busy || !docForm.title.trim()}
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
                    setDocForm({ ...docForm, title: "", expiresOn: "", mediaAssetId: "" }),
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
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-sm">{doc.title}</span>
                      <Badge variant="outline" className="capitalize">
                        {doc.doc_kind.replace(/_/g, " ")}
                      </Badge>
                      {exp === "expired" && <Badge variant="destructive">Expired</Badge>}
                      {exp === "expiring_soon" && <Badge variant="secondary">Expiring soon</Badge>}
                    </div>
                    <p className="text-muted-foreground">
                      v{doc.version} {doc.expires_on ? `· Expires ${doc.expires_on}` : ""}
                    </p>
                  </div>
                  <select
                    className="h-7 rounded border border-border bg-background px-2 text-xs"
                    value={doc.status}
                    onChange={(e) =>
                      void run(
                        () =>
                          docStatusFn({
                            data: {
                              businessId,
                              id: doc.id,
                              status: e.target.value as
                                "draft" | "sent" | "approved" | "signed" | "expired" | "archived",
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
                    <p className="font-semibold text-sm">{sh.title}</p>
                    <p className="text-muted-foreground capitalize">
                      {sh.status.replace(/_/g, " ")}
                    </p>
                  </div>
                  <select
                    className="h-8 rounded border border-border bg-background px-2 text-xs"
                    value={sh.project_id ?? ""}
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
    </div>
  );
}

export function UniversalWorkspaceScreen(props: ModuleScreenProps) {
  return <UniversalOpsWorkspace businessId={props.businessId} />;
}
