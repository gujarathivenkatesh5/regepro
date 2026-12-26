import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { LogRetentionControl } from "@/components/admin/LogRetentionControl";
import { toast } from "sonner";
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  KeyRound,
  Layers,
  LayoutGrid,
  Megaphone,
  MessageCircle,
  Palette,
  Pause,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldOff,
  Sparkles,
  Trash2,
  TrendingUp,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { batchInputErrors } from "@/lib/bulk-qr/batch-input";
import {
  getBulkAdmin,
  startBulkBatch,
  generateBulkChunk,
  getBulkShareLinks,
  recordBulkHandoff,
  bulkAdminUpdate,
  adminManageLink,
} from "@/lib/bulk-qr/functions";
import { invitationMessage, type BulkBrand } from "@/lib/bulk-qr/rules";
import { downloadQrSet, csvDownload } from "@/lib/bulk-qr/downloads";
import { useBulkPrintColors } from "@/lib/bulk-qr/print-colors";
import { BulkPrintColorsPanel } from "./PrintColors";
import { invitationOrigin } from "@/lib/public-origin";
import { BulkIdentity } from "./Branding";
import { ContactImport } from "./ContactImport";
import { DistributionHub, type HubFocus } from "./distribution/DistributionHub";
import { StateBadge } from "./distribution/shared";
import { useIsAdmin, usePlatformAccess, useSession } from "@/hooks/use-auth";
import { MasterQrControl } from "@/components/admin/MasterQrControl";
import { clearBulkQrEvents } from "@/lib/admin-cleanup.functions";
import { forceDeleteBulkBatch, forceDeleteBulkCampaign } from "@/lib/master-qr.functions";

export function BulkQrAdmin({
  focus,
  selectedSection,
  onSectionChange,
}: {
  focus?: HubFocus;
  selectedSection?: string | undefined;
  onSectionChange?: ((section: string) => void) | undefined;
} = {}) {
  const [printColors] = useBulkPrintColors();
  const { user } = useSession();
  const isMaster = useIsAdmin(user?.id).data === true;
  const accessQ = usePlatformAccess(user?.id);
  const canP = (p: string) =>
    isMaster ||
    (!!accessQ.data && (accessQ.data.master || accessQ.data.permissions.includes(p)));
  const canViewBulk = canP("bulk.view");
  const qc = useQueryClient();
  const load = useServerFn(getBulkAdmin),
    start = useServerFn(startBulkBatch),
    generate = useServerFn(generateBulkChunk),
    links = useServerFn(getBulkShareLinks),
    handoff = useServerFn(recordBulkHandoff),
    update = useServerFn(bulkAdminUpdate),
    manageLink = useServerFn(adminManageLink),
    delCampaign = useServerFn(forceDeleteBulkCampaign),
    delBatch = useServerFn(forceDeleteBulkBatch),
    clearEvents = useServerFn(clearBulkQrEvents);
  const q = useQuery({ queryKey: ["bulk-qr-admin"], queryFn: () => load(), enabled: canViewBulk });
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ["bulk-qr-admin"] }),
      qc.invalidateQueries({ queryKey: ["bulk-distribution"] }),
      qc.invalidateQueries({ queryKey: ["revoked-records"] }),
    ]);
  const [campaign, setCampaign] = useState("");
  const [batch, setBatch] = useState("");
  const [quantity, setQuantity] = useState("100");
  const [source, setSource] = useState("");
  const [expires, setExpires] = useState("");
  const [notes, setNotes] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState("");
  const [status, setStatus] = useState("all");
  const [progress, setProgress] = useState("");
  const [busy, setBusy] = useState(false);
  const [contact, setContact] = useState("");
  const [name, setName] = useState("");
  const [localTab, setLocalTab] = useState("overview");
  const tab = selectedSection ?? localTab;
  const setTab = (next: string) => {
    setLocalTab(next);
    onSectionChange?.(next);
  };
  useEffect(() => {
    if (focus) setTab("hub");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);

  async function continueBatch(id: string) {
    setBusy(true);
    try {
      let done = false;
      while (!done) {
        const r = await generate({ data: { batchId: id } });
        setProgress(`${r.generated} QR codes generated`);
        done = r.complete;
      }
      toast.success("Batch generation complete");
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Generation stopped; resume the saved batch.");
    } finally {
      setBusy(false);
    }
  }
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const batchPayload = () => ({
    campaign,
    batch,
    quantity: quantity.trim() === "" ? Number.NaN : Number(quantity),
    source,
    notes,
    expiresAt: expires ? new Date(expires).toISOString() : null,
  });
  const creation = useMutation({
    mutationFn: () => start({ data: batchPayload() }),
    onSuccess: async (r) => {
      await refresh();
      await continueBatch(r.id);
      setTab("inventory");
    },
    onError: (e) => toast.error(e.message),
  });

  if (accessQ.isLoading || q.isLoading)
    return (
      <div className="space-y-4">
        <div className="h-28 animate-pulse rounded-2xl border border-border bg-muted/40" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-24 animate-pulse rounded-2xl border border-border bg-muted/40"
            />
          ))}
        </div>
      </div>
    );
  if (!canViewBulk)
    return (
      <div className="mx-auto max-w-xl py-12 text-center">
        <h2 className="text-xl font-bold">Admins only</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          You don&apos;t have permission to view Bulk QR Distribution.
        </p>
      </div>
    );
  if (q.error || !q.data)
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-5"
      >
        <p className="text-sm font-medium text-destructive">
          {q.error?.message ?? "Inventory unavailable"}
        </p>
        <Button onClick={() => void q.refetch()} variant="outline" size="sm">
          <RefreshCw className="size-3.5" /> Retry
        </Button>
      </div>
    );

  const d = q.data;
  const brand: BulkBrand = d.brand;
  const rows = d.inventory.filter(
    (r) =>
      !r.deleted_at &&
      (status === "all" || r.status === status) &&
      `${r.qr_id} ${r.status} ${r.product ?? ""}`.toLowerCase().includes(filter.toLowerCase()),
  );
  const availableCount = d.inventory.filter((r) => r.status === "available").length;
  const handoffCount = d.events.filter((e) => e.event === "manual_handoff" || e.event === "resent").length;
  const opensCount = d.events.filter((e) => e.event === "link_open").length;
  const regCount = d.events.filter((e) => e.event === "registration_started" || e.event === "activated").length;
  const basicAct = d.inventory.filter((r) => r.product === "basic" && !!r.activated_at).length;
  const smartAct = d.inventory.filter((r) => r.product === "smart" && !!r.activated_at).length;
  const trialCount = d.inventory.filter((r) => !!r.trial_started_at).length;
  const nfcReqCount = d.requests.filter((r) => r.kind === "nfc").length;
  const totalAct = basicAct + smartAct;

  async function linkSet(ids: string[]) {
    const result: { id: string; qrId: string; url: string }[] = [];
    for (let i = 0; i < ids.length; i += 100) {
      for (const r of await links({ data: { ids: ids.slice(i, i + 100) } }))
        result.push({
          id: r.id,
          qrId: r.qrId,
          url: `${invitationOrigin()}/activate/${r.qrId}?token=${r.token}`,
        });
    }
    return result;
  }
  async function share(id: string, channel: "copy" | "whatsapp") {
    const popup = channel === "whatsapp" ? window.open("about:blank", "_blank") : null;
    if (popup) popup.opener = null;
    try {
      const r = (await linkSet([id]))[0];
      if (!r) return;
      await handoff({ data: { id, channel, name, contact } });
      const msg = invitationMessage(r.url, brand, name);
      if (channel === "copy") {
        await navigator.clipboard.writeText(r.url);
        toast.success("Activation link copied");
      } else {
        const phone = contact.replace(/\D/g, "");
        const url = `https://wa.me/${phone.length === 10 ? `91${phone}` : phone}?text=${encodeURIComponent(msg)}`;
        if (popup) popup.location.href = url;
        else window.location.assign(url);
      }
      await refresh();
    } catch (e) {
      popup?.close();
      toast.error(e instanceof Error ? e.message : "Sharing failed");
    }
  }
  async function issueLink(id: string, qrId: string) {
    if (
      !window.confirm(
        `Issue a new management link for ${qrId}? Every older link stops working. Share it only with the verified business owner.`,
      )
    )
      return;
    try {
      const r = await manageLink({ data: { id, issue: true } });
      const url = `${invitationOrigin()}/qr-manage#k=${r.key}`;
      try {
        await navigator.clipboard.writeText(url);
        toast.success("New management link copied — send it only to the verified owner");
      } catch {
        window.prompt("Copy the new management link", url);
      }
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not issue link");
    }
  }
  async function revokeLinks(id: string) {
    try {
      const r = await manageLink({ data: { id, issue: false } });
      toast.success(`${r.revoked} management link(s) switched off`);
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not switch off links");
    }
  }
  async function download(kind: "png" | "zip" | "pdf", ids: string[]) {
    setBusy(true);
    try {
      await downloadQrSet(await linkSet(ids), brand, kind, printColors);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Download failed");
    } finally {
      setBusy(false);
    }
  }
  async function action(
    data:
      | { kind: "campaign"; id: string; status: "active" | "paused" | "revoked"; reason?: string }
      | {
          kind: "inventory";
          ids: string[];
          status: "suspended" | "revoked" | "deleted" | "activated";
          reason?: string;
        }
      | {
          kind: "request";
          id: string;
          status: "requested" | "contacted" | "quoted" | "fulfilled" | "cancelled";
        }
      | { kind: "settings"; logo: string; trialDays: number; manageDays: number },
  ) {
    try {
      await update({ data });
      await refresh();
      toast.success("Saved");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Update failed");
    }
  }

  return (
    <div className="space-y-6">
      {/* Hero Header */}
      <div className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {!selectedSection ? (
            <Link
              to="/admin"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeft className="size-3.5" /> Admin Control Tower
            </Link>
          ) : (
            <span className="text-xs font-medium text-muted-foreground">Acquisition Engine</span>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="gap-1 tabular-nums">
              <QrCode className="size-3 text-primary" /> {d.inventory.length} generated
            </Badge>
            <Badge variant="secondary" className="gap-1 tabular-nums">
              <CheckCircle2 className="size-3 text-success" /> {availableCount} available
            </Badge>
            {d.revokedCount > 0 && (
              <Badge variant="destructive" className="gap-1 tabular-nums">
                <Ban className="size-3" /> {d.revokedCount} revoked
              </Badge>
            )}
          </div>
        </div>
        <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl border border-primary/25 bg-primary/10 text-primary">
              <Send className="size-6" />
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
                Bulk QR Distribution
              </h1>
              <p className="mt-0.5 text-sm text-muted-foreground">
                Generate campaigns in bulk, distribute activation links, track leads, and manage
                platform branding.
              </p>
            </div>
          </div>
          <div className="shrink-0">
            <BulkIdentity brand={brand} />
          </div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <div className="overflow-x-auto pb-1">
          <TabsList className="inline-flex h-auto min-w-full justify-start gap-1 rounded-xl border border-border bg-card p-1.5 sm:min-w-0">
            <TabsTrigger
              value="overview"
              className="gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium data-[state=active]:bg-primary data-[state=active]:text-primary-foreground sm:text-sm"
            >
              <LayoutGrid className="size-3.5" /> Overview
            </TabsTrigger>
            <TabsTrigger
              value="hub"
              className="gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium data-[state=active]:bg-primary data-[state=active]:text-primary-foreground sm:text-sm"
            >
              <Send className="size-3.5" /> Distribution &amp; Leads
            </TabsTrigger>
            {canP("bulk.generate") && (
              <TabsTrigger
                value="generate"
                className="gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium data-[state=active]:bg-primary data-[state=active]:text-primary-foreground sm:text-sm"
              >
                <Plus className="size-3.5" /> Generate QR
              </TabsTrigger>
            )}
            <TabsTrigger
              value="inventory"
              className="gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium data-[state=active]:bg-primary data-[state=active]:text-primary-foreground sm:text-sm"
            >
              <QrCode className="size-3.5" /> Inventory
            </TabsTrigger>
            <TabsTrigger
              value="campaigns"
              className="gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium data-[state=active]:bg-primary data-[state=active]:text-primary-foreground sm:text-sm"
            >
              <Megaphone className="size-3.5" /> Campaigns &amp; batches
            </TabsTrigger>
            {canP("bulk.recipients.manage") && (
              <TabsTrigger
                value="recipients"
                className="gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium data-[state=active]:bg-primary data-[state=active]:text-primary-foreground sm:text-sm"
              >
                <Users className="size-3.5" /> Recipients &amp; claims
              </TabsTrigger>
            )}
            {canP("bulk.requests.manage") && (
              <TabsTrigger
                value="requests"
                className="gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium data-[state=active]:bg-primary data-[state=active]:text-primary-foreground sm:text-sm"
              >
                <Cpu className="size-3.5" /> NFC &amp; custom plans
              </TabsTrigger>
            )}
            {canP("bulk.settings.manage") && (
              <TabsTrigger
                value="branding"
                className="gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium data-[state=active]:bg-primary data-[state=active]:text-primary-foreground sm:text-sm"
              >
                <Palette className="size-3.5" /> Branding &amp; CTA
              </TabsTrigger>
            )}
          </TabsList>
        </div>

        <TabsContent value="hub" className="mt-0">
          <DistributionHub brand={brand} {...(focus ? { focus } : {})} />
        </TabsContent>

        {/* Overview Tab */}
        <TabsContent value="overview" className="mt-0 space-y-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                label: "Generated",
                value: d.inventory.length,
                sub: `${d.batches.length} batches · ${d.campaigns.length} campaigns`,
                icon: QrCode,
                tone: "text-primary bg-primary/10 border-primary/25",
              },
              {
                label: "Available",
                value: availableCount,
                sub: "Ready for handoff or claiming",
                icon: Layers,
                tone: "text-info bg-info/10 border-info/25",
              },
              {
                label: "Manual handoffs",
                value: handoffCount,
                sub: `${opensCount} recorded link opens`,
                icon: Send,
                tone: "text-warning bg-warning/10 border-warning/25",
              },
              {
                label: "Activated QR codes",
                value: totalAct,
                sub: `${basicAct} Basic · ${smartAct} Smart AI`,
                icon: TrendingUp,
                tone: "text-success bg-success/10 border-success/25",
              },
            ].map((s) => {
              const Icon = s.icon;
              return (
                <Card key={s.label} className="border-border shadow-sm">
                  <CardContent className="flex items-start justify-between gap-3 p-5">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-muted-foreground">{s.label}</p>
                      <p className="mt-1.5 font-display text-3xl font-bold tabular-nums tracking-tight">
                        {s.value}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">{s.sub}</p>
                    </div>
                    <span
                      className={`flex size-10 shrink-0 items-center justify-center rounded-xl border ${s.tone}`}
                    >
                      <Icon className="size-5" />
                    </span>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {/* Conversion Funnel Strip */}
          <Card className="border-border shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <TrendingUp className="size-4 text-primary" /> Acquisition funnel
              </CardTitle>
              <CardDescription className="text-xs">
                End-to-end progression from batch generation to activated businesses.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {[
                { label: "Generated", val: d.inventory.length },
                { label: "Manual handoffs", val: handoffCount },
                { label: "Recorded link opens", val: opensCount },
                { label: "Registration saved", val: regCount },
                { label: "Trials started", val: trialCount },
              ].map((step) => {
                const pct =
                  d.inventory.length > 0 ? Math.round((step.val / d.inventory.length) * 100) : 0;
                return (
                  <div
                    key={step.label}
                    className="rounded-xl border border-border/70 bg-muted/30 p-3.5"
                  >
                    <p className="text-xs text-muted-foreground">{step.label}</p>
                    <p className="mt-1 font-display text-2xl font-bold tabular-nums">{step.val}</p>
                    <Progress value={Math.min(100, pct)} className="mt-2 h-1.5" />
                  </div>
                );
              })}
            </CardContent>
          </Card>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: "Basic activated", value: basicAct, icon: CheckCircle2 },
              { label: "Smart AI activated", value: smartAct, icon: Sparkles },
              { label: "NFC requests", value: nfcReqCount, icon: Cpu },
              { label: "Revoked (kept separately)", value: d.revokedCount, icon: Ban },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Card key={item.label} className="border-border shadow-sm">
                  <CardContent className="flex items-center justify-between gap-2 p-4">
                    <div>
                      <p className="text-xs text-muted-foreground">{item.label}</p>
                      <p className="mt-1 text-xl font-bold tabular-nums">{item.value}</p>
                    </div>
                    <Icon className="size-4 text-muted-foreground" />
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </TabsContent>

        {/* Generate QR Tab */}
        <TabsContent value="generate" className="mt-0">
          <Card className="max-w-3xl border-border shadow-sm">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Plus className="size-5 text-primary" /> Generate a new QR batch
              </CardTitle>
              <CardDescription>
                Create up to 5,000 activation-ready QR codes in one batch with optional campaign
                attribution and expiry.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                className="grid gap-4 sm:grid-cols-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const errs = batchInputErrors(batchPayload());
                  setFormErrors(errs);
                  if (Object.keys(errs).length) return;
                  creation.mutate();
                }}
              >
                <Field
                  label="Campaign name"
                  value={campaign}
                  onChange={(v) => {
                    setCampaign(v);
                    setFormErrors((f) => ({ ...f, campaign: "" }));
                  }}
                  error={formErrors["campaign"]}
                  required
                />
                <Field
                  label="Batch name (optional)"
                  value={batch}
                  onChange={(v) => {
                    setBatch(v);
                    setFormErrors((f) => ({ ...f, batch: "" }));
                  }}
                  error={formErrors["batch"]}
                  hint="Leave empty to name it after the campaign and today's date"
                />
                <div className="sm:col-span-2">
                  <Label htmlFor="bulk-count">Quantity</Label>
                  <Input
                    id="bulk-count"
                    type="number"
                    min="1"
                    max="5000"
                    className="mt-1 max-w-xs"
                    value={quantity}
                    aria-invalid={!!formErrors["quantity"]}
                    onChange={(e) => {
                      setQuantity(e.target.value);
                      setFormErrors((f) => ({ ...f, quantity: "" }));
                    }}
                  />
                  {formErrors["quantity"] && (
                    <p role="alert" className="mt-1 text-sm text-destructive">
                      {formErrors["quantity"]}
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {[10, 50, 100, 500, 1000, 5000].map((n) => (
                      <Button
                        key={n}
                        type="button"
                        size="sm"
                        variant={quantity === String(n) ? "default" : "outline"}
                        onClick={() => setQuantity(String(n))}
                      >
                        {n.toLocaleString()}
                      </Button>
                    ))}
                  </div>
                </div>
                <Field label="Campaign source" value={source} onChange={setSource} />
                <div>
                  <Label htmlFor="bulk-expiry">Invitation expiry</Label>
                  <Input
                    id="bulk-expiry"
                    type="datetime-local"
                    className="mt-1"
                    value={expires}
                    onChange={(e) => setExpires(e.target.value)}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Field label="Internal notes" value={notes} onChange={setNotes} />
                </div>
                <div className="flex flex-wrap items-center gap-3 pt-1 sm:col-span-2">
                  <Button disabled={busy || creation.isPending} type="submit" size="lg">
                    <Plus className="size-4" />{" "}
                    {busy || creation.isPending ? "Generating…" : "Generate batch"}
                  </Button>
                  {progress && (
                    <Badge variant="secondary" role="status" className="px-3 py-1 text-xs">
                      {progress}
                    </Badge>
                  )}
                </div>
              </form>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Inventory Tab */}
        <TabsContent value="inventory" className="mt-0 space-y-4">
          <Card className="border-border shadow-sm">
            <CardContent className="space-y-4 p-4 sm:p-5">
              <BulkPrintColorsPanel />
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted/30 p-3">
                <div className="relative min-w-[200px] flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    className="pl-8"
                    aria-label="Search bulk QR inventory"
                    placeholder="QR ID, status or product"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  />
                </div>
                <select
                  className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                  aria-label="Bulk QR status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  {[
                    "all",
                    "available",
                    "shared",
                    "opened",
                    "registration_started",
                    "activated",
                    "suspended",
                    "recalled",
                  ].map((s) => (
                    <option key={s} value={s}>
                      {s === "all" ? "All statuses" : s.replaceAll("_", " ")}
                    </option>
                  ))}
                </select>
                {selected.size > 0 && (
                  <Badge variant="secondary" className="tabular-nums">
                    {selected.size} selected
                  </Badge>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy || !selected.size}
                  onClick={() => void download("zip", [...selected])}
                >
                  <Download className="size-3.5" /> ZIP
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy || !selected.size}
                  onClick={() => void download("pdf", [...selected])}
                >
                  <Download className="size-3.5" /> A4 PDF
                </Button>
                <MasterQrControl
                  source="bulk"
                  size="sm"
                  ids={[...selected]}
                  linkedCount={rows.filter((r) => selected.has(r.id) && !!r.business_id).length}
                  onDone={() => setSelected(new Set())}
                />
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    csvDownload("bulk-qr-inventory.csv", [
                      ["QR ID", "Status", "Product", "Created"],
                      ...rows.map((r) => [r.qr_id, r.status, r.product, r.created_at]),
                    ])
                  }
                >
                  CSV / Excel
                </Button>
              </div>
              <div className="grid gap-3 rounded-xl border border-dashed border-border p-3 sm:grid-cols-2">
                <Field label="Recipient name" value={name} onChange={setName} />
                <Field label="Recipient mobile / email" value={contact} onChange={setContact} />
              </div>
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="p-3">
                        <Checkbox
                          aria-label="Select all bulk QR codes"
                          checked={rows.length > 0 && rows.every((r) => selected.has(r.id))}
                          onCheckedChange={(v) =>
                            setSelected(v ? new Set(rows.map((r) => r.id)) : new Set())
                          }
                        />
                      </th>
                      <th className="p-3">QR ID</th>
                      <th className="p-3">State</th>
                      <th className="p-3">Product</th>
                      <th className="p-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {rows.slice(0, 500).map((r) => (
                      <tr key={r.id} className="transition-colors hover:bg-muted/30">
                        <td className="p-3">
                          <Checkbox
                            aria-label={`Select ${r.qr_id}`}
                            checked={selected.has(r.id)}
                            onCheckedChange={(v) =>
                              setSelected((old) => {
                                const n = new Set(old);
                                if (v) n.add(r.id);
                                else n.delete(r.id);
                                return n;
                              })
                            }
                          />
                        </td>
                        <td className="p-3 font-mono text-xs font-medium">{r.qr_id}</td>
                        <td className="p-3">
                          <StateBadge state={r.status} />
                        </td>
                        <td className="p-3 text-xs capitalize text-muted-foreground">
                          {r.product ?? "Unassigned"}
                        </td>
                        <td className="p-3">
                          <div className="flex flex-wrap justify-end gap-1">
                            <Button
                              variant="outline"
                              size="icon"
                              className="size-8"
                              aria-label={`Copy activation ${r.qr_id}`}
                              onClick={() => void share(r.id, "copy")}
                            >
                              <Copy className="size-3.5" />
                            </Button>
                            <Button
                              variant="outline"
                              size="icon"
                              className="size-8"
                              aria-label={`WhatsApp activation ${r.qr_id}`}
                              onClick={() => void share(r.id, "whatsapp")}
                            >
                              <MessageCircle className="size-3.5" />
                            </Button>
                            <Button
                              variant="outline"
                              size="icon"
                              className="size-8"
                              aria-label={`Download activation ${r.qr_id}`}
                              disabled={busy}
                              onClick={() => void download("png", [r.id])}
                            >
                              <Download className="size-3.5" />
                            </Button>
                            {r.business_id && (
                              <>
                                <Button
                                  variant="outline"
                                  size="icon"
                                  className="size-8"
                                  aria-label={`Issue management link ${r.qr_id}`}
                                  title="Issue a new private management link (recovery)"
                                  onClick={() => void issueLink(r.id, r.qr_id)}
                                >
                                  <KeyRound className="size-3.5" />
                                </Button>
                                <Button
                                  variant="outline"
                                  size="icon"
                                  className="size-8"
                                  aria-label={`Switch off management links ${r.qr_id}`}
                                  title={`Active management links: ${d.manageLinks.filter((l) => l.inventory_id === r.id && !l.revoked_at && Date.parse(l.expires_at) > Date.now()).length}`}
                                  onClick={() => {
                                    if (
                                      window.confirm(
                                        "Switch off every management link for this QR?",
                                      )
                                    )
                                      void revokeLinks(r.id);
                                  }}
                                >
                                  <ShieldOff className="size-3.5" />
                                </Button>
                              </>
                            )}
                            {canP("bulk.revoke") && !r.business_id && (
                              <Button
                                variant="outline"
                                size="icon"
                                className="size-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                                aria-label={`Revoke ${r.qr_id}`}
                                onClick={() => {
                                  const reason = window.prompt(
                                    `Revoke ${r.qr_id}? Its activation link stops working and it moves to Revoked & Recalled. Enter the reason (required):`,
                                  );
                                  if (reason && reason.trim().length >= 3)
                                    void action({
                                      kind: "inventory",
                                      ids: [r.id],
                                      status: "revoked",
                                      reason: reason.trim(),
                                    });
                                  else if (reason !== null)
                                    toast.error("Enter a reason of at least 3 characters");
                                }}
                              >
                                <Ban className="size-3.5" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Campaigns & Batches Tab */}
        <TabsContent value="campaigns" className="mt-0 grid gap-4 lg:grid-cols-2">
          <Card className="border-border shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Megaphone className="size-4 text-primary" /> Campaigns
              </CardTitle>
            </CardHeader>
            <CardContent className="divide-y divide-border/60">
              {d.campaigns.length === 0 ? (
                <p className="py-4 text-sm text-muted-foreground">No campaigns created yet.</p>
              ) : (
                d.campaigns.map((c) => (
                  <div
                    key={c.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div>
                      <p className="font-semibold">{c.name}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <StateBadge state={c.status} />
                        {c.source && <span>{c.source}</span>}
                        <span>
                          {c.expires_at ? new Date(c.expires_at).toLocaleDateString() : "No expiry"}
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          void action({
                            kind: "campaign",
                            id: c.id,
                            status: c.status === "active" ? "paused" : "active",
                          })
                        }
                      >
                        {c.status === "active" ? (
                          <Pause className="size-3.5" />
                        ) : (
                          <Play className="size-3.5" />
                        )}{" "}
                        {c.status === "active" ? "Pause" : "Resume"}
                      </Button>
                      {isMaster && (
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={busy}
                          onClick={async () => {
                            const reason = window.prompt(
                              `Permanently delete campaign "${c.name}" along with its batches and QR codes? Lead & audit history will be kept. Enter reason (optional):`,
                              "Deleted by Master Admin",
                            );
                            if (reason === null) return;
                            setBusy(true);
                            try {
                              const r = await delCampaign({ data: { id: c.id, reason: reason.trim() || "Deleted by Master Admin" } });
                              toast.success(`Campaign deleted (${r.deletedBatches} batch(es), ${r.deletedQrs} QR(s) retired).`);
                              await refresh();
                            } catch (e) {
                              toast.error(e instanceof Error ? e.message : "Could not delete campaign");
                            } finally {
                              setBusy(false);
                            }
                          }}
                        >
                          <Trash2 className="size-3.5" /> Delete
                        </Button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card className="border-border shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Layers className="size-4 text-primary" /> Batches
              </CardTitle>
            </CardHeader>
            <CardContent className="divide-y divide-border/60">
              {d.batches.length === 0 ? (
                <p className="py-4 text-sm text-muted-foreground">No batches generated yet.</p>
              ) : (
                d.batches.map((b) => {
                  const n = d.inventory.filter((r) => r.batch_id === b.id).length;
                  const pct = b.quantity > 0 ? Math.min(100, Math.round((n / b.quantity) * 100)) : 0;
                  return (
                    <div key={b.id} className="space-y-2 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">{b.name}</span>
                        <span className="text-xs font-semibold tabular-nums text-muted-foreground">
                          {n} / {b.quantity} ({pct}%)
                        </span>
                      </div>
                      <Progress value={pct} className="h-1.5" />
                      <div className="flex flex-wrap gap-1.5">
                        {n < b.quantity && (
                          <Button
                            size="sm"
                            disabled={busy}
                            variant="outline"
                            onClick={() => void continueBatch(b.id)}
                          >
                            <RotateCcw className="size-3.5" /> Resume generation
                          </Button>
                        )}
                        <MasterQrControl
                          source="bulk_batch"
                          ids={[b.id]}
                          linkedCount={d.inventory.filter((r) => r.batch_id === b.id && !!r.business_id).length}
                          label="Master control"
                        />
                        {isMaster && (
                          <Button
                            size="sm"
                            variant="destructive"
                            disabled={busy}
                            onClick={async () => {
                              const reason = window.prompt(
                                `Permanently delete batch "${b.name}" and its QR codes? Lead & audit history will be kept. Enter reason (optional):`,
                                "Deleted by Master Admin",
                              );
                              if (reason === null) return;
                              setBusy(true);
                              try {
                                await delBatch({ data: { id: b.id, reason: reason.trim() || "Deleted by Master Admin" } });
                                toast.success(`Batch "${b.name}" deleted.`);
                                await refresh();
                              } catch (e) {
                                toast.error(e instanceof Error ? e.message : "Could not delete batch");
                              } finally {
                                setBusy(false);
                              }
                            }}
                          >
                            <Trash2 className="size-3.5" /> Delete
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
              {progress && (
                <p role="status" className="pt-2 text-xs text-muted-foreground">
                  {progress}
                </p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Recipients Tab */}
        <TabsContent value="recipients" className="mt-0 space-y-4">
          <Card className="border-border shadow-sm">
            <CardHeader className="flex flex-wrap items-center justify-between gap-2 pb-2 sm:flex-row">
              <CardTitle className="flex items-center gap-2 text-base">
                <Users className="size-4 text-primary" /> Distribution &amp; claims
              </CardTitle>
              <Button
                variant="outline"
                size="sm"
                disabled={!selected.size || busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const set = await linkSet([...selected]);
                    csvDownload("activation-distribution.csv", [
                      ["QR ID", "Activation link", "Message"],
                      ...set.map((r) => [r.qrId, r.url, invitationMessage(r.url, brand)]),
                    ]);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <Download className="size-3.5" /> Export selected activation messages
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              <ContactImport
                available={d.inventory.filter(
                  (r) =>
                    !r.deleted_at &&
                    !r.business_id &&
                    ["available", "shared", "opened"].includes(r.status) &&
                    !d.recipients.some((c) => c.qr_id === r.id),
                )}
                onDone={() => void refresh()}
              />
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full min-w-[700px] text-left text-sm">
                  <thead className="bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="p-3">Recipient</th>
                      <th className="p-3">QR ID</th>
                      <th className="p-3">Channel</th>
                      <th className="p-3">Registration</th>
                      <th className="p-3">Product</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {d.recipients.map((r) => {
                      const inv = d.inventory.find((qr) => qr.id === r.qr_id);
                      return (
                        <tr key={r.id} className="hover:bg-muted/30">
                          <td className="p-3 font-medium">
                            {r.name} ·{" "}
                            <span className="font-normal text-muted-foreground">{r.contact}</span>
                          </td>
                          <td className="p-3 font-mono text-xs">{inv?.qr_id}</td>
                          <td className="p-3 text-xs capitalize">
                            {r.channel} · Manual handoff
                          </td>
                          <td className="p-3">
                            {inv?.status ? <StateBadge state={inv.status} /> : "—"}
                          </td>
                          <td className="p-3 text-xs capitalize text-muted-foreground">
                            {inv?.product ?? "Not selected"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          <Card className="border-border shadow-sm">
            <CardHeader className="flex flex-col gap-2 pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base">Activity history</CardTitle>
              {isMaster && d.events.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={async () => {
                      if (!window.confirm("Clear bulk QR event history older than 30 days?")) return;
                      setBusy(true);
                      try {
                        const r = await clearEvents({ data: { mode: "older_than_30d" } });
                        toast.success(`Cleared ${r.deleted} old event(s).`);
                        await refresh();
                      } catch (e) {
                        toast.error(e instanceof Error ? e.message : "Could not clear history");
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    <Trash2 className="size-3.5" /> Clear older (30d)
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={busy}
                    onClick={async () => {
                      if (!window.confirm("Permanently clear ALL bulk QR event history? QR codes and leads are kept.")) return;
                      setBusy(true);
                      try {
                        const r = await clearEvents({ data: { mode: "all" } });
                        toast.success(`Cleared ${r.deleted} event(s).`);
                        await refresh();
                      } catch (e) {
                        toast.error(e instanceof Error ? e.message : "Could not clear history");
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    <Trash2 className="size-3.5" /> Clear all
                  </Button>
                </div>
              )}
              </div>
              {isMaster && (
                <LogRetentionControl logKey="bulk_qr_events" label="Bulk QR Activity & Scan Events" onCleared={() => void refresh()} />
              )}
            </CardHeader>
            <CardContent>
              <ul className="divide-y divide-border/60 text-sm">
                {d.events.slice(0, 100).map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      <span className="font-mono text-xs font-semibold">
                        {d.inventory.find((r) => r.id === e.qr_id)?.qr_id}
                      </span>{" "}
                      · <span className="capitalize">{e.event.replaceAll("_", " ")}</span>
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {new Date(e.created_at).toLocaleString()}
                    </span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </TabsContent>

        {/* NFC & Custom Plans Tab */}
        <TabsContent value="requests" className="mt-0">
          <Card className="border-border shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Cpu className="size-4 text-primary" /> NFC &amp; custom plan requests
              </CardTitle>
            </CardHeader>
            <CardContent>
              {d.requests.length ? (
                <div className="divide-y divide-border/60">
                  {d.requests.map((r) => (
                    <div
                      className="flex flex-wrap items-center justify-between gap-3 py-3"
                      key={r.id}
                    >
                      <div>
                        <p className="font-semibold">
                          {r.kind === "nfc" ? "NFC card" : "Custom plan"} ·{" "}
                          <Badge variant="outline" className="ml-1 tabular-nums">
                            Qty {r.quantity}
                          </Badge>
                        </p>
                        {r.note && <p className="mt-0.5 text-sm text-muted-foreground">{r.note}</p>}
                      </div>
                      <select
                        aria-label={`Request status ${r.id}`}
                        className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                        value={r.status}
                        onChange={(e) =>
                          void action({
                            kind: "request",
                            id: r.id,
                            status: e.target.value as "contacted",
                          })
                        }
                      >
                        {["requested", "contacted", "quoted", "fulfilled", "cancelled"].map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="py-4 text-sm text-muted-foreground">No NFC or custom plan requests.</p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Branding Tab */}
        <TabsContent value="branding" className="mt-0">
          <Card className="max-w-3xl border-border shadow-sm">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Palette className="size-4 text-primary" /> Platform Branding &amp; CTA
              </CardTitle>
              <CardDescription>
                Platform name, support number, and attribution are set once in Admin → Brand and
                applied to every customer activation page.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <BrandSettings
                key={`${d.settings.version}-${brand.version}`}
                brand={brand}
                manageDays={d.settings.manage_days}
                onSave={(data) => void action(data)}
              />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  error,
  hint,
  required,
  maxLength = 100,
}: {
  label: string;
  value: string;
  onChange: (s: string) => void;
  error?: string | undefined;
  hint?: string;
  required?: boolean;
  maxLength?: number;
}) {
  const id = `bulk-${label.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        className="mt-1"
        value={value}
        required={required}
        maxLength={maxLength}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-err` : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {error ? (
        <p id={`${id}-err`} role="alert" className="mt-1 text-sm text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

function BrandSettings({
  brand,
  manageDays,
  onSave,
}: {
  brand: BulkBrand;
  manageDays: number;
  onSave: (d: { kind: "settings"; logo: string; trialDays: number; manageDays: number }) => void;
}) {
  const [b, setB] = useState({
    kind: "settings" as const,
    logo: brand.logo,
    trialDays: brand.trialDays,
    manageDays,
  });
  useEffect(() => {
    setB({
      kind: "settings",
      logo: brand.logo,
      trialDays: brand.trialDays,
      manageDays,
    });
  }, [brand.logo, brand.trialDays, manageDays]);
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(b);
      }}
    >
      <div className="rounded-xl border border-border/70 bg-muted/30 p-3 text-sm text-muted-foreground sm:col-span-2">
        Active brand: <strong className="text-foreground">{brand.name}</strong> · {brand.cta} ·{" "}
        {brand.attribution} <Badge variant="outline">v{brand.version}</Badge>
      </div>
      <div className="sm:col-span-2">
        <Field label="Logo URL (https://)" value={b.logo} maxLength={2000} onChange={(v) => setB({ ...b, logo: v })} />
      </div>
      <div>
        <Label htmlFor="bulk-trial">Eligible trial days (0 disables trials)</Label>
        <Input
          id="bulk-trial"
          className="mt-1"
          type="number"
          min="0"
          max="90"
          value={b.trialDays}
          onChange={(e) => setB({ ...b, trialDays: Number(e.target.value) })}
        />
      </div>
      <div>
        <Label htmlFor="bulk-manage-days">Management link validity (days)</Label>
        <Input
          id="bulk-manage-days"
          className="mt-1"
          type="number"
          min="7"
          max="730"
          value={b.manageDays}
          onChange={(e) => setB({ ...b, manageDays: Number(e.target.value) })}
        />
      </div>
      <div className="sm:col-span-2">
        <Button type="submit">Save QR settings</Button>
      </div>
    </form>
  );
}
