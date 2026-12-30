import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  Globe,
  Link2,
  Loader2,
  PauseCircle,
  PlayCircle,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Settings2,
  TestTube2,
  Trash2,
  Upload,
} from "lucide-react";
import { LogRetentionControl } from "@/components/admin/LogRetentionControl";
import { AdvancedLogControls } from "@/components/shared/AdvancedLogControls";
import { useIsAdmin, useSession } from "@/hooks/use-auth";
import { clearBusinessLogs, forceDeleteBusinessLogs } from "@/lib/business-logs.functions";
import { downloadCsvFile } from "@/lib/csv-tools";
import { emitLiveSync } from "@/lib/live-sync";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  bulkImportBusinessRedirects,
  bulkImportPlatformRedirects,
  deleteBusinessRedirect,
  deletePlatformRedirect,
  deleteRedirectDomain,
  exportBusinessRedirects,
  exportPlatformRedirects,
  listBusinessRedirects,
  listPlatformRedirects,
  saveBusinessRedirect,
  savePlatformRedirect,
  saveRedirectDomain,
  saveRedirectSettings,
  testBusinessRedirect,
  testPlatformRedirect,
  toggleBusinessRedirect,
  togglePlatformRedirect,
} from "@/lib/url-redirects.functions";
import {
  DEFAULT_REDIRECT_SETTINGS,
  normalizeHost,
  REDIRECT_MATCH_TYPES,
  REDIRECT_STATUS_CODES,
  REDIRECT_STATUS_META,
  type RedirectDomainRecord,
  type RedirectMatchType,
  type RedirectSettings,
  type RedirectSimulationResult,
  type RedirectStatusCode,
  type UrlRedirectRule,
} from "@/lib/url-redirects";

type Props =
  | { mode: "platform"; canManage?: boolean }
  | { mode: "business"; businessId: string; canManage?: boolean };

type FormState = {
  id?: string;
  source_domain: string;
  source_path: string;
  destination_url: string;
  status_code: RedirectStatusCode;
  match_type: RedirectMatchType;
  preserve_query: boolean;
  normalize_trailing_slash: boolean;
  case_sensitive: boolean;
  allow_external: boolean;
  enabled: boolean;
  priority: number;
  notes: string;
};

const EMPTY_FORM = (defaultDomain = ""): FormState => ({
  source_domain: defaultDomain,
  source_path: "",
  destination_url: "",
  status_code: 301,
  match_type: "exact",
  preserve_query: true,
  normalize_trailing_slash: true,
  case_sensitive: false,
  allow_external: false,
  enabled: true,
  priority: 100,
  notes: "",
});

const buildSampleCsv = (host: string) => `source_domain,source_path,destination_url,status_code,match_type,preserve_query,enabled,notes
${host},/old-page,/new-page,301,exact,true,true,Moved permanently
${host},/offers/2025,/offers/2026,302,prefix,true,true,Seasonal redirect
${host},/old-category/*,/new-category/*,301,wildcard,true,true,Category rename`;

import { downloadRawCsvFile, downloadSampleCsv } from "@/lib/csv-tools";

function downloadCsv(filename: string, content: string) {
  downloadRawCsvFile(filename, content);
}

export function RedirectManagerPanel(props: Props) {
  const isPlatform = props.mode === "platform";
  const businessId = props.mode === "business" ? props.businessId : "";
  const canManage = props.canManage ?? true;
  const { user } = useSession();
  const isMaster = useIsAdmin(user?.id).data === true;
  const qc = useQueryClient();
  const queryKey = isPlatform ? ["url-redirects", "platform"] : ["url-redirects", "business", businessId];
  const [live, setLive] = useState(true);
  const clearBizLogFn = useServerFn(clearBusinessLogs);
  const forceBizLogFn = useServerFn(forceDeleteBusinessLogs);

  // Server function bindings
  const fnListPlatform = useServerFn(listPlatformRedirects);
  const fnListBusiness = useServerFn(listBusinessRedirects);
  const fnSavePlatform = useServerFn(savePlatformRedirect);
  const fnSaveBusiness = useServerFn(saveBusinessRedirect);
  const fnTogglePlatform = useServerFn(togglePlatformRedirect);
  const fnToggleBusiness = useServerFn(toggleBusinessRedirect);
  const fnDeletePlatform = useServerFn(deletePlatformRedirect);
  const fnDeleteBusiness = useServerFn(deleteBusinessRedirect);
  const fnBulkPlatform = useServerFn(bulkImportPlatformRedirects);
  const fnBulkBusiness = useServerFn(bulkImportBusinessRedirects);
  const fnExportPlatform = useServerFn(exportPlatformRedirects);
  const fnExportBusiness = useServerFn(exportBusinessRedirects);
  const fnTestPlatform = useServerFn(testPlatformRedirect);
  const fnTestBusiness = useServerFn(testBusinessRedirect);
  const fnSaveDomain = useServerFn(saveRedirectDomain);
  const fnDeleteDomain = useServerFn(deleteRedirectDomain);
  const fnSaveSettings = useServerFn(saveRedirectSettings);

  const query = useQuery({
    queryKey,
    queryFn: () => (isPlatform ? fnListPlatform() : fnListBusiness({ data: { businessId } })),
    refetchInterval: live ? 10_000 : false,
  });

  const rules = (query.data?.rules ?? []) as UrlRedirectRule[];
  const domains = (query.data?.domains ?? []) as RedirectDomainRecord[];
  const settings = (query.data?.settings ?? DEFAULT_REDIRECT_SETTINGS) as RedirectSettings;
  const activeOrigin = useMemo(() => {
    const serverOrigin = (query.data as { deployOrigin?: string } | undefined)?.deployOrigin;
    if (serverOrigin) return serverOrigin.replace(/\/$/, "");
    if (typeof window !== "undefined" && window.location?.origin) return window.location.origin.replace(/\/$/, "");
    return "https://localhost";
  }, [query.data]);
  const activeHost = useMemo(() => {
    const serverHost = (query.data as { deployHost?: string } | undefined)?.deployHost;
    return normalizeHost(serverHost || activeOrigin) || "localhost";
  }, [query.data, activeOrigin]);
  const sampleCsv = useMemo(() => buildSampleCsv(activeHost), [activeHost]);
  const analytics = query.data?.analytics ?? {
    total: 0,
    active: 0,
    disabled: 0,
    totalVisits: 0,
    totalErrors: 0,
    topUrls: [],
    byDevice: [],
    byReferrer: [],
    byDay: [],
    byStatus: [],
  };

  // Filters, sorting, pagination
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "disabled">("all");
  const [codeFilter, setCodeFilter] = useState<string>("all");
  const [matchFilter, setMatchFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<"newest" | "visits" | "source" | "status">("newest");
  const [page, setPage] = useState(1);
  const pageSize = 15;

  // Dialog states
  const [editorOpen, setEditorOpen] = useState(false);
  const [form, setForm] = useState<FormState>(() => EMPTY_FORM());
  const [testOpen, setTestOpen] = useState(false);
  const [testUrl, setTestUrl] = useState("");
  const [testResult, setTestResult] = useState<RedirectSimulationResult | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [csvText, setCsvText] = useState("");
  const [bulkReport, setBulkReport] = useState<{
    total: number;
    validCount: number;
    insertedCount: number;
    failedCount: number;
    dryRun: boolean;
    results: Array<{ line: number; ok: boolean; source: string; destination: string; errors: string[]; warnings: string[] }>;
  } | null>(null);

  // Domain editor (platform admin)
  const [domainForm, setDomainForm] = useState({
    domain: "",
    scope: "business" as "platform" | "business",
    business_id: "",
    path_prefix: "/",
    allow_external_destinations: false,
    verified: true,
    max_redirects: 500,
    notes: "",
  });

  // Settings form (platform admin)
  const [settingsDraft, setSettingsDraft] = useState<RedirectSettings | null>(null);
  const activeSettings = settingsDraft ?? settings;

  const filteredRules = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = rules.filter((r) => {
      if (statusFilter === "active" && !r.enabled) return false;
      if (statusFilter === "disabled" && r.enabled) return false;
      if (codeFilter !== "all" && String(r.status_code) !== codeFilter) return false;
      if (matchFilter !== "all" && r.match_type !== matchFilter) return false;
      if (!q) return true;
      return (
        (r.source_domain ?? "").toLowerCase().includes(q) ||
        r.source_path.toLowerCase().includes(q) ||
        r.destination_url.toLowerCase().includes(q) ||
        r.notes.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (sortBy === "visits") return Number(b.visits_count || 0) - Number(a.visits_count || 0);
      if (sortBy === "source") return a.source_path.localeCompare(b.source_path);
      if (sortBy === "status") return a.status_code - b.status_code;
      return (b.created_at || "").localeCompare(a.created_at || "");
    });
  }, [rules, search, statusFilter, codeFilter, matchFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredRules.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRules = filteredRules.slice((safePage - 1) * pageSize, safePage * pageSize);

  const saveMut = useMutation({
    mutationFn: async () => {
      const payload = {
        ...(form.id ? { id: form.id } : {}),
        source_domain: form.source_domain.trim() || null,
        source_path: form.source_path.trim(),
        destination_url: form.destination_url.trim(),
        status_code: form.status_code,
        match_type: form.match_type,
        preserve_query: form.preserve_query,
        normalize_trailing_slash: form.normalize_trailing_slash,
        case_sensitive: form.case_sensitive,
        allow_external: form.allow_external,
        enabled: form.enabled,
        priority: Number(form.priority) || 100,
        notes: form.notes.trim(),
      };
      return isPlatform
        ? fnSavePlatform({ data: payload })
        : fnSaveBusiness({ data: { businessId, ...payload } });
    },
    onSuccess: (res) => {
      toast.success(form.id ? "Redirect updated" : "Redirect created");
      if (res.warnings?.length) toast.info(res.warnings[0]);
      setEditorOpen(false);
      void qc.invalidateQueries({ queryKey });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const toggleMut = useMutation({
    mutationFn: (arg: { id: string; enabled: boolean }) =>
      isPlatform
        ? fnTogglePlatform({ data: arg })
        : fnToggleBusiness({ data: { businessId, ...arg } }),
    onSuccess: (_, vars) => {
      toast.success(vars.enabled ? "Redirect enabled" : "Redirect disabled");
      void qc.invalidateQueries({ queryKey });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) =>
      isPlatform
        ? fnDeletePlatform({ data: { id } })
        : fnDeleteBusiness({ data: { businessId, id } }),
    onSuccess: () => {
      toast.success("Redirect deleted");
      void qc.invalidateQueries({ queryKey });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const testMut = useMutation({
    mutationFn: (url: string) =>
      isPlatform
        ? fnTestPlatform({ data: { url } })
        : fnTestBusiness({ data: { businessId, url } }),
    onSuccess: (res) => setTestResult(res),
    onError: (e: Error) => toast.error(e.message),
  });

  const bulkMut = useMutation({
    mutationFn: async (dryRun: boolean) => {
      const res = isPlatform
        ? await fnBulkPlatform({ data: { csvText, dryRun } })
        : await fnBulkBusiness({ data: { businessId, csvText, dryRun } });
      return { ...res, dryRun };
    },
    onSuccess: (res) => {
      setBulkReport(res);
      if (!res.dryRun) {
        toast.success(`Imported ${res.insertedCount} redirect${res.insertedCount === 1 ? "" : "s"}`);
        void qc.invalidateQueries({ queryKey });
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const domainMut = useMutation({
    mutationFn: () =>
      fnSaveDomain({
        data: {
          domain: domainForm.domain.trim(),
          scope: domainForm.scope,
          business_id: domainForm.scope === "business" ? domainForm.business_id.trim() || null : null,
          path_prefix: domainForm.path_prefix.trim() || "/",
          allow_external_destinations: domainForm.allow_external_destinations,
          verified: domainForm.verified,
          max_redirects: Number(domainForm.max_redirects) || 500,
          notes: domainForm.notes.trim(),
        },
      }),
    onSuccess: () => {
      toast.success("Authorized domain saved");
      setDomainForm({ domain: "", scope: "business", business_id: "", path_prefix: "/", allow_external_destinations: false, verified: true, max_redirects: 500, notes: "" });
      void qc.invalidateQueries({ queryKey });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteDomainMut = useMutation({
    mutationFn: (id: string) => fnDeleteDomain({ data: { id } }),
    onSuccess: () => {
      toast.success("Domain removed");
      void qc.invalidateQueries({ queryKey });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const settingsMut = useMutation({
    mutationFn: (s: RedirectSettings) => fnSaveSettings({ data: s }),
    onSuccess: () => {
      toast.success("Redirect settings saved");
      setSettingsDraft(null);
      void qc.invalidateQueries({ queryKey });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  async function handleExport() {
    try {
      const res = isPlatform
        ? await fnExportPlatform()
        : await fnExportBusiness({ data: { businessId } });
      downloadCsv(isPlatform ? "platform-url-redirects.csv" : `redirects-${businessId}.csv`, res.csv);
      toast.success(`Exported ${res.count} redirect${res.count === 1 ? "" : "s"}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export failed");
    }
  }

  function openNew() {
    const defaultDom = isPlatform ? activeHost : "";
    const defaultPath = isPlatform ? "" : `/p/${businessId}/old-page`;
    setForm({ ...EMPTY_FORM(defaultDom), source_path: defaultPath });
    setEditorOpen(true);
  }

  function openEdit(r: UrlRedirectRule) {
    setForm({
      id: r.id,
      source_domain: r.source_domain ?? "",
      source_path: r.source_path,
      destination_url: r.destination_url,
      status_code: r.status_code,
      match_type: r.match_type,
      preserve_query: r.preserve_query,
      normalize_trailing_slash: r.normalize_trailing_slash,
      case_sensitive: r.case_sensitive,
      allow_external: r.allow_external,
      enabled: r.enabled,
      priority: r.priority,
      notes: r.notes,
    });
    setEditorOpen(true);
  }

  function openTest(url?: string) {
    const initial = url ?? (isPlatform ? `${activeOrigin}/old-page` : `/p/${businessId}/old-page`);
    setTestUrl(initial);
    setTestResult(null);
    setTestOpen(true);
    if (url) testMut.mutate(url);
  }

  const maxDayCount = Math.max(1, ...analytics.byDay.map((d) => d.count));
  const hasActiveFilters = Boolean(search.trim() || statusFilter !== "all" || codeFilter !== "all" || matchFilter !== "all");
  const selectCls =
    "h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-sm transition-colors focus:outline-none focus:ring-2 focus:ring-ring";

  async function copyUrl(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success("Copied URL");
    } catch {
      toast.error("Couldn't copy URL");
    }
  }

  function clearFilters() {
    setSearch("");
    setStatusFilter("all");
    setCodeFilter("all");
    setMatchFilter("all");
    setPage(1);
  }

  return (
    <div className="grid min-w-0 gap-5">
      {/* Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card/70 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
              <Link2 className="size-4" />
            </span>
            <h2 className="truncate text-lg font-semibold sm:text-xl">URL Redirect Manager</h2>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {isPlatform
              ? "Server-side HTTP 301/302/307/308 redirects, authorized domains, global limits, and privacy-safe analytics."
              : `Manage redirects inside your authorized namespace (e.g. /p/${businessId}/..., /r/${businessId}, /shop/${businessId}/...) or verified custom domains.`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant={live ? "secondary" : "outline"} size="sm" aria-pressed={live} onClick={() => setLive((v) => !v)}>
            <Radio className={`size-3.5 ${live ? "animate-pulse text-success" : "text-muted-foreground"}`} />
            {live ? "Live · 10s" : "Paused"}
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>
            <RefreshCw className={`size-4 ${query.isFetching ? "animate-spin" : ""}`} /> Refresh
          </Button>
          <Button variant="glass" size="sm" onClick={() => openTest()}>
            <TestTube2 className="size-4" /> Test
          </Button>
          <Button variant="glass" size="sm" onClick={handleExport}>
            <Download className="size-4" /> Export
          </Button>
          {canManage && (
            <>
              <Button variant="glass" size="sm" onClick={() => { setBulkReport(null); setBulkOpen(true); }}>
                <Upload className="size-4" /> Bulk import
              </Button>
              <Button variant="hero" size="sm" onClick={openNew}>
                <Plus className="size-4" /> Add redirect
              </Button>
            </>
          )}
        </div>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Card className="min-w-0 border-border/70 bg-card/70">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Total redirects</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{analytics.total}</p>
          </CardContent>
        </Card>
        <Card className="min-w-0 border-border/70 bg-card/70">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Active</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-primary">{analytics.active}</p>
          </CardContent>
        </Card>
        <Card className="min-w-0 border-border/70 bg-card/70">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Disabled</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{analytics.disabled}</p>
          </CardContent>
        </Card>
        <Card className="min-w-0 border-border/70 bg-card/70">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Total visits</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{analytics.totalVisits.toLocaleString()}</p>
          </CardContent>
        </Card>
        <Card className="min-w-0 border-border/70 bg-card/70">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Errors</p>
            <p className={`mt-1 text-2xl font-semibold tabular-nums ${analytics.totalErrors > 0 ? "text-destructive" : "text-foreground"}`}>
              {analytics.totalErrors}
            </p>
          </CardContent>
        </Card>
        <Card className="min-w-0 border-border/70 bg-card/70">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Top old URL</p>
            <p
              className="mt-2 truncate font-mono text-xs font-medium text-foreground"
              title={analytics.topUrls[0]?.source ?? "—"}
            >
              {analytics.topUrls[0]?.source ?? "—"}
            </p>
          </CardContent>
        </Card>
      </div>

      {query.error && (
        <div className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>{(query.error as Error).message}</span>
        </div>
      )}

      <Tabs defaultValue="rules" className="grid min-w-0 gap-4">
        <div className="overflow-x-auto pb-1">
          <TabsList className="w-fit justify-start">
            <TabsTrigger value="rules"><Link2 className="mr-1.5 size-3.5" /> Rules ({rules.length})</TabsTrigger>
            <TabsTrigger value="analytics"><Activity className="mr-1.5 size-3.5" /> Analytics</TabsTrigger>
            {isPlatform && (
              <>
                <TabsTrigger value="domains"><Globe className="mr-1.5 size-3.5" /> Domains ({domains.length})</TabsTrigger>
                <TabsTrigger value="settings"><Settings2 className="mr-1.5 size-3.5" /> Settings</TabsTrigger>
              </>
            )}
          </TabsList>
        </div>

        {/* RULES TAB */}
        <TabsContent value="rules" className="grid min-w-0 gap-3">
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                placeholder="Search source URL, destination, or notes…"
                className="h-9 pl-9"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => { setStatusFilter(e.target.value as "all" | "active" | "disabled"); setPage(1); }}
                className={selectCls}
              >
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="disabled">Disabled</option>
              </select>
              <select
                aria-label="Filter by HTTP status code"
                value={codeFilter}
                onChange={(e) => { setCodeFilter(e.target.value); setPage(1); }}
                className={selectCls}
              >
                <option value="all">All codes</option>
                {REDIRECT_STATUS_CODES.map((c) => (
                  <option key={c} value={String(c)}>{c}</option>
                ))}
              </select>
              <select
                aria-label="Filter by match type"
                value={matchFilter}
                onChange={(e) => { setMatchFilter(e.target.value); setPage(1); }}
                className={selectCls}
              >
                <option value="all">All matches</option>
                {REDIRECT_MATCH_TYPES.map((m) => (
                  <option key={m} value={m}>{m[0]!.toUpperCase() + m.slice(1)}</option>
                ))}
              </select>
              <select
                aria-label="Sort redirects"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as "newest" | "visits" | "source" | "status")}
                className={selectCls}
              >
                <option value="newest">Sort: Newest</option>
                <option value="visits">Sort: Most visits</option>
                <option value="source">Sort: Source URL</option>
                <option value="status">Sort: HTTP code</option>
              </select>
              {hasActiveFilters && (
                <Button size="sm" variant="ghost" onClick={clearFilters}>
                  Clear
                </Button>
              )}
            </div>
          </div>

          <Card className="min-w-0 overflow-hidden border-border/70">
            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[780px] text-left text-sm">
                <thead className="border-b border-border bg-secondary/40 text-[11px] uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-medium">Source URL</th>
                    <th className="px-4 py-3 font-medium">Destination URL</th>
                    <th className="px-4 py-3 font-medium">Type</th>
                    <th className="px-4 py-3 font-medium">Match</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium text-right">Visits</th>
                    <th className="px-4 py-3 font-medium">Created</th>
                    <th className="px-4 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {query.isLoading ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-12 text-center text-muted-foreground">
                        <Loader2 className="mx-auto size-5 animate-spin" />
                      </td>
                    </tr>
                  ) : pagedRules.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-12 text-center">
                        <p className="text-sm font-medium text-foreground">
                          {hasActiveFilters ? "No redirects match your filters" : "No URL redirects yet"}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {hasActiveFilters
                            ? "Try adjusting your search or clearing filters."
                            : canManage
                              ? "Create your first redirect or import a CSV batch."
                              : "Redirects will appear here once created."}
                        </p>
                        {!hasActiveFilters && canManage && (
                          <Button size="sm" variant="hero" className="mt-3" onClick={openNew}>
                            <Plus className="size-4" /> Add redirect
                          </Button>
                        )}
                      </td>
                    </tr>
                  ) : (
                    pagedRules.map((r) => {
                      const srcFull = `${r.source_domain ? `https://${r.source_domain}` : activeOrigin}${r.source_path}`;
                      return (
                        <tr key={r.id} className="transition-colors hover:bg-secondary/20">
                          <td className="max-w-[230px] px-4 py-3">
                            <div className="flex items-center gap-1.5">
                              <p className="truncate font-mono text-xs font-medium text-foreground" title={`${r.source_domain ?? ""}${r.source_path}`}>
                                {r.source_domain ? `${r.source_domain}` : ""}{r.source_path}
                              </p>
                              <button
                                type="button"
                                title="Copy source URL"
                                onClick={() => copyUrl(srcFull)}
                                className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                              >
                                <Copy className="size-3" />
                              </button>
                            </div>
                            {r.notes && <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{r.notes}</p>}
                          </td>
                          <td className="max-w-[230px] px-4 py-3">
                            <div className="flex items-center gap-1.5">
                              <ArrowRight className="size-3 shrink-0 text-muted-foreground" />
                              <p className="truncate font-mono text-xs text-foreground" title={r.destination_url}>
                                {r.destination_url}
                              </p>
                              <button
                                type="button"
                                title="Copy destination URL"
                                onClick={() => copyUrl(r.destination_url)}
                                className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                              >
                                <Copy className="size-3" />
                              </button>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <Badge variant={r.status_code === 301 || r.status_code === 308 ? "default" : "secondary"}>
                              {r.status_code}
                            </Badge>
                          </td>
                          <td className="px-4 py-3 capitalize text-xs text-muted-foreground">{r.match_type}</td>
                          <td className="px-4 py-3">
                            <Badge variant={r.enabled ? "default" : "outline"} className="gap-1.5">
                              <span className={`size-1.5 rounded-full ${r.enabled ? "bg-current" : "bg-muted-foreground"}`} />
                              {r.enabled ? "Active" : "Disabled"}
                            </Badge>
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums text-xs font-medium">{Number(r.visits_count || 0).toLocaleString()}</td>
                          <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
                            {new Date(r.created_at).toLocaleDateString()}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex justify-end gap-0.5">
                              <Button
                                size="icon"
                                variant="ghost"
                                title="Test redirect"
                                onClick={() => openTest(`${r.source_domain ? `https://${r.source_domain}` : activeOrigin}${r.source_path.replace(/\*/g, "sample")}`)}
                              >
                                <TestTube2 className="size-4" />
                              </Button>
                              {canManage && (
                                <>
                                  <Button size="icon" variant="ghost" title="Edit" onClick={() => openEdit(r)}>
                                    <Edit3 className="size-4" />
                                  </Button>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    title={r.enabled ? "Disable" : "Enable"}
                                    onClick={() => toggleMut.mutate({ id: r.id, enabled: !r.enabled })}
                                  >
                                    {r.enabled ? <PauseCircle className="size-4" /> : <PlayCircle className="size-4 text-primary" />}
                                  </Button>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    title="Delete"
                                    className="text-destructive"
                                    onClick={() => {
                                      if (window.confirm(`Delete redirect "${r.source_path}"?`)) deleteMut.mutate(r.id);
                                    }}
                                  >
                                    <Trash2 className="size-4" />
                                  </Button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="grid divide-y divide-border/60 md:hidden">
              {query.isLoading ? (
                <div className="p-8 text-center text-muted-foreground">
                  <Loader2 className="mx-auto size-5 animate-spin" />
                </div>
              ) : pagedRules.length === 0 ? (
                <div className="p-8 text-center">
                  <p className="text-sm font-medium">{hasActiveFilters ? "No redirects match your filters" : "No URL redirects yet"}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {hasActiveFilters ? "Try clearing your search or filters." : canManage ? "Tap Add redirect to create your first rule." : ""}
                  </p>
                </div>
              ) : (
                pagedRules.map((r) => (
                  <div key={`m-${r.id}`} className="grid gap-2 p-4">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={r.status_code === 301 || r.status_code === 308 ? "default" : "secondary"}>{r.status_code}</Badge>
                      <Badge variant="outline" className="capitalize">{r.match_type}</Badge>
                      <Badge variant={r.enabled ? "default" : "outline"}>{r.enabled ? "Active" : "Disabled"}</Badge>
                      <span className="ml-auto text-xs tabular-nums text-muted-foreground">{Number(r.visits_count || 0).toLocaleString()} visits</span>
                    </div>
                    <div className="min-w-0 rounded-lg bg-secondary/30 p-2.5 font-mono text-xs">
                      <p className="truncate font-medium text-foreground">{r.source_domain ? `${r.source_domain}` : ""}{r.source_path}</p>
                      <p className="mt-1 flex items-center gap-1 truncate text-muted-foreground">
                        <ArrowRight className="size-3 shrink-0" />
                        <span className="truncate">{r.destination_url}</span>
                      </p>
                    </div>
                    {r.notes && <p className="text-xs text-muted-foreground">{r.notes}</p>}
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[11px] text-muted-foreground">{new Date(r.created_at).toLocaleDateString()}</span>
                      <div className="flex gap-1">
                        <Button size="sm" variant="ghost" onClick={() => openTest(`${r.source_domain ? `https://${r.source_domain}` : activeOrigin}${r.source_path.replace(/\*/g, "sample")}`)}>
                          <TestTube2 className="size-3.5" /> Test
                        </Button>
                        {canManage && (
                          <>
                            <Button size="icon" variant="ghost" title="Edit" onClick={() => openEdit(r)}>
                              <Edit3 className="size-4" />
                            </Button>
                            <Button size="icon" variant="ghost" title={r.enabled ? "Disable" : "Enable"} onClick={() => toggleMut.mutate({ id: r.id, enabled: !r.enabled })}>
                              {r.enabled ? <PauseCircle className="size-4" /> : <PlayCircle className="size-4 text-primary" />}
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              title="Delete"
                              className="text-destructive"
                              onClick={() => {
                                if (window.confirm(`Delete redirect "${r.source_path}"?`)) deleteMut.mutate(r.id);
                              }}
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {totalPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 px-4 py-3 text-xs text-muted-foreground">
                <span>
                  Page {safePage} of {totalPages} · {filteredRules.length} total
                </span>
                <div className="flex gap-2">
                  <Button size="sm" variant="glass" disabled={safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                    Previous
                  </Button>
                  <Button size="sm" variant="glass" disabled={safePage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
                    Next
                  </Button>
                </div>
              </div>
            )}
          </Card>
        </TabsContent>

        {/* ANALYTICS TAB */}
        <TabsContent value="analytics" className="grid gap-4 md:grid-cols-2">
          {isPlatform && isMaster && (
            <div className="md:col-span-2">
              <LogRetentionControl
                logKey="url_redirect_hits"
                label="Short URL Redirect Hits"
                onCleared={() => {
                  emitLiveSync({ domains: ["logs", "admin"] });
                  void qc.invalidateQueries({ queryKey });
                }}
              />
            </div>
          )}
          <Card className="md:col-span-2">
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <CardTitle className="text-base">Daily redirect traffic (last 30 days)</CardTitle>
                <CardDescription>Aggregated counts only — no IP addresses or personal visitor details are stored.</CardDescription>
              </div>
              {isPlatform ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!analytics.byDay.length}
                  onClick={() =>
                    downloadCsvFile(
                      `redirect-traffic-${new Date().toISOString().slice(0, 10)}.csv`,
                      ["Day", "Hits"],
                      analytics.byDay.map((d) => [d.day, d.count]),
                    )
                  }
                >
                  <Download className="size-3.5" /> Export CSV
                </Button>
              ) : (
                <AdvancedLogControls
                  title="Redirect Hit Logs"
                  rowCount={analytics.totalVisits}
                  canClear={canManage}
                  supportsFailed
                  live={live}
                  onToggleLive={() => setLive((v) => !v)}
                  onRefresh={() => void query.refetch()}
                  isRefreshing={query.isFetching}
                  onExportCsv={() =>
                    downloadCsvFile(
                      `redirect-traffic-${businessId}-${new Date().toISOString().slice(0, 10)}.csv`,
                      ["Day", "Hits"],
                      analytics.byDay.map((d) => [d.day, d.count]),
                    )
                  }
                  onClear={async ({ mode, olderThanDays }) => {
                    const mapped = mode === "suppressed_only" ? "failed_only" : mode;
                    const res = await clearBizLogFn({
                      data: {
                        businessId,
                        logType: "url_redirect_hits",
                        mode: mapped,
                        ...(olderThanDays !== undefined ? { olderThanDays } : {}),
                      },
                    });
                    toast.success(`Cleared ${res.deleted} redirect hit log row(s).`);
                    emitLiveSync({ businessId, domains: ["logs", "ops"] });
                    await qc.invalidateQueries({ queryKey });
                  }}
                  onForceDelete={
                    isMaster
                      ? async ({ confirmPhrase, reason }) => {
                          const res = await forceBizLogFn({
                            data: {
                              businessId,
                              logType: "url_redirect_hits",
                              confirmPhrase,
                              reason,
                            },
                          });
                          toast.success(`Force deleted ${res.deleted} redirect hit log row(s).`);
                          emitLiveSync({ businessId, domains: ["logs", "ops"] });
                          await qc.invalidateQueries({ queryKey });
                        }
                      : undefined
                  }
                />
              )}
            </CardHeader>
            <CardContent>
              {analytics.byDay.length === 0 ? (
                <p className="text-sm text-muted-foreground">No redirect hits recorded yet.</p>
              ) : (
                <div className="flex h-36 items-end gap-1.5 overflow-x-auto pb-1">
                  {analytics.byDay.map((d) => (
                    <div key={d.day} className="flex min-w-[20px] flex-1 flex-col items-center gap-1" title={`${d.day}: ${d.count} hits`}>
                      <div
                        className="w-full rounded-t bg-primary/80 transition-all"
                        style={{ height: `${Math.max(6, Math.round((d.count / maxDayCount) * 110))}px` }}
                      />
                      <span className="text-[10px] text-muted-foreground">{d.day.slice(5)}</span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Most accessed old URLs</CardTitle></CardHeader>
            <CardContent className="grid gap-2">
              {analytics.topUrls.length === 0 ? (
                <p className="text-sm text-muted-foreground">No redirects configured yet.</p>
              ) : (
                analytics.topUrls.map((u) => (
                  <div key={u.id} className="flex items-center justify-between gap-2 rounded-lg border border-border/60 p-2.5 text-xs">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-mono font-medium">{u.source}</p>
                      <p className="truncate font-mono text-muted-foreground">→ {u.destination}</p>
                    </div>
                    <Badge variant="secondary" className="shrink-0 tabular-nums">{u.visits}</Badge>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Devices, referrers & HTTP statuses</CardTitle></CardHeader>
            <CardContent className="grid gap-4 text-xs">
              <div>
                <p className="mb-1.5 font-medium text-muted-foreground">By device category</p>
                {analytics.byDevice.length === 0 ? <p className="text-muted-foreground">No data yet.</p> : (
                  <div className="flex flex-wrap gap-2">
                    {analytics.byDevice.map((d) => <Badge key={d.name} variant="outline" className="capitalize">{d.name}: {d.count}</Badge>)}
                  </div>
                )}
              </div>
              <div>
                <p className="mb-1.5 font-medium text-muted-foreground">By referrer host</p>
                {analytics.byReferrer.length === 0 ? <p className="text-muted-foreground">No data yet.</p> : (
                  <div className="grid gap-1">
                    {analytics.byReferrer.map((r) => (
                      <div key={r.name} className="flex justify-between rounded bg-secondary/30 px-2 py-1">
                        <span className="truncate font-mono">{r.name}</span>
                        <span className="tabular-nums font-medium">{r.count}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <p className="mb-1.5 font-medium text-muted-foreground">By HTTP status</p>
                {analytics.byStatus.length === 0 ? <p className="text-muted-foreground">No data yet.</p> : (
                  <div className="flex flex-wrap gap-2">
                    {analytics.byStatus.map((s) => <Badge key={s.code} variant="secondary">{s.code}: {s.count}</Badge>)}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* AUTHORIZED DOMAINS (MASTER ADMIN) */}
        {isPlatform && (
          <TabsContent value="domains" className="grid gap-4">
            {canManage && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Authorize a domain</CardTitle>
                  <CardDescription>Businesses can only redirect root paths on verified custom domains they own.</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="grid gap-1">
                    <Label>Domain</Label>
                    <Input value={domainForm.domain} onChange={(e) => setDomainForm((p) => ({ ...p, domain: e.target.value }))} placeholder="brand.example.com" />
                  </div>
                  <div className="grid gap-1">
                    <Label>Scope</Label>
                    <select
                      value={domainForm.scope}
                      onChange={(e) => setDomainForm((p) => ({ ...p, scope: e.target.value as "platform" | "business" }))}
                      className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                    >
                      <option value="business">Business custom domain</option>
                      <option value="platform">Platform domain</option>
                    </select>
                  </div>
                  {domainForm.scope === "business" && (
                    <div className="grid gap-1">
                      <Label>Business ID</Label>
                      <Input value={domainForm.business_id} onChange={(e) => setDomainForm((p) => ({ ...p, business_id: e.target.value }))} placeholder="Internal ID (e.g. A56LEBGXEN)" />
                    </div>
                  )}
                  <div className="grid gap-1">
                    <Label>Path prefix</Label>
                    <Input value={domainForm.path_prefix} onChange={(e) => setDomainForm((p) => ({ ...p, path_prefix: e.target.value }))} placeholder="/" />
                  </div>
                  <div className="grid gap-1">
                    <Label>Max redirects</Label>
                    <Input type="number" min={1} max={50000} value={domainForm.max_redirects} onChange={(e) => setDomainForm((p) => ({ ...p, max_redirects: Number(e.target.value) || 500 }))} />
                  </div>
                  <label className="flex items-center gap-2 self-end rounded-lg border border-border px-3 py-2 text-xs">
                    <Switch checked={domainForm.verified} onCheckedChange={(v) => setDomainForm((p) => ({ ...p, verified: v }))} /> Verified
                  </label>
                  <label className="flex items-center gap-2 self-end rounded-lg border border-border px-3 py-2 text-xs">
                    <Switch checked={domainForm.allow_external_destinations} onCheckedChange={(v) => setDomainForm((p) => ({ ...p, allow_external_destinations: v }))} /> Allow external destinations
                  </label>
                  <Button variant="hero" className="self-end" disabled={!domainForm.domain.trim() || domainMut.isPending} onClick={() => domainMut.mutate()}>
                    {domainMut.isPending ? <Loader2 className="animate-spin" /> : <Plus className="size-4" />} Save domain
                  </Button>
                </CardContent>
              </Card>
            )}

            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="border-b border-border bg-secondary/40 text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-4 py-3">Domain</th>
                      <th className="px-4 py-3">Scope</th>
                      <th className="px-4 py-3">Prefix</th>
                      <th className="px-4 py-3">Verified</th>
                      <th className="px-4 py-3">External</th>
                      <th className="px-4 py-3 text-right">Limit</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {domains.map((d) => (
                      <tr key={d.id}>
                        <td className="px-4 py-3 font-mono text-xs">{d.domain}</td>
                        <td className="px-4 py-3 text-xs capitalize">{d.scope}{d.business_id ? ` · ${d.business_id}` : ""}</td>
                        <td className="px-4 py-3 font-mono text-xs">{d.path_prefix}</td>
                        <td className="px-4 py-3"><Badge variant={d.verified ? "default" : "outline"}>{d.verified ? "Verified" : "Pending"}</Badge></td>
                        <td className="px-4 py-3 text-xs">{d.allow_external_destinations ? "Allowed" : "Same-domain"}</td>
                        <td className="px-4 py-3 text-right tabular-nums text-xs">{d.max_redirects}</td>
                        <td className="px-4 py-3 text-right">
                          {canManage && normalizeHost(d.domain) !== activeHost && d.domain !== "localhost" && d.domain !== "127.0.0.1" && (
                            <Button size="icon" variant="ghost" aria-label={`Delete domain ${d.domain}`} className="text-destructive" onClick={() => deleteDomainMut.mutate(d.id)}>
                              <Trash2 className="size-4" />
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </TabsContent>
        )}

        {/* GLOBAL SETTINGS (MASTER ADMIN) */}
        {isPlatform && (
          <TabsContent value="settings">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Platform redirect limits & policies</CardTitle>
                <CardDescription>Changes invalidate the server redirect cache immediately across rules.</CardDescription>
              </CardHeader>
              <CardContent className="grid max-w-2xl gap-4 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label>Global max redirects</Label>
                  <Input
                    type="number"
                    min={10}
                    max={500000}
                    value={activeSettings.global_max_redirects}
                    onChange={(e) => setSettingsDraft({ ...activeSettings, global_max_redirects: Number(e.target.value) || 10000 })}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label>Default business limit</Label>
                  <Input
                    type="number"
                    min={1}
                    max={10000}
                    value={activeSettings.default_business_max_redirects}
                    onChange={(e) => setSettingsDraft({ ...activeSettings, default_business_max_redirects: Number(e.target.value) || 100 })}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label>Max chain hops</Label>
                  <Input
                    type="number"
                    min={1}
                    max={10}
                    value={activeSettings.max_chain_hops}
                    onChange={(e) => setSettingsDraft({ ...activeSettings, max_chain_hops: Number(e.target.value) || 5 })}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label>Server cache TTL (seconds)</Label>
                  <Input
                    type="number"
                    min={5}
                    max={3600}
                    value={activeSettings.cache_ttl_seconds}
                    onChange={(e) => setSettingsDraft({ ...activeSettings, cache_ttl_seconds: Number(e.target.value) || 60 })}
                  />
                </div>
                <label className="flex items-center justify-between gap-3 rounded-xl border border-border p-3 text-sm sm:col-span-2">
                  <span>Allow businesses to create external-domain redirects by default</span>
                  <Switch
                    checked={activeSettings.allow_business_external_redirects}
                    onCheckedChange={(v) => setSettingsDraft({ ...activeSettings, allow_business_external_redirects: v })}
                  />
                </label>
                {canManage && (
                  <div className="sm:col-span-2">
                    <Button variant="hero" disabled={settingsMut.isPending} onClick={() => settingsMut.mutate(activeSettings)}>
                      {settingsMut.isPending && <Loader2 className="animate-spin" />} Save settings
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}
      </Tabs>

      {/* CREATE / EDIT DIALOG */}
      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{form.id ? "Edit redirect" : "Create URL redirect"}</DialogTitle>
            <DialogDescription>
              Validated automatically for loops, redirect chains, duplicates, reserved system routes, and domain ownership.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="rd-domain">Source domain (optional)</Label>
                <Input
                  id="rd-domain"
                  value={form.source_domain}
                  onChange={(e) => setForm((f) => ({ ...f, source_domain: e.target.value }))}
                  placeholder={isPlatform ? `${activeHost} (blank = all)` : "Leave blank for main domain"}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="rd-match">Match type</Label>
                <select
                  id="rd-match"
                  value={form.match_type}
                  onChange={(e) => setForm((f) => ({ ...f, match_type: e.target.value as RedirectMatchType }))}
                  className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="exact">Exact path (/old-page)</option>
                  <option value="prefix">Prefix (/offers/2025)</option>
                  <option value="wildcard">Wildcard (/old-category/*)</option>
                </select>
              </div>
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="rd-source">Source URL / old path *</Label>
              <Input
                id="rd-source"
                value={form.source_path}
                onChange={(e) => setForm((f) => ({ ...f, source_path: e.target.value }))}
                placeholder={isPlatform ? `/old-page or ${activeOrigin}/old-page` : `/p/${businessId}/old-page`}
              />
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="rd-dest">Destination URL / new path *</Label>
              <Input
                id="rd-dest"
                value={form.destination_url}
                onChange={(e) => setForm((f) => ({ ...f, destination_url: e.target.value }))}
                placeholder={form.match_type === "wildcard" ? "/new-category/*" : "/new-page"}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="rd-code">Redirect type</Label>
                <select
                  id="rd-code"
                  value={String(form.status_code)}
                  onChange={(e) => setForm((f) => ({ ...f, status_code: Number(e.target.value) as RedirectStatusCode }))}
                  className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                >
                  {REDIRECT_STATUS_CODES.map((c) => (
                    <option key={c} value={String(c)}>{REDIRECT_STATUS_META[c].label}</option>
                  ))}
                </select>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="rd-priority">Priority (lower runs first)</Label>
                <Input
                  id="rd-priority"
                  type="number"
                  min={0}
                  max={10000}
                  value={form.priority}
                  onChange={(e) => setForm((f) => ({ ...f, priority: Number(e.target.value) || 100 }))}
                />
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <label className="flex items-center justify-between rounded-lg border border-border p-2.5 text-xs">
                <span>Preserve query parameters</span>
                <Switch checked={form.preserve_query} onCheckedChange={(v) => setForm((f) => ({ ...f, preserve_query: v }))} />
              </label>
              <label className="flex items-center justify-between rounded-lg border border-border p-2.5 text-xs">
                <span>Normalize trailing slash</span>
                <Switch checked={form.normalize_trailing_slash} onCheckedChange={(v) => setForm((f) => ({ ...f, normalize_trailing_slash: v }))} />
              </label>
              <label className="flex items-center justify-between rounded-lg border border-border p-2.5 text-xs">
                <span>Case-sensitive match</span>
                <Switch checked={form.case_sensitive} onCheckedChange={(v) => setForm((f) => ({ ...f, case_sensitive: v }))} />
              </label>
              <label className="flex items-center justify-between rounded-lg border border-border p-2.5 text-xs">
                <span>Active immediately</span>
                <Switch checked={form.enabled} onCheckedChange={(v) => setForm((f) => ({ ...f, enabled: v }))} />
              </label>
            </div>

            <label className="flex items-center justify-between rounded-lg border border-border p-2.5 text-xs">
              <span>Allow external destination URL (when authorized)</span>
              <Switch checked={form.allow_external} onCheckedChange={(v) => setForm((f) => ({ ...f, allow_external: v }))} />
            </label>

            <div className="grid gap-1.5">
              <Label htmlFor="rd-notes">Notes (optional)</Label>
              <Input id="rd-notes" maxLength={500} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} placeholder="Reason for redirect or campaign name" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditorOpen(false)}>Cancel</Button>
            <Button variant="hero" disabled={saveMut.isPending || !form.source_path.trim() || !form.destination_url.trim()} onClick={() => saveMut.mutate()}>
              {saveMut.isPending && <Loader2 className="animate-spin" />} {form.id ? "Save changes" : "Create redirect"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* TEST REDIRECT DIALOG */}
      <Dialog open={testOpen} onOpenChange={setTestOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Test URL Redirect</DialogTitle>
            <DialogDescription>Trace every redirect hop, HTTP status code, and potential loop or chain issue.</DialogDescription>
          </DialogHeader>
          <div className="flex gap-2">
            <Input
              value={testUrl}
              onChange={(e) => setTestUrl(e.target.value)}
              placeholder={`${activeOrigin}/old-page?ref=qr`}
            />
            <Button variant="hero" disabled={testMut.isPending || !testUrl.trim()} onClick={() => testMut.mutate(testUrl)}>
              {testMut.isPending ? <Loader2 className="animate-spin" /> : "Trace"}
            </Button>
          </div>
          {testResult && (
            <div className="grid gap-2 rounded-xl border border-border bg-secondary/20 p-3 text-sm">
              <div className="flex items-center gap-2 font-medium">
                {testResult.loopDetected || testResult.chainTooLong ? (
                  <AlertTriangle className="size-4 text-destructive" />
                ) : testResult.matched ? (
                  <CheckCircle2 className="size-4 text-primary" />
                ) : (
                  <Globe className="size-4 text-muted-foreground" />
                )}
                <span>
                  {testResult.loopDetected
                    ? "Redirect loop detected!"
                    : testResult.chainTooLong
                      ? "Redirect chain too long!"
                      : testResult.matched
                        ? `Matched (${testResult.hops.length} hop${testResult.hops.length === 1 ? "" : "s"})`
                        : "No matching active redirect"}
                </span>
              </div>
              {testResult.hops.map((h) => (
                <div key={h.step} className="flex flex-wrap items-center gap-1.5 rounded bg-background/80 p-2 font-mono text-xs">
                  <Badge variant="secondary">{h.statusCode}</Badge>
                  <span className="truncate">{h.url}</span>
                  <ArrowRight className="size-3 text-muted-foreground" />
                  <span className="truncate text-primary">{h.target}</span>
                </div>
              ))}
              {testResult.matched && (
                <p className="text-xs text-muted-foreground">
                  Final destination: <span className="font-mono text-foreground">{testResult.finalUrl}</span>
                  {testResult.externalFinal ? " (external)" : ""}
                </p>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* BULK CSV IMPORT DIALOG */}
      <Dialog open={bulkOpen} onOpenChange={setBulkOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Bulk Import Redirects (CSV)</DialogTitle>
            <DialogDescription>
              Preview and validate up to 500 rules for duplicates, conflicts, loops, reserved routes, and domain authorization before importing.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="glass" onClick={() => setCsvText(sampleCsv)}>Load sample CSV</Button>
              <Button size="sm" variant="ghost" onClick={() => downloadSampleCsv("redirects")}>Download sample CSV</Button>
              <label className="cursor-pointer rounded-md border border-border px-3 py-1.5 text-xs hover:bg-secondary/40">
                Upload .csv file
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (file) setCsvText(await file.text());
                  }}
                />
              </label>
            </div>
            <Textarea
              rows={7}
              value={csvText}
              onChange={(e) => { setCsvText(e.target.value); setBulkReport(null); }}
              placeholder={sampleCsv}
              className="font-mono text-xs"
            />
            {bulkReport && (
              <div className="grid gap-2 rounded-xl border border-border bg-secondary/20 p-3 text-xs">
                <p className="font-medium">
                  {bulkReport.dryRun ? "Preview:" : "Import complete:"} {bulkReport.validCount} valid, {bulkReport.failedCount} failed
                  {!bulkReport.dryRun ? ` (${bulkReport.insertedCount} saved)` : ""}
                </p>
                <div className="max-h-48 overflow-y-auto grid gap-1.5">
                  {bulkReport.results.map((row) => (
                    <div key={row.line} className="rounded bg-background/80 p-2">
                      <div className="flex items-center gap-2">
                        <Badge variant={row.ok ? "default" : "destructive"}>Line {row.line}</Badge>
                        <span className="truncate font-mono">{row.source} → {row.destination}</span>
                      </div>
                      {row.errors.length > 0 && <p className="mt-1 text-destructive">{row.errors.join(" ")}</p>}
                      {row.warnings.length > 0 && <p className="mt-1 text-muted-foreground">{row.warnings.join(" ")}</p>}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setBulkOpen(false)}>Close</Button>
            <Button variant="glass" disabled={bulkMut.isPending || !csvText.trim()} onClick={() => bulkMut.mutate(true)}>
              {bulkMut.isPending && <Loader2 className="animate-spin" />} Preview & validate
            </Button>
            <Button variant="hero" disabled={bulkMut.isPending || !csvText.trim()} onClick={() => bulkMut.mutate(false)}>
              {bulkMut.isPending && <Loader2 className="animate-spin" />} Import valid rows
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
