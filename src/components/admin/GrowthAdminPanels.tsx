import { ReviewTrackingPanel } from "@/components/manage/ReviewTrackingPanel";
import { LocationPerformancePanel } from "@/components/manage/LocationPerformancePanel";
import { QrPerformancePanel } from "@/components/manage/ReviewQrPanel";
import { BusinessIdInput } from "@/components/ids/BusinessIdInput";
import { fetchBusinessIdLabels } from "@/lib/business-ref";
import { useEffect, useState } from "react";
import { emitLiveSync } from "@/lib/live-sync";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, ChevronDown, KeyRound, Loader2, Plus, RefreshCw, Trash2, XCircle } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { AiBulkImport } from "@/components/manage/AiBulkImport";
import { BackgroundJobsPanel } from "@/components/admin/BackgroundJobsPanel";
import { DefaultReviewPlatformPanel } from "@/components/admin/DefaultReviewPlatformPanel";
import { SectionCard, Stat } from "@/components/manage/shared";
import { StatusBadge } from "@/components/ops/common";
import { OrderDetail } from "@/components/ops/ServiceScreens";
import { db, errorMessage } from "@/lib/db";
import { formatMoney } from "@/lib/crm-rules";
import { SERVICE_ORDER_STATUS } from "@/lib/marketplace-rules";
import {
  type AdminRec,
  addAiKey,
  addAiModel,
  deleteAiProvider,
  listAiSetup,
  platformHealth,
  rotateAiKey,
  saveAiModelInfo,
  saveAiProvider,
  saveAiStrategy,
  saveFeatureRoute,
  setAiModel,
  testAiKey,
  updateAiKey,
} from "@/lib/ai-admin.functions";
import { AI_FEATURES, KEY_STRATEGIES, maskKey } from "@/lib/ai-features";
import { AI_MODEL_TYPES, isTextGenerationModelType, type AiModelType } from "@/lib/ai-hub-rules";
import { ProviderCatalog } from "@/components/ai/ProviderCatalog";
import { SmartConfigHelper } from "@/components/shared/SmartConfigHelper";
import { keyHint } from "@/lib/ai-catalog";

type R = Record<string, unknown> & { id: string };

/** Small admin-only editor for global tables (no business scope). RLS allows writes only for the admin role. */
function GlobalTable({
  table,
  title,
  description,
  fields,
  order,
  keyField = "id",
}: {
  table: string;
  title: string;
  description?: string;
  fields: {
    key: string;
    label: string;
    type?: "text" | "number" | "bool" | "textarea" | "tags" | "business";
    def?: unknown;
  }[];
  order: string;
  keyField?: string;
}) {
  const qc = useQueryClient();
  const { data = [], error, refetch } = useQuery({
    queryKey: ["global", table],
    queryFn: async () => {
      const { data, error } = await db.from(table).select("*").order(order);
      if (error) throw error;
      return (data ?? []) as R[];
    },
  });
  const bizKeys = fields.filter((f) => f.type === "business").map((f) => f.key);
  const { data: bizLabels = {} } = useQuery({
    queryKey: ["global-biz-labels", table, data.length],
    enabled: bizKeys.length > 0 && data.length > 0,
    queryFn: () =>
      fetchBusinessIdLabels(data.flatMap((r) => bizKeys.map((k) => String(r[k] ?? "")))),
  });
  const blank = Object.fromEntries(
    fields.map((f) => [
      f.key,
      f.def ?? (f.type === "bool" ? true : f.type === "number" ? 0 : f.type === "tags" ? [] : ""),
    ]),
  );
  const [form, setForm] = useState<Record<string, unknown> | null>(null);
  const [editKey, setEditKey] = useState<string | null>(null);
  async function save() {
    if (!form) return;
    const v = Object.fromEntries(
      fields.map((f) => [
        f.key,
        f.type === "number"
          ? Number(form[f.key] ?? 0)
          : f.type === "tags"
            ? Array.isArray(form[f.key])
              ? form[f.key]
              : String(form[f.key] ?? "")
                  .split(",")
                  .map((x) => x.trim())
                  .filter(Boolean)
            : form[f.key],
      ]),
    );
    const res = editKey
      ? await db.from(table).update(v).eq(keyField, editKey)
      : await db.from(table).insert(v);
    if (res.error) toast.error(errorMessage(res.error));
    else {
      toast.success("Saved");
      setForm(null);
      setEditKey(null);
      qc.invalidateQueries({ queryKey: ["global", table] });
    }
  }
  async function remove(k: string) {
    if (!confirm("Delete?")) return;
    const { error } = await db.from(table).delete().eq(keyField, k);
    if (error) toast.error(errorMessage(error));
    else qc.invalidateQueries({ queryKey: ["global", table] });
  }
  return (
    <SectionCard
      title={title}
      description={description}
      actions={
        <Button
          size="sm"
          variant="hero"
          onClick={() => {
            setForm(blank);
            setEditKey(null);
          }}
        >
          <Plus /> Add
        </Button>
      }
    >
      {form && (
        <div className="mb-4 grid gap-2 rounded-xl border border-border p-3 sm:grid-cols-2">
          {fields.map((f) => (
            <div
              key={f.key}
              className={`grid gap-1.5 ${f.type === "textarea" ? "sm:col-span-2" : ""}`}
            >
              <Label htmlFor={`g-${table}-${f.key}`}>{f.label}</Label>
              {f.type === "bool" ? (
                <Switch
                  id={`g-${table}-${f.key}`}
                  checked={!!form[f.key]}
                  onCheckedChange={(c) => setForm({ ...form, [f.key]: c })}
                />
              ) : f.type === "business" ? (
                <BusinessIdInput
                  id={`g-${table}-${f.key}`}
                  value={String(form[f.key] ?? "")}
                  onResolve={(id) =>
                    setForm((cur) =>
                      cur && String(cur[f.key] ?? "") !== id ? { ...cur, [f.key]: id } : cur,
                    )
                  }
                />
              ) : f.type === "textarea" ? (
                <Textarea
                  id={`g-${table}-${f.key}`}
                  rows={3}
                  value={String(form[f.key] ?? "")}
                  onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                />
              ) : (
                <Input
                  id={`g-${table}-${f.key}`}
                  disabled={!!editKey && f.key === keyField}
                  inputMode={f.type === "number" ? "decimal" : undefined}
                  value={
                    Array.isArray(form[f.key])
                      ? (form[f.key] as string[]).join(", ")
                      : String(form[f.key] ?? "")
                  }
                  onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                />
              )}
            </div>
          ))}
          <div className="flex gap-2">
            <Button variant="hero" onClick={save}>
              Save
            </Button>
            <Button variant="ghost" onClick={() => setForm(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {error ? (
        <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
          <span>{errorMessage(error)}</span>
          <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
        </div>
      ) : data.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing yet.</p>
      ) : (
        <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
          <table className="w-full min-w-[600px] text-sm tabular-nums">
            <thead>
              <tr className="text-left text-muted-foreground">
                {fields
                  .filter((f) => f.type !== "textarea")
                  .map((f) => (
                    <th key={f.key} className="py-1 pr-3 font-normal">
                      {f.label}
                    </th>
                  ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr key={String(r[keyField])} className="border-t border-border/60">
                  {fields
                    .filter((f) => f.type !== "textarea")
                    .map((f) => (
                      <td key={f.key} className="py-1 pr-3">
                        {f.type === "business" ? (
                          <span className="font-mono">
                            {bizLabels[String(r[f.key] ?? "")] ?? "—"}
                          </span>
                        ) : f.type === "bool" ? (
                          r[f.key] ? (
                            "Yes"
                          ) : (
                            "No"
                          )
                        ) : Array.isArray(r[f.key]) ? (
                          (r[f.key] as string[]).join(", ")
                        ) : (
                          String(r[f.key] ?? "")
                        )}
                      </td>
                    ))}
                  <td className="whitespace-nowrap py-1 text-right">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setForm(r);
                        setEditKey(String(r[keyField]));
                      }}
                    >
                      Edit
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Delete"
                      onClick={() => remove(String(r[keyField]))}
                    >
                      <Trash2 />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SectionCard>
  );
}

export function MarketplaceAdminPanel() {
  const qc = useQueryClient();
  const { data = [], isError: ordersError, refetch: refetchOrders } = useQuery({
    queryKey: ["admin-orders"],
    queryFn: async () => {
      const { data: rows, error } = await db
        .from("service_orders")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return (rows ?? []) as R[];
    },
  });
  const [open, setOpen] = useState<R | null>(null);
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      {ordersError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          <span>Couldn&apos;t load marketplace service orders.</span>
          <Button type="button" size="sm" variant="outline" className="min-h-7 text-xs" onClick={() => void refetchOrders()}>
            Retry
          </Button>
        </div>
      )}
      <GlobalTable
        table="service_packages"
        title="Service packages"
        description="What businesses can order from your team."
        order="position"
        fields={[
          { key: "category", label: "Category" },
          { key: "name", label: "Name" },
          { key: "price_from", label: "Price from (₹)", type: "number" },
          { key: "delivery_days", label: "Days", type: "number", def: 7 },
          { key: "provider_name", label: "Provider" },
          { key: "active", label: "Active", type: "bool" },
          { key: "position", label: "Order", type: "number" },
          { key: "deliverables", label: "Deliverables (comma separated)", type: "tags" },
          { key: "description", label: "Description", type: "textarea" },
        ]}
      />
      <SectionCard
        title="Service orders"
        description="Reply with a quote, move the work along and deliver."
      >
        {data.length === 0 ? (
          <p className="text-sm text-muted-foreground">No orders yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {data.map((o) => (
              <li key={o.id}>
                <button
                  type="button"
                  className="flex w-full flex-wrap items-center gap-2 px-4 py-2 text-left text-sm"
                  onClick={() => setOpen(o)}
                >
                  <span className="font-medium">
                    {String(o["number"])} · {String(o["title"])}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    business {String(o["business_id"])}
                  </span>
                  <StatusBadge
                    value={String(o["status"])}
                    label={SERVICE_ORDER_STATUS[String(o["status"])]}
                  />
                  {o["quoted_price"] != null && (
                    <span className="ml-auto">{formatMoney(Number(o["quoted_price"]), "INR")}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
      {open && (
        <OrderDetail
          order={open}
          side="admin"
          onClose={() => setOpen(null)}
          onChange={() => {
            qc.invalidateQueries({ queryKey: ["admin-orders"] });
            setOpen(null);
          }}
        />
      )}
    </div>
  );
}

export function BillingAdminPanel() {
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <GlobalTable
        table="plan_addons"
        title="Add-ons"
        order="name"
        fields={[
          { key: "name", label: "Name" },
          { key: "price", label: "Price (₹)", type: "number" },
          { key: "unit", label: "Per", def: "month" },
          { key: "active", label: "Active", type: "bool" },
          { key: "description", label: "Description", type: "textarea" },
        ]}
      />
      <GlobalTable
        table="business_addons"
        title="Add-ons given to businesses"
        order="created_at"
        fields={[
          { key: "business_id", label: "Business ID", type: "business" },
          { key: "addon_id", label: "Add-on ID" },
          { key: "quantity", label: "Qty", type: "number", def: 1 },
          { key: "active", label: "Active", type: "bool" },
        ]}
      />
      <GlobalTable
        table="billing_records"
        title="Bills"
        description="Record bills and payments. Online collection starts once a payment account is connected."
        order="created_at"
        fields={[
          { key: "business_id", label: "Business ID", type: "business" },
          { key: "period", label: "Period" },
          { key: "description", label: "Description" },
          { key: "amount", label: "Amount (₹)", type: "number" },
          { key: "tax", label: "GST (₹)", type: "number" },
          { key: "status", label: "Status (due/paid/waived/refunded)", def: "due" },
          { key: "method", label: "Method" },
          { key: "reference", label: "Reference" },
        ]}
      />
      <GlobalTable
        table="feature_flags"
        keyField="key"
        title="Feature switches"
        description="Turn a feature off for everyone, or limit it to plans (plan ids, comma separated; empty = all plans)."
        order="key"
        fields={[
          { key: "key", label: "Key (e.g. shop.online)" },
          { key: "label", label: "Label" },
          { key: "enabled", label: "On", type: "bool" },
          { key: "plans", label: "Plans", type: "tags" },
          { key: "description", label: "Description", type: "textarea" },
        ]}
      />
    </div>
  );
}

export function AiProvidersPanel() {
  const qc = useQueryClient();
  const list = useServerFn(listAiSetup);
  const saveP = useServerFn(saveAiProvider);
  const delP = useServerFn(deleteAiProvider);
  const addK = useServerFn(addAiKey);
  const saveMI = useServerFn(saveAiModelInfo);
  const updK = useServerFn(updateAiKey);
  const testK = useServerFn(testAiKey);
  const setM = useServerFn(setAiModel);
  const saveFR = useServerFn(saveFeatureRoute);
  const rotK = useServerFn(rotateAiKey);
  const addM = useServerFn(addAiModel);
  const saveSt = useServerFn(saveAiStrategy);
  const { data, isLoading, error } = useQuery({ queryKey: ["ai-setup"], queryFn: () => list() });
  const reload = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["ai-setup"] }),
      qc.invalidateQueries({ queryKey: ["ai-diagnostics"] }),
      qc.invalidateQueries({ queryKey: ["ai-overview"] }),
      qc.invalidateQueries({ queryKey: ["ai-model-speed"] }),
      qc.invalidateQueries({ queryKey: ["ai-catalogue"] }),
      qc.invalidateQueries({ queryKey: ["ai-playground-admin-setup"] }),
      qc.invalidateQueries({ queryKey: ["ai-batch-providers"] }),
      qc.invalidateQueries({ queryKey: ["ai-access-mgmt"] }),
    ]);
    emitLiveSync({ domains: ["ai"] });
  };
  const blankP = {
    name: "",
    protocol: "openai" as "openai" | "anthropic" | "gemini" | "custom",
    base_url: "https://",
    active: false,
    notes: "",
    headers: "",
    timeout_ms: 45000,
    max_retries: 1,
  };
  const [rk, setRk] = useState<{ id: string; key: string } | null>(null);
  const [nm, setNm] = useState<{ pid: string; id: string }>({ pid: "", id: "" });
  const [hideCalls, setHideCalls] = useState(false);
  const [pf, setPf] = useState<(typeof blankP & { id?: string }) | null>(null);
  const [kf, setKf] = useState<{
    providerId: string;
    label: string;
    key: string;
    priority: string;
    limit: string;
    role: "primary" | "backup";
    weight: string;
    keyGroup: string;
  } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  async function run<T>(id: string, f: () => Promise<T>, ok?: string): Promise<boolean> {
    setBusy(id);
    try {
      await f();
      if (ok) toast.success(ok);
      await reload();
      return true;
    } catch (e) {
      toast.error(errorMessage(e));
      return false;
    } finally {
      setBusy(null);
    }
  }
  if (isLoading) return <Loader2 className="animate-spin" />;
  if (error || !data) return <p className="text-sm text-destructive">{errorMessage(error)}</p>;
  const d = data;
  const routeFor = (task: string) => d.routes.find((r) => r["task"] === task);
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <SectionCard
        title="AI providers"
        description="Built-in platform AI (configured via server environment or provider keys) is always available. Outside providers and keys remain inactive until a real test succeeds; only approved, tested text models can run."
        actions={
          <div className="flex gap-2">
            <Button size="sm" variant="hero" onClick={() => setPicking(!picking)}>
              <KeyRound /> {picking ? "Close" : "Add API key"}
            </Button>
            <Button size="sm" variant="glass" onClick={() => setPf(blankP)}>
              <Plus /> Custom provider
            </Button>
          </div>
        }
      >
        {picking && (
          <div className="mb-4 rounded-xl border border-border p-3">
            <p className="mb-2 text-xs text-muted-foreground">
              Pick a provider to add a platform key — unlimited keys per provider. Providers without
              an address are set up in the Provider catalogue section first.
            </p>
            <ProviderCatalog
              providers={d.providers
                .filter((p) => !p["business_owned"])
                .map((p) => ({
                  id: String(p["id"]),
                  slug: p["slug"] ? String(p["slug"]) : null,
                  name: String(p["name"]),
                  categories: Array.isArray(p["categories"]) ? (p["categories"] as string[]) : [],
                  protocol: String(p["protocol"]),
                  auth_header: String(p["auth_header"] ?? "bearer"),
                  catalogue_only: false,
                  is_custom: !!p["is_custom"],
                  active: !!p["active"],
                  notes: String(p["notes"] ?? ""),
                }))}
              keyCounts={d.keys.reduce<Record<string, number>>(
                (m, k) => ({
                  ...m,
                  [String(k["provider_id"])]: (m[String(k["provider_id"])] ?? 0) + 1,
                }),
                {},
              )}
              onAddKey={(p) => {
                setPicking(false);
                setKf({
                  providerId: p.id,
                  label: `${p.name} key`,
                  key: "",
                  priority: "0",
                  limit: "",
                  role: "primary",
                  weight: "1",
                  keyGroup: "",
                });
                setTimeout(
                  () =>
                    document
                      .getElementById(`prov-${p.id}`)
                      ?.scrollIntoView({ behavior: "smooth", block: "center" }),
                  50,
                );
              }}
            />
          </div>
        )}
        {!d.secretSet && (
          <p className="mb-2 text-sm text-destructive">
            The encryption secret is missing, so keys can't be added.
          </p>
        )}
        {pf && (
          <div className="mb-4 grid gap-2 rounded-xl border border-border p-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="ap-n">Name</Label>
              <Input
                id="ap-n"
                value={pf.name}
                onChange={(e) => setPf({ ...pf, name: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ap-p">Type</Label>
              <select
                id="ap-p"
                className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                value={pf.protocol}
                onChange={(e) => setPf({ ...pf, protocol: e.target.value as typeof pf.protocol })}
              >
                <option value="openai">OpenAI-compatible</option>
                <option value="anthropic">Anthropic</option>
                <option value="gemini">Google Gemini</option>
                <option value="custom">Custom (OpenAI format)</option>
              </select>
            </div>
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="ap-u">Base address (https)</Label>
              <Input
                id="ap-u"
                placeholder="https://api.openai.com/v1"
                value={pf.base_url}
                onChange={(e) => setPf({ ...pf, base_url: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="ap-h">Extra headers (one per line, Name: value)</Label>
              <Textarea
                id="ap-h"
                rows={2}
                value={pf.headers}
                onChange={(e) => setPf({ ...pf, headers: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ap-t">Timeout (seconds)</Label>
              <Input
                id="ap-t"
                inputMode="numeric"
                value={Math.round(pf.timeout_ms / 1000)}
                onChange={(e) =>
                  setPf({
                    ...pf,
                    timeout_ms:
                      Math.min(120, Math.max(2, Number(e.target.value.replace(/\D/g, "")) || 2)) *
                      1000,
                  })
                }
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ap-r">Retries on temporary errors (0–3)</Label>
              <Input
                id="ap-r"
                inputMode="numeric"
                value={pf.max_retries}
                onChange={(e) =>
                  setPf({
                    ...pf,
                    max_retries: Math.min(3, Number(e.target.value.replace(/\D/g, "")) || 0),
                  })
                }
              />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={pf.active} onCheckedChange={(c) => setPf({ ...pf, active: c })} />{" "}
              Active
            </label>
            <div className="flex gap-2">
              <Button
                variant="hero"
                disabled={!!busy}
                onClick={() => {
                  const { headers, ...rest } = pf;
                  const extra_headers = Object.fromEntries(
                    headers
                      .split("\n")
                      .map((l) => l.split(":"))
                      .filter((x) => x.length >= 2 && x[0]?.trim())
                      .map(([k, ...v]) => [(k ?? "").trim(), v.join(":").trim()]),
                  );
                  void run("p", () => saveP({ data: { ...rest, extra_headers } }), "Saved").then(
                    (saved) => {
                      if (saved) setPf(null);
                    },
                  );
                }}
              >
                Save
              </Button>
              <Button variant="ghost" onClick={() => setPf(null)}>
                Cancel
              </Button>
            </div>
          </div>
        )}
        {d.providers.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No outside providers. Everything uses built-in AI.
          </p>
        ) : (
          d.providers.map((p) => {
            const pid = String(p["id"]);
            const keys = d.keys.filter((k) => k["provider_id"] === pid);
            const models = d.models.filter((m) => m["provider_id"] === pid);
            return (
              <div
                key={pid}
                id={`prov-${pid}`}
                className="mb-3 min-w-0 overflow-hidden rounded-xl border border-border bg-card p-3 text-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 basis-48">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-foreground">{String(p["name"])}</span>
                      {p["business_owned"] ? (
                        <StatusBadge value="pending" label={`Business ${String(p["business_id"])}`} />
                      ) : null}
                      <StatusBadge
                        value={p["active"] ? "active" : "inactive"}
                        label={
                          p["active"]
                            ? p["verification"] === "verified"
                              ? "Connected"
                              : "Test required"
                            : "Disabled"
                        }
                      />
                    </div>
                    <p className="mt-0.5 break-all text-xs text-muted-foreground">
                      {String(p["protocol"])} · {String(p["base_url"])}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setPf({
                        id: pid,
                        name: String(p["name"]),
                        protocol: p["protocol"] as typeof blankP.protocol,
                        base_url: String(p["base_url"]),
                        active: !!p["active"],
                        notes: String(p["notes"] ?? ""),
                        headers: Object.entries(
                          (p["extra_headers"] as unknown as Record<string, string>) ?? {},
                        )
                          .map(([k, v]) => `${k}: ${v}`)
                          .join("\n"),
                        timeout_ms: Number(p["timeout_ms"] ?? 45000),
                        max_retries: Number(p["max_retries"] ?? 1),
                      })
                    }
                  >
                    Edit
                  </Button>
                  {!p["business_owned"] && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setKf({
                          providerId: pid,
                          label: "",
                          key: "",
                          priority: "0",
                          limit: "",
                          role: "primary",
                          weight: "1",
                          keyGroup: "",
                        })
                      }
                    >
                      <KeyRound /> Key
                    </Button>
                  )}
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Delete provider"
                    onClick={() =>
                      confirm("Delete provider and its keys?") &&
                      run("d" + pid, () => delP({ data: { id: pid } }))
                    }
                  >
                    <Trash2 className="size-4" />
                  </Button>
                  </div>
                </div>
                {kf?.providerId === pid && (
                  <div className="mt-3 space-y-3 rounded-lg border border-border bg-surface-alt/50 p-3">
                    <SmartConfigHelper
                      provider={String(p["slug"] || p["name"] || "")}
                      fallbackUrl={p["docs_url"] ? String(p["docs_url"]) : null}
                    />
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                      <div className="grid content-start gap-1">
                        <Label htmlFor={`kf-role-${pid}`} className="text-xs">Key role</Label>
                        <div className="relative">
                          <select
                            id={`kf-role-${pid}`}
                            aria-label="Key role"
                            className="h-9 w-full appearance-none rounded-lg border border-input bg-card py-0 pl-2.5 pr-8 text-base leading-normal text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 md:text-sm"
                            value={kf.role}
                            onChange={(e) => setKf({ ...kf, role: e.target.value as "primary" })}
                          >
                            <option value="primary">Primary</option>
                            <option value="backup">Backup</option>
                          </select>
                          <ChevronDown
                            className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                            aria-hidden
                          />
                        </div>
                      </div>
                      <div className="grid content-start gap-1">
                        <Label htmlFor={`kf-label-${pid}`} className="text-xs">Key name</Label>
                        <Input
                          id={`kf-label-${pid}`}
                          aria-label="Key name"
                          className="h-9 bg-card"
                          placeholder="e.g. Main key"
                          value={kf.label}
                          onChange={(e) => setKf({ ...kf, label: e.target.value })}
                        />
                      </div>
                      <div className="grid content-start gap-1">
                        <Label htmlFor={`kf-secret-${pid}`} className="text-xs">API key</Label>
                        <Input
                          id={`kf-secret-${pid}`}
                          aria-label="API key"
                          type="password"
                          autoComplete="off"
                          className="h-9 bg-card"
                          placeholder={
                            keyHint({
                              slug: p["slug"] ? String(p["slug"]) : null,
                              protocol: String(p["protocol"]),
                            }).placeholder
                          }
                          value={kf.key}
                          onChange={(e) => setKf({ ...kf, key: e.target.value })}
                        />
                      </div>
                      <div className="grid content-start gap-1">
                        <Label htmlFor={`kf-prio-${pid}`} className="text-xs">Priority (0 = first)</Label>
                        <Input
                          id={`kf-prio-${pid}`}
                          aria-label="Priority"
                          inputMode="numeric"
                          className="h-9 bg-card"
                          placeholder="0"
                          value={kf.priority}
                          onChange={(e) => setKf({ ...kf, priority: e.target.value })}
                        />
                      </div>
                      <div className="grid content-start gap-1">
                        <Label htmlFor={`kf-limit-${pid}`} className="text-xs">Monthly limit (optional)</Label>
                        <Input
                          id={`kf-limit-${pid}`}
                          aria-label="Monthly limit"
                          inputMode="numeric"
                          className="h-9 bg-card"
                          placeholder="Unlimited"
                          value={kf.limit}
                          onChange={(e) => setKf({ ...kf, limit: e.target.value })}
                        />
                      </div>
                      <div className="grid content-start gap-1">
                        <Label htmlFor={`kf-weight-${pid}`} className="text-xs">Weight (weighted strategy)</Label>
                        <Input
                          id={`kf-weight-${pid}`}
                          aria-label="Key weight"
                          inputMode="numeric"
                          className="h-9 bg-card"
                          placeholder="1"
                          value={kf.weight}
                          onChange={(e) => setKf({ ...kf, weight: e.target.value })}
                        />
                      </div>
                      <div className="grid content-start gap-1">
                        <Label htmlFor={`kf-group-${pid}`} className="text-xs">Usage group (optional)</Label>
                        <Input
                          id={`kf-group-${pid}`}
                          aria-label="Usage group"
                          maxLength={80}
                          className="h-9 bg-card"
                          placeholder="e.g. high_volume"
                          value={kf.keyGroup}
                          onChange={(e) => setKf({ ...kf, keyGroup: e.target.value })}
                        />
                      </div>
                      <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-5">
                        <Button
                          className="min-h-10 min-w-[10rem] flex-1 sm:flex-none"
                          disabled={!!busy || !kf.key || !kf.label}
                          onClick={() =>
                            run(
                              "k",
                              () =>
                                addK({
                                  data: {
                                    providerId: pid,
                                    label: kf.label,
                                    key: kf.key,
                                    priority: Number(kf.priority) || 0,
                                    monthlyLimit: kf.limit ? Number(kf.limit) : null,
                                    role: kf.role,
                                    weight: Math.max(1, Number(kf.weight) || 1),
                                    keyGroup: kf.keyGroup.trim(),
                                  },
                                }),
                              "Key saved — auto-check runs on save; verify status before routing",
                            ).then((saved) => {
                              if (saved) setKf(null);
                            })
                          }
                        >
                          Save key · test to activate
                        </Button>
                        <Button type="button" variant="outline" className="min-h-10" onClick={() => setKf(null)}>
                          Cancel
                        </Button>
                      </div>
                    </div>
                  </div>
                )}
                <ul className="mt-2 grid gap-1">
                  {keys.map((k) => {
                    const kid = String(k["id"]);
                    return (
                      <li key={kid} className="flex flex-wrap items-center gap-2">
                        {k["last_test_ok"] === true ? (
                          <CheckCircle2 className="h-4 w-4 text-primary" />
                        ) : k["last_test_ok"] === false ? (
                          <XCircle className="h-4 w-4 text-destructive" />
                        ) : (
                          <span className="h-4 w-4" />
                        )}
                        <span className="min-w-0 break-words">
                          {String(k["label"])} {maskKey(String(k["last4"]))} ·{" "}
                          {k["role"] === "backup" ? "Backup" : "Primary"} · tested{" "}
                          {k["last_test_at"]
                            ? new Date(String(k["last_test_at"])).toLocaleString()
                            : "never"}{" "}
                          · last worked{" "}
                          {k["last_success_at"]
                            ? new Date(String(k["last_success_at"])).toLocaleString()
                            : "never"}{" "}
                          · priority {String(k["priority"])} · {String(k["used_count"])} calls in{" "}
                          {String(k["used_month"]) || "—"}
                          {k["monthly_limit"] ? ` / ${String(k["monthly_limit"])}` : ""}
                        </span>
                        {k["last_error"] ? (
                          <span className="min-w-0 break-words text-xs text-destructive">
                            {String(k["last_error"]).slice(0, 120)}
                          </span>
                        ) : null}
                        <Input
                          aria-label="Edit key label"
                          className="w-36"
                          defaultValue={String(k["label"])}
                          maxLength={80}
                          onBlur={(e) => {
                            if (e.target.value.trim() && e.target.value !== k["label"])
                              void run(kid, () =>
                                updK({ data: { id: kid, label: e.target.value.trim() } }),
                              );
                          }}
                        />
                        <Input
                          aria-label="Edit key group"
                          className="w-28"
                          placeholder="Group"
                          defaultValue={String(k["key_group"] ?? "")}
                          maxLength={80}
                          onBlur={(e) => {
                            if (e.target.value !== k["key_group"])
                              void run(kid, () =>
                                updK({ data: { id: kid, key_group: e.target.value } }),
                              );
                          }}
                        />
                        <Input
                          aria-label="Edit key weight"
                          className="w-20"
                          type="number"
                          min={1}
                          max={1000}
                          defaultValue={Number(k["weight"] ?? 1)}
                          onBlur={(e) => {
                            const weight = Number(e.target.value);
                            if (weight !== k["weight"])
                              void run(kid, () => updK({ data: { id: kid, weight } }));
                          }}
                        />
                        <span className="ml-auto" />
                        <Switch
                          aria-label="Key on or off"
                          disabled={k["last_test_ok"] !== true && !k["active"]}
                          checked={!!k["active"]}
                          onCheckedChange={(c) =>
                            run(kid, () => updK({ data: { id: kid, active: c } }))
                          }
                        />
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy === "t" + kid}
                          onClick={() =>
                            run("t" + kid, async () => {
                              const r = await testK({ data: { id: kid } });
                              const informational =
                                ("unsupported" in r && r.unsupported) ||
                                ("transient" in r && r.transient);
                              toast[r.ok ? "success" : informational ? "info" : "error"](
                                r.ok ? `Model list works — ${r.models} models found` : r.error,
                              );
                              return r.error;
                            })
                          }
                        >
                          {busy === "t" + kid ? (
                            <Loader2 className="animate-spin" />
                          ) : (
                            <RefreshCw />
                          )}{" "}
                          Test
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setRk({ id: kid, key: "" })}
                        >
                          Replace
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label="Delete key"
                          onClick={() =>
                            confirm("Delete key?") &&
                            run(kid, () => updK({ data: { id: kid, remove: true } }))
                          }
                        >
                          <Trash2 />
                        </Button>
                        {rk?.id === kid && (
                          <div className="flex w-full gap-2">
                            <Input
                              aria-label="New API key"
                              type="password"
                              placeholder="New API key (settings and history are kept)"
                              value={rk.key}
                              onChange={(e) => setRk({ ...rk, key: e.target.value })}
                            />
                            <Button
                              variant="hero"
                              disabled={!rk.key}
                              onClick={() =>
                                run(
                                  "rk",
                                  () => rotK({ data: { id: kid, key: rk.key } }),
                                  "Key replaced — test it now",
                                ).then((saved) => {
                                  if (saved) setRk(null);
                                })
                              }
                            >
                              Replace
                            </Button>
                            <Button variant="ghost" onClick={() => setRk(null)}>
                              Cancel
                            </Button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <details className="group/models mt-3 border-t border-border/60 pt-2">
                  <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded py-0.5 text-xs text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
                    <ChevronDown
                      className="size-3.5 shrink-0 -rotate-90 transition-transform duration-150 group-open/models:rotate-0"
                      aria-hidden
                    />
                    <span>
                      {models.length} models ·{" "}
                      {
                        models.filter((m) => m["status"] === "enabled" && m["test_status"] === "ok")
                          .length
                      }{" "}
                      verified &amp; approved ·{" "}
                      {
                        models.filter(
                          (m) => m["status"] === "pending" || m["status"] === "discovered",
                        ).length
                      }{" "}
                      pending review
                    </span>
                  </summary>
                  <ul className="mt-2 grid max-h-72 min-w-0 gap-2 overflow-y-auto pr-1 text-xs">
                    {models.map((m) => {
                      const mid = String(m["id"]);
                      const st = String(m["status"]);
                      return (
                        <li key={mid} className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-border/70 bg-surface-alt/40 p-2.5">
                          <span className="min-w-0 break-all font-mono font-medium text-foreground">{String(m["model_id"])}</span>
                          <StatusBadge
                            value={
                              st === "enabled"
                                ? "active"
                                : st === "rejected"
                                  ? "failed"
                                  : st === "disabled"
                                    ? "inactive"
                                    : "pending"
                            }
                            label={
                              st === "enabled"
                                ? "Approved"
                                : st === "rejected"
                                  ? "Rejected"
                                  : st === "disabled"
                                    ? "Off"
                                    : m["test_status"] === "ok"
                                      ? "Verified"
                                      : m["test_status"] === "failed"
                                        ? "Test failed"
                                        : m["test_status"] === "unsupported"
                                          ? "Unsupported"
                                          : m["test_status"] === "unavailable"
                                            ? "Unavailable"
                                            : "Pending verification"
                            }
                          />
                          <span className="ml-auto" />
                          {st !== "enabled" &&
                            m["test_status"] === "ok" &&
                            isTextGenerationModelType(String(m["model_type"])) && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  run("m", () => setM({ data: { id: mid, status: "enabled" } }))
                                }
                              >
                                Approve tested model
                              </Button>
                            )}
                          {st === "enabled" && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                run("m", () => setM({ data: { id: mid, status: "disabled" } }))
                              }
                            >
                              Turn off
                            </Button>
                          )}
                          {st !== "rejected" && st !== "enabled" && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                run("m", () => setM({ data: { id: mid, status: "rejected" } }))
                              }
                            >
                              Reject
                            </Button>
                          )}
                          <ModelMetadataEditor
                            model={m}
                            busy={busy === `mi${mid}`}
                            onSave={(values) =>
                              void run(
                                `mi${mid}`,
                                () => saveMI({ data: { id: mid, ...values } }),
                                "Model details saved",
                              )
                            }
                          />
                        </li>
                      );
                    })}
                  </ul>
                  <div className="mt-2 flex gap-2">
                    <Input
                      aria-label="Model id to add"
                      placeholder="Add model by id"
                      value={nm.pid === pid ? nm.id : ""}
                      onChange={(e) => setNm({ pid, id: e.target.value })}
                    />
                    <Button
                      size="sm"
                      variant="glass"
                      disabled={nm.pid !== pid || !nm.id.trim()}
                      onClick={() =>
                        run(
                          "am",
                          () => addM({ data: { providerId: pid, modelId: nm.id.trim() } }),
                          "Model added pending a real test",
                        ).then((saved) => {
                          if (saved) setNm({ pid: "", id: "" });
                        })
                      }
                    >
                      Add unverified model
                    </Button>
                  </div>
                </details>
              </div>
            );
          })
        )}
      </SectionCard>
      <AiBulkImport />
      <SectionCard
        title="Which AI does what"
        description="Per feature: preferred and backup provider/model (approved models only), and how businesses' own keys are used. Off = never; optional = tried first when set; preferred = tried first, platform as backup; required = only own keys. The review writer's wording never changes; only the model that runs it."
        actions={
          <select
            aria-label="Key choice"
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
            value={d.strategy}
            onChange={(e) => {
              const strategy = KEY_STRATEGIES.find((value) => value === e.target.value);
              if (strategy) void run("st", () => saveSt({ data: { strategy } }), "Saved");
            }}
          >
            {KEY_STRATEGIES.map((value) => (
              <option key={value} value={value}>
                {value.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        }
      >
        <div className="grid gap-3">
          {AI_FEATURES.map((ft) => (
            <FeatureRouteRow
              key={ft.id}
              label={ft.label}
              route={
                d.featureRoutes.find((r) => r["feature"] === ft.id) ??
                (ft.id === "review_reply"
                  ? d.featureRoutes.find((r) => r["feature"] === "growth")
                  : undefined) ??
                legacyRoute(routeFor(ft.id === "studio" ? "studio" : "default"))
              }
              providers={d.providers.filter((p) => !p["business_owned"])}
              models={d.models}
              onSave={(v) =>
                run("r" + ft.id, () => saveFR({ data: { feature: ft.id, ...v } }), "Saved")
              }
            />
          ))}
        </div>
      </SectionCard>
      <SectionCard
        title="Recent outside AI calls"
        actions={
          <Button size="sm" variant="ghost" onClick={() => setHideCalls((v) => !v)}>
            {hideCalls ? "Show calls" : "Hide calls"}
          </Button>
        }
      >
        {hideCalls ? (
          <p className="text-sm text-muted-foreground">Recent outside AI calls hidden from view.</p>
        ) : d.logs.length === 0 ? (
          <p className="text-sm text-muted-foreground">None yet.</p>
        ) : (
          <ul className="grid gap-1 text-xs">
            {d.logs.map((l) => (
              <li key={String(l["id"])} className="flex flex-wrap gap-2">
                {new Date(String(l["created_at"])).toLocaleString()} · {String(l["task"])} ·{" "}
                {String(l["provider"])} / {String(l["model"])} · {String(l["ms"])} ms{" "}
                <StatusBadge value={l["ok"] ? "success" : "failed"} />
                {l["error"] ? (
                  <span className="text-destructive">{String(l["error"]).slice(0, 120)}</span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}

function legacyRoute(r: AdminRec | undefined): AdminRec | undefined {
  return r && r["active"]
    ? {
        provider_id: r["provider_id"] ?? null,
        model: r["model"] ?? "",
        backup_provider_id: null,
        backup_model: "",
        byok_policy: "optional",
        fallback_to_builtin: r["fallback_to_builtin"] ?? true,
      }
    : undefined;
}

type EditableModelType = AiModelType;
type ModelInfoValues = {
  model_type: EditableModelType;
  capabilities: string[];
  context_window: number | null;
  max_output: number | null;
  price_in_per_m: number | null;
  price_out_per_m: number | null;
};
const modelTypes = AI_MODEL_TYPES;
const nullableNumber = (value: string) =>
  value.trim() === "" || !Number.isFinite(Number(value)) ? null : Number(value);

function ModelMetadataEditor({
  model,
  busy,
  onSave,
}: {
  model: AdminRec;
  busy: boolean;
  onSave: (values: ModelInfoValues) => void;
}) {
  const mId = model["id"];
  const mType = model["model_type"];
  const mCaps = model["capabilities"];
  const mCtx = model["context_window"];
  const mMax = model["max_output"];
  const mPin = model["price_in_per_m"];
  const mPout = model["price_out_per_m"];
  const modelType = modelTypes.find((type) => type === mType) ?? "text";
  const [values, setValues] = useState<ModelInfoValues>({
    model_type: modelType,
    capabilities: Array.isArray(mCaps) ? (mCaps as string[]) : [],
    context_window: mCtx == null ? null : Number(mCtx),
    max_output: mMax == null ? null : Number(mMax),
    price_in_per_m: mPin == null ? null : Number(mPin),
    price_out_per_m: mPout == null ? null : Number(mPout),
  });
  const [contextWindow, setContextWindow] = useState(String(mCtx ?? ""));
  const [maxOutput, setMaxOutput] = useState(String(mMax ?? ""));
  const [priceIn, setPriceIn] = useState(String(mPin ?? ""));
  const [priceOut, setPriceOut] = useState(String(mPout ?? ""));
  useEffect(() => {
    setValues({
      model_type: modelTypes.find((type) => type === mType) ?? "text",
      capabilities: Array.isArray(mCaps) ? (mCaps as string[]) : [],
      context_window: mCtx == null ? null : Number(mCtx),
      max_output: mMax == null ? null : Number(mMax),
      price_in_per_m: mPin == null ? null : Number(mPin),
      price_out_per_m: mPout == null ? null : Number(mPout),
    });
    setContextWindow(String(mCtx ?? ""));
    setMaxOutput(String(mMax ?? ""));
    setPriceIn(String(mPin ?? ""));
    setPriceOut(String(mPout ?? ""));
  }, [mId, mType, mCtx, mMax, mPin, mPout, mCaps]);
  return (
    <details className="group/meta basis-full border-t border-border/60 pt-1.5">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
        <ChevronDown
          className="size-3.5 shrink-0 -rotate-90 transition-transform duration-150 group-open/meta:rotate-0"
          aria-hidden
        />
        <span>Model details &amp; pricing</span>
      </summary>
      <div className="mt-2 grid gap-2 sm:grid-cols-3">
        <div className="grid content-start gap-1">
          <Label className="text-xs">Model type</Label>
          <div className="relative">
            <select
              className="h-8 w-full appearance-none rounded-md border border-input bg-card py-0 pl-2 pr-7 text-base leading-normal md:text-xs"
              value={values.model_type}
              onChange={(e) =>
                setValues({ ...values, model_type: e.target.value as EditableModelType })
              }
            >
              {modelTypes.map((type) => (
                <option key={type} value={type}>
                  {type.replaceAll("_", " ")}
                </option>
              ))}
            </select>
            <ChevronDown
              className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
          </div>
        </div>
        <div className="grid gap-1">
          <Label className="text-xs">Capabilities (comma separated)</Label>
          <Input
            className="h-8 text-xs"
            value={values.capabilities.join(", ")}
            onChange={(e) =>
              setValues({
                ...values,
                capabilities: e.target.value
                  .split(",")
                  .map((item) => item.trim())
                  .filter(Boolean)
                  .slice(0, 20),
              })
            }
          />
        </div>
        <div className="grid gap-1">
          <Label className="text-xs">Context window</Label>
          <Input
            className="h-8 text-xs"
            type="number"
            min={1}
            value={contextWindow}
            onChange={(e) => {
              setContextWindow(e.target.value);
              setValues({ ...values, context_window: nullableNumber(e.target.value) });
            }}
          />
        </div>
        <div className="grid gap-1">
          <Label className="text-xs">Max output</Label>
          <Input
            className="h-8 text-xs"
            type="number"
            min={1}
            value={maxOutput}
            onChange={(e) => {
              setMaxOutput(e.target.value);
              setValues({ ...values, max_output: nullableNumber(e.target.value) });
            }}
          />
        </div>
        <div className="grid gap-1">
          <Label className="text-xs">Input price / million USD</Label>
          <Input
            className="h-8 text-xs"
            type="number"
            min={0}
            step="any"
            value={priceIn}
            onChange={(e) => {
              setPriceIn(e.target.value);
              setValues({ ...values, price_in_per_m: nullableNumber(e.target.value) });
            }}
          />
        </div>
        <div className="grid gap-1">
          <Label className="text-xs">Output price / million USD</Label>
          <Input
            className="h-8 text-xs"
            type="number"
            min={0}
            step="any"
            value={priceOut}
            onChange={(e) => {
              setPriceOut(e.target.value);
              setValues({ ...values, price_out_per_m: nullableNumber(e.target.value) });
            }}
          />
        </div>
        <Button
          className="sm:col-span-3 sm:justify-self-start"
          size="sm"
          variant="glass"
          disabled={busy}
          onClick={() => onSave(values)}
        >
          {busy ? <Loader2 className="animate-spin" /> : null}Save model details
        </Button>
      </div>
    </details>
  );
}

type FR = {
  providerId: string | null;
  model: string;
  backupProviderId: string | null;
  backupModel: string;
  byokPolicy: "off" | "optional" | "preferred" | "required";
  fallback: boolean;
};
function FeatureRouteRow({
  label,
  route,
  providers,
  models,
  onSave,
}: {
  label: string;
  route: AdminRec | undefined;
  providers: AdminRec[];
  models: AdminRec[];
  onSave: (v: FR) => void;
}) {
  const rPid = String(route?.["provider_id"] ?? "");
  const rModel = String(route?.["model"] ?? "");
  const rBp = String(route?.["backup_provider_id"] ?? "");
  const rBm = String(route?.["backup_model"] ?? "");
  const rPolicy = (route?.["byok_policy"] as FR["byokPolicy"]) ?? "optional";
  const rFallback = route ? !!route["fallback_to_builtin"] : true;
  const [pid, setPid] = useState(rPid);
  const [model, setModel] = useState(rModel);
  const [bp, setBp] = useState(rBp);
  const [bm, setBm] = useState(rBm);
  const [policy, setPolicy] = useState<FR["byokPolicy"]>(rPolicy);
  const [fallback, setFallback] = useState(rFallback);
  useEffect(() => {
    setPid(rPid);
    setModel(rModel);
    setBp(rBp);
    setBm(rBm);
    setPolicy(rPolicy);
    setFallback(rFallback);
  }, [rPid, rModel, rBp, rBm, rPolicy, rFallback]);
  const sel = "h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 sm:w-auto";
  const opts = (p: string) =>
    models.filter(
      (m) =>
        m["provider_id"] === p &&
        m["status"] === "enabled" &&
        m["test_status"] === "ok" &&
        isTextGenerationModelType(String(m["model_type"])),
    );
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 border-b border-border pb-2 text-sm">
      <span className="w-full font-medium sm:w-44">{label}</span>
      <select
        aria-label={`${label} provider`}
        className={sel}
        value={pid}
        onChange={(e) => {
          setPid(e.target.value);
          setModel("");
        }}
      >
        <option value="">Built-in AI</option>
        {providers.map((p) => (
          <option key={String(p["id"])} value={String(p["id"])}>
            {String(p["name"])}
          </option>
        ))}
      </select>
      {pid && (
        <select
          aria-label={`${label} model`}
          className={sel}
          value={model}
          onChange={(e) => setModel(e.target.value)}
        >
          <option value="">Tested text model</option>
          {opts(pid).map((m) => (
            <option key={String(m["id"])} value={String(m["model_id"])}>
              {String(m["model_id"])}
            </option>
          ))}
        </select>
      )}
      <span className="text-xs text-muted-foreground">backup</span>
      <select
        aria-label={`${label} backup provider`}
        className={sel}
        value={bp}
        onChange={(e) => {
          setBp(e.target.value);
          setBm("");
        }}
      >
        <option value="">None</option>
        {providers.map((p) => (
          <option key={String(p["id"])} value={String(p["id"])}>
            {String(p["name"])}
          </option>
        ))}
      </select>
      {bp && (
        <select
          aria-label={`${label} backup model`}
          className={sel}
          value={bm}
          onChange={(e) => setBm(e.target.value)}
        >
          <option value="">Tested text model</option>
          {opts(bp).map((m) => (
            <option key={String(m["id"])} value={String(m["model_id"])}>
              {String(m["model_id"])}
            </option>
          ))}
        </select>
      )}
      <select
        aria-label={`${label} own keys`}
        className={sel}
        value={policy}
        onChange={(e) => setPolicy(e.target.value as FR["byokPolicy"])}
      >
        <option value="off">Own keys: off</option>
        <option value="optional">Own keys: optional</option>
        <option value="preferred">Own keys: preferred</option>
        <option value="required">Own keys: required</option>
      </select>
      <label className="flex items-center gap-2">
        <Switch checked={fallback} onCheckedChange={setFallback} /> Built-in last
      </label>
      <Button
        size="sm"
        variant="glass"
        disabled={(!!pid && !model) || (!!bp && !bm)}
        onClick={() =>
          onSave({
            providerId: pid || null,
            model,
            backupProviderId: bp || null,
            backupModel: bm,
            byokPolicy: policy,
            fallback,
          })
        }
      >
        Save
      </Button>
    </div>
  );
}

export function PlatformHealthPanel() {
  const health = useServerFn(platformHealth);
  const [alertsDismissed, setAlertsDismissed] = useState(false);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["platform-health"],
    queryFn: () => health(),
  });
  if (isLoading) return <Loader2 className="animate-spin" />;
  if (error || !data) return (
    <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-4 text-sm">
      <span>{errorMessage(error)}</span>
      <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
    </div>
  );
  const h = data;
  const ok = (b: boolean) => (
    <Badge variant={b ? "success" : "destructive"}>{b ? "OK" : "Missing"}</Badge>
  );
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      {(() => {
        if (alertsDismissed) return null;
        const alerts: { tone: "destructive" | "warning"; text: string }[] = [];
        if (h.queueFailed > 0) alerts.push({ tone: "destructive", text: `${h.queueFailed} automation step(s) failed and need retry or review.` });
        if (h.googleErrors > 0) alerts.push({ tone: "destructive", text: `${h.googleErrors} Google sync error(s) detected across linked businesses.` });
        if (!h.env.aiKeys) alerts.push({ tone: "destructive", text: "AI_KEYS_SECRET is missing — encrypted keys and display links cannot be saved." });
        if (!h.env.cron) alerts.push({ tone: "warning", text: "CRON_SECRET is missing — scheduled HTTP job triggers are disabled." });
        if (!h.env.email) alerts.push({ tone: "warning", text: "Transactional email (SMTP / Resend) is not configured yet." });
        if (!h.env.payments) alerts.push({ tone: "warning", text: "Razorpay keys are not configured yet — online plan billing is paused." });
        if (!alerts.length) return null;
        const hasCritical = alerts.some((a) => a.tone === "destructive");
        return (
          <Alert
            variant={hasCritical ? "destructive" : "warning"}
            onDismiss={() => setAlertsDismissed(true)}
            className="rounded-2xl"
          >
            <AlertTriangle className="size-4" />
            <AlertTitle>Proactive system alerts ({alerts.length})</AlertTitle>
            <AlertDescription>
              <ul className="mt-1 grid gap-1 text-xs">
                {alerts.map((a) => (
                  <li key={a.text} className={a.tone === "destructive" ? "font-medium text-destructive" : "text-foreground"}>
                    • {a.text}
                  </li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        );
      })()}
      <SectionCard
        title="Connections"
        actions={
          <Button size="sm" variant="glass" onClick={() => refetch()}>
            <RefreshCw /> Refresh
          </Button>
        }
      >
        <ul className="grid min-w-0 grid-cols-1 gap-2 text-sm sm:grid-cols-2">
          <li className="flex min-w-0 items-center justify-between gap-2"><span className="min-w-0">Built-in AI</span> {ok(h.env.ai)}</li>
          {h.env.google && (
            <li className="flex min-w-0 items-center justify-between gap-2"><span className="min-w-0">Google Business Profile</span> {ok(h.env.google)}</li>
          )}
          <li className="flex min-w-0 items-center justify-between gap-2"><span className="min-w-0">Scheduled jobs secret</span> {ok(h.env.cron)}</li>
          <li className="flex min-w-0 items-center justify-between gap-2"><span className="min-w-0">AI key encryption</span> {ok(h.env.aiKeys)}</li>
          <li className="flex min-w-0 items-center justify-between gap-2"><span className="min-w-0">Payments (Razorpay)</span> {ok(h.env.payments)}</li>
          <li className="flex min-w-0 items-center justify-between gap-2">
            <span className="min-w-0">Transactional email (SMTP / Resend)</span> {ok(h.env.email)}
          </li>
          <li className="flex min-w-0 items-center justify-between gap-2">
            <span className="min-w-0">WhatsApp (Meta Cloud API)</span> {h.env.whatsapp ? ok(true) : <Badge variant="outline" className="shrink-0">Not connected</Badge>}
          </li>
          <li className="flex min-w-0 items-center justify-between gap-2">
            <span className="min-w-0">SMS provider webhook</span> {h.env.sms ? ok(true) : <Badge variant="outline" className="shrink-0">Not connected</Badge>}
          </li>
          {typeof h.env.redis === "boolean" && (
            <li className="flex min-w-0 items-center justify-between gap-2">
              <span className="min-w-0">Queue &amp; cache (Redis)</span> {ok(h.env.redis)}
            </li>
          )}
        </ul>
      </SectionCard>
      <div className="grid min-w-0 grid-cols-1 gap-3 min-[400px]:grid-cols-2 md:grid-cols-4">
        <Stat label="Automation steps waiting" value={h.queuePending} />
        <Stat label="Failed steps" value={h.queueFailed} />
        <Stat
          label="Last automation run"
          value={h.lastAutomationRun ? new Date(h.lastAutomationRun).toLocaleString() : "—"}
        />
        <Stat
          label="Google-linked businesses"
          value={h.googleLinked}
          hint={
            h.googleLastSync
              ? `last sync ${new Date(h.googleLastSync).toLocaleString()}`
              : undefined
          }
        />
        <Stat label="Google sync errors" value={h.googleErrors} />
        <Stat label="Webhooks (24 h)" value={h.webhooks24h} />
        <Stat label="Webhook failures (24 h)" value={h.webhookFailures24h} />
      </div>
      <ReviewTrackingPanel />
      <LocationPerformancePanel />
      <QrPerformancePanel />
      <DefaultReviewPlatformPanel />
      <BackgroundJobsPanel />
    </div>
  );
}
