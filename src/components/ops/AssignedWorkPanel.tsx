import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  ArrowRight,
  CalendarDays,
  Camera,
  CheckCircle2,
  FolderKanban,
  GitBranch,
  Layers,
  Package,
  RefreshCw,
  Users,
  Wrench,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SectionCard } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import { getCategorySpecialisation } from "@/lib/business-category-specialisation";
import {
  getStaffAssignedWork,
  updateIndustryRecordStatus,
} from "@/lib/ops-suite.functions";
import { updateSessionStatus } from "@/lib/customisation-engine.functions";
import { emitLiveSync } from "@/lib/live-sync";
import { errorMessage } from "@/lib/db";

const SESSION_STATUS_OPTIONS = [
  "scheduled",
  "in_progress",
  "awaiting_approval",
  "completed",
  "delivered",
] as const;

const NEXT_JOB_STATUS: Record<string, "in_progress" | "approved" | "completed" | null> = {
  open: "in_progress",
  in_progress: "approved",
  approved: "completed",
};

/**
 * Live unified view of Multi-Day Projects, Multi-Category Team Assignments, Shoots,
 * Custom Vertical Work Orders, Workflows, Equipment Allocations, and Multi-Day Quotes.
 * Auto-refreshes every 15s and reacts instantaneously to cross-device LiveSync events.
 */
export function AssignedWorkPanel({
  businessId,
  mode,
  myStaffId,
  allowed,
  onNavigate,
  businessType,
  industryCategory,
}: {
  businessId: string;
  mode: "staff" | "owner";
  myStaffId?: string | null | undefined;
  allowed?: ((target: string) => boolean) | undefined;
  onNavigate?: ((target: string) => void) | undefined;
  businessType?: string | null | undefined;
  industryCategory?: string | null | undefined;
}) {
  const qc = useQueryClient();
  const loadFn = useServerFn(getStaffAssignedWork);
  const updSessionFn = useServerFn(updateSessionStatus);
  const updJobFn = useServerFn(updateIndustryRecordStatus);
  const [filterMode, setFilterMode] = useState<"all" | "mine">(mode === "staff" ? "mine" : "all");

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

  const q = useQuery({
    queryKey: ["staff-assigned-work", businessId],
    queryFn: () => loadFn({ data: { businessId } }),
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ["staff-assigned-work", businessId] });
    void qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
    void qc.invalidateQueries({ queryKey: ["ops-suite", businessId] });
    void qc.invalidateQueries({ queryKey: ["uni-projects", businessId] });
    void qc.invalidateQueries({ queryKey: ["uni-timeline", businessId] });
    void qc.invalidateQueries({ queryKey: ["staff-projects", businessId] });
    emitLiveSync({ businessId, domains: ["ops", "shoots", "calendar", "tasks", "notifications"] });
  };

  const sessionMut = useMutation({
    mutationFn: (vars: { id: string; status: string }) =>
      updSessionFn({ data: { businessId, id: vars.id, status: vars.status } }),
    onSuccess: () => {
      toast.success("Session progress updated");
      invalidateAll();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const jobMut = useMutation({
    mutationFn: (vars: { id: string; status: "in_progress" | "approved" | "completed" }) =>
      updJobFn({ data: { businessId, id: vars.id, status: vars.status } }),
    onSuccess: () => {
      toast.success("Work order updated");
      invalidateAll();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const d = q.data;
  if (q.isLoading) {
    return (
      <div className="h-32 animate-pulse rounded-2xl border border-border bg-card/50" />
    );
  }
  if (q.isError && !d) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-destructive/40 bg-destructive/5 px-4 py-3 text-xs text-destructive"
      >
        <span>Couldn&apos;t load projects, multi-category teams &amp; custom work.</span>
        <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>
          <RefreshCw className="size-3.5" /> Retry
        </Button>
      </div>
    );
  }
  if (!d) return null;

  const canJump = (target: string) => Boolean(onNavigate && (!allowed || allowed(target)));

  const mineOnly = mode === "staff" && filterMode === "mine" && Boolean(d.myStaffId || myStaffId);
  const projects = mineOnly ? d.projects.filter((p) => p.assignedToMe) : d.projects;
  const shoots = mineOnly ? d.shoots.filter((s) => s.assignedToMe) : d.shoots;
  const customWork = mineOnly ? d.customWork.filter((c) => c.assignedToMe) : d.customWork;
  const workflows = mineOnly ? d.workflows.filter((w) => w.assignedToMe) : d.workflows;
  const assets = mineOnly ? d.assets.filter((a) => a.assignedToMe) : d.assets;
  const quotes = mineOnly ? d.quotes.filter((qt) => qt.assignedToMe) : d.quotes;

  const totalShown =
    projects.length +
    shoots.length +
    customWork.length +
    workflows.length +
    assets.length +
    quotes.length;

  const hasAnyAtAll =
    d.projects.length +
      d.shoots.length +
      d.customWork.length +
      d.workflows.length +
      d.assets.length +
      d.quotes.length >
    0;

  if (!hasAnyAtAll && mode === "owner" && d.activePackages.length === 0) {
    return null;
  }

  return (
    <SectionCard
      title={
        mode === "staff"
          ? `My Assigned ${spec.projectNoun}s, Teams & Work`
          : `${spec.projectNoun}s, Multi-Category Teams & Custom Work`
      }
      description={
        mode === "staff"
          ? `Every ${spec.dayNoun.toLowerCase()}, ${spec.sessionNoun.toLowerCase()}, category role, work order, and resource synced live across your team.`
          : `Live command view across ${spec.dayNoun.toLowerCase()}s, category-wise teams, work orders, and workflows.`
      }
      actions={
        <div className="flex flex-wrap items-center gap-1.5">
          {mode === "staff" && hasAnyAtAll && (
            <div className="inline-flex rounded-lg border border-border bg-surface-alt p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setFilterMode("mine")}
                className={`rounded-md px-2.5 py-1 font-medium ${
                  filterMode === "mine" ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                }`}
              >
                Mine ({d.summary.assignedToMeCount})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode("all")}
                className={`rounded-md px-2.5 py-1 font-medium ${
                  filterMode === "all" ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                }`}
              >
                Team visible
              </button>
            </div>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-8 text-xs"
            disabled={q.isFetching}
            onClick={() => void q.refetch()}
          >
            <RefreshCw className={`size-3.5 ${q.isFetching ? "animate-spin" : ""}`} /> Sync
          </Button>
          {canJump("projects") && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-8 text-xs"
              onClick={() => onNavigate!("projects")}
            >
              Projects <ArrowRight className="size-3" />
            </Button>
          )}
          {canJump("customisation_engine") && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-8 text-xs"
              onClick={() => onNavigate!("customisation_engine")}
            >
              Multi-Day Planner <ArrowRight className="size-3" />
            </Button>
          )}
        </div>
      }
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface-alt/40 px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary" className="gap-1 font-medium">
            Specialized for {spec.icon} {spec.sectorBadge}
          </Badge>
          <span className="text-muted-foreground">{spec.summary}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {spec.keyModules.slice(0, 4).map((m) => (
            <Badge key={m} variant="outline" className="text-[10px]">
              {m}
            </Badge>
          ))}
        </div>
      </div>

      {d.activePackages.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-surface-alt/50 px-3 py-2 text-xs">
          <span className="inline-flex items-center gap-1 font-medium text-foreground">
            <Layers className="size-3.5 text-primary" /> Customisation packages:
          </span>
          {d.activePackages.map((pkg) => (
            <Badge key={pkg} variant="secondary" className="text-[11px] capitalize">
              {pkg.replace(/_/g, " ")}
            </Badge>
          ))}
          {d.enabledWidgets.length > 0 && (
            <span className="ml-auto text-[11px] text-muted-foreground">
              {d.enabledWidgets.length} smart widget(s) enabled
            </span>
          )}
        </div>
      )}

      {totalShown === 0 ? (
        <p className="text-sm text-muted-foreground">
          {mineOnly
            ? "No direct assignments right now — switch to Team visible or check your Calendar above."
            : "No active multi-day projects or custom work items yet."}
        </p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {/* 1. Multi-Day Projects & Scheduled Category Sessions */}
          {projects.length > 0 && (
            <div className="space-y-2.5 lg:col-span-2">
              <div className="flex items-center justify-between gap-2">
                <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <FolderKanban className="size-3.5 text-primary" /> {spec.projectNoun}s &amp;{" "}
                  {spec.dayNoun.toLowerCase()} schedules ({projects.length})
                </h4>
                {canJump("projects") && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="min-h-7 text-xs"
                    onClick={() => onNavigate!("projects")}
                  >
                    Open projects <ArrowRight className="size-3" />
                  </Button>
                )}
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                {projects.slice(0, 6).map((proj) => (
                  <div
                    key={proj.id}
                    className="space-y-2.5 rounded-xl border border-border bg-surface-alt/40 p-3.5 text-sm"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground">
                          {proj.name}
                          {proj.number ? (
                            <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                              {proj.number}
                            </span>
                          ) : null}
                        </p>
                        <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          {(proj.start_date || proj.due_date) && (
                            <span className="inline-flex items-center gap-1">
                              <CalendarDays className="size-3" />
                              {proj.start_date || "TBD"} → {proj.due_date || "TBD"}
                            </span>
                          )}
                          {proj.manager_name && <span>Lead: {proj.manager_name}</span>}
                        </p>
                      </div>
                      <Badge variant="outline" className="text-[10px] capitalize">
                        {proj.status.replace(/_/g, " ")}
                      </Badge>
                    </div>

                    {proj.categoryTeams.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {proj.categoryTeams.map((ct) => {
                          const labels = [
                            ...ct.staffIds.map((id) => d.staffNames[id] ?? id),
                            ...ct.staffNames.filter((n) => !ct.staffIds.includes(n)),
                          ];
                          const isMeHere = Boolean(d.myStaffId && ct.staffIds.includes(d.myStaffId));
                          return (
                            <Badge
                              key={ct.category}
                              variant={isMeHere ? "default" : "secondary"}
                              className="text-[10px]"
                            >
                              {ct.category}: {labels.join(", ") || "Open"}
                            </Badge>
                          );
                        })}
                      </div>
                    )}

                    {proj.sessions.length > 0 && (
                      <ul className="space-y-1.5 border-t border-border/70 pt-2">
                        {proj.sessions.slice(0, 5).map((ses) => (
                          <li
                            key={ses.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-2.5 py-2 text-xs"
                          >
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <p className="font-medium text-foreground">
                                {ses.day_date ? `${ses.day_date} · ` : ""}
                                {ses.session_name}
                              </p>
                              <p className="text-[11px] text-muted-foreground">
                                {ses.start_time ? ses.start_time.slice(0, 5) : "—"}
                                {ses.end_time ? `–${ses.end_time.slice(0, 5)}` : ""}
                                {ses.location ? ` · ${ses.location}` : ""}
                              </p>
                              {ses.categoryTeams.length > 0 && (
                                <div className="flex flex-wrap gap-1 pt-0.5">
                                  {ses.categoryTeams.map((ct) => {
                                    const names = [
                                      ...ct.staffIds.map((id) => d.staffNames[id] ?? id),
                                      ...ct.staffNames.filter((n) => !ct.staffIds.includes(n)),
                                    ];
                                    const me = Boolean(d.myStaffId && ct.staffIds.includes(d.myStaffId));
                                    return (
                                      <Badge
                                        key={ct.category}
                                        variant={me ? "default" : "outline"}
                                        className="text-[10px]"
                                      >
                                        {ct.category}: {names.join(", ") || "Open"}
                                      </Badge>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                            {(d.canManageAll || ses.assignedToMe) && (
                              <select
                                aria-label={`Update ${ses.session_name} status`}
                                className="h-7 rounded-md border border-input bg-background px-1.5 text-[11px]"
                                disabled={sessionMut.isPending}
                                value={ses.status}
                                onChange={(e) =>
                                  sessionMut.mutate({ id: ses.id, status: e.target.value })
                                }
                              >
                                {SESSION_STATUS_OPTIONS.map((st) => (
                                  <option key={st} value={st}>
                                    {st.replace(/_/g, " ")}
                                  </option>
                                ))}
                              </select>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 2. Category-Wise Shoots */}
          {shoots.length > 0 && (
            <div className="space-y-2 rounded-xl border border-border bg-surface-alt/30 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <Camera className="size-3.5 text-primary" /> Shoots &amp; crew roles ({shoots.length})
                </h4>
                {canJump("shoots") && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="min-h-7 text-xs"
                    onClick={() => onNavigate!("shoots")}
                  >
                    Open shoots <ArrowRight className="size-3" />
                  </Button>
                )}
              </div>
              <ul className="space-y-2 text-xs">
                {shoots.slice(0, 6).map((sh) => (
                  <li key={sh.id} className="rounded-lg border border-border bg-card p-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="font-medium text-foreground">
                        {sh.title} · {sh.client_name}
                      </span>
                      <Badge variant="outline" className="text-[10px] capitalize">
                        {sh.status}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {sh.shoot_date || "Date TBD"}
                      {sh.shoot_time ? ` ${sh.shoot_time}` : ""}
                      {sh.location ? ` · ${sh.location}` : ""}
                      {sh.shootCategory ? ` · ${sh.shootCategory}` : ""}
                    </p>
                    {sh.crew.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {sh.crew.map((c, idx) => (
                          <Badge
                            key={`${c.staff_id}-${c.role_category}-${idx}`}
                            variant={d.myStaffId === c.staff_id ? "default" : "secondary"}
                            className="text-[10px]"
                          >
                            {c.role_category}: {c.staff_name}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* 3. Custom Vertical Work Orders & Service Jobs */}
          {customWork.length > 0 && (
            <div className="space-y-2 rounded-xl border border-border bg-surface-alt/30 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <Wrench className="size-3.5 text-primary" /> Custom work &amp; job cards ({customWork.length})
                </h4>
                {(canJump("service_jobs") || canJump("industry_tools")) && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="min-h-7 text-xs"
                    onClick={() =>
                      onNavigate!(canJump("service_jobs") ? "service_jobs" : "industry_tools")
                    }
                  >
                    Open board <ArrowRight className="size-3" />
                  </Button>
                )}
              </div>
              <ul className="space-y-2 text-xs">
                {customWork.slice(0, 6).map((job) => {
                  const next = NEXT_JOB_STATUS[job.status];
                  return (
                    <li
                      key={job.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-2.5"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="font-medium text-foreground">{job.title}</p>
                        <p className="text-[11px] text-muted-foreground capitalize">
                          {job.industry_key.replace(/_/g, " ")} · {job.record_type.replace(/_/g, " ")}
                          {job.due_date ? ` · ${job.due_date}` : ""}
                          {job.scheduled_time ? ` ${job.scheduled_time}` : ""}
                          {job.staff_name ? ` · ${job.staff_name}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="outline" className="text-[10px] capitalize">
                          {job.status.replace(/_/g, " ")}
                        </Badge>
                        {next && (d.canManageAll || job.assignedToMe) && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="min-h-7 px-2 text-[11px]"
                            disabled={jobMut.isPending}
                            onClick={() => jobMut.mutate({ id: job.id, status: next })}
                          >
                            <CheckCircle2 className="size-3" /> {next.replace(/_/g, " ")}
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* 4. Workflows, Equipment & Multi-Day Quotations */}
          {(workflows.length > 0 || assets.length > 0 || quotes.length > 0) && (
            <div className="space-y-2 rounded-xl border border-border bg-surface-alt/30 p-3.5 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <GitBranch className="size-3.5 text-primary" /> Workflows, equipment &amp; multi-day quotes
                </h4>
                <div className="flex flex-wrap gap-1.5">
                  {canJump("workflows") && workflows.length > 0 && (
                    <Button type="button" size="sm" variant="ghost" className="min-h-7 text-xs" onClick={() => onNavigate!("workflows")}>
                      Workflows
                    </Button>
                  )}
                  {canJump("universal_workspace") && assets.length > 0 && (
                    <Button type="button" size="sm" variant="ghost" className="min-h-7 text-xs" onClick={() => onNavigate!("universal_workspace")}>
                      Equipment
                    </Button>
                  )}
                  {canJump("quotes") && quotes.length > 0 && (
                    <Button type="button" size="sm" variant="ghost" className="min-h-7 text-xs" onClick={() => onNavigate!("quotes")}>
                      Quotations
                    </Button>
                  )}
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                {workflows.slice(0, 4).map((w) => (
                  <div key={w.id} className="rounded-lg border border-border bg-card p-2.5">
                    <p className="font-medium text-foreground">{w.title}</p>
                    <p className="text-[11px] text-muted-foreground">
                      Workflow: {w.workflow_name} · {w.assignee_name}
                      {w.due_at ? ` · Due ${w.due_at.slice(0, 10)}` : ""}
                    </p>
                  </div>
                ))}
                {assets.slice(0, 4).map((al) => (
                  <div key={al.id} className="rounded-lg border border-border bg-card p-2.5">
                    <p className="flex items-center gap-1 font-medium text-foreground">
                      <Package className="size-3 text-primary" /> {al.asset_name}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {al.purpose} · {al.staff_name} · {al.start_at.slice(0, 10)}
                    </p>
                  </div>
                ))}
                {quotes.slice(0, 4).map((qt) => (
                  <div key={qt.id} className="rounded-lg border border-border bg-card p-2.5">
                    <p className="flex items-center gap-1 font-medium text-foreground">
                      <Users className="size-3 text-primary" /> {qt.number}: {qt.title}
                    </p>
                    <p className="line-clamp-2 text-[11px] text-muted-foreground">
                      {qt.next_date ? `${qt.next_date} · ` : ""}
                      {qt.digest}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </SectionCard>
  );
}
