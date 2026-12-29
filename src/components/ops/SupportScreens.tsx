import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, ExternalLink, Loader2, Send, Sparkles } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { draftTicketReply } from "@/lib/studio.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { SectionCard, SimpleSelect, Stat } from "@/components/manage/shared";
import { RecordTable, opts, type Row } from "@/components/module/RecordTable";
import { has, StatusBadge, type ModuleProps } from "./common";
import { db, errorMessage } from "@/lib/db";
import { supabase } from "@/integrations/supabase/client";
import { DEFAULT_SLA, ticketOverdue, type SlaSettings } from "@/lib/ops-rules";
import { invitationOrigin } from "@/lib/public-origin";

const PRIORITY = opts([["low", "Low"], ["normal", "Normal"], ["high", "High"], ["urgent", "Urgent"]]);
const STATUS = opts([["open", "Open"], ["pending", "Waiting on customer"], ["resolved", "Resolved"], ["closed", "Closed"]]);
const CHANNEL = opts([["manual", "Manual"], ["phone", "Phone"], ["email", "Email"], ["walk_in", "Walk-in"], ["whatsapp", "WhatsApp"], ["portal", "Help page"], ["web", "Website"]]);

export function TicketsScreen({ businessId, perms, myStaffId }: ModuleProps & { myStaffId?: string | undefined }) {
  const [open, setOpen] = useState<Row | null>(null);
  const write = has(perms, "support.manage");
  if (open) return <TicketDetail businessId={businessId} perms={perms} myStaffId={myStaffId} ticket={open} onBack={() => setOpen(null)} />;
  return (
    <div className="grid gap-4">
      <SectionCard title="Customer help page" description="Customers send requests and read your help articles here. Each ticket gets a private link for replies."
        actions={<Button asChild size="sm" variant="glass"><a href={`/support/${businessId}`} target="_blank" rel="noreferrer"><ExternalLink /> Open help page</a></Button>}>
        <SupportSettings businessId={businessId} owner={perms.all} />
      </SectionCard>
      <RecordTable businessId={businessId} table="support_tickets" title="Tickets" description="Due times follow your response targets. Overdue tickets are flagged." canWrite={write}
        order={{ column: "created_at" }} search={["number", "subject", "name", "email", "phone"]} onOpen={setOpen} addLabel="New ticket" customEntity="support_tickets"
        filters={[{ key: "status", label: "Status", options: STATUS }, { key: "priority", label: "Priority", options: PRIORITY }]}
        stats={(rows) => [
          { label: "Open", value: rows.filter((r) => ["open", "pending"].includes(String(r["status"]))).length },
          { label: "Overdue", value: rows.filter((r) => ticketOverdue(r as never)).length },
          { label: "Resolved", value: rows.filter((r) => ["resolved", "closed"].includes(String(r["status"]))).length },
          { label: "Avg rating", value: (() => { const r = rows.filter((x) => x["csat"]); return r.length ? (r.reduce((a, x) => a + Number(x["csat"]), 0) / r.length).toFixed(1) : "—"; })() },
        ]}
        fields={[
          { key: "number", label: "No.", list: true, form: false },
          { key: "subject", label: "Subject", required: true, list: true, render: (r) => <span className={ticketOverdue(r as never) ? "font-medium text-destructive" : ""}>{String(r["subject"])}</span> },
          { key: "name", label: "Customer name", required: true, list: true },
          { key: "phone", label: "Phone", type: "phone" },
          { key: "email", label: "Email", type: "email" },
          { key: "customer_id", label: "Linked customer", type: "ref", ref: { table: "customers", label: "name" } },
          { key: "priority", label: "Priority", type: "select", options: PRIORITY, required: true, list: true, default: "normal" },
          { key: "status", label: "Status", type: "select", options: STATUS, required: true, list: true, default: "open" },
          { key: "channel", label: "Came in by", type: "select", options: CHANNEL, required: true, default: "manual" },
          { key: "assignee_staff_id", label: "Assigned to", type: "ref", ref: { table: "staff_members", label: "full_name" }, list: true },
          { key: "due_at", label: "Due", type: "datetime", list: true, form: false },
          { key: "description", label: "Details", type: "textarea" },
        ]} />
      <RecordTable businessId={businessId} table="kb_articles" title="Help articles" description="Published articles appear on your help page." canWrite={write} order={{ column: "position", ascending: true }}
        fields={[
          { key: "title", label: "Question / title", required: true, list: true },
          { key: "category", label: "Category", list: true },
          { key: "published", label: "Published", type: "bool", list: true },
          { key: "position", label: "Order", type: "number", default: 0 },
          { key: "body", label: "Answer", type: "textarea", max: 20000 },
        ]} />
    </div>
  );
}

function SupportSettings({ businessId, owner }: { businessId: string; owner: boolean }) {
  const qc = useQueryClient();
  const { data, error, refetch } = useQuery({
    queryKey: ["support-settings", businessId],
    queryFn: async () => {
      const { data: row, error: e } = await db.from("support_settings").select("*").eq("business_id", businessId).maybeSingle();
      if (e) throw e;
      return (row as (SlaSettings & { portal_enabled: boolean }) | null) ?? { ...DEFAULT_SLA, portal_enabled: true };
    },
  });
  const [s, setS] = useState<(SlaSettings & { portal_enabled: boolean }) | null>(null);
  useEffect(() => {
    setS(null);
  }, [businessId]);
  const v = s ?? data;
  if (error) return <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm text-destructive"><span>{errorMessage(error)}</span><Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button></div>;
  if (!v) return null;
  async function save() {
    const { error } = await db.from("support_settings").upsert({ business_id: businessId, ...v });
    if (error) toast.error(errorMessage(error)); else { toast.success("Saved"); qc.invalidateQueries({ queryKey: ["support-settings", businessId] }); }
  }
  const field = (k: keyof SlaSettings, label: string) => <div className="grid gap-1.5"><Label htmlFor={`sla-${k}`}>{label}</Label><Input id={`sla-${k}`} inputMode="numeric" disabled={!owner} value={v[k]} onChange={(e) => setS({ ...v, [k]: Number(e.target.value) || 1 })} /></div>;
  return (
    <div className="grid gap-3">
      <label className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm">Help page accepts requests<Switch className="shrink-0" disabled={!owner} checked={v.portal_enabled} onCheckedChange={(c) => setS({ ...v, portal_enabled: c })} /></label>
      <p className="text-sm font-medium">Response targets (hours)</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{field("sla_urgent_hours", "Urgent")}{field("sla_high_hours", "High")}{field("sla_normal_hours", "Normal")}{field("sla_low_hours", "Low")}</div>
      {owner && <Button size="sm" variant="glass" className="justify-self-start" onClick={save}>Save</Button>}
    </div>
  );
}

function TicketDetail({ businessId, perms, myStaffId, ticket, onBack }: ModuleProps & { myStaffId?: string | undefined; ticket: Row; onBack: () => void }) {
  const qc = useQueryClient();
  const key = ["ticket", ticket.id];
  const { data, error, refetch } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [t, m] = await Promise.all([db.from("support_tickets").select("*").eq("id", ticket.id).maybeSingle(), db.from("ticket_messages").select("*").eq("ticket_id", ticket.id).order("created_at")]);
      if (t.error) throw t.error;
      if (m.error) throw m.error;
      return { t: (t.data ?? ticket) as Row, msgs: (m.data ?? []) as Row[] };
    },
  });
  const meQ = useQuery({
    queryKey: ["my-staff-id", businessId],
    enabled: !myStaffId,
    queryFn: async () => {
      const { data: u } = await supabase.auth.getUser();
      const uid = u.user?.id;
      if (!uid) return null;
      const { data: row } = await db
        .from("staff_members")
        .select("id")
        .eq("business_id", businessId)
        .eq("user_id", uid)
        .eq("status", "active")
        .is("deleted_at", null)
        .is("archived_at", null)
        .maybeSingle();
      return (row as { id?: string } | null)?.id ?? null;
    },
  });
  const [body, setBody] = useState("");
  const [internal, setInternal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const draft = useServerFn(draftTicketReply);
  const t = data?.t ?? ticket;
  const resolvedStaffId = myStaffId ?? meQ.data ?? null;
  const isAssignee = Boolean(resolvedStaffId && t["assignee_staff_id"] === resolvedStaffId);
  const canAct = has(perms, "support.manage") || has(perms, "support.view") || isAssignee;
  async function aiDraft() {
    setDrafting(true);
    try { setBody(await draft({ data: { businessId, ticketId: ticket.id } })); setInternal(false); toast.success("Draft written — check it before sending"); } catch (e) { toast.error(errorMessage(e)); }
    setDrafting(false);
  }
  async function send() {
    setBusy(true);
    const { error } = await db.from("ticket_messages").insert({ business_id: businessId, ticket_id: ticket.id, author_kind: "staff", author_name: "", body: body.trim(), internal });
    setBusy(false);
    if (error) toast.error(errorMessage(error));
    else {
      setBody("");
      void qc.invalidateQueries({ queryKey: key });
      void qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] });
      void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
    }
  }
  async function setField(patch: Record<string, unknown>) {
    const { error } = await db.from("support_tickets").update(patch).eq("id", ticket.id).eq("business_id", businessId);
    if (error) toast.error(errorMessage(error));
    else {
      void qc.invalidateQueries({ queryKey: key });
      void qc.invalidateQueries({ queryKey: ["records", "support_tickets", businessId] });
      void qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] });
      void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
    }
  }
  const link = typeof window !== "undefined" ? `${invitationOrigin()}/ticket/${String(t["portal_token"])}` : "";
  return (
    <div className="grid gap-4">
      <div className="flex min-w-0 flex-wrap items-center gap-2"><Button variant="ghost" size="sm" onClick={onBack}><ArrowLeft /> All tickets</Button><h2 className="min-w-0 break-words font-display text-xl font-bold">{[t["number"], t["subject"]].filter(Boolean).map(String).join(" · ") || "Ticket"}</h2><StatusBadge value={String(t["status"] ?? "open")} />{ticketOverdue(t as never) && <StatusBadge value="overdue" />}</div>
      {error && (
        <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-sm">
          <span>{errorMessage(error)}</span>
          <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
        </div>
      )}
      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
        <SectionCard title="Conversation">
          {t["description"] ? <p className="mb-3 whitespace-pre-wrap break-words rounded-xl bg-secondary/40 p-3 text-sm">{String(t["description"])}</p> : null}
          <ul className="flex min-w-0 flex-col gap-2">{(data?.msgs ?? []).map((m) => <li key={m.id} className={`min-w-0 overflow-hidden rounded-xl p-3 text-sm ${m["internal"] ? "border border-dashed border-border" : m["author_kind"] === "staff" ? "bg-primary/10" : "bg-secondary/50"}`}><p className="truncate text-xs text-muted-foreground">{m["author_kind"] === "staff" ? "Team" : String(m["author_name"] || "Customer")}{m["internal"] ? " · internal note" : ""} · {new Date(String(m["created_at"])).toLocaleString()}</p><p className="whitespace-pre-wrap break-words">{String(m["body"] ?? "")}</p></li>)}</ul>
          {canAct && <div className="mt-3 grid gap-2"><Textarea aria-label="Reply" rows={3} maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a reply…" />
            <div className="flex flex-wrap items-center justify-between gap-2"><label className="flex items-center gap-2 text-sm"><Switch className="shrink-0" checked={internal} onCheckedChange={setInternal} /> Internal note (customer can't see)</label>{has(perms, "ai.use") && <Button type="button" variant="glass" disabled={drafting} onClick={aiDraft}>{drafting ? <Loader2 className="animate-spin" /> : <Sparkles />} AI draft</Button>}<Button type="button" variant="hero" disabled={busy || !body.trim()} onClick={send}>{busy ? <Loader2 className="animate-spin" /> : <Send />} Send</Button></div></div>}
        </SectionCard>
        <div className="grid min-w-0 content-start gap-3">
          {canAct && <SimpleSelect id="tk-status" label="Status" value={String(t["status"] ?? "open")} onChange={(v) => setField({ status: v })} options={STATUS} />}
          {has(perms, "support.manage") && <SimpleSelect id="tk-pri" label="Priority" value={String(t["priority"] ?? "normal")} onChange={(v) => setField({ priority: v })} options={PRIORITY} />}
          <div className="min-w-0 overflow-hidden rounded-xl border border-border p-3 text-sm"><p className="truncate font-medium">{String(t["name"] || "Unnamed")}</p>{[t["phone"], t["email"]].filter(Boolean).length > 0 && <p className="break-all text-muted-foreground">{[t["phone"], t["email"]].filter(Boolean).join(" · ")}</p>}
            {t["due_at"] ? <p className="mt-1 text-xs">Due {new Date(String(t["due_at"])).toLocaleString()}</p> : null}{t["csat"] ? <p className="mt-1 text-xs">Customer rating {String(t["csat"])}/5</p> : null}</div>
          {link && <Button variant="glass" size="sm" onClick={() => { void navigator.clipboard.writeText(link).then(() => toast.success("Customer link copied"), () => toast.error("Could not copy link")); }}>Copy customer's ticket link</Button>}
        </div>
      </div>
      <Stat label="Messages" value={data?.msgs.length ?? 0} />
    </div>
  );
}
