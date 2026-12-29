import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { usePlatformAccess, useSession } from "@/hooks/use-auth";
import { toast } from "sonner";
import { CheckCircle2, ExternalLink, Link2, Loader2, MessageSquareReply, Play, Plus, RefreshCw, Sparkles, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import { SectionCard, SimpleSelect, Stat } from "@/components/manage/shared";
import { RecordTable, opts, type Row } from "@/components/module/RecordTable";
import { has, NeedsSetup, StatusBadge, useCurrency, type ModuleProps } from "./common";
import { db, errorMessage } from "@/lib/db";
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
  const cur = (audits ?? []).find((a) => a.id === open) ?? (audits ?? [])[0];
  const findings = (cur?.["findings"] as Finding[]) ?? [];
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
            <>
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
            </>
          }
        >
          {cur["status"] === "failed" ? (
            <p className="text-sm text-destructive">{String(cur["error"])}</p>
          ) : cur["status"] === "running" ? (
            <Loader2 className="animate-spin" />
          ) : (
            <div className="grid gap-4">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Stat label="Score" value={`${String(cur["score"])}/100`} />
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
              <ul className="grid gap-2">
                {(["high", "medium", "low"] as const)
                  .flatMap((s) => findings.filter((f) => f.severity === s))
                  .slice(0, 120)
                  .map((f, i) => (
                    <li key={i} className="rounded-xl border border-border p-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge
                          value={f.severity === "high" ? "urgent" : f.severity}
                          label={SEV[f.severity]}
                        />
                        <span className="font-medium">{f.title}</span>
                        <span className="text-xs text-muted-foreground">{f.category}</span>
                      </div>
                      <p className="mt-1 text-muted-foreground">
                        {f.detail}
                        {f.url ? ` — ${f.url}` : ""}
                      </p>
                      <p className="mt-1">Fix: {f.fix}</p>
                    </li>
                  ))}
              </ul>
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
            <ul className="grid gap-1 text-sm">
              {Object.entries(t).map(([k, v]) => (
                <li key={k} className="flex flex-wrap justify-between gap-2">
                  <span className="min-w-0 break-words text-muted-foreground">
                    {k.replace(/_/g, " ").toLowerCase()}
                  </span>
                  <span className="shrink-0 tabular-nums">{v.toLocaleString("en-IN")}</span>
                </li>
              ))}
            </ul>
            <div>
              <p className="mb-1 text-sm font-medium">Searches that showed your profile</p>
              {(perf.data?.keywords ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Google hasn't shared search words yet.
                </p>
              ) : (
                <ul className="grid gap-1 text-sm">
                  {perf.data!.keywords.slice(0, 20).map((k) => (
                    <li key={k.keyword} className="flex flex-wrap justify-between gap-2">
                      <span className="min-w-0 break-words">{k.keyword}</span>
                      <span className="shrink-0 text-muted-foreground tabular-nums">{k.value}</span>
                    </li>
                  ))}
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
  return (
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
          { label: "Leads", value: leads },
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
        { key: "spent", label: "Spent", type: "money", list: true },
        { key: "leads_count", label: "Leads", type: "number", list: true },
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
export function ContentCalendarScreen({ businessId, perms }: ModuleProps) {
  const write = useServerFn(writeCaptions);
  const [topic, setTopic] = useState("");
  const [channel, setChannel] = useState("instagram");
  const [opts3, setOpts3] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();
  const can = has(perms, "marketing.manage");
  async function use(caption: string) {
    const { error } = await db.from("content_calendar").insert({
      business_id: businessId,
      title: topic.slice(0, 200) || "Post",
      channel,
      caption,
      status: "draft",
    });
    if (error) toast.error(errorMessage(error));
    else {
      toast.success("Added to calendar as a draft");
      qc.invalidateQueries({ queryKey: ["records", "content_calendar", businessId] });
      void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
    }
  }
  return (
    <div className="grid gap-4">
      {can && has(perms, "ai.use") && (
        <SectionCard
          title="Write captions with AI"
          description="Only true, general statements — no invented offers or prices."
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
                  <Button size="sm" variant="glass" className="mt-2" onClick={() => use(o)}>
                    <Plus /> Add to calendar
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      )}
      <RecordTable
        businessId={businessId}
        table="content_calendar"
        title="Content calendar"
        canWrite={can}
        order={{ column: "scheduled_for", ascending: true }}
        description="Posts are marked “Ready” for you to publish. Automatic posting starts once a social account is connected."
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
