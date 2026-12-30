import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { usePlatformAccess, useSession } from "@/hooks/use-auth";
import { toast } from "sonner";
import {
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Link2,
  List,
  Loader2,
  MessageSquareReply,
  Minus,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Star,
  TrendingDown,
  TrendingUp,
  Wand2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { Progress } from "@/components/ui/progress";
import { SectionCard, SimpleSelect, Stat } from "@/components/manage/shared";
import { RecordTable, opts, type Row } from "@/components/module/RecordTable";
import { has, NeedsSetup, StatusBadge, useCurrency, type ModuleProps } from "./common";
import { db, errorMessage } from "@/lib/db";
import { readAllPages } from "@/lib/complete-read";
import { formatMoney } from "@/lib/crm-rules";
import { runSeoAudit } from "@/lib/seo-audit.functions";
import { explainAudit, suggestKeywords, writeCaptions } from "@/lib/studio.functions";
import { getGbpPerformance, getGbpProfile, updateGbpProfile } from "@/lib/gbp.functions";
import { getGoogleStatus, syncGoogleReviews } from "@/lib/google-reviews.functions";
import { GBP_DAYS, listingMismatches, periodsToDays, type DayHours } from "@/lib/gbp-rules";
import type { Finding } from "@/lib/seo-audit";
import { KeywordPlanner, loadExistingKeywords } from "@/components/seo/KeywordPlanner";
import { keywordKey, LOCATION_TYPES } from "@/lib/keyword-combos";
import { MediaLibraryPanel } from "@/components/media/MediaLibraryPanel";

const SEV = { high: "Serious", medium: "Worth fixing", low: "Minor" } as const;

export function SeoAuditScreen({ businessId, perms }: ModuleProps) {
  const qc = useQueryClient();
  const run = useServerFn(runSeoAudit);
  const explain = useServerFn(explainAudit);
  const { data: site } = useQuery({
    queryKey: ["biz-website", businessId],
    queryFn: async () =>
      String(
        (
          (await db.from("businesses").select("website").eq("id", businessId).maybeSingle())
            .data as { website?: string } | null
        )?.website ?? "",
      ),
  });
  const { data: audits, error: auditsErr, refetch: refetchAudits } = useQuery({
    queryKey: ["seo-audits", businessId],
    queryFn: async () => {
      const { data: rows, error } = await db
        .from("seo_audits")
        .select("*")
        .eq("business_id", businessId)
        .order("created_at", { ascending: false })
        .limit(20);
      if (error) throw error;
      return (rows ?? []) as Row[];
    },
  });
  const [url, setUrl] = useState("");
  const [pages, setPages] = useState("10");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [explaining, setExplaining] = useState(false);
  const [groupBy, setGroupBy] = useState<"category" | "page">("category");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const write = has(perms, "seo.manage");
  async function go() {
    setBusy(true);
    try {
      const r = await run({
        data: { businessId, url: url || site || "", maxPages: Number(pages) || 10 },
      });
      toast.success(
        `Checked ${r.pages} page(s): score ${r.score}/100, ${r.newRepairItems} new fix item(s)`,
      );
      setOpen(r.auditId);
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
    qc.invalidateQueries({ queryKey: ["seo-audits", businessId] });
    qc.invalidateQueries({ queryKey: ["records", "repair_items", businessId] });
  }
  const curIdx = (audits ?? []).findIndex((a) => a.id === (open ?? audits?.[0]?.id));
  const cur = curIdx >= 0 ? (audits ?? [])[curIdx] : (audits ?? [])[0];
  const prevAudit =
    curIdx >= 0
      ? (audits ?? [])
          .slice(curIdx + 1)
          .find((a) => a["status"] === "done" && a["score"] != null)
      : undefined;
  const scoreDelta =
    cur && cur["status"] === "done" && cur["score"] != null && prevAudit && prevAudit["score"] != null
      ? Number(cur["score"]) - Number(prevAudit["score"])
      : null;
  const findings = useMemo(() => (cur?.["findings"] as Finding[]) ?? [], [cur]);
  const groupedFindings = useMemo(() => {
    const order: Record<Finding["severity"], number> = { high: 0, medium: 1, low: 2 };
    const sorted = [...findings].sort((a, b) => order[a.severity] - order[b.severity]).slice(0, 120);
    const map = new Map<string, Finding[]>();
    for (const f of sorted) {
      const key =
        groupBy === "page" ? f.url || "Site-wide" : f.category || "General";
      const list = map.get(key) ?? [];
      list.push(f);
      map.set(key, list);
    }
    return [...map.entries()].sort((a, b) => {
      const aHigh = a[1].filter((x) => x.severity === "high").length;
      const bHigh = b[1].filter((x) => x.severity === "high").length;
      if (bHigh !== aHigh) return bHigh - aHigh;
      return b[1].length - a[1].length;
    });
  }, [findings, groupBy]);
  return (
    <div className="grid gap-4">
      <SectionCard
        title="Website check"
        description="Checks up to 25 pages of a website: titles, descriptions, headings, phone set-up, images, Google business details (schema), speed basics, robots and sitemap. It follows the site's robots.txt rules."
      >
        {write ? (
          <div className="flex flex-wrap items-end gap-2">
            <div className="grid min-w-[180px] flex-1 gap-1.5">
              <Label htmlFor="sa-url">Website</Label>
              <Input
                id="sa-url"
                placeholder={site || "Add your website in the business profile"}
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            </div>
            <div className="grid w-28 gap-1.5">
              <Label htmlFor="sa-pages">Pages</Label>
              <Input
                id="sa-pages"
                inputMode="numeric"
                value={pages}
                onChange={(e) => setPages(e.target.value)}
              />
            </div>
            <Button variant="hero" disabled={busy || (!url && !site)} onClick={go}>
              {busy ? <Loader2 className="animate-spin" /> : <Play />} Run check
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            You can view results. Ask a manager to run a new check.
          </p>
        )}
      </SectionCard>
      {auditsErr && (
        <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-sm">
          <span>{errorMessage(auditsErr)}</span>
          <Button size="sm" variant="outline" onClick={() => void refetchAudits()}>Retry</Button>
        </div>
      )}
      {cur && (
        <SectionCard
          title={`Result — ${String(cur["url"])}`}
          description={new Date(String(cur["created_at"])).toLocaleString()}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {scoreDelta !== null && (
                <Badge
                  variant={scoreDelta > 0 ? "success" : scoreDelta < 0 ? "destructive" : "secondary"}
                  className="gap-1 tabular-nums"
                >
                  {scoreDelta > 0 ? (
                    <TrendingUp className="size-3" />
                  ) : scoreDelta < 0 ? (
                    <TrendingDown className="size-3" />
                  ) : (
                    <Minus className="size-3" />
                  )}
                  {scoreDelta > 0 ? `+${scoreDelta}` : scoreDelta} pts vs prior
                </Badge>
              )}
              {(audits ?? []).length > 1 && (
                <SimpleSelect
                  id="sa-pick"
                  value={String(cur.id)}
                  onChange={setOpen}
                  options={(audits ?? []).map((a) => ({
                    value: a.id,
                    label: `${new Date(String(a["created_at"])).toLocaleDateString()} · ${a["score"] ?? "—"}`,
                  }))}
                />
              )}
              {cur["status"] === "done" && has(perms, "ai.use") && (
                <Button
                  type="button"
                  size="sm"
                  variant="glass"
                  disabled={explaining}
                  onClick={async () => {
                    setExplaining(true);
                    try {
                      await explain({ data: { businessId, auditId: cur.id } });
                      qc.invalidateQueries({ queryKey: ["seo-audits", businessId] });
                    } catch (e) {
                      toast.error(errorMessage(e));
                    }
                    setExplaining(false);
                  }}
                >
                  {explaining ? <Loader2 className="animate-spin" /> : <Sparkles />} Explain in
                  plain words
                </Button>
              )}
            </div>
          }
        >
          {cur["status"] === "failed" ? (
            <p className="text-sm text-destructive">{String(cur["error"])}</p>
          ) : cur["status"] === "running" ? (
            <Loader2 className="animate-spin" />
          ) : (
            <div className="grid gap-4">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Stat
                  label="Score"
                  value={`${String(cur["score"])}/100`}
                  hint={
                    scoreDelta !== null
                      ? `${scoreDelta > 0 ? "+" : ""}${scoreDelta} pts vs prior (${String(prevAudit?.["score"])})`
                      : undefined
                  }
                />
                <Stat label="Pages checked" value={String(cur["pages_checked"])} />
                <Stat
                  label="Serious"
                  value={findings.filter((f) => f.severity === "high").length}
                />
                <Stat label="All issues" value={findings.length} />
              </div>
              <Progress value={Number(cur["score"] ?? 0)} />
              {cur["summary"] ? (
                <p className="whitespace-pre-wrap rounded-xl bg-secondary/40 p-3 text-sm">
                  {String(cur["summary"])}
                </p>
              ) : null}
              {groupedFindings.length > 0 && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="font-medium text-muted-foreground">Group by:</span>
                      <Button
                        type="button"
                        size="sm"
                        variant={groupBy === "category" ? "hero" : "outline"}
                        onClick={() => {
                          setGroupBy("category");
                          setCollapsed({});
                        }}
                      >
                        Category
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={groupBy === "page" ? "hero" : "outline"}
                        onClick={() => {
                          setGroupBy("page");
                          setCollapsed({});
                        }}
                      >
                        Page
                      </Button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setCollapsed({})}
                      >
                        Expand all
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setCollapsed(
                            Object.fromEntries(groupedFindings.map(([g]) => [g, true])),
                          )
                        }
                      >
                        Collapse all
                      </Button>
                    </div>
                  </div>

                  <div className="grid gap-2.5">
                    {groupedFindings.map(([groupName, groupItems]) => {
                      const isCollapsed = Boolean(collapsed[`${groupBy}:${groupName}`] ?? collapsed[groupName]);
                      const highCount = groupItems.filter((x) => x.severity === "high").length;
                      const medCount = groupItems.filter((x) => x.severity === "medium").length;
                      const lowCount = groupItems.filter((x) => x.severity === "low").length;
                      return (
                        <div key={groupName} className="rounded-xl border border-border bg-card">
                          <button
                            type="button"
                            aria-expanded={!isCollapsed}
                            onClick={() =>
                              setCollapsed((prev) => ({
                                ...prev,
                                [groupName]: !isCollapsed,
                              }))
                            }
                            className="flex w-full flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-left text-sm hover:bg-secondary/30"
                          >
                            <span className="flex min-w-0 items-center gap-2 font-medium">
                              {isCollapsed ? (
                                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                              ) : (
                                <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
                              )}
                              <span className="truncate">{groupName}</span>
                              <Badge variant="secondary" className="tabular-nums">
                                {groupItems.length}
                              </Badge>
                            </span>
                            <span className="flex flex-wrap items-center gap-1.5 text-xs">
                              {highCount > 0 && (
                                <Badge variant="destructive" className="tabular-nums">
                                  {highCount} serious
                                </Badge>
                              )}
                              {medCount > 0 && (
                                <Badge variant="warning" className="tabular-nums">
                                  {medCount} worth fixing
                                </Badge>
                              )}
                              {lowCount > 0 && (
                                <Badge variant="outline" className="tabular-nums">
                                  {lowCount} minor
                                </Badge>
                              )}
                            </span>
                          </button>
                          {!isCollapsed && (
                            <ul className="grid gap-2 border-t border-border p-3">
                              {groupItems.map((f, i) => (
                                <li key={i} className="rounded-xl border border-border/80 bg-surface-alt/40 p-3 text-sm">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <StatusBadge
                                      value={f.severity === "high" ? "urgent" : f.severity}
                                      label={SEV[f.severity]}
                                    />
                                    <span className="font-medium">{f.title}</span>
                                    <span className="text-xs text-muted-foreground">
                                      {groupBy === "page" ? f.category : f.url || "Site-wide"}
                                    </span>
                                  </div>
                                  <p className="mt-1 text-muted-foreground">
                                    {f.detail}
                                    {f.url ? ` — ${f.url}` : ""}
                                  </p>
                                  <p className="mt-1">Fix: {f.fix}</p>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </SectionCard>
      )}
    </div>
  );
}

const REPAIR_STATUS = opts([
  ["open", "Open"],
  ["approved", "Approved to fix"],
  ["applied", "Fixed"],
  ["verified", "Checked & done"],
  ["task", "Sent as a task"],
  ["dismissed", "Dismissed"],
]);
export function RepairCentreScreen({ businessId, perms }: ModuleProps) {
  const qc = useQueryClient();
  const write = has(perms, "seo.manage");
  async function toTask(r: Row, reload: () => void) {
    const { error } = await db.from("staff_tasks").insert({
      business_id: businessId,
      title: `Fix: ${String(r["title"])}`.slice(0, 160),
      details: `${String(r["detail"])}\n\nHow: ${String(r["fix"])}`.slice(0, 2000),
      priority: r["severity"] === "high" ? "high" : "normal",
      status: "todo",
    });
    if (error) {
      toast.error(errorMessage(error));
      return;
    }
    void qc.invalidateQueries({ queryKey: ["staff-tasks", businessId] });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
    const { error: updError } = await db.from("repair_items").update({ status: "task" }).eq("id", r.id).eq("business_id", businessId);
    if (updError) {
      toast.error(`Task created, but couldn't update repair item: ${errorMessage(updError)}`);
      reload();
      return;
    }
    toast.success("Task created");
    reload();
  }
  return (
    <RecordTable
      businessId={businessId}
      table="repair_items"
      title="Repair Centre"
      canWrite={write}
      order={{ column: "created_at" }}
      search={["title", "detail", "category"]}
      description="Every problem found by website checks, listings and your Google profile. Approve a fix, apply it (on your own pages or Google profile) or send it to someone as a task, then mark it checked."
      filters={[
        { key: "status", label: "Status", options: REPAIR_STATUS },
        {
          key: "severity",
          label: "Severity",
          options: opts([
            ["high", "Serious"],
            ["medium", "Worth fixing"],
            ["low", "Minor"],
          ]),
        },
      ]}
      stats={(rows) => [
        { label: "Open", value: rows.filter((r) => r["status"] === "open").length },
        {
          label: "Serious open",
          value: rows.filter((r) => r["status"] === "open" && r["severity"] === "high").length,
        },
        {
          label: "Fixed",
          value: rows.filter((r) => ["applied", "verified"].includes(String(r["status"]))).length,
        },
      ]}
      fields={[
        { key: "title", label: "Problem", required: true, list: true },
        {
          key: "severity",
          label: "Severity",
          type: "select",
          options: opts([
            ["high", "Serious"],
            ["medium", "Worth fixing"],
            ["low", "Minor"],
          ]),
          required: true,
          default: "medium",
          list: true,
        },
        { key: "category", label: "Area", list: true },
        {
          key: "source",
          label: "Found by",
          type: "select",
          options: opts([
            ["audit", "Website check"],
            ["gbp", "Google profile"],
            ["listing", "Listings"],
            ["reviews", "Reviews"],
            ["manual", "Added by hand"],
          ]),
          default: "manual",
          list: true,
        },
        {
          key: "status",
          label: "Status",
          type: "select",
          options: REPAIR_STATUS,
          required: true,
          default: "open",
          list: true,
        },
        { key: "detail", label: "Details", type: "textarea" },
        { key: "fix", label: "How to fix", type: "textarea" },
        { key: "verify_note", label: "Check note", type: "textarea" },
      ]}
      rowActions={(r, reload) =>
        write && ["open", "approved"].includes(String(r["status"])) ? (
          <Button size="sm" variant="ghost" onClick={() => toTask(r, reload)}>
            Make task
          </Button>
        ) : null
      }
    />
  );
}

export function GoogleProfileScreen({ businessId, perms }: ModuleProps) {
  const { user } = useSession();
  const { data: access } = usePlatformAccess(user?.id);
  const isAdmin = !!access?.master;
  const qc = useQueryClient();
  const getP = useServerFn(getGbpProfile);
  const getPerf = useServerFn(getGbpPerformance);
  const upd = useServerFn(updateGbpProfile);
  const googleStatusFn = useServerFn(getGoogleStatus);
  const syncReviewsFn = useServerFn(syncGoogleReviews);
  const prof = useQuery({
    queryKey: ["gbp", businessId],
    queryFn: () => getP({ data: { businessId } }),
    retry: false,
  });
  const googleStatus = useQuery({
    queryKey: ["google-status", businessId],
    queryFn: () => googleStatusFn({ data: { businessId } }),
    enabled: isAdmin || prof.data?.state === "ok",
  });
  const { data: master } = useQuery({
    queryKey: ["biz-master", businessId],
    queryFn: async () => {
      const { data, error } = await db
        .from("businesses")
        .select("name, phone, address, city, website")
        .eq("id", businessId)
        .maybeSingle();
      if (error) throw error;
      const d = data as Record<string, string> | null;
      return {
        name: d?.["name"] ?? "",
        phone: d?.["phone"] ?? "",
        address: [d?.["address"], d?.["city"]].filter(Boolean).join(", "),
        website: d?.["website"] ?? "",
      };
    },
  });
  const [days, setDays] = useState(30);
  const [syncing, setSyncing] = useState(false);
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const perf = useQuery({
    queryKey: ["gbp-perf", businessId, days],
    queryFn: () => getPerf({ data: { businessId, days } }),
    enabled: prof.data?.state === "ok",
    retry: false,
  });
  const [edit, setEdit] = useState<{
    description: string;
    phone: string;
    website: string;
    hours: DayHours[];
  } | null>(null);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setEdit(null);
    setChecked(false);
    setBusy(false);
    setNextPageToken(null);
  }, [businessId]);
  async function syncReviews(pageToken?: string) {
    setSyncing(true);
    try {
      const r = await syncReviewsFn({
        data: { businessId, ...(pageToken ? { pageToken } : {}) },
      });
      setNextPageToken(r.nextPageToken ?? null);
      toast.success(
        `Google reviews synced: ${r.added} new, ${r.updated}${r.hasMore ? " (more available — click Sync next page)" : ""}`,
      );
      void qc.invalidateQueries({ queryKey: ["review-inbox", businessId] });
      void qc.invalidateQueries({ queryKey: ["overview", businessId] });
      void qc.invalidateQueries({ queryKey: ["overview-ops", businessId] });
      void googleStatus.refetch();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSyncing(false);
    }
  }
  if (prof.isLoading) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  if (prof.error)
    return (
      <NeedsSetup title="Couldn't read the Google profile">{errorMessage(prof.error)}</NeedsSetup>
    );
  // Hide unavailable Google Business Profile from business owners until Master Admin configures the API.
  if (prof.data?.state === "not_configured") {
    if (!isAdmin) return null;
    const missing = googleStatus.data?.missing ?? [];
    return (
      <NeedsSetup title="Google Business Profile API not configured yet (Master Admin)">
        <p className="mb-3">
          This screen is currently hidden from business owners and staff. Configure and approve the{" "}
          <strong>Google Business Profile (Google My Business / GBP)</strong> OAuth application to
          enable it for businesses.
        </p>
        {missing.length > 0 && (
          <p className="mb-3 rounded-lg border border-warning/40 bg-warning/10 p-2.5 text-xs">
            <strong>Still required:</strong> {missing.join(" · ")}
          </p>
        )}
        <Button asChild size="sm">
          <Link to="/api-center" search={{ tab: "oauth" }}>
            Open Developer applications
          </Link>
        </Button>
      </NeedsSetup>
    );
  }
  if (prof.data?.state === "expired")
    return (
      <NeedsSetup title="Reconnect your Google account">
        <p className="mb-3">
          {prof.data.message ?? "Your Google Business Profile authorization expired or was revoked."}
        </p>
        {isAdmin ? (
          <p className="text-xs text-muted-foreground">
            Sign in as this business's owner/administrator to reconnect its Google account.
          </p>
        ) : (
          <Button asChild size="sm">
            <Link to="/api-center" search={{ tab: "accounts", business: businessId }}>
              <Link2 /> Reconnect Google account
            </Link>
          </Button>
        )}
      </NeedsSetup>
    );
  if (prof.data?.state === "not_connected")
    return (
      <NeedsSetup title="Connect your own Google account">
        <p className="mb-3">
          {prof.data.message ??
            "Connect your own Google account under Integrations & Social Media → Connected accounts."}{" "}
          Your profile, insights and edits appear here once it is connected and a location is chosen.
        </p>
        {isAdmin ? (
          <p className="text-xs text-muted-foreground">
            Master Admin configures developer applications only. Sign in as this business's
            owner/administrator to connect its Google account.
          </p>
        ) : (
          <Button asChild size="sm">
            <Link to="/api-center" search={{ tab: "accounts", business: businessId }}>
              <Link2 /> Connect Google account
            </Link>
          </Button>
        )}
      </NeedsSetup>
    );
  if (prof.data?.state === "not_linked")
    return (
      <NeedsSetup title="Choose your Google profile">
        <p className="mb-3">
          After connecting your own Google account, pick this business's profile under Integrations
          &amp; Social Media → Connected accounts.
        </p>
        {!isAdmin && (
          <Button asChild size="sm">
            <Link to="/api-center" search={{ tab: "accounts", business: businessId }}>
              <Link2 /> Choose Google location
            </Link>
          </Button>
        )}
      </NeedsSetup>
    );
  const loc = prof.data!.location!;
  const comp = prof.data!.completeness!;
  const owner = perms.all;
  const e = edit ?? {
    description: loc.profile?.description ?? "",
    phone: loc.phoneNumbers?.primaryPhone ?? "",
    website: loc.websiteUri ?? "",
    hours: periodsToDays(loc.regularHours?.periods),
  };
  const set = (p: Partial<typeof e>) => {
    setEdit({ ...e, ...p });
    setChecked(false);
  };
  async function save(confirm: boolean) {
    setBusy(true);
    try {
      const r = await upd({
        data: {
          businessId,
          confirm,
          description: e.description,
          phone: e.phone,
          website: e.website,
          hours: e.hours,
        },
      });
      if (r.validatedOnly) {
        setChecked(true);
        toast.success("Google accepted these changes. Press “Apply to Google” to save them.");
      } else {
        toast.success("Saved to Google");
        setEdit(null);
        setChecked(false);
        qc.invalidateQueries({ queryKey: ["gbp", businessId] });
      }
    } catch (x) {
      toast.error(errorMessage(x));
    }
    setBusy(false);
  }
  const t = perf.data?.totals ?? {};
  const views = [
    "BUSINESS_IMPRESSIONS_DESKTOP_MAPS",
    "BUSINESS_IMPRESSIONS_DESKTOP_SEARCH",
    "BUSINESS_IMPRESSIONS_MOBILE_MAPS",
    "BUSINESS_IMPRESSIONS_MOBILE_SEARCH",
  ].reduce((a, k) => a + (t[k] ?? 0), 0);
  const gbpAddress = [
    ...(loc.storefrontAddress?.addressLines ?? []),
    loc.storefrontAddress?.locality,
    loc.storefrontAddress?.administrativeArea,
    loc.storefrontAddress?.postalCode,
  ]
    .filter(Boolean)
    .join(", ");
  const profileMismatches = master
    ? listingMismatches(master, {
        name: loc.title ?? "",
        phone: e.phone,
        address: gbpAddress,
        website: e.website,
      })
    : [];
  const phoneNeedsFill = Boolean(
    master?.phone && (profileMismatches.includes("phone") || !e.phone.trim()),
  );
  const websiteNeedsFill = Boolean(
    master?.website && (profileMismatches.includes("website") || !e.website.trim()),
  );
  const perfEntries = Object.entries(t);
  const maxPerfVal = Math.max(1, ...perfEntries.map(([, v]) => Number(v) || 0));
  const topKeywords = (perf.data?.keywords ?? []).slice(0, 20);
  const maxKwVal = Math.max(1, ...topKeywords.map((k) => Number(k.value) || 0));
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Profile complete" value={`${comp.score}%`} />
        <Stat label="Verified" value={loc.metadata?.hasVoiceOfMerchant ? "Yes" : "Not yet"} />
        <Stat
          label={`Profile views (${days} days)`}
          value={perf.isLoading ? "…" : views.toLocaleString("en-IN")}
        />
        <Stat
          label="Calls · website · directions"
          value={
            perf.isLoading
              ? "…"
              : `${t["CALL_CLICKS"] ?? 0} · ${t["WEBSITE_CLICKS"] ?? 0} · ${t["BUSINESS_DIRECTION_REQUESTS"] ?? 0}`
          }
        />
      </div>
      <SectionCard
        title={loc.title ?? "Google profile"}
        description={[
          loc.categories?.primaryCategory?.displayName,
          ...(loc.categories?.additionalCategories ?? []).map((c) => c.displayName).filter(Boolean),
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="glass" disabled={syncing} onClick={() => void syncReviews()}>
              {syncing ? <Loader2 className="animate-spin" /> : <RefreshCw />} Sync reviews
            </Button>
            {nextPageToken && (
              <Button
                size="sm"
                variant="outline"
                disabled={syncing}
                onClick={() => void syncReviews(nextPageToken)}
              >
                {syncing ? <Loader2 className="animate-spin" /> : <RefreshCw />} Sync next page
              </Button>
            )}
            <Button asChild size="sm" variant="glass">
              <Link to="/manage/$businessId" params={{ businessId }} search={{ tab: "responses" }}>
                <MessageSquareReply /> Reply studio
              </Link>
            </Button>
            <Button size="sm" variant="outline" onClick={() => { void prof.refetch(); void perf.refetch(); }}>
              <RefreshCw /> Refresh
            </Button>
            {loc.metadata?.mapsUri && (
              <Button asChild size="sm" variant="glass">
                <a href={loc.metadata.mapsUri} target="_blank" rel="noreferrer">
                  <ExternalLink /> Maps
                </a>
              </Button>
            )}
            {loc.metadata?.newReviewUri && (
              <Button asChild size="sm" variant="outline">
                <a href={loc.metadata.newReviewUri} target="_blank" rel="noreferrer">
                  <ExternalLink /> Review link
                </a>
              </Button>
            )}
          </div>
        }
      >
        {(loc.storefrontAddress || loc.serviceArea || loc.metadata?.placeId || (loc.specialHours?.specialHourPeriods?.length ?? 0) > 0) && (
          <div className="mb-3 grid gap-1 rounded-lg border border-border/70 bg-muted/30 p-3 text-xs text-muted-foreground sm:grid-cols-2">
            {loc.storefrontAddress && (
              <p>
                <strong>Address:</strong>{" "}
                {[
                  ...(loc.storefrontAddress.addressLines ?? []),
                  loc.storefrontAddress.locality,
                  loc.storefrontAddress.administrativeArea,
                  loc.storefrontAddress.postalCode,
                ]
                  .filter(Boolean)
                  .join(", ")}
              </p>
            )}
            {!loc.storefrontAddress && loc.serviceArea?.businessType && (
              <p>
                <strong>Service area:</strong> {loc.serviceArea.businessType.replace(/_/g, " ").toLowerCase()}
              </p>
            )}
            {loc.metadata?.placeId && (
              <p className="break-all">
                <strong>Place ID:</strong> <code>{loc.metadata.placeId}</code>
              </p>
            )}
            {(loc.specialHours?.specialHourPeriods?.length ?? 0) > 0 && (
              <p>
                <strong>Special / holiday hours:</strong> {loc.specialHours!.specialHourPeriods!.length} saved on Google
              </p>
            )}
            {googleStatus.data?.lastSynced && (
              <p>
                <strong>Last review sync:</strong> {new Date(googleStatus.data.lastSynced).toLocaleString()}
              </p>
            )}
          </div>
        )}
        {comp.missing.length > 0 && (
          <p className="mb-3 text-sm">
            Still missing: <span className="text-muted-foreground">{comp.missing.join(", ")}</span>
          </p>
        )}
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="gp-desc">Description ({e.description.length}/750)</Label>
            <Textarea
              id="gp-desc"
              rows={5}
              maxLength={750}
              disabled={!owner}
              value={e.description}
              onChange={(x) => set({ description: x.target.value })}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {owner && master && (phoneNeedsFill || websiteNeedsFill) && (
              <div className="alert-clear-warning flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-xs sm:col-span-2">
                <div className="min-w-0 space-y-0.5">
                  <p className="font-semibold">
                    Differs from Business Setup ({[phoneNeedsFill ? "phone" : "", websiteNeedsFill ? "website" : ""].filter(Boolean).join(" & ")})
                  </p>
                  <p className="text-muted-foreground">
                    {[
                      phoneNeedsFill ? `Setup phone: ${master.phone}` : "",
                      websiteNeedsFill ? `Setup website: ${master.website}` : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="glass"
                  onClick={() =>
                    set({
                      ...(phoneNeedsFill ? { phone: master.phone } : {}),
                      ...(websiteNeedsFill ? { website: master.website } : {}),
                    })
                  }
                >
                  Fill from Business Setup
                </Button>
              </div>
            )}
            <div className="grid gap-1.5">
              <Label htmlFor="gp-phone">Phone</Label>
              <Input
                id="gp-phone"
                disabled={!owner}
                value={e.phone}
                onChange={(x) => set({ phone: x.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="gp-web">Website (your own domain)</Label>
              <Input
                id="gp-web"
                disabled={!owner}
                value={e.website}
                onChange={(x) => set({ website: x.target.value })}
              />
            </div>
          </div>
          <div>
            <p className="mb-2 text-sm font-medium">Opening hours</p>
            <div className="grid gap-2">
              {GBP_DAYS.map((d) => {
                const shifts = e.hours
                  .map((item, idx) => ({ ...item, idx }))
                  .filter((x) => x.day === d);
                return (
                  <div key={d} className="grid gap-1.5 rounded-lg border border-border/50 p-2 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex w-20 shrink-0 items-center gap-1 font-medium">
                        <input
                          type="checkbox"
                          disabled={!owner}
                          checked={shifts.length > 0}
                          onChange={(x) =>
                            set({
                              hours: x.target.checked
                                ? [...e.hours, { day: d, open: "09:00", close: "18:00" }]
                                : e.hours.filter((y) => y.day !== d),
                            })
                          }
                        />
                        {d.slice(0, 1) + d.slice(1, 3).toLowerCase()}
                      </label>
                      {owner && shifts.length > 0 && e.hours.length < 28 && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            set({
                              hours: [...e.hours, { day: d, open: "17:00", close: "21:00" }],
                            })
                          }
                        >
                          <Plus className="size-3.5" /> Add shift
                        </Button>
                      )}
                      {shifts.length === 0 && (
                        <span className="text-muted-foreground">Closed</span>
                      )}
                    </div>
                    {shifts.map((h) => (
                      <div key={h.idx} className="flex flex-wrap items-center gap-2 pl-5">
                        <Input
                          type="time"
                          aria-label={`${d} opens`}
                          className="min-w-0 flex-1 sm:w-28 sm:flex-none"
                          disabled={!owner}
                          value={h.open}
                          onChange={(x) =>
                            set({
                              hours: e.hours.map((y, idx) =>
                                idx === h.idx ? { ...y, open: x.target.value } : y,
                              ),
                            })
                          }
                        />
                        –
                        {h.close === "24:00" ? (
                          <div className="flex items-center gap-1.5">
                            <span className="rounded-md border border-border bg-muted px-2 py-1 text-xs font-medium">
                              24:00 (end of day)
                            </span>
                            {owner && (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  set({
                                    hours: e.hours.map((y, idx) =>
                                      idx === h.idx ? { ...y, close: "23:00" } : y,
                                    ),
                                  })
                                }
                              >
                                Edit
                              </Button>
                            )}
                          </div>
                        ) : (
                          <>
                            <Input
                              type="time"
                              aria-label={`${d} closes`}
                              className="min-w-0 flex-1 sm:w-28 sm:flex-none"
                              disabled={!owner}
                              value={h.close}
                              onChange={(x) =>
                                set({
                                  hours: e.hours.map((y, idx) =>
                                    idx === h.idx ? { ...y, close: x.target.value } : y,
                                  ),
                                })
                              }
                            />
                            {owner && (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  set({
                                    hours: e.hours.map((y, idx) =>
                                      idx === h.idx ? { ...y, close: "24:00" } : y,
                                    ),
                                  })
                                }
                              >
                                24:00
                              </Button>
                            )}
                          </>
                        )}
                        {owner && shifts.length > 1 && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="text-destructive"
                            onClick={() =>
                              set({ hours: e.hours.filter((_, idx) => idx !== h.idx) })
                            }
                          >
                            Remove
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
          {owner && edit && (
            <div className="flex flex-wrap gap-2">
              <Button variant="glass" disabled={busy} onClick={() => save(false)}>
                {busy && !checked ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Check
                with Google
              </Button>
              <Button variant="hero" disabled={busy || !checked} onClick={() => save(true)}>
                Apply to Google
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  setEdit(null);
                  setChecked(false);
                }}
              >
                Undo
              </Button>
            </div>
          )}
          {!owner && (
            <p className="text-xs text-muted-foreground">
              Only the owner or a manager can change the Google profile.
            </p>
          )}
        </div>
      </SectionCard>
      <SectionCard
        title="Google's numbers"
        description={
          perf.data
            ? `Google's own counts from ${perf.data.from} to ${perf.data.to}. Clicks on “call” don't prove a call happened, and direction requests don't prove a visit.`
            : ""
        }
        actions={
          <SimpleSelect
            id="gp-days"
            value={String(days)}
            onChange={(v) => setDays(Number(v))}
            options={opts([
              ["30", "30 days"],
              ["90", "90 days"],
              ["180", "180 days"],
            ])}
          />
        }
      >
        {perf.error ? (
          <p className="text-sm text-destructive">{errorMessage(perf.error)}</p>
        ) : perf.isLoading ? (
          <Loader2 className="animate-spin" />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            <ul className="grid gap-2.5 text-sm">
              {perfEntries.map(([k, v]) => {
                const num = Number(v) || 0;
                const pct = Math.round((num / maxPerfVal) * 100);
                return (
                  <li key={k} className="grid gap-1">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="min-w-0 break-words text-muted-foreground">
                        {k.replace(/_/g, " ").toLowerCase()}
                      </span>
                      <span className="shrink-0 font-medium tabular-nums">
                        {num.toLocaleString("en-IN")}
                      </span>
                    </div>
                    <Progress value={pct} className="h-1.5" />
                  </li>
                );
              })}
            </ul>
            <div>
              <p className="mb-2 text-sm font-medium">Searches that showed your profile</p>
              {topKeywords.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Google hasn't shared search words yet.
                </p>
              ) : (
                <ul className="grid gap-2.5 text-sm">
                  {topKeywords.map((k) => {
                    const num = Number(k.value) || 0;
                    const pct = Math.round((num / maxKwVal) * 100);
                    return (
                      <li key={k.keyword} className="grid gap-1">
                        <div className="flex flex-wrap justify-between gap-2">
                          <span className="min-w-0 break-words">{k.keyword}</span>
                          <span className="shrink-0 font-medium text-muted-foreground tabular-nums">
                            {num.toLocaleString("en-IN")}
                          </span>
                        </div>
                        <Progress value={pct} className="h-1.5" />
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        )}
      </SectionCard>
    </div>
  );
}

export function ListingsScreen({ businessId, perms }: ModuleProps) {
  const write = has(perms, "seo.manage");
  const { data: master } = useQuery({
    queryKey: ["biz-master", businessId],
    queryFn: async () => {
      const { data, error } = await db
        .from("businesses")
        .select("name, phone, address, city, website")
        .eq("id", businessId)
        .maybeSingle();
      if (error) throw error;
      const d = data as Record<string, string> | null;
      return {
        name: d?.["name"] ?? "",
        phone: d?.["phone"] ?? "",
        address: [d?.["address"], d?.["city"]].filter(Boolean).join(", "),
        website: d?.["website"] ?? "",
      };
    },
  });
  return (
    <RecordTable
      businessId={businessId}
      table="listings"
      title="Listings manager"
      canWrite={write}
      order={{ column: "platform", ascending: true }}
      description={`Add each place your business is listed (Justdial, Facebook, Bing, Apple Maps, Sulekha…) and paste what it shows. We compare it with your master details${master ? `: ${master.name} · ${master.phone} · ${master.address}` : ""}.`}
      stats={(rows) => [
        { label: "Listings", value: rows.length },
        { label: "Matching", value: rows.filter((r) => r["status"] === "match").length },
        {
          label: "Need fixing",
          value: rows.filter((r) =>
            ["mismatch", "duplicate", "missing"].includes(String(r["status"])),
          ).length,
        },
      ]}
      fields={[
        {
          key: "platform",
          label: "Platform",
          required: true,
          list: true,
          placeholder: "e.g. Justdial",
        },
        { key: "url", label: "Listing link", type: "url" },
        { key: "listed_name", label: "Name shown", list: true },
        { key: "listed_phone", label: "Phone shown", list: true },
        { key: "listed_address", label: "Address shown" },
        { key: "listed_website", label: "Website shown" },
        {
          key: "status",
          label: "Status",
          type: "select",
          options: opts([
            ["unchecked", "Not checked"],
            ["match", "Matches"],
            ["mismatch", "Wrong details"],
            ["duplicate", "Duplicate"],
            ["missing", "Not listed"],
          ]),
          list: true,
          form: false,
        },
        {
          key: "mismatches",
          label: "Wrong fields",
          list: true,
          form: false,
          render: (r) => ((r["mismatches"] as string[]) ?? []).join(", ") || "—",
        },
        { key: "notes", label: "Notes", type: "textarea" },
      ]}
      transform={(v) => {
        if (!master) return v;
        const mm = listingMismatches(master, {
          name: String(v["listed_name"] ?? ""),
          phone: String(v["listed_phone"] ?? ""),
          address: String(v["listed_address"] ?? ""),
          website: String(v["listed_website"] ?? ""),
        });
        const any = [v["listed_name"], v["listed_phone"], v["listed_address"]].some(Boolean);
        return {
          ...v,
          mismatches: mm,
          status: !any ? "unchecked" : mm.length ? "mismatch" : "match",
          last_checked_at: new Date().toISOString(),
        };
      }}
    />
  );
}

export function KeywordsScreen({ businessId, perms }: ModuleProps) {
  const qc = useQueryClient();
  const suggest = useServerFn(suggestKeywords);
  const [ideas, setIdeas] = useState<{ keyword: string; intent: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const write = has(perms, "seo.manage");
  async function add(k: { keyword: string; intent: string }) {
    try {
      const have = await loadExistingKeywords(businessId);
      if (have.some((e) => keywordKey(e.keyword, e.location) === keywordKey(k.keyword, ""))) {
        toast.info("That keyword is already saved.");
        setIdeas((x) => x.filter((y) => y.keyword !== k.keyword));
        return;
      }
    } catch (e) {
      toast.error(errorMessage(e));
      return;
    }
    const { error } = await db
      .from("seo_keywords")
      .insert({ business_id: businessId, keyword: k.keyword, intent: k.intent, source: "ai" });
    if (error) toast.error(errorMessage(error));
    else {
      setIdeas((x) => x.filter((y) => y.keyword !== k.keyword));
      qc.invalidateQueries({ queryKey: ["records", "seo_keywords", businessId] });
    }
  }
  return (
    <div className="grid gap-4">
      {write && has(perms, "ai.use") && (
        <SectionCard
          title="Keyword ideas"
          description="AI suggests phrases people type when looking for a business like yours. No search volumes are invented."
          actions={
            <Button
              size="sm"
              variant="hero"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  setIdeas(await suggest({ data: { businessId, language: "English" } }));
                } catch (e) {
                  toast.error(errorMessage(e));
                }
                setBusy(false);
              }}
            >
              {busy ? <Loader2 className="animate-spin" /> : <Wand2 />} Suggest keywords
            </Button>
          }
        >
          {ideas.length === 0 ? (
            <p className="text-sm text-muted-foreground">Press “Suggest keywords”.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {ideas.map((k) => (
                <Button key={k.keyword} size="sm" variant="glass" onClick={() => add(k)}>
                  <Plus /> {k.keyword}
                </Button>
              ))}
            </div>
          )}
        </SectionCard>
      )}
      {write && <KeywordPlanner businessId={businessId} />}
      <RecordTable
        businessId={businessId}
        table="seo_keywords"
        title="Target keywords"
        canWrite={write}
        order={{ column: "created_at" }}
        search={["keyword", "location"]}
        fields={[
          { key: "keyword", label: "Keyword", required: true, list: true },
          { key: "service", label: "Service", list: true },
          { key: "location", label: "Town / area", list: true },
          {
            key: "location_type",
            label: "Place type",
            type: "select",
            options: opts([
              ...LOCATION_TYPES.map(([k, l]) => [k, l] as [string, string]),
              ["near_me", "Near me"],
            ]),
            default: "",
          },
          {
            key: "keyword_role",
            label: "Keyword type",
            type: "select",
            options: opts([
              ["primary", "Primary"],
              ["secondary", "Secondary"],
              ["competitor", "Competitor (for analysis)"],
            ]),
            default: "secondary",
            list: true,
          },
          { key: "language", label: "Language" },
          { key: "intent", label: "Intent", list: true },
          {
            key: "priority",
            label: "Priority",
            type: "select",
            options: opts([
              ["high", "High"],
              ["medium", "Medium"],
              ["low", "Low"],
            ]),
            default: "medium",
            list: true,
          },
          { key: "source", label: "Source", list: true, form: false },
          { key: "notes", label: "Notes" },
        ]}
        transform={(v) => ({
          ...v,
          location_type: v["location_type"] ?? "",
          keyword_role: v["keyword_role"] ?? "secondary",
          priority: v["priority"] ?? "medium",
        })}
      />
      <NeedsSetup title="Rank tracker and map grid">
        Daily Google rank positions and the map grid need a paid ranking-data provider. Your
        keywords are saved and will be tracked as soon as one is connected. Until then, use
        “Searches that showed your profile” on the Google profile page — those are Google's own
        numbers.
      </NeedsSetup>
    </div>
  );
}

export function CompetitorsScreen({ businessId, perms }: ModuleProps) {
  const ownReviewsQ = useQuery({
    queryKey: ["competitors-own-benchmark", businessId],
    queryFn: async () => {
      const [bizRes, inboxRows] = await Promise.all([
        db.from("businesses").select("name").eq("id", businessId).maybeSingle(),
        readAllPages<{ rating: number; source: string }>((from, to) =>
          db
            .from("review_inbox")
            .select("rating, source")
            .eq("business_id", businessId)
            .order("id")
            .range(from, to),
        ),
      ]);
      if (bizRes.error) throw bizRes.error;
      const valid = inboxRows.filter((r) => Number(r.rating) > 0);
      const googleOnly = valid.filter((r) => String(r.source).toLowerCase() === "google");
      const sample = googleOnly.length > 0 ? googleOnly : valid;
      const avgRating =
        sample.length > 0
          ? sample.reduce((sum, r) => sum + Number(r.rating), 0) / sample.length
          : null;
      return {
        businessName: String((bizRes.data as { name?: string } | null)?.name ?? "Your business"),
        avgRating,
        reviewCount: sample.length,
        sourceLabel: googleOnly.length > 0 ? "Google reviews" : "Synced inbox reviews",
      };
    },
  });
  const compListQ = useQuery({
    queryKey: ["records", "competitors", businessId, null],
    queryFn: () =>
      readAllPages<Row>((from, to) =>
        db
          .from("competitors")
          .select("*")
          .eq("business_id", businessId)
          .order("name", { ascending: true })
          .order("id")
          .range(from, to),
      ),
  });
  const compRows = compListQ.data ?? [];
  const ratedComps = compRows.filter((c) => c["rating"] != null && Number(c["rating"]) > 0);
  const compAvgRating =
    ratedComps.length > 0
      ? ratedComps.reduce((s, c) => s + Number(c["rating"]), 0) / ratedComps.length
      : null;
  const countedComps = compRows.filter(
    (c) => c["review_count"] != null && Number(c["review_count"]) >= 0,
  );
  const compAvgReviews =
    countedComps.length > 0
      ? Math.round(
          countedComps.reduce((s, c) => s + Number(c["review_count"]), 0) / countedComps.length,
        )
      : null;
  const own = ownReviewsQ.data;
  const ratingGap =
    own?.avgRating != null && compAvgRating != null ? own.avgRating - compAvgRating : null;
  const maxBenchReviews = Math.max(
    1,
    own?.reviewCount ?? 0,
    ...compRows.map((c) => Number(c["review_count"] ?? 0)),
  );

  return (
    <div className="grid gap-4">
      <SectionCard
        title="Rating & review benchmark"
        description={`Compares ${own?.businessName ?? "your business"} (${own?.sourceLabel ?? "reviews"}) against tracked competitors.`}
        actions={
          ratingGap !== null ? (
            <Badge
              variant={ratingGap >= 0 ? "success" : "destructive"}
              className="gap-1 tabular-nums"
            >
              {ratingGap >= 0 ? (
                <TrendingUp className="size-3" />
              ) : (
                <TrendingDown className="size-3" />
              )}
              {ratingGap >= 0 ? `+${ratingGap.toFixed(2)}` : ratingGap.toFixed(2)} ★ vs competitor avg
            </Badge>
          ) : undefined
        }
      >
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat
            label="Your rating"
            value={own?.avgRating != null ? `${own.avgRating.toFixed(1)} ★` : "—"}
            hint={`${own?.reviewCount ?? 0} ${own?.sourceLabel ?? "reviews"}`}
          />
          <Stat
            label="Competitor avg rating"
            value={compAvgRating != null ? `${compAvgRating.toFixed(1)} ★` : "—"}
            hint={`Across ${ratedComps.length} tracked`}
          />
          <Stat
            label="Your reviews"
            value={own?.reviewCount ?? 0}
            hint={
              compAvgReviews != null
                ? `${(own?.reviewCount ?? 0) - compAvgReviews >= 0 ? "+" : ""}${(own?.reviewCount ?? 0) - compAvgReviews} vs avg`
                : undefined
            }
          />
          <Stat
            label="Competitor avg reviews"
            value={compAvgReviews != null ? compAvgReviews : "—"}
            hint={`Across ${countedComps.length} tracked`}
          />
        </div>

        {(own?.avgRating != null || compRows.length > 0) && (
          <div className="mt-4 grid gap-3 rounded-xl border border-border bg-surface-alt/40 p-3.5 text-sm">
            <div className="grid gap-1.5">
              <div className="flex items-center justify-between gap-2 text-xs font-medium">
                <span className="flex items-center gap-1.5">
                  <Star className="size-3.5 fill-primary text-primary" />
                  {own?.businessName ?? "Your business"} (You)
                </span>
                <span className="tabular-nums">
                  {own?.avgRating != null ? `${own.avgRating.toFixed(1)} ★` : "—"} ·{" "}
                  {own?.reviewCount ?? 0} reviews
                </span>
              </div>
              <Progress value={own?.avgRating != null ? (own.avgRating / 5) * 100 : 0} className="h-2" />
            </div>

            {compRows.slice(0, 6).map((c) => {
              const r = c["rating"] != null ? Number(c["rating"]) : null;
              const rc = c["review_count"] != null ? Number(c["review_count"]) : null;
              const delta = r != null && own?.avgRating != null ? own.avgRating - r : null;
              return (
                <div key={c.id} className="grid gap-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium">{String(c["name"])}</span>
                    <span className="flex items-center gap-2 tabular-nums text-muted-foreground">
                      <span>
                        {r != null ? `${r.toFixed(1)} ★` : "—"} · {rc ?? "—"} reviews
                      </span>
                      {delta !== null && (
                        <Badge variant={delta >= 0 ? "success" : "warning"} className="text-[10px]">
                          You {delta >= 0 ? `+${delta.toFixed(1)}` : delta.toFixed(1)}
                        </Badge>
                      )}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Progress value={r != null ? (r / 5) * 100 : 0} className="h-1.5" />
                    <Progress
                      value={rc != null ? Math.round((rc / maxBenchReviews) * 100) : 0}
                      className="h-1.5"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>

      <RecordTable
        businessId={businessId}
        table="competitors"
        title="Competitors"
        description="Keep notes on nearby competitors to spot gaps you can fill."
        canWrite={has(perms, "seo.manage")}
        order={{ column: "name", ascending: true }}
        fields={[
          { key: "name", label: "Name", required: true, list: true },
          { key: "website", label: "Website", type: "url", list: true },
          { key: "maps_url", label: "Google Maps link", type: "url" },
          { key: "rating", label: "Google rating", type: "number", list: true },
          { key: "review_count", label: "Reviews", type: "number", list: true },
          { key: "strengths", label: "What they do well", type: "textarea" },
          { key: "weaknesses", label: "Where they are weak", type: "textarea" },
          { key: "notes", label: "Notes", type: "textarea" },
        ]}
        transform={(v) =>
          v["rating"] != null && (Number(v["rating"]) < 0 || Number(v["rating"]) > 5)
            ? "Rating is 0–5"
            : v
        }
      />
    </div>
  );
}

export function CampaignsScreen({ businessId, perms }: ModuleProps) {
  const currency = useCurrency(businessId);
  return (
    <RecordTable
      businessId={businessId}
      table="marketing_campaigns"
      title="Campaigns"
      currency={currency}
      canWrite={has(perms, "marketing.manage")}
      order={{ column: "created_at" }}
      description="Plan campaigns and record what they cost and brought in. Ads are not run from here until an ads account is connected."
      stats={(rows) => {
        const spent = rows.reduce((a, r) => a + Number(r["spent"]), 0);
        const rev = rows.reduce((a, r) => a + Number(r["revenue"]), 0);
        const leads = rows.reduce((a, r) => a + Number(r["leads_count"]), 0);
        return [
          { label: "Active", value: rows.filter((r) => r["status"] === "active").length },
          { label: "Spent", value: formatMoney(spent, currency) },
          {
            label: "Leads",
            value: leads,
            hint: leads > 0 ? `CPL ${formatMoney(spent / leads, currency)}` : "No leads yet",
          },
          {
            label: "Return",
            value: spent ? `${(rev / spent).toFixed(1)}×` : "—",
            hint: "Revenue ÷ spend",
          },
        ];
      }}
      fields={[
        { key: "name", label: "Name", required: true, list: true },
        { key: "goal", label: "Goal" },
        {
          key: "channel",
          label: "Channel",
          list: true,
          placeholder: "e.g. Instagram, flyers, Google Ads",
        },
        {
          key: "status",
          label: "Status",
          type: "select",
          options: opts([
            ["planned", "Planned"],
            ["active", "Active"],
            ["paused", "Paused"],
            ["completed", "Completed"],
          ]),
          default: "planned",
          list: true,
        },
        { key: "start_date", label: "Start", type: "date" },
        { key: "end_date", label: "End", type: "date", list: true },
        { key: "budget", label: "Budget", type: "money", list: true },
        {
          key: "spent",
          label: "Spent & Budget",
          type: "money",
          list: true,
          render: (r) => {
            const budget = Number(r["budget"] ?? 0);
            const spent = Number(r["spent"] ?? 0);
            const pct = budget > 0 ? Math.round((spent / budget) * 100) : 0;
            const over = budget > 0 && spent > budget;
            return (
              <div className="min-w-[120px] space-y-1">
                <span className={`tabular-nums ${over ? "font-semibold text-destructive" : ""}`}>
                  {formatMoney(spent, currency)}
                </span>
                {budget > 0 && (
                  <div className="space-y-0.5">
                    <Progress value={Math.min(100, pct)} className="h-1.5" />
                    <span
                      className={`block text-[10px] tabular-nums ${over ? "text-destructive" : "text-muted-foreground"}`}
                    >
                      {pct}% of {formatMoney(budget, currency)}
                    </span>
                  </div>
                )}
              </div>
            );
          },
        },
        { key: "leads_count", label: "Leads", type: "number", list: true },
        {
          key: "cpl",
          label: "CPL",
          list: true,
          form: false,
          render: (r) => {
            const spent = Number(r["spent"] ?? 0);
            const leads = Number(r["leads_count"] ?? 0);
            return leads > 0 ? (
              <span className="font-medium tabular-nums">{formatMoney(spent / leads, currency)}</span>
            ) : (
              <span className="text-muted-foreground">—</span>
            );
          },
        },
        { key: "revenue", label: "Revenue", type: "money" },
        { key: "notes", label: "Notes", type: "textarea" },
      ]}
    />
  );
}

const CHANNELS = opts([
  ["instagram", "Instagram"],
  ["facebook", "Facebook"],
  ["google_post", "Google post"],
  ["whatsapp", "WhatsApp"],
  ["linkedin", "LinkedIn"],
  ["youtube", "YouTube"],
  ["x", "X"],
  ["blog", "Blog"],
  ["email", "Email"],
  ["other", "Other"],
]);
const CALENDAR_STATUS_CLASS: Record<string, string> = {
  idea: "border-border bg-secondary text-secondary-foreground",
  draft: "border-warning/35 bg-warning-container text-warning",
  ready: "border-primary/35 bg-primary/15 text-primary",
  posted: "border-success/35 bg-success-container text-success",
  cancelled: "border-destructive/30 bg-destructive-container text-destructive line-through opacity-75",
};

const CHANNEL_LABEL_MAP = Object.fromEntries(CHANNELS.map((c) => [c.value, c.label]));

function toLocalYmd(isoOrDate: unknown): string {
  if (!isoOrDate) return "";
  const d = new Date(String(isoOrDate));
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function ContentCalendarScreen({ businessId, perms }: ModuleProps) {
  const write = useServerFn(writeCaptions);
  const [topic, setTopic] = useState("");
  const [channel, setChannel] = useState("instagram");
  const [opts3, setOpts3] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<"table" | "calendar">("table");
  const [monthCursor, setMonthCursor] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [selectedYmd, setSelectedYmd] = useState<string | null>(null);
  const [slotOpen, setSlotOpen] = useState(false);
  const [slotForm, setSlotForm] = useState({
    title: "",
    channel: "instagram",
    status: "draft",
    scheduledFor: "",
    caption: "",
  });
  const [slotBusy, setSlotBusy] = useState(false);
  const qc = useQueryClient();
  const can = has(perms, "marketing.manage");

  const calQ = useQuery({
    queryKey: ["records", "content_calendar", businessId, null],
    queryFn: () =>
      readAllPages<Row>((from, to) =>
        db
          .from("content_calendar")
          .select("*")
          .eq("business_id", businessId)
          .order("scheduled_for", { ascending: true })
          .order("id")
          .range(from, to),
      ),
  });
  const calRows = useMemo(() => calQ.data ?? [], [calQ.data]);

  async function use(caption: string) {
    const { error } = await db.from("content_calendar").insert({
      business_id: businessId,
      title: topic.slice(0, 200) || "Post",
      channel,
      caption,
      status: "draft",
      ...(selectedYmd ? { scheduled_for: new Date(`${selectedYmd}T10:00`).toISOString() } : {}),
    });
    if (error) toast.error(errorMessage(error));
    else {
      toast.success(
        selectedYmd ? `Added to calendar for ${selectedYmd}` : "Added to calendar as a draft",
      );
      qc.invalidateQueries({ queryKey: ["records", "content_calendar", businessId] });
      void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
    }
  }

  function openDateModal(ymd: string) {
    setSelectedYmd(ymd);
    setSlotForm({
      title: "",
      channel: "instagram",
      status: "draft",
      scheduledFor: `${ymd}T10:00`,
      caption: "",
    });
    setSlotOpen(true);
  }

  async function saveSlot(e: FormEvent) {
    e.preventDefault();
    if (!slotForm.title.trim()) {
      toast.error("Title is required");
      return;
    }
    setSlotBusy(true);
    const { error } = await db.from("content_calendar").insert({
      business_id: businessId,
      title: slotForm.title.trim(),
      channel: slotForm.channel,
      status: slotForm.status,
      scheduled_for: slotForm.scheduledFor ? new Date(slotForm.scheduledFor).toISOString() : null,
      caption: slotForm.caption.trim(),
    });
    setSlotBusy(false);
    if (error) {
      toast.error(errorMessage(error));
      return;
    }
    toast.success("Post scheduled");
    setSlotOpen(false);
    void qc.invalidateQueries({ queryKey: ["records", "content_calendar", businessId] });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
  }

  const monthCells = useMemo(() => {
    const year = monthCursor.getFullYear();
    const month = monthCursor.getMonth();
    const firstDow = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: ({ ymd: string; day: number } | null)[] = [];
    for (let i = 0; i < firstDow; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const ymd = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      cells.push({ ymd, day: d });
    }
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [monthCursor]);

  const rowsByYmd = useMemo(() => {
    const map = new Map<string, Row[]>();
    for (const r of calRows) {
      const ymd = toLocalYmd(r["scheduled_for"]);
      if (!ymd) continue;
      const list = map.get(ymd) ?? [];
      list.push(r);
      map.set(ymd, list);
    }
    return map;
  }, [calRows]);

  const todayYmd = toLocalYmd(new Date());

  const viewToggle = (
    <div className="flex items-center gap-1 rounded-lg border border-border bg-surface-alt p-0.5">
      <Button
        type="button"
        size="sm"
        variant={view === "table" ? "hero" : "ghost"}
        className="min-h-7 px-2.5 text-xs"
        onClick={() => setView("table")}
      >
        <List className="size-3.5" /> Table
      </Button>
      <Button
        type="button"
        size="sm"
        variant={view === "calendar" ? "hero" : "ghost"}
        className="min-h-7 px-2.5 text-xs"
        onClick={() => setView("calendar")}
      >
        <CalendarDays className="size-3.5" /> Calendar
      </Button>
    </div>
  );

  return (
    <div className="grid gap-4">
      {can && has(perms, "ai.use") && (
        <SectionCard
          title="Write captions with AI"
          description={
            selectedYmd
              ? `Only true, general statements — no invented offers or prices. New drafts will be scheduled for ${selectedYmd}.`
              : "Only true, general statements — no invented offers or prices."
          }
        >
          <div className="flex flex-wrap items-end gap-2">
            <div className="grid min-w-[180px] flex-1 gap-1.5">
              <Label htmlFor="cc-topic">Topic</Label>
              <Input
                id="cc-topic"
                maxLength={500}
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g. Weekend special offer"
              />
            </div>
            <SimpleSelect
              id="cc-ch"
              label="Channel"
              value={channel}
              onChange={setChannel}
              options={CHANNELS}
            />
            <Button
              type="button"
              variant="hero"
              disabled={busy || topic.trim().length < 3}
              onClick={async () => {
                setBusy(true);
                try {
                  setOpts3(
                    await write({ data: { businessId, topic, channel, language: "English" } }),
                  );
                } catch (e) {
                  toast.error(errorMessage(e));
                }
                setBusy(false);
              }}
            >
              {busy ? <Loader2 className="animate-spin" /> : <Sparkles />} Write
            </Button>
          </div>
          {opts3.length > 0 && (
            <ul className="mt-3 grid gap-2">
              {opts3.map((o, i) => (
                <li key={i} className="rounded-xl border border-border p-3 text-sm">
                  <p className="whitespace-pre-wrap">{o}</p>
                  <Button type="button" size="sm" variant="glass" className="mt-2" onClick={() => use(o)}>
                    <Plus /> Add to calendar
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      )}

      {view === "calendar" ? (
        <SectionCard
          title="Content calendar — Grid view"
          description="Color-coded by status and channel. Click any date to schedule a post."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {viewToggle}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setMonthCursor((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1))
                }
                aria-label="Previous month"
              >
                <ChevronLeft className="size-4" />
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  const now = new Date();
                  setMonthCursor(new Date(now.getFullYear(), now.getMonth(), 1));
                }}
              >
                Today
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setMonthCursor((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1))
                }
                aria-label="Next month"
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
          }
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-display text-base font-semibold">
              {monthCursor.toLocaleString(undefined, { month: "long", year: "numeric" })}
            </h4>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {(["idea", "draft", "ready", "posted", "cancelled"] as const).map((st) => (
                <span
                  key={st}
                  className={`rounded-md border px-2 py-0.5 capitalize ${CALENDAR_STATUS_CLASS[st] ?? ""}`}
                >
                  {st}
                </span>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <div className="grid min-w-[680px] grid-cols-7 gap-1.5">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((wd) => (
                <div
                  key={wd}
                  className="px-2 py-1 text-center text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                >
                  {wd}
                </div>
              ))}
              {monthCells.map((cell, idx) => {
                if (!cell) {
                  return <div key={`empty-${idx}`} className="min-h-24 rounded-xl bg-muted/20 p-1.5" />;
                }
                const dayRows = rowsByYmd.get(cell.ymd) ?? [];
                const isToday = cell.ymd === todayYmd;
                const isSelected = cell.ymd === selectedYmd;
                return (
                  <div
                    key={cell.ymd}
                    className={`flex min-h-24 flex-col gap-1 rounded-xl border p-1.5 transition-colors ${
                      isSelected
                        ? "border-primary bg-primary/5"
                        : isToday
                          ? "border-primary/50 bg-surface-alt/70"
                          : "border-border bg-card"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`text-xs font-semibold tabular-nums ${
                          isToday ? "text-primary" : "text-muted-foreground"
                        }`}
                      >
                        {cell.day}
                      </span>
                      {can && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-5 px-1.5 text-[10px]"
                          aria-label={`Schedule post on ${cell.ymd}`}
                          onClick={() => openDateModal(cell.ymd)}
                        >
                          <Plus className="size-3" />
                        </Button>
                      )}
                    </div>
                    <div className="flex flex-col gap-1">
                      {dayRows.slice(0, 3).map((r) => {
                        const st = String(r["status"] ?? "idea");
                        const ch = String(r["channel"] ?? "other");
                        return (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => openDateModal(cell.ymd)}
                            className={`w-full truncate rounded-md border px-1.5 py-0.5 text-left text-[11px] font-medium ${CALENDAR_STATUS_CLASS[st] ?? "border-border bg-secondary"}`}
                            title={`${String(r["title"])} (${CHANNEL_LABEL_MAP[ch] ?? ch} · ${st})`}
                          >
                            <span className="opacity-75">[{CHANNEL_LABEL_MAP[ch] ?? ch}]</span>{" "}
                            {String(r["title"])}
                          </button>
                        );
                      })}
                      {dayRows.length > 3 && (
                        <span className="px-1 text-[10px] text-muted-foreground">
                          +{dayRows.length - 3} more
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </SectionCard>
      ) : (
        <RecordTable
          businessId={businessId}
          table="content_calendar"
          title="Content calendar"
          canWrite={can}
          order={{ column: "scheduled_for", ascending: true }}
          description="Posts are marked “Ready” for you to publish. Automatic posting starts once a social account is connected."
          headerActions={viewToggle}
          filters={[
            {
              key: "status",
              label: "Status",
              options: opts([
                ["idea", "Idea"],
                ["draft", "Draft"],
                ["ready", "Ready to post"],
                ["posted", "Posted"],
                ["cancelled", "Cancelled"],
              ]),
            },
            { key: "channel", label: "Channel", options: CHANNELS },
          ]}
          fields={[
            { key: "scheduled_for", label: "Date & time", type: "datetime", list: true },
            { key: "title", label: "Title", required: true, list: true },
            {
              key: "channel",
              label: "Channel",
              type: "select",
              options: CHANNELS,
              required: true,
              default: "instagram",
              list: true,
            },
            {
              key: "campaign_id",
              label: "Campaign",
              type: "ref",
              ref: { table: "marketing_campaigns", label: "name" },
            },
            {
              key: "status",
              label: "Status",
              type: "select",
              options: opts([
                ["idea", "Idea"],
                ["draft", "Draft"],
                ["ready", "Ready to post"],
                ["posted", "Posted"],
                ["cancelled", "Cancelled"],
              ]),
              required: true,
              default: "idea",
              list: true,
            },
            { key: "caption", label: "Caption", type: "textarea", max: 5000 },
            { key: "media_url", label: "Image", type: "image", max: 500, full: true },
            { key: "posted_url", label: "Link after posting", type: "url" },
          ]}
        />
      )}

      <Dialog open={slotOpen} onOpenChange={(o) => !o && !slotBusy && setSlotOpen(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Schedule post{selectedYmd ? ` · ${selectedYmd}` : ""}</DialogTitle>
            <DialogDescription>
              Create a new content calendar entry pre-filled with this date.
            </DialogDescription>
          </DialogHeader>
          {selectedYmd && (rowsByYmd.get(selectedYmd)?.length ?? 0) > 0 && (
            <div className="space-y-1.5 rounded-xl border border-border bg-surface-alt/50 p-3 text-xs">
              <p className="font-semibold">Already scheduled on {selectedYmd}:</p>
              <ul className="space-y-1">
                {rowsByYmd.get(selectedYmd)!.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{String(r["title"])}</span>
                    <span className="shrink-0 text-muted-foreground">
                      {CHANNEL_LABEL_MAP[String(r["channel"])] ?? String(r["channel"])} ·{" "}
                      {String(r["status"])}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <form id="cc-slot-form" onSubmit={saveSlot} className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="cc-slot-title">Title *</Label>
              <Input
                id="cc-slot-title"
                required
                maxLength={200}
                value={slotForm.title}
                onChange={(e) => setSlotForm({ ...slotForm, title: e.target.value })}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <SimpleSelect
                id="cc-slot-ch"
                label="Channel"
                value={slotForm.channel}
                onChange={(v) => setSlotForm({ ...slotForm, channel: v })}
                options={CHANNELS}
              />
              <SimpleSelect
                id="cc-slot-st"
                label="Status"
                value={slotForm.status}
                onChange={(v) => setSlotForm({ ...slotForm, status: v })}
                options={opts([
                  ["idea", "Idea"],
                  ["draft", "Draft"],
                  ["ready", "Ready to post"],
                  ["posted", "Posted"],
                  ["cancelled", "Cancelled"],
                ])}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="cc-slot-dt">Date &amp; time</Label>
              <Input
                id="cc-slot-dt"
                type="datetime-local"
                value={slotForm.scheduledFor}
                onChange={(e) => setSlotForm({ ...slotForm, scheduledFor: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="cc-slot-cap">Caption</Label>
              <Textarea
                id="cc-slot-cap"
                rows={3}
                maxLength={5000}
                value={slotForm.caption}
                onChange={(e) => setSlotForm({ ...slotForm, caption: e.target.value })}
              />
            </div>
          </form>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              disabled={slotBusy}
              onClick={() => setSlotOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" form="cc-slot-form" variant="hero" disabled={slotBusy}>
              {slotBusy && <Loader2 className="animate-spin" />} Save post
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function MediaLibraryScreen({ businessId, perms }: ModuleProps) {
  return (
    <div className="grid gap-4">
      <MediaLibraryPanel businessId={businessId} />
      <details className="glass rounded-2xl p-4">
        <summary className="cursor-pointer text-sm font-medium text-muted-foreground">
          External HTTPS links (legacy)
        </summary>
        <div className="mt-4">
          <RecordTable
            businessId={businessId}
            table="media_assets"
            title="External media links"
            description="Saved web links to external photos, videos and files (https)."
            canWrite={has(perms, "marketing.manage")}
            order={{ column: "created_at" }}
            search={["name"]}
            fields={[
              { key: "name", label: "Name", required: true, list: true },
              {
                key: "url",
                label: "Link (https)",
                type: "url",
                required: true,
                list: true,
                render: (r) => (
                  <a className="underline" href={String(r["url"])} target="_blank" rel="noreferrer">
                    open
                  </a>
                ),
              },
              {
                key: "kind",
                label: "Type",
                type: "select",
                options: opts([
                  ["image", "Image"],
                  ["video", "Video"],
                  ["document", "Document"],
                  ["other", "Other"],
                ]),
                default: "image",
                list: true,
              },
              { key: "tags", label: "Tags (comma separated)", type: "tags", list: true },
            ]}
            transform={(v) => (/^https:\/\//i.test(String(v["url"])) ? v : "Use an https link")}
          />
        </div>
      </details>
    </div>
  );
}
