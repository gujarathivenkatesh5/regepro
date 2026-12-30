// Master Admin ONLY: Universal Advertising Pixel, CAPI & Marketing Attribution Control Tower.
// Never accessible to business owners, staff, or delegated non-master admins.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Download,
  Globe,
  Info,
  Loader2,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { downloadCsvFile } from "@/lib/csv-tools";
import { emitLiveSync } from "@/lib/live-sync";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { LogRetentionControl } from "./LogRetentionControl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { SectionCard, Stat } from "@/components/manage/shared";
import { StatusBadge } from "@/components/ops/common";
import {
  AD_PLATFORM_SPECS,
  CONSENT_MODES,
  EXCLUDED_LEGACY_DOMAIN,
  PRIMARY_TRACKED_DOMAIN,
  type AdPlatform,
  type ConsentMode,
} from "@/lib/ad-tracking-rules";
import {
  adAdminOverview,
  purgeOldAdEvents,
  retryAdDelivery,
  runMetaInsightsSync,
  saveAdPlatformConfig,
  saveAdTrackingSettings,
  testAdPlatformConnection,
  verifyPrimaryDomainInstall,
} from "@/lib/ad-tracking-admin.functions";
import { clearAdDeliveryLogs } from "@/lib/admin-cleanup.functions";
import { formatInr } from "@/lib/billing-rules";

type IntegrationView = {
  platform: AdPlatform;
  displayName: string;
  enabled: boolean;
  browserEnabled: boolean;
  serverEnabled: boolean;
  pixelId: string;
  conversionId: string;
  adAccountId: string;
  testEventCode: string;
  eventMap: Record<string, string>;
  endpointUrl: string;
  hasSecret: boolean;
  secretLast4: string | null;
  status: string;
  lastTestedAt: string | null;
  lastTestOk: boolean | null;
  lastTestError: string | null;
  lastEventAt: string | null;
  notes: string;
};

export function AdTrackingAdminPanel() {
  const qc = useQueryClient();
  const overviewFn = useServerFn(adAdminOverview);
  const saveCfgFn = useServerFn(saveAdPlatformConfig);
  const testFn = useServerFn(testAdPlatformConnection);
  const saveSettingsFn = useServerFn(saveAdTrackingSettings);
  const retryFn = useServerFn(retryAdDelivery);
  const syncMetaFn = useServerFn(runMetaInsightsSync);
  const purgeFn = useServerFn(purgeOldAdEvents);
  const clearDeliveryFn = useServerFn(clearAdDeliveryLogs);
  const verifyDomFn = useServerFn(verifyPrimaryDomainInstall);

  const [days, setDays] = useState(30);
  const [platformFilter, setPlatformFilter] = useState("");
  const [campaignFilter, setCampaignFilter] = useState("");
  const [editing, setEditing] = useState<AdPlatform | null>(null);
  const [draft, setDraft] = useState<{
    enabled: boolean;
    browserEnabled: boolean;
    serverEnabled: boolean;
    pixelId: string;
    conversionId: string;
    adAccountId: string;
    testEventCode: string;
    endpointUrl: string;
    secretToken: string;
    eventMapJson: string;
    notes: string;
  } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [verifyMsg, setVerifyMsg] = useState<string | null>(null);
  const [live, setLive] = useState(true);

  const q = useQuery({
    queryKey: ["ad-admin-overview", days, platformFilter, campaignFilter],
    queryFn: () =>
      overviewFn({ data: { days, platform: platformFilter, campaign: campaignFilter } }),
    refetchInterval: live ? 8000 : false,
  });

  const [domainText, setDomainText] = useState<string | null>(null);
  const [trackingOn, setTrackingOn] = useState<boolean | null>(null);
  const [consentMode, setConsentMode] = useState<ConsentMode | null>(null);
  const [attrDays, setAttrDays] = useState<string | null>(null);
  const [retDays, setRetDays] = useState<string | null>(null);

  const data = q.data;
  const reload = () => {
    emitLiveSync({ domains: ["logs", "admin"] });
    void qc.invalidateQueries({ queryKey: ["ad-admin-overview"] });
    void qc.invalidateQueries({ queryKey: ["log-retention-single", "ad_event_deliveries"] });
    void qc.invalidateQueries({ queryKey: ["log-retention-single", "ad_conversion_events"] });
  };

  function startEdit(row: IntegrationView) {
    setEditing(row.platform);
    setDraft({
      enabled: row.enabled,
      browserEnabled: row.browserEnabled,
      serverEnabled: row.serverEnabled,
      pixelId: row.pixelId,
      conversionId: row.conversionId,
      adAccountId: row.adAccountId,
      testEventCode: row.testEventCode,
      endpointUrl: row.endpointUrl,
      secretToken: "",
      eventMapJson: JSON.stringify(row.eventMap ?? {}, null, 2),
      notes: row.notes,
    });
  }

  async function savePlatform() {
    if (!editing || !draft) return;
    const parsedMap: Record<string, string> = {};
    try {
      const obj = JSON.parse(draft.eventMapJson || "{}");
      if (obj && typeof obj === "object" && !Array.isArray(obj)) {
        for (const [k, v] of Object.entries(obj)) {
          if (typeof v === "string") parsedMap[k] = v;
        }
      }
    } catch {
      toast.error("Event Map must be valid JSON object.");
      return;
    }
    setBusy(`save:${editing}`);
    try {
      await saveCfgFn({
        data: {
          platform: editing,
          enabled: draft.enabled,
          browserEnabled: draft.browserEnabled,
          serverEnabled: draft.serverEnabled,
          pixelId: draft.pixelId,
          conversionId: draft.conversionId,
          adAccountId: draft.adAccountId,
          testEventCode: draft.testEventCode,
          endpointUrl: draft.endpointUrl,
          ...(draft.secretToken.trim() ? { secretToken: draft.secretToken.trim() } : {}),
          eventMap: parsedMap,
          notes: draft.notes,
        },
      });
      toast.success(`${AD_PLATFORM_SPECS[editing].name} saved.`);
      setEditing(null);
      setDraft(null);
      reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save platform.");
    } finally {
      setBusy(null);
    }
  }

  async function runTest(platform: AdPlatform) {
    setBusy(`test:${platform}`);
    try {
      const r = await testFn({ data: { platform } });
      if (r.ok) toast.success(`${AD_PLATFORM_SPECS[platform].name} test delivered (HTTP ${r.httpStatus ?? 200}).`);
      else toast.error(r.errorMessage || `Test delivery status: ${r.status}`);
      reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Test delivery failed.");
    } finally {
      setBusy(null);
    }
  }

  async function saveSettings() {
    if (!data) return;
    const domains = (domainText ?? data.settings.allowed_domains.join(", "))
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    setBusy("settings");
    try {
      await saveSettingsFn({
        data: {
          allowedDomains: domains,
          trackingEnabled: trackingOn ?? data.settings.tracking_enabled,
          consentMode: consentMode ?? data.settings.consent_mode,
          attributionWindowDays: Number(attrDays ?? data.settings.attribution_window_days) || 30,
          eventRetentionDays: Number(retDays ?? data.settings.event_retention_days) || 180,
        },
      });
      toast.success("Tracking domain & privacy settings saved.");
      setDomainText(null);
      reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save settings.");
    } finally {
      setBusy(null);
    }
  }

  if (q.isLoading && !data) {
    return (
      <div className="grid h-48 place-items-center">
        <Loader2 className="animate-spin text-primary" />
      </div>
    );
  }
  if (q.error || !data) {
    return (
      <SectionCard title="Ad Pixels & Tracking">
        <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
          <span>{q.error instanceof Error ? q.error.message : "Master Admin access required."}</span>
          <Button size="sm" variant="outline" onClick={() => void q.refetch()}>Retry</Button>
        </div>
      </SectionCard>
    );
  }

  const f = data.funnel;

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <SectionCard
        title="Universal Advertising Pixel, CAPI & Attribution"
        description={`Master Admin only · Active domain: https://${PRIMARY_TRACKED_DOMAIN} (${EXCLUDED_LEGACY_DOMAIN} excluded) · Server-verified revenue only.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Date range"
              className="h-8 rounded-md border border-input bg-background px-2 text-xs"
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
            >
              <option value={7}>Last 7 days</option>
              <option value={30}>Last 30 days</option>
              <option value={90}>Last 90 days</option>
              <option value={365}>Last 365 days</option>
            </select>
            <Button size="sm" variant="glass" onClick={reload} disabled={q.isFetching}>
              <RefreshCw className={q.isFetching ? "animate-spin" : ""} /> Refresh
            </Button>
          </div>
        }
      >
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge variant="outline" className="gap-1">
            <Globe className="size-3" /> Domain: {data.settings.allowed_domains.join(", ")}
          </Badge>
          <Badge variant="outline" className="gap-1">
            <ShieldCheck className="size-3" /> Consent: {data.settings.consent_mode}
          </Badge>
          <Button
            size="sm"
            variant="outline"
            disabled={busy === "verify"}
            onClick={async () => {
              setBusy("verify");
              try {
                const r = await verifyDomFn();
                setVerifyMsg(r.message);
                if (r.ok) toast.success(r.message);
                else toast.error(r.message);
              } finally {
                setBusy(null);
              }
            }}
          >
            {busy === "verify" ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Verify Domain
          </Button>
          {verifyMsg && <span className="text-muted-foreground">{verifyMsg}</span>}
        </div>
      </SectionCard>

      <Tabs defaultValue="overview" className="grid min-w-0 grid-cols-1 gap-4">
        <TabsList className="flex h-auto flex-wrap justify-start gap-1">
          <TabsTrigger value="overview"><BarChart3 className="mr-1.5 size-3.5" />Overview &amp; Funnel</TabsTrigger>
          <TabsTrigger value="pixels">Pixel Installation Manager</TabsTrigger>
          <TabsTrigger value="attribution">Attribution &amp; Journey</TabsTrigger>
          <TabsTrigger value="campaigns">Campaign Performance</TabsTrigger>
          <TabsTrigger value="diagnostics"><Activity className="mr-1.5 size-3.5" />Diagnostics ({data.diagnostics.length})</TabsTrigger>
          <TabsTrigger value="settings">Domain &amp; Privacy</TabsTrigger>
        </TabsList>

        {/* 1. Overview & Funnel */}
        <TabsContent value="overview" className="grid min-w-0 grid-cols-1 gap-4">
          <div className="flex flex-wrap gap-2">
            <Input
              placeholder="Filter platform (e.g. meta, google_ads)"
              value={platformFilter}
              onChange={(e) => setPlatformFilter(e.target.value)}
              className="max-w-xs"
            />
            <Input
              placeholder="Filter UTM campaign"
              value={campaignFilter}
              onChange={(e) => setCampaignFilter(e.target.value)}
              className="max-w-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Tracked Visitors" value={f.visitors} hint={`${f.pricingViews} pricing views`} />
            <Stat label="Leads & Enquiries" value={f.leads} hint={`${f.rates.visitorToLead}% of visitors`} />
            <Stat label="Registrations" value={f.registrations} hint={`${f.rates.leadToRegistration}% of leads`} />
            <Stat label="Trials Started" value={f.trials} hint={`${f.rates.registrationToTrial}% of signups`} />
            <Stat label="Checkouts Started" value={f.checkouts} />
            <Stat label="Verified Paid Orders" value={f.paidPurchases} hint={`${f.upgrades} upgrades · ${f.subscriptions} subs`} />
            <Stat label="Verified Revenue" value={formatInr(f.verifiedRevenuePaise)} hint="From Razorpay confirmation" />
            <Stat
              label="Paid vs Unattributed"
              value={formatInr(f.paidRevenuePaise)}
              hint={`${formatInr(f.unattributedRevenuePaise)} unattributed/direct`}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <SectionCard title="Revenue & Conversions by Platform">
            <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
                <table className="w-full min-w-[420px] text-left text-xs tabular-nums">
                  <thead className="border-b border-border text-muted-foreground">
                    <tr><th className="py-2">Platform</th><th>Events</th><th>Purchases</th><th>Verified Revenue</th></tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {data.platforms.map((p) => (
                      <tr key={p.platform}>
                        <td className="py-2 font-medium">{p.platform}</td>
                        <td>{p.events}</td>
                        <td>{p.purchases}</td>
                        <td>{formatInr(p.revenuePaise)}</td>
                      </tr>
                    ))}
                    {data.platforms.length === 0 && (
                      <tr><td colSpan={4} className="py-4 text-center text-muted-foreground">No tracked events yet in this range.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </SectionCard>

            <SectionCard title="Traffic Channels">
            <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
                <table className="w-full min-w-[360px] text-left text-xs tabular-nums">
                  <thead className="border-b border-border text-muted-foreground">
                    <tr><th className="py-2">Channel</th><th>Events</th><th>Verified Revenue</th></tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {data.channels.map((c) => (
                      <tr key={c.channel}>
                        <td className="py-2 font-medium capitalize">{c.channel}</td>
                        <td>{c.events}</td>
                        <td>{formatInr(c.revenuePaise)}</td>
                      </tr>
                    ))}
                    {data.channels.length === 0 && (
                      <tr><td colSpan={3} className="py-4 text-center text-muted-foreground">No traffic recorded yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          </div>
        </TabsContent>

        {/* 2. Pixel Installation Manager */}
        <TabsContent value="pixels" className="grid min-w-0 grid-cols-1 gap-4">
          <div className="grid gap-3 md:grid-cols-2">
            {data.integrations.map((row) => {
              const spec = AD_PLATFORM_SPECS[row.platform];
              const isEditing = editing === row.platform && draft;
              return (
                <SectionCard
                  key={row.platform}
                  title={spec.name}
                  description={spec.docsNote}
                  actions={
                    <StatusBadge
                      value={
                        row.status === "verified"
                          ? "active"
                          : row.status === "error"
                            ? "failed"
                            : "pending"
                      }
                      label={
                        row.status === "pending_setup"
                          ? "Pending Setup"
                          : row.status === "verified"
                            ? "Verified"
                            : row.status === "error"
                              ? "Error"
                              : "Configured"
                      }
                    />
                  }
                >
                  <div className="grid gap-2 text-xs">
                    <div className="flex flex-wrap gap-2 text-muted-foreground">
                      <span>Browser: <b className="text-foreground">{row.browserEnabled && spec.browserSupported ? "On" : "Off"}</b></span>
                      <span>Server CAPI: <b className="text-foreground">{row.serverEnabled && spec.serverApiSupported ? "On" : spec.serverApiSupported ? "Off" : "Not supported"}</b></span>
                      <span>Pixel ID: <b className="font-mono text-foreground">{row.pixelId || "Not set"}</b></span>
                      <span>Secret: <b className="font-mono text-foreground">{row.hasSecret ? `••••${row.secretLast4 ?? "set"}` : "Not set"}</b></span>
                    </div>
                    {row.lastTestError && (
                      <p className="rounded-lg border border-destructive/30 bg-destructive/10 p-2 text-destructive">
                        Last test error: {row.lastTestError}
                      </p>
                    )}
                    <div className="mt-1 flex flex-wrap gap-2">
                      <Button size="sm" variant={isEditing ? "secondary" : "outline"} onClick={() => (isEditing ? setEditing(null) : startEdit(row))}>
                        {isEditing ? "Close" : "Configure"}
                      </Button>
                      {spec.serverApiSupported && (
                        <Button
                          size="sm"
                          variant="glass"
                          disabled={busy === `test:${row.platform}` || !row.enabled || !row.serverEnabled}
                          onClick={() => void runTest(row.platform)}
                        >
                          {busy === `test:${row.platform}` ? <Loader2 className="animate-spin" /> : null} Test Delivery
                        </Button>
                      )}
                    </div>

                    {isEditing && draft && (
                      <div className="mt-3 grid gap-3 rounded-xl border border-border bg-secondary/20 p-3">
                        <div className="flex flex-wrap gap-4">
                          <label className="flex items-center gap-2"><Switch checked={draft.enabled} onCheckedChange={(v) => setDraft({ ...draft, enabled: v })} /> Enabled</label>
                          {spec.browserSupported && (
                            <label className="flex items-center gap-2"><Switch checked={draft.browserEnabled} onCheckedChange={(v) => setDraft({ ...draft, browserEnabled: v })} /> Browser Pixel</label>
                          )}
                          {spec.serverApiSupported && (
                            <label className="flex items-center gap-2"><Switch checked={draft.serverEnabled} onCheckedChange={(v) => setDraft({ ...draft, serverEnabled: v })} /> Server API</label>
                          )}
                        </div>
                        <div className="grid gap-1.5">
                          <Label>{spec.pixelLabel}</Label>
                          <Input placeholder={spec.pixelPlaceholder} value={draft.pixelId} onChange={(e) => setDraft({ ...draft, pixelId: e.target.value })} />
                        </div>
                        <div className="grid gap-1.5">
                          <Label>{spec.conversionLabel}</Label>
                          <Input placeholder={spec.conversionPlaceholder} value={draft.conversionId} onChange={(e) => setDraft({ ...draft, conversionId: e.target.value })} />
                        </div>
                        {spec.adAccountLabel && (
                          <div className="grid gap-1.5">
                            <Label>{spec.adAccountLabel}</Label>
                            <Input placeholder="act_1234567890" value={draft.adAccountId} onChange={(e) => setDraft({ ...draft, adAccountId: e.target.value })} />
                          </div>
                        )}
                        {row.platform === "custom" && (
                          <div className="grid gap-1.5">
                            <Label>Custom HTTPS Endpoint URL</Label>
                            <Input placeholder="https://example.com/conversions" value={draft.endpointUrl} onChange={(e) => setDraft({ ...draft, endpointUrl: e.target.value })} />
                          </div>
                        )}
                        <div className="grid gap-1.5">
                          <Label>{spec.secretLabel} {row.hasSecret ? `(saved ••••${row.secretLast4})` : ""}</Label>
                          <Input type="password" placeholder="Leave blank to keep saved secret (AES-GCM encrypted)" value={draft.secretToken} onChange={(e) => setDraft({ ...draft, secretToken: e.target.value })} />
                        </div>
                        {spec.serverApiSupported && (
                          <div className="grid gap-1.5">
                            <Label>Test Event Code (optional)</Label>
                            <Input placeholder="e.g. TEST12345" value={draft.testEventCode} onChange={(e) => setDraft({ ...draft, testEventCode: e.target.value })} />
                          </div>
                        )}
                        <div className="grid gap-1.5">
                          <Label>Event Map JSON (optional overrides)</Label>
                          <Textarea rows={3} className="font-mono text-xs" value={draft.eventMapJson} onChange={(e) => setDraft({ ...draft, eventMapJson: e.target.value })} />
                        </div>
                        <details className="rounded-lg border border-border bg-background/60 p-2">
                          <summary className="cursor-pointer font-medium">Setup Instructions</summary>
                          <ol className="mt-2 list-decimal space-y-1 pl-4 text-muted-foreground">
                            {spec.setupSteps.map((s) => <li key={s}>{s}</li>)}
                          </ol>
                        </details>
                        <div className="flex gap-2">
                          <Button size="sm" variant="hero" disabled={busy === `save:${row.platform}`} onClick={() => void savePlatform()}>
                            {busy === `save:${row.platform}` ? <Loader2 className="animate-spin" /> : null} Save Configuration
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                        </div>
                      </div>
                    )}
                  </div>
                </SectionCard>
              );
            })}
          </div>
        </TabsContent>

        {/* 3. Attribution & Journey */}
        <TabsContent value="attribution" className="grid min-w-0 grid-cols-1 gap-4">
          <SectionCard title="Campaign Attribution Breakdown">
            <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
              <table className="w-full min-w-[640px] text-left text-xs tabular-nums">
                <thead className="border-b border-border text-muted-foreground">
                  <tr><th className="py-2">UTM Source</th><th>Campaign</th><th>Events</th><th>Leads</th><th>Registrations</th><th>Paid</th><th>Revenue</th></tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.campaigns.map((c) => (
                    <tr key={`${c.source}|${c.campaign}`}>
                      <td className="py-2 font-medium">{c.source}</td>
                      <td>{c.campaign}</td>
                      <td>{c.events}</td>
                      <td>{c.leads}</td>
                      <td>{c.registrations}</td>
                      <td>{c.purchases}</td>
                      <td>{formatInr(c.revenuePaise)}</td>
                    </tr>
                  ))}
                  {data.campaigns.length === 0 && (
                    <tr><td colSpan={7} className="py-4 text-center text-muted-foreground">No UTM-attributed campaigns recorded yet.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </TabsContent>

        {/* 4. Campaign Performance */}
        <TabsContent value="campaigns" className="grid min-w-0 grid-cols-1 gap-4">
          <SectionCard
            title="Official Ad Account Campaign Performance"
            description="Spend, impressions, reach, clicks, CPC, CPM, CTR, CPA & ROAS are displayed ONLY when imported from an authorized advertising account API."
            actions={
              <Button
                size="sm"
                variant="hero"
                disabled={busy === "meta-sync"}
                onClick={async () => {
                  setBusy("meta-sync");
                  try {
                    const r = await syncMetaFn({ data: { days: Math.min(90, days) } });
                    toast.success(`Synced ${r.syncedRows} Meta campaign row(s).`);
                    reload();
                  } catch (e) {
                    toast.error(e instanceof Error ? e.message : "Could not sync Meta insights.");
                  } finally {
                    setBusy(null);
                  }
                }}
              >
                {busy === "meta-sync" ? <Loader2 className="animate-spin" /> : <RefreshCw />} Sync Meta Insights
              </Button>
            }
          >
            <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
              <table className="w-full min-w-[780px] text-left text-xs tabular-nums">
                <thead className="border-b border-border text-muted-foreground">
                  <tr>
                    <th className="py-2">Date</th><th>Platform</th><th>Campaign</th><th>Impr.</th><th>Clicks</th>
                    <th>Spend</th><th>CTR</th><th>CPC</th><th>Leads</th><th>Purchases</th><th>CPA</th><th>ROAS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.campaignMetrics.map((m, idx) => {
                    const kpis = m["kpis"] as Record<string, number | null>;
                    return (
                      <tr key={idx}>
                        <td className="py-2 whitespace-nowrap">{String(m["date"])}</td>
                        <td>{String(m["platform"])}</td>
                        <td className="max-w-[200px] truncate">{String(m["campaign_name"] || m["campaign_id"])}</td>
                        <td>{Number(m["impressions"])}</td>
                        <td>{Number(m["clicks"])}</td>
                        <td>{formatInr(Number(m["spend_minor"]))}</td>
                        <td>{kpis["ctr"] != null ? `${kpis["ctr"]}%` : "—"}</td>
                        <td>{kpis["cpcMinor"] != null ? formatInr(kpis["cpcMinor"]) : "—"}</td>
                        <td>{Number(m["leads"])}</td>
                        <td>{Number(m["purchases"])}</td>
                        <td>{kpis["cpaMinor"] != null ? formatInr(kpis["cpaMinor"]) : "—"}</td>
                        <td>{kpis["roas"] != null ? `${kpis["roas"]}x` : "—"}</td>
                      </tr>
                    );
                  })}
                  {data.campaignMetrics.length === 0 && (
                    <tr><td colSpan={12} className="py-4 text-center text-muted-foreground">No authorized ad-account insights synced yet. Configure Meta Ad Account ID + Token and click Sync Meta Insights.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </TabsContent>

        {/* 5. Diagnostics & Delivery Logs */}
        <TabsContent value="diagnostics" className="grid min-w-0 grid-cols-1 gap-4">
          <SectionCard title="Smart Tracking Diagnostics">
            <ul className="grid gap-2 text-xs">
              {data.diagnostics.map((issue, idx) => (
                <li
                  key={`${issue.code}-${idx}`}
                  className={`flex items-start gap-2 rounded-xl border p-3 ${
                    issue.severity === "critical"
                      ? "alert-clear-error"
                      : issue.severity === "warning"
                        ? "alert-clear-warning"
                        : "border-border bg-secondary/20 text-foreground"
                  }`}
                >
                  {issue.severity === "critical" || issue.severity === "warning" ? (
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  ) : (
                    <Info className="mt-0.5 size-4 shrink-0 text-primary" />
                  )}
                  <div>
                    <p className="font-semibold">{issue.message}</p>
                    <p className="mt-0.5 opacity-80">{issue.action}</p>
                  </div>
                </li>
              ))}
              {data.diagnostics.length === 0 && (
                <li className="rounded-xl border border-border p-3 text-muted-foreground">No issues detected.</li>
              )}
            </ul>
          </SectionCard>

          <SectionCard
            title="Server-Side Conversion Delivery Logs"
            actions={
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant={live ? "secondary" : "outline"}
                  aria-pressed={live}
                  onClick={() => setLive((v) => !v)}
                >
                  <Radio className={`size-3.5 ${live ? "animate-pulse text-success" : "text-muted-foreground"}`} />
                  {live ? "Live · 8s" : "Paused"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={q.isFetching}
                  onClick={() => void q.refetch()}
                >
                  <RefreshCw className={`size-3.5 ${q.isFetching ? "animate-spin" : ""}`} /> Refresh
                </Button>
                {data.deliveries.length > 0 && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        downloadCsvFile(
                          `ad-delivery-logs-${new Date().toISOString().slice(0, 10)}.csv`,
                          ["Time", "Platform", "Event", "Provider Event", "Status", "HTTP Status", "Error"],
                          data.deliveries.map((d) => [
                            String(d["created_at"] ?? ""),
                            String(d["platform"] ?? ""),
                            String(d["event_name"] ?? ""),
                            String(d["provider_event_name"] ?? ""),
                            String(d["status"] ?? ""),
                            String(d["http_status"] ?? ""),
                            String(d["error_message"] ?? ""),
                          ]),
                        )
                      }
                    >
                      <Download className="size-3.5" /> Export CSV
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy === "clear-del-failed"}
                      onClick={async () => {
                        if (!window.confirm("Clear all failed conversion delivery logs?")) return;
                        setBusy("clear-del-failed");
                        try {
                          const r = await clearDeliveryFn({ data: { mode: "failed" } });
                          toast.success(`Cleared ${r.deleted} failed delivery log(s).`);
                          reload();
                        } catch (e) {
                          toast.error(e instanceof Error ? e.message : "Could not clear logs");
                        } finally {
                          setBusy(null);
                        }
                      }}
                    >
                      <Trash2 className="size-3.5" /> Clear failed
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={busy === "clear-del-all"}
                      onClick={async () => {
                        if (!window.confirm("Permanently clear ALL server-side delivery logs?")) return;
                        setBusy("clear-del-all");
                        try {
                          const r = await clearDeliveryFn({ data: { mode: "all" } });
                          toast.success(`Cleared ${r.deleted} delivery log(s).`);
                          reload();
                        } catch (e) {
                          toast.error(e instanceof Error ? e.message : "Could not clear logs");
                        } finally {
                          setBusy(null);
                        }
                      }}
                    >
                      <Trash2 className="size-3.5" /> Clear all
                    </Button>
                  </>
                )}
              </div>
            }
          >
            <div className="mb-3 grid gap-2">
              <LogRetentionControl logKey="ad_event_deliveries" label="Ad Conversion Delivery Logs" onCleared={reload} />
              <LogRetentionControl logKey="ad_conversion_events" label="Ad Conversion Events" onCleared={reload} />
            </div>
            <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
              <table className="w-full min-w-[700px] text-left text-xs tabular-nums">
                <thead className="border-b border-border text-muted-foreground">
                  <tr><th className="py-2">Time</th><th>Platform</th><th>Event</th><th>Status</th><th>HTTP</th><th>Error</th><th /></tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.deliveries.map((d) => (
                    <tr key={String(d["id"])}>
                      <td className="py-2 whitespace-nowrap">{new Date(String(d["created_at"])).toLocaleString()}</td>
                      <td>{String(d["platform"])}</td>
                      <td>{String(d["event_name"])} → {String(d["provider_event_name"])}</td>
                      <td>
                        <StatusBadge
                          value={d["status"] === "sent" ? "active" : d["status"] === "failed" ? "failed" : "pending"}
                          label={String(d["status"])}
                        />
                      </td>
                      <td>{d["http_status"] ? String(d["http_status"]) : "—"}</td>
                      <td className="max-w-[200px] truncate text-destructive">{String(d["error_message"] || "")}</td>
                      <td className="text-right">
                        {d["status"] === "failed" && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy === `retry:${String(d["id"])}`}
                            onClick={async () => {
                              setBusy(`retry:${String(d["id"])}`);
                              try {
                                const r = await retryFn({ data: { deliveryId: String(d["id"]) } });
                                if (r.status === "sent") toast.success("Retry sent!");
                                else toast.error(r.errorMessage || `Status: ${r.status}`);
                                reload();
                              } finally {
                                setBusy(null);
                              }
                            }}
                          >
                            <RotateCcw /> Retry
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {data.deliveries.length === 0 && (
                    <tr><td colSpan={7} className="py-4 text-center text-muted-foreground">No server-side deliveries recorded yet.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </TabsContent>

        {/* 6. Domain & Privacy Settings */}
        <TabsContent value="settings" className="grid min-w-0 grid-cols-1 gap-4">
          <SectionCard title="Domain Lock, Consent & Data Retention">
            <div className="grid max-w-xl gap-4 text-sm">
              <label className="flex min-w-0 items-center justify-between gap-3">
                <span className="min-w-0 flex-1">Enable global advertising tracking</span>
                <Switch
                  className="shrink-0"
                  checked={trackingOn ?? data.settings.tracking_enabled}
                  onCheckedChange={setTrackingOn}
                />
              </label>
              <div className="grid min-w-0 gap-1.5">
                <Label>Allowed domains (comma-separated)</Label>
                <Input
                  value={domainText ?? data.settings.allowed_domains.join(", ")}
                  onChange={(e) => setDomainText(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Locked to <b>{PRIMARY_TRACKED_DOMAIN}</b>. Do not add <b>{EXCLUDED_LEGACY_DOMAIN}</b>.
                </p>
              </div>
              <div className="grid min-w-0 gap-1.5">
                <Label>Consent mode</Label>
                <select
                  className="h-10 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-3 text-sm"
                  value={consentMode ?? data.settings.consent_mode}
                  onChange={(e) => setConsentMode(e.target.value as ConsentMode)}
                >
                  {CONSENT_MODES.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
              <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="grid min-w-0 gap-1.5">
                  <Label>Attribution window (days)</Label>
                  <Input
                    type="number"
                    min={1}
                    max={180}
                    value={attrDays ?? String(data.settings.attribution_window_days)}
                    onChange={(e) => setAttrDays(e.target.value)}
                  />
                </div>
                <div className="grid min-w-0 gap-1.5">
                  <Label>Event retention (days)</Label>
                  <Input
                    type="number"
                    min={7}
                    max={730}
                    value={retDays ?? String(data.settings.event_retention_days)}
                    onChange={(e) => setRetDays(e.target.value)}
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="hero" disabled={busy === "settings"} onClick={() => void saveSettings()}>
                  {busy === "settings" ? <Loader2 className="animate-spin" /> : null} Save Settings
                </Button>
                <Button
                  variant="outline"
                  disabled={busy === "purge"}
                  onClick={async () => {
                    setBusy("purge");
                    try {
                      const r = await purgeFn();
                      toast.success(`Purged ${r.deletedEvents} old event(s) and ${r.deletedAttributions} attribution row(s).`);
                      reload();
                    } finally {
                      setBusy(null);
                    }
                  }}
                >
                  <Trash2 /> Purge Expired Events
                </Button>
              </div>
            </div>
          </SectionCard>
        </TabsContent>
      </Tabs>
    </div>
  );
}
