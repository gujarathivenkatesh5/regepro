import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ArrowLeft, ArrowRight, Check, Copy, Loader2, Mail, Pencil, Plus, Trash2, X } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { SectionCard, SimpleSelect } from "@/components/manage/shared";
import { RecordTable, opts, type Row } from "@/components/module/RecordTable";
import { has, StatusBadge, useCurrency, useStaffOptions, useStaffNames, type ModuleProps } from "./common";
import type { ModuleScreenProps } from "./registry";
import { db, errorMessage } from "@/lib/db";
import { supabase } from "@/integrations/supabase/client";
import { formatMoney } from "@/lib/crm-rules";
import { fieldKey, INDUSTRY_TEMPLATES, templateAdditions } from "@/lib/industry-templates";
import { invitationOrigin } from "@/lib/public-origin";
import { sendStaffInvitationEmail } from "@/lib/staff-invitations.functions";

const APPROVAL_KINDS = opts([["expense", "Expense"], ["purchase", "Purchase"], ["discount", "Discount"], ["refund", "Refund"], ["leave", "Leave"], ["advance", "Advance / loan"], ["other", "Other"]]);

export function ApprovalsScreen({ businessId, perms }: ModuleProps) {
  const qc = useQueryClient(); const currency = useCurrency(businessId);
  const decider = has(perms, "approvals.decide");
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["approvals", businessId],
    queryFn: async () => {
      const { data: rows, error: e } = await db.from("approval_requests").select("*").eq("business_id", businessId).order("created_at", { ascending: false }).limit(200);
      if (e) throw e;
      return (rows ?? []) as Row[];
    },
  });
  const [note, setNote] = useState<Record<string, string>>({});
  const [form, setForm] = useState({ kind: "purchase", title: "", amount: "", details: "" }); const [adding, setAdding] = useState(false);
  const reload = () => {
    void qc.invalidateQueries({ queryKey: ["approvals", businessId] });
    void qc.invalidateQueries({ queryKey: ["purchase_orders", businessId] });
    void qc.invalidateQueries({ queryKey: ["records", "expenses", businessId] });
    void qc.invalidateQueries({ queryKey: ["finance-dash", businessId] });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
    void qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] });
  };
  async function decide(id: string, approve: boolean) { const { error } = await db.rpc("decide_approval", { _id: id, _approve: approve, _note: note[id] ?? "" }); if (error) toast.error(errorMessage(error)); else { toast.success(approve ? "Approved" : "Rejected"); reload(); } }
  async function cancel(id: string) { const { error } = await db.from("approval_requests").update({ status: "cancelled" }).eq("id", id).eq("business_id", businessId); if (error) toast.error(errorMessage(error)); else reload(); }
  async function add() {
    if (!form.title.trim()) return;
    const { data: u } = await supabase.auth.getUser();
    const { error } = await db.from("approval_requests").insert({ business_id: businessId, kind: form.kind, title: form.title.trim(), amount: form.amount ? Number(form.amount) : null, details: form.details, created_by: u.user?.id });
    if (error) toast.error(errorMessage(error)); else { toast.success("Sent for approval"); setForm({ kind: "purchase", title: "", amount: "", details: "" }); setAdding(false); reload(); }
  }
  const pending = (data ?? []).filter((r) => r["status"] === "pending");
  const done = (data ?? []).filter((r) => r["status"] !== "pending");
  const item = (r: Row) => (
    <li key={r.id} className="rounded-xl border border-border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{String(r["title"])}</span><StatusBadge value={String(r["status"])} /><span className="text-xs text-muted-foreground">{APPROVAL_KINDS.find((k) => k.value === r["kind"])?.label ?? String(r["kind"])} · {new Date(String(r["created_at"])).toLocaleString()}</span>{r["amount"] != null && <span className="ml-auto font-medium">{formatMoney(Number(r["amount"]), currency)}</span>}</div>
      {r["details"] ? <p className="mt-1 text-muted-foreground">{String(r["details"])}</p> : null}
      {r["decision_note"] ? <p className="mt-1">Note: {String(r["decision_note"])}</p> : null}
      {r["status"] === "pending" && (decider ? (
        <div className="mt-2 flex flex-wrap gap-2"><Input aria-label="Decision note" className="max-w-sm" placeholder="Note (optional)" maxLength={500} value={note[r.id] ?? ""} onChange={(e) => setNote({ ...note, [r.id]: e.target.value })} />
          <Button size="sm" variant="hero" onClick={() => decide(r.id, true)}><Check /> Approve</Button><Button size="sm" variant="glass" onClick={() => decide(r.id, false)}><X /> Reject</Button></div>
      ) : <Button size="sm" variant="ghost" className="mt-2" onClick={() => cancel(r.id)}>Cancel request</Button>)}
    </li>
  );
  return (
    <div className="grid gap-4">
      <SectionCard title="Approvals" description={decider ? "Requests waiting for a decision. Nobody (except the owner) can approve their own request, and role approval limits apply." : "Your requests and their decisions."}
        actions={<Button size="sm" variant="hero" onClick={() => setAdding(!adding)}><Plus /> New request</Button>}>
        {adding && (
          <div className="mb-4 grid gap-2 rounded-xl border border-border p-3 sm:grid-cols-2">
            <SimpleSelect id="ap-kind" label="Type" value={form.kind} onChange={(v) => setForm({ ...form, kind: v })} options={APPROVAL_KINDS} />
            <div className="grid gap-1.5"><Label htmlFor="ap-amt">Amount (optional)</Label><Input id="ap-amt" inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></div>
            <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="ap-title">What needs approval?</Label><Input id="ap-title" maxLength={200} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
            <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="ap-det">Details</Label><Textarea id="ap-det" rows={2} maxLength={2000} value={form.details} onChange={(e) => setForm({ ...form, details: e.target.value })} /></div>
            <div><Button variant="hero" disabled={!form.title.trim()} onClick={add}>Send</Button></div>
          </div>
        )}
        {error ? <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"><span>{errorMessage(error)}</span><Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button></div> : isLoading ? <Loader2 className="animate-spin" /> : pending.length === 0 ? <p className="text-sm text-muted-foreground">Nothing waiting.</p> : <ul className="grid gap-2">{pending.map(item)}</ul>}
      </SectionCard>
      {done.length > 0 && <SectionCard title="Decided"><ul className="grid gap-2">{done.slice(0, 50).map(item)}</ul></SectionCard>}
      {has(perms, "org.manage") && (
        <RecordTable businessId={businessId} table="approval_rules" title="When approval is needed" canWrite currency={currency} order={{ column: "kind", ascending: true }}
          description="Rules people can check before spending. Example: purchases from ₹10,000 need approval."
          fields={[{ key: "kind", label: "Type", type: "select", options: APPROVAL_KINDS, required: true, list: true }, { key: "min_amount", label: "From amount", type: "money", default: 0, list: true }, { key: "note", label: "Note", list: true }, { key: "active", label: "Active", type: "bool", default: true, list: true }]} />
      )}
    </div>
  );
}

export function OrgUnitsScreen({ businessId, perms }: ModuleProps) {
  return <RecordTable businessId={businessId} table="org_units" title="Regions, zones & teams" canWrite={has(perms, "org.manage")} order={{ column: "name", ascending: true }}
    description="Group branches into regions and zones, and staff into teams, each with a lead."
    filters={[{ key: "kind", label: "Type", options: opts([["region", "Region"], ["zone", "Zone"], ["team", "Team"]]) }]}
    fields={[
      { key: "name", label: "Name", required: true, list: true }, { key: "kind", label: "Type", type: "select", options: opts([["region", "Region"], ["zone", "Zone"], ["team", "Team"]]), required: true, default: "team", list: true },
      { key: "parent_id", label: "Part of", type: "ref", ref: { table: "org_units", label: "name" }, list: true }, { key: "branch_id", label: "Branch", type: "ref", ref: { table: "branches", label: "name" }, list: true },
      { key: "lead_staff_id", label: "Lead", type: "ref", ref: { table: "staff_members", label: "full_name" }, list: true }, { key: "notes", label: "Notes", type: "textarea" },
    ]} />;
}

export function InvitationsScreen({ businessId, perms }: ModuleProps) {
  const qc = useQueryClient();
  const origin = invitationOrigin();
  const sendInviteFn = useServerFn(sendStaffInvitationEmail);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const onChanged = () => {
    void qc.invalidateQueries({ queryKey: ["staff", businessId] });
    void qc.invalidateQueries({ queryKey: ["staff-options", businessId] });
    void qc.invalidateQueries({ queryKey: ["staff-tasks", businessId] });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
    void qc.invalidateQueries({ queryKey: ["crm-refs", businessId] });
    void qc.invalidateQueries({ queryKey: ["people-refs", businessId] });
  };

  async function emailInvite(id: string, email: string, token?: string) {
    setSendingId(id);
    try {
      const res = await sendInviteFn({ data: { businessId, invitationId: id } });
      toast.success(
        `Invitation email sent to ${email}${res.fallbackUsed ? ` via ${res.provider.toUpperCase()} fallback` : ""}`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not send invitation email.";
      if (token) {
        const url = `${origin}/invite/${token}`;
        toast.error(msg, {
          action: {
            label: "Copy link",
            onClick: () => {
              if (!navigator.clipboard?.writeText) { toast.error("Could not copy invite link"); return; }
              void navigator.clipboard.writeText(url).then(
                () => toast.success("Invite link copied"),
                () => toast.error("Could not copy invite link"),
              );
            },
          },
        });
      } else {
        toast.error(`${msg} Use the Link button to copy the invite manually.`);
      }
    } finally {
      setSendingId((cur) => (cur === id ? null : cur));
    }
  }

  return <RecordTable businessId={businessId} table="staff_invitations" title="Staff invitations" canWrite={has(perms, "staff.manage")} order={{ column: "created_at" }}
    description="Invite someone by email. An invitation email is sent automatically when added (you can also resend or copy the link). Links expire after 14 days."
    filters={[{ key: "status", label: "Status", options: opts([["pending", "Waiting"], ["accepted", "Joined"], ["revoked", "Cancelled"]]) }]}
    fields={[
      { key: "full_name", label: "Name", required: true, list: true }, { key: "email", label: "Email", type: "email", required: true, list: true }, { key: "job_title", label: "Job title" },
      { key: "role_id", label: "Role", type: "ref", ref: { table: "business_roles", label: "name" }, list: true }, { key: "branch_id", label: "Branch", type: "ref", ref: { table: "branches", label: "name" } },
      { key: "department_id", label: "Department", type: "ref", ref: { table: "departments", label: "name" } },
      { key: "status", label: "Status", type: "select", options: opts([["pending", "Waiting"], ["accepted", "Joined"], ["revoked", "Cancelled"]]), list: true, form: false },
      { key: "expires_at", label: "Expires", type: "datetime", list: true, form: false },
    ]}
    transform={(v) => ({ ...v, email: String(v["email"] ?? "").trim().toLowerCase() })}
    onCreated={(r) => emailInvite(r.id, String(r["email"] ?? ""), String(r["token"] ?? ""))}
    onChanged={onChanged}
    rowActions={(r, reload) => r["status"] !== "pending" ? null : <>
      <Button size="sm" variant="ghost" disabled={sendingId === r.id} onClick={() => void emailInvite(r.id, String(r["email"] ?? ""), String(r["token"] ?? ""))}>
        {sendingId === r.id ? <Loader2 className="animate-spin" /> : <Mail />} Send email
      </Button>
      <Button size="sm" variant="ghost" onClick={() => {
        if (!navigator.clipboard?.writeText) { toast.error("Could not copy invite link"); return; }
        void navigator.clipboard.writeText(`${origin}/invite/${String(r["token"])}`).then(
          () => toast.success("Invite link copied"),
          () => toast.error("Could not copy invite link"),
        );
      }}><Copy /> Link</Button>
      <Button size="sm" variant="ghost" className="text-destructive" onClick={async () => {
        const { error } = await db.from("staff_invitations").update({ status: "revoked" }).eq("id", r.id).eq("business_id", businessId);
        if (error) { toast.error(errorMessage(error)); return; }
        toast.success("Invitation cancelled");
        reload();
      }}>Cancel</Button>
    </>} />;
}

export function ExitsScreen({ businessId, perms }: ModuleProps) {
  const qc = useQueryClient();
  const write = has(perms, "org.manage");
  const onChanged = () => {
    void qc.invalidateQueries({ queryKey: ["staff", businessId] });
    void qc.invalidateQueries({ queryKey: ["staff-options", businessId] });
    void qc.invalidateQueries({ queryKey: ["staff-tasks", businessId] });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
    void qc.invalidateQueries({ queryKey: ["crm-refs", businessId] });
    void qc.invalidateQueries({ queryKey: ["people-refs", businessId] });
  };
  return <RecordTable businessId={businessId} table="exit_requests" title="Exits & handover" canWrite={write} order={{ column: "last_day" }} onChanged={onChanged}
    description="Record a resignation or exit, agree the last day, then complete it: their login is switched off and their open tasks become unassigned so someone else can pick them up. Settle final pay in Payroll."
    filters={[{ key: "status", label: "Status", options: opts([["requested", "Requested"], ["approved", "Approved"], ["rejected", "Rejected"], ["completed", "Completed"]]) }]}
    fields={[
      { key: "staff_id", label: "Staff member", type: "ref", ref: { table: "staff_members", label: "full_name" }, required: true, list: true }, { key: "last_day", label: "Last day", type: "date", required: true, list: true },
      { key: "status", label: "Status", type: "select", options: opts([["requested", "Requested"], ["approved", "Approved"], ["rejected", "Rejected"], ["completed", "Completed — switch off login"]]), required: true, default: "requested", list: true },
      { key: "reason", label: "Reason", type: "textarea" }, { key: "final_payroll_note", label: "Final pay note", type: "textarea" },
    ]} />;
}

export function CustomFieldsScreen({ businessId, perms }: ModuleProps) {
  return <RecordTable businessId={businessId} table="custom_fields" title="Custom fields" canWrite={perms.all} order={{ column: "position", ascending: true }}
    description="Add your own fields to customers, leads, products, appointments, tickets, projects or staff. Only the owner can change these."
    filters={[{ key: "entity", label: "Record", options: opts([["customers", "Customers"], ["leads", "Leads"], ["products", "Products"], ["appointments", "Appointments"], ["support_tickets", "Tickets"], ["projects", "Projects"], ["staff_members", "Staff"]]) }]}
    fields={[
      { key: "entity", label: "Add to", type: "select", required: true, list: true, options: opts([["customers", "Customers"], ["leads", "Leads"], ["products", "Products"], ["appointments", "Appointments"], ["support_tickets", "Tickets"], ["projects", "Projects"], ["staff_members", "Staff"]]) },
      { key: "label", label: "Label", required: true, list: true }, { key: "field_type", label: "Type", type: "select", options: opts([["text", "Text"], ["number", "Number"], ["date", "Date"], ["select", "Pick from list"], ["checkbox", "Tick box"]]), default: "text", list: true },
      { key: "options", label: "List choices (comma separated)", type: "tags" }, { key: "required", label: "Required", type: "bool", default: false, list: true }, { key: "position", label: "Order", type: "number", default: 0 },
    ]}
    transform={(v) => { const key = fieldKey(String(v["label"] ?? "")); return key ? { ...v, key } : "Give it a label with letters"; }} />;
}

type Stage = { name: string; approval?: boolean; due_days?: number | string };
export function WorkflowsScreen({ businessId, perms, myStaffId }: ModuleScreenProps) {
  const qc = useQueryClient(); const staff = useStaffOptions(businessId); const staffName = useStaffNames(businessId);
  const mgr = has(perms, "workflows.manage");
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["workflows", businessId], queryFn: async () => {
    const [w, i] = await Promise.all([db.from("workflows").select("*").eq("business_id", businessId).order("name"), db.from("workflow_items").select("*").eq("business_id", businessId).neq("status", "cancelled").order("created_at", { ascending: false }).limit(500)]);
    if (w.error) throw w.error;
    if (i.error) throw i.error;
    return { flows: (w.data ?? []) as Row[], items: (i.data ?? []) as Row[] };
  } });
  const [sel, setSel] = useState<string>(""); const [editing, setEditing] = useState<Row | "new" | null>(null); const [title, setTitle] = useState(""); const [who, setWho] = useState("");
  const [editItem, setEditItem] = useState<{ id: string; title: string; assignee: string; due: string } | null>(null);
  const [confirmDel, setConfirmDel] = useState<{ kind: "workflow" | "item"; id: string; label: string } | null>(null);
  const [delBusy, setDelBusy] = useState(false);
  const flow = (data?.flows ?? []).find((f) => f.id === sel) ?? data?.flows[0];
  const stages = ((flow?.["stages"] as Stage[]) ?? []);
  const items = (data?.items ?? []).filter((i) => i["workflow_id"] === flow?.id);
  const reload = () => {
    void qc.invalidateQueries({ queryKey: ["workflows", businessId] });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
  };
  async function move(it: Row, to: number) { if (!mgr) return; const { error } = await db.rpc("advance_workflow_item", { _id: it.id, _to: to, _note: "" }); if (error) toast.error(errorMessage(error)); else reload(); }
  async function addItem() { if (!mgr || !flow || !title.trim()) return; const { error } = await db.from("workflow_items").insert({ business_id: businessId, workflow_id: flow.id, title: title.trim(), assignee_staff_id: who || myStaffId || null }); if (error) toast.error(errorMessage(error)); else { setTitle(""); reload(); } }
  async function saveItemEdit() {
    if (!mgr || !editItem || !editItem.title.trim()) return;
    setDelBusy(true);
    const { error } = await db.from("workflow_items").update({
      title: editItem.title.trim(),
      assignee_staff_id: editItem.assignee || null,
      due_at: editItem.due ? new Date(`${editItem.due}T18:00:00Z`).toISOString() : null,
    }).eq("id", editItem.id).eq("business_id", businessId);
    setDelBusy(false);
    if (error) { toast.error(errorMessage(error)); return; }
    toast.success("Workflow item updated");
    setEditItem(null);
    reload();
  }
  async function runDelete() {
    if (!mgr || !confirmDel) return;
    setDelBusy(true);
    const table = confirmDel.kind === "workflow" ? "workflows" : "workflow_items";
    const { error } = await db.from(table).delete().eq("id", confirmDel.id).eq("business_id", businessId);
    setDelBusy(false);
    if (error) { toast.error(errorMessage(error)); return; }
    toast.success(confirmDel.kind === "workflow" ? "Workflow deleted" : "Item removed");
    if (confirmDel.kind === "workflow" && sel === confirmDel.id) setSel("");
    setConfirmDel(null);
    reload();
  }
  const sname = (id: unknown) => staffName(id) ?? "Unassigned";
  return (
    <div className="grid gap-4">
      <SectionCard title="Workflows" description="Your own step-by-step processes (for example: order received → cutting → stitching → quality check → delivered). Stages can need a manager's approval and set a due date."
        actions={<>{(data?.flows ?? []).length > 1 && <SimpleSelect id="wf-pick" value={flow?.id ?? ""} onChange={setSel} options={data!.flows.map((f) => ({ value: f.id, label: String(f["name"]) }))} />}
          {mgr && <Button type="button" size="sm" variant="glass" onClick={() => setEditing(flow ?? "new")} disabled={!flow}>Edit</Button>}
          {mgr && flow && <Button type="button" size="sm" variant="ghost" className="text-destructive" onClick={() => setConfirmDel({ kind: "workflow", id: flow.id, label: String(flow["name"]) })}><Trash2 /> Delete</Button>}
          {mgr && <Button type="button" size="sm" variant="hero" onClick={() => setEditing("new")}><Plus /> New workflow</Button>}</>}>
        {error ? <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"><span>{errorMessage(error)}</span><Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button></div> : isLoading ? <Loader2 className="animate-spin" /> : !flow ? <p className="py-6 text-center text-sm text-muted-foreground">No workflows yet.</p> : (
          <>
            {mgr && (
              <div className="mb-3 flex flex-wrap gap-2"><Input aria-label="New item" className="max-w-sm" placeholder={`Add to “${String(flow["name"])}”`} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
                <select aria-label="Assign to" className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={who} onChange={(e) => setWho(e.target.value)}><option value="">{myStaffId ? "Me" : "Unassigned"}</option>{(staff.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</select>
                <Button type="button" variant="hero" disabled={!title.trim()} onClick={addItem}><Plus /> Add</Button></div>
            )}
            <div className="flex gap-3 overflow-x-auto pb-2">{stages.map((s, si) => (
              <div key={si} className="w-64 shrink-0 rounded-xl bg-secondary/40 p-2">
                <p className="mb-2 px-1 text-sm font-medium">{s.name}{s.approval ? " · needs approval" : ""} <span className="text-muted-foreground">({items.filter((i) => i["stage_index"] === si).length})</span></p>
                <ul className="grid gap-2">{items.filter((i) => i["stage_index"] === si).map((i) => (
                  <li key={i.id} className="rounded-lg border border-border bg-background p-2 text-sm"><p className="font-medium">{String(i["title"])}</p><p className="text-xs text-muted-foreground">{sname(i["assignee_staff_id"])}{i["due_at"] ? ` · due ${new Date(String(i["due_at"])).toLocaleDateString()}` : ""}</p>
                    {mgr && <div className="mt-1 flex items-center justify-between gap-1">{si > 0 ? <Button type="button" size="icon" variant="ghost" aria-label="Move back" onClick={() => move(i, si - 1)}><ArrowLeft /></Button> : <span />}<div className="flex items-center gap-0.5"><Button type="button" size="icon" variant="ghost" aria-label={`Edit ${String(i["title"])}`} onClick={() => setEditItem({ id: i.id, title: String(i["title"] ?? ""), assignee: String(i["assignee_staff_id"] ?? ""), due: i["due_at"] ? String(i["due_at"]).slice(0, 10) : "" })}><Pencil className="size-3.5" /></Button><Button type="button" size="icon" variant="ghost" className="text-destructive" aria-label={`Delete ${String(i["title"])}`} onClick={() => setConfirmDel({ kind: "item", id: i.id, label: String(i["title"]) })}><Trash2 className="size-3.5" /></Button>{si < stages.length - 1 && <Button type="button" size="icon" variant="ghost" aria-label="Move forward" onClick={() => move(i, si + 1)}><ArrowRight /></Button>}</div></div>}</li>))}</ul>
              </div>))}</div>
          </>
        )}
      </SectionCard>
      {editing && <WorkflowEditor businessId={businessId} row={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={(id) => { setSel(id); reload(); }} />}
      <Dialog open={editItem !== null} onOpenChange={(o) => !o && setEditItem(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit workflow item</DialogTitle>
            <DialogDescription>Update the item title, assignee, or target due date.</DialogDescription>
          </DialogHeader>
          {editItem && (
            <div className="grid gap-3 py-2">
              <div className="grid gap-1.5">
                <Label htmlFor="wf-it-title">Title</Label>
                <Input id="wf-it-title" maxLength={200} value={editItem.title} onChange={(e) => setEditItem({ ...editItem, title: e.target.value })} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="wf-it-who">Assigned to</Label>
                <select id="wf-it-who" className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={editItem.assignee} onChange={(e) => setEditItem({ ...editItem, assignee: e.target.value })}>
                  <option value="">Unassigned</option>
                  {(staff.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
                </select>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="wf-it-due">Due date</Label>
                <Input id="wf-it-due" type="date" value={editItem.due} onChange={(e) => setEditItem({ ...editItem, due: e.target.value })} />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditItem(null)}>Cancel</Button>
            <Button type="button" variant="hero" disabled={delBusy || !editItem?.title.trim()} onClick={() => void saveItemEdit()}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmActionDialog
        open={confirmDel !== null}
        onOpenChange={(o) => !o && setConfirmDel(null)}
        destructive
        busy={delBusy}
        title={confirmDel?.kind === "workflow" ? `Delete workflow "${confirmDel.label}"?` : `Delete item "${confirmDel?.label ?? ""}"?`}
        description={confirmDel?.kind === "workflow" ? "All items in this workflow will also be deleted." : "This workflow item will be removed."}
        confirmLabel="Delete"
        onConfirm={() => void runDelete()}
      />
    </div>
  );
}

function WorkflowEditor({ businessId, row, onClose, onSaved }: { businessId: string; row: Row | null; onClose: () => void; onSaved: (id: string) => void }) {
  const [name, setName] = useState(String(row?.["name"] ?? ""));
  const [stages, setStages] = useState<Stage[]>((row?.["stages"] as Stage[]) ?? [{ name: "To do" }, { name: "In progress" }, { name: "Done" }]);
  const [active, setActive] = useState(row ? !!row["active"] : true);
  async function save() {
    const clean = stages.filter((s) => s.name.trim()).map((s) => ({ name: s.name.trim().slice(0, 60), approval: !!s.approval, ...(s.due_days ? { due_days: Number(s.due_days) } : {}) }));
    if (!name.trim() || clean.length < 2) { toast.error("Name it and give it at least two stages"); return; }
    const res = row ? await db.from("workflows").update({ name: name.trim(), stages: clean, active }).eq("id", row.id).select("id").single() : await db.from("workflows").insert({ business_id: businessId, name: name.trim(), stages: clean, active }).select("id").single();
    if (res.error) toast.error(errorMessage(res.error)); else { onSaved(String((res.data as { id: string }).id)); onClose(); }
  }
  return (
    <SectionCard title={row ? "Edit workflow" : "New workflow"} actions={<Button size="sm" variant="ghost" onClick={onClose}><X /> Close</Button>}>
      <div className="grid gap-3">
        <div className="grid gap-1.5"><Label htmlFor="wf-name">Name</Label><Input id="wf-name" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} /></div>
        {stages.map((s, i) => <div key={i} className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[1fr_120px_auto_40px]"><Input aria-label={`Stage ${i + 1}`} value={s.name} onChange={(e) => setStages(stages.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
          <Input aria-label="Due in days" inputMode="numeric" placeholder="due in days" value={s.due_days ?? ""} onChange={(e) => setStages(stages.map((x, j) => (j === i ? { ...x, due_days: e.target.value.replace(/\D/g, "").slice(0, 3) } : x)))} />
          <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={!!s.approval} onChange={(e) => setStages(stages.map((x, j) => (j === i ? { ...x, approval: e.target.checked } : x)))} /> approval to leave</label>
          <Button size="icon" variant="ghost" aria-label="Remove stage" onClick={() => setStages(stages.filter((_, j) => j !== i))}><X /></Button></div>)}
        <div className="flex flex-wrap items-center gap-3"><Button size="sm" variant="glass" disabled={stages.length >= 20} onClick={() => setStages([...stages, { name: "" }])}><Plus /> Stage</Button><label className="flex items-center gap-2 text-sm"><Switch className="shrink-0" checked={active} onCheckedChange={setActive} /> Active</label><Button variant="hero" onClick={save}>Save</Button></div>
      </div>
    </SectionCard>
  );
}

export function IndustryTemplatesScreen({ businessId, perms }: ModuleProps) {
  const qc = useQueryClient();
  const { data: have, error, refetch } = useQuery({ queryKey: ["tpl-have", businessId], queryFn: async () => {
    const [d, s, f, w] = await Promise.all([db.from("departments").select("name").eq("business_id", businessId), db.from("business_services").select("name").eq("business_id", businessId), db.from("custom_fields").select("entity, key").eq("business_id", businessId), db.from("workflows").select("name").eq("business_id", businessId)]);
    if (d.error) throw d.error;
    if (s.error) throw s.error;
    if (f.error) throw f.error;
    if (w.error) throw w.error;
    return { departments: ((d.data ?? []) as { name: string }[]).map((x) => x.name), services: ((s.data ?? []) as { name: string }[]).map((x) => x.name), fields: (f.data ?? []) as { entity: string; key: string }[], workflows: ((w.data ?? []) as { name: string }[]).map((x) => x.name) };
  } });
  const [sel, setSel] = useState(INDUSTRY_TEMPLATES[0]!.id); const [busy, setBusy] = useState(false);
  const tpl = INDUSTRY_TEMPLATES.find((t) => t.id === sel)!;
  const add = have ? templateAdditions(tpl, have) : null;
  const nothing = add && !add.departments.length && !add.services.length && !add.fields.length && !add.workflows.length;
  async function apply() {
    if (!add) return; setBusy(true);
    const errs: string[] = [];
    const ins = async (table: string, rows: Record<string, unknown>[]) => { if (!rows.length) return; const { error } = await db.from(table).insert(rows); if (error) errs.push(errorMessage(error)); };
    await ins("departments", add.departments.map((name, i) => ({ business_id: businessId, name, position: 100 + i })));
    await ins("business_services", add.services.map((name, i) => ({ business_id: businessId, name, position: 100 + i })));
    if (perms.all) await ins("custom_fields", add.fields.map((x, i) => ({ business_id: businessId, entity: x.entity, key: fieldKey(x.label), label: x.label, field_type: x.field_type, options: x.options ?? [], position: 100 + i })));
    await ins("workflows", add.workflows.map((w) => ({ business_id: businessId, name: w.name, industry: tpl.label, stages: w.stages.map((name) => ({ name })) })));
    setBusy(false);
    if (errs.length) toast.error(errs[0]!); else toast.success("Template added. Nothing you had was changed.");
    qc.invalidateQueries();
  }
  const can = has(perms, "org.manage");
  return (
    <SectionCard title="Industry templates" description="Start fast with departments, services, custom fields and workflows made for your industry. Only missing items are added — nothing you already have is changed. You can run it again any time and edit everything after.">
      {error && (
        <div role="alert" className="alert-clear-error border mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-sm">
          <span>{errorMessage(error)}</span>
          <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-[260px_1fr]">
        <ul className="grid max-h-[28rem] gap-1 overflow-y-auto">{INDUSTRY_TEMPLATES.map((t) => <li key={t.id}><button type="button" onClick={() => setSel(t.id)} className={`w-full rounded-lg px-3 py-1.5 text-left text-sm ${sel === t.id ? "bg-primary/10 font-medium" : "hover:bg-secondary/60"}`}>{t.label}</button></li>)}</ul>
        <div className="grid content-start gap-3 text-sm">
          <p className="font-display text-lg">{tpl.label}</p>
          {[["Departments", tpl.departments, add?.departments], ["Services", tpl.services, add?.services], ["Workflows", tpl.workflows.map((w) => `${w.name}: ${w.stages.join(" → ")}`), add?.workflows.map((w) => `${w.name}: ${w.stages.join(" → ")}`)], ["Custom fields", tpl.fields.map((x) => x.label), add?.fields.map((x) => x.label)]].map(([label, all, missing]) => (
            <div key={label as string}><p className="font-medium">{label as string}</p><div className="mt-1 flex flex-wrap gap-1">{(all as string[]).map((x) => { const isNew = (missing as string[] | undefined)?.includes(x); return <span key={x} className={`rounded-full border px-2 py-0.5 text-xs ${isNew ? "border-primary" : "border-border text-muted-foreground line-through"}`} title={isNew ? "Will be added" : "Already there"}>{x}</span>; })}</div></div>
          ))}
          <div><p className="font-medium">Job titles to use</p><p className="text-muted-foreground">{tpl.jobTitles.join(", ")}</p></div>
          <div><p className="font-medium">Numbers to watch</p><p className="text-muted-foreground">{tpl.kpis.join(" · ")}</p></div>
          {!perms.all && <p className="text-xs text-muted-foreground">Custom fields are added only when the owner applies the template.</p>}
          {can ? <Button variant="hero" className="w-fit" disabled={busy || !!nothing || !add} onClick={apply}>{busy && <Loader2 className="animate-spin" />} {nothing ? "Everything is already set up" : "Add missing items"}</Button> : <p className="text-xs text-muted-foreground">Ask the owner or a manager to apply a template.</p>}
        </div>
      </div>
    </SectionCard>
  );
}
