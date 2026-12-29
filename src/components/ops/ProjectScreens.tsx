import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ArrowLeft, Diamond, FileText, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { SectionCard, Stat } from "@/components/manage/shared";
import { RecordTable, opts, type Row } from "@/components/module/RecordTable";
import { has, StatusBadge, useCurrency, type ModuleProps } from "./common";
import { db, errorMessage } from "@/lib/db";
import { formatMoney } from "@/lib/crm-rules";
import { canStartItem, projectProgress } from "@/lib/ops-rules";
import { listProjectDetailForStaff, listProjectsForStaff } from "@/lib/ops-suite.functions";

const PROJECT_STATUS = opts([["planning", "Planning"], ["active", "Active"], ["on_hold", "On hold"], ["completed", "Completed"], ["cancelled", "Cancelled"]]);
const ITEM_STATUS = opts([["todo", "To do"], ["in_progress", "In progress"], ["blocked", "Blocked"], ["done", "Done"]]);

export function ProjectsScreen({ businessId, perms, myStaffId }: ModuleProps & { myStaffId?: string | undefined }) {
  const [open, setOpen] = useState<Row | null>(null);
  const currency = useCurrency(businessId);
  const write = has(perms, "projects.manage");
  const listFn = useServerFn(listProjectsForStaff);
  const staffProjectsQ = useQuery({
    queryKey: ["staff-projects", businessId],
    queryFn: () => listFn({ data: { businessId } }),
    enabled: !write && !has(perms, "projects.view"),
  });
  if (open) return <ProjectDetail businessId={businessId} perms={perms} myStaffId={myStaffId} project={open} currency={currency} onBack={() => setOpen(null)} />;
  if (!write && !has(perms, "projects.view")) {
    const rows = (staffProjectsQ.data?.projects ?? []) as Row[];
    return (
      <SectionCard title="My assigned projects" description="Projects where you are assigned a task or managing delivery.">
        {staffProjectsQ.error ? (
          <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-sm">
            <span>{errorMessage(staffProjectsQ.error)}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void staffProjectsQ.refetch()}>Retry</Button>
          </div>
        ) : staffProjectsQ.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No projects assigned yet.</p>
        ) : (
          <ul className="space-y-2">
            {rows.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3 text-sm">
                <div>
                  <p className="font-medium">{String(p["name"])}</p>
                  <p className="text-xs text-muted-foreground">{[p["number"], p["due_date"] ? `Due ${String(p["due_date"])}` : ""].filter(Boolean).join(" · ")}</p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge value={String(p["status"] ?? "active")} />
                  <Button type="button" size="sm" variant="outline" onClick={() => setOpen(p)}>Open</Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    );
  }
  return (
    <RecordTable businessId={businessId} table="projects" title="Projects" currency={currency} customEntity="projects"
      description="Milestones, tasks with dependencies, timesheets and billing. Open a project to manage its work." canWrite={write}
      order={{ column: "created_at" }} search={["name", "number"]} onOpen={setOpen} addLabel="New project"
      filters={[{ key: "status", label: "Status", options: PROJECT_STATUS }]}
      stats={(rows) => [
        { label: "Active", value: rows.filter((r) => r["status"] === "active").length },
        { label: "Overdue", value: rows.filter((r) => r["due_date"] && String(r["due_date"]) < new Date().toISOString().slice(0, 10) && !["completed", "cancelled"].includes(String(r["status"]))).length },
        { label: "Total budget", value: formatMoney(rows.reduce((a, r) => a + Number(r["budget"] ?? 0), 0), currency) },
      ]}
      fields={[
        { key: "number", label: "No.", list: true, form: false },
        { key: "name", label: "Project name", required: true, list: true },
        { key: "customer_id", label: "Client", type: "ref", ref: { table: "customers", label: "name" }, list: true },
        { key: "manager_staff_id", label: "Project manager", type: "ref", ref: { table: "staff_members", label: "full_name" }, list: true },
        { key: "status", label: "Status", type: "select", options: PROJECT_STATUS, required: true, list: true, default: "planning" },
        { key: "start_date", label: "Start", type: "date" },
        { key: "due_date", label: "Due", type: "date", list: true },
        { key: "budget", label: "Budget", type: "money" },
        { key: "hourly_rate", label: "Billing rate per hour", type: "money", help: "Used when billing timesheets" },
        { key: "description", label: "Description", type: "textarea" },
      ]} />
  );
}

function ProjectDetail({ businessId, perms, myStaffId, project, currency, onBack }: ModuleProps & { myStaffId?: string | undefined; project: Row; currency: string; onBack: () => void }) {
  const qc = useQueryClient();
  const write = has(perms, "projects.manage");
  const detailFn = useServerFn(listProjectDetailForStaff);
  const { data, error, refetch } = useQuery({
    queryKey: ["project-detail", project.id],
    queryFn: () => detailFn({ data: { businessId, projectId: project.id } }),
  });
  const items = (data?.items ?? []) as Row[];
  const time = (data?.time ?? []) as Row[];
  const effectiveStaffId = myStaffId ?? data?.myStaffId ?? null;
  const canWorkItems = write || Boolean(data?.isAssigned);
  const progress = projectProgress(items as never);
  const hours = time.reduce((a, t) => a + Number(t["hours"]), 0);
  const unbilled = time.filter((t) => t["billable"] && !t["invoice_id"]).reduce((a, t) => a + Number(t["hours"]), 0);
  const reload = () => {
    void qc.invalidateQueries({ queryKey: ["project-detail", project.id] });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
  };
  async function bill() {
    const { data: inv, error } = await db.rpc("invoice_project_time", { _project: project.id });
    if (error) toast.error(errorMessage(error));
    else {
      toast.success("Draft invoice created — open Invoices to issue it");
      reload();
      void qc.invalidateQueries({ queryKey: ["invoices", businessId] });
      void qc.invalidateQueries({ queryKey: ["finance-dash", businessId] });
      void inv;
    }
  }
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2"><Button variant="ghost" size="sm" onClick={onBack}><ArrowLeft /> All projects</Button><h2 className="font-display text-xl font-bold">{String(project["name"])}</h2><StatusBadge value={String(project["status"])} /></div>
      {error && (
        <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-sm">
          <span>{errorMessage(error)}</span>
          <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Progress" value={`${progress}%`} />
        <Stat label="Tasks done" value={`${items.filter((i) => i["status"] === "done").length}/${items.length}`} />
        <Stat label="Hours logged" value={hours.toFixed(1)} />
        <Stat label="Unbilled billable hours" value={unbilled.toFixed(1)} hint={Number(project["hourly_rate"]) ? formatMoney(unbilled * Number(project["hourly_rate"]), currency) : "Set a billing rate"} />
      </div>
      <Progress value={progress} />
      {write && unbilled > 0 && <Button variant="hero" className="justify-self-start" onClick={bill}><FileText /> Bill {unbilled.toFixed(1)} hours as a draft invoice</Button>}
      <RecordTable businessId={businessId} table="project_items" title="Milestones & tasks" canWrite={canWorkItems} onChanged={reload} match={{ project_id: project.id }} defaults={{ project_id: project.id }}
        queryKey={["project-items", project.id]} order={{ column: "position", ascending: true }}
        allowEdit={(r) => write || Boolean(effectiveStaffId && r["assignee_staff_id"] === effectiveStaffId)}
        filters={[{ key: "status", label: "Status", options: ITEM_STATUS }]}
        fields={[
          { key: "title", label: "Title", required: true, list: true, render: (r) => <span className="flex items-center gap-1.5">{r["kind"] === "milestone" && <Diamond className="size-3 shrink-0 fill-primary text-primary" aria-label="Milestone" />}{String(r["title"])}{!canStartItem(r as never, items as never) && r["status"] !== "done" && <Lock className="h-3 w-3 text-muted-foreground" aria-label="Waiting on another task" />}</span> },
          { key: "kind", label: "Type", type: "select", options: opts([["task", "Task"], ["milestone", "Milestone"]]), required: true, default: "task" },
          { key: "depends_on", label: "Starts after", type: "select", options: items.filter((i) => i.id).map((i) => ({ value: i.id, label: String(i["title"]) })), help: "The task can't start until this one is done" },
          { key: "assignee_staff_id", label: "Assigned to", type: "ref", ref: { table: "staff_members", label: "full_name" }, list: true },
          { key: "start_date", label: "Start", type: "date" },
          { key: "due_date", label: "Due", type: "date", list: true },
          { key: "status", label: "Status", type: "select", options: ITEM_STATUS, required: true, list: true, default: "todo" },
          { key: "progress", label: "Progress %", type: "number", default: 0, list: true },
          { key: "position", label: "Order", type: "number", default: items.length },
        ]}
        transform={(v) => {
          if (v["depends_on"] && v["status"] !== "todo" && !canStartItem({ depends_on: String(v["depends_on"]) }, items as never)) return "This task waits on another task that isn't done yet";
          const pr = Number(v["progress"]); if (pr < 0 || pr > 100) return "Progress must be 0–100";
          return v;
        }} />
      <RecordTable businessId={businessId} table="time_entries" title="Timesheet" canWrite={canWorkItems} onChanged={reload} match={{ project_id: project.id }} defaults={{ project_id: project.id, ...(effectiveStaffId ? { staff_id: effectiveStaffId } : {}) }}
        queryKey={["project-time", project.id]} order={{ column: "work_date" }}
        allowEdit={(r) => !r["invoice_id"] && (write || Boolean(effectiveStaffId && r["staff_id"] === effectiveStaffId))}
        fields={[
          { key: "work_date", label: "Date", type: "date", required: true, list: true, default: new Date().toISOString().slice(0, 10) },
          { key: "staff_id", label: "Staff", type: "ref", ref: { table: "staff_members", label: "full_name" }, list: true },
          { key: "item_id", label: "Task", type: "select", options: items.map((i) => ({ value: i.id, label: String(i["title"]) })), list: true },
          { key: "hours", label: "Hours", type: "number", required: true, list: true },
          { key: "billable", label: "Billable", type: "bool", default: true, list: true },
          { key: "invoice_id", label: "Billed", list: true, form: false, render: (r) => (r["invoice_id"] ? "Yes" : "—") },
          { key: "note", label: "Note", list: true },
        ]}
        transform={(v) => (Number(v["hours"]) <= 0 || Number(v["hours"]) > 24 ? "Hours must be between 0 and 24" : v)} />
      <SectionCard title="Client approvals" description="Ask the client to sign off a milestone from Agency → Client approvals." ><p className="text-sm text-muted-foreground">Budget {formatMoney(Number(project["budget"] ?? 0), currency)} · due {String(project["due_date"] ?? "—")}</p></SectionCard>
    </div>
  );
}
