// Deletion and closure requests: one screen for owners/staff (one business) and the main admin (all businesses).
// Every rule is enforced by the deletion_request_* database functions; approving never deletes anything.
import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle2, Loader2, RefreshCw, Search, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SectionCard } from "@/components/manage/shared";
import { StatusBadge } from "@/components/ops/common";
import { BusinessIdLabel } from "@/components/ids/BusinessIdInput";
import { supabase } from "@/integrations/supabase/client";
import { db, errorMessage } from "@/lib/db";
import { readAllPages } from "@/lib/complete-read";
import {
  MAX_REASON, REQUEST_TYPES, STATUS_FILTERS, cleanSearch, completionText, dependencyLines, nextStep, requestActions, requestBlockReason, reviewerLabel, typeLabel,
  type DeletionRequest, type RequestStatus, type RequestType, type Viewer,
} from "@/lib/deletion-requests";

const selectCls = "h-9 rounded-md border border-input bg-background px-2 text-sm";
const PAGE = 20;
type Option = { id: string; label: string; confirm: string };
type Pending = { request: DeletionRequest; kind: "approve" | "reject" | "cancel" };

async function call(fn: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(errorMessage(error));
  return (data ?? {}) as Record<string, unknown>;
}

export function DeletionRequestsPanel({ businessId, isAdmin = false, canManage = false }: { businessId?: string | undefined; isAdmin?: boolean; canManage?: boolean }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<"all" | RequestStatus>("all");
  const [page, setPage] = useState(0);
  const [pending, setPending] = useState<Pending | null>(null);
  const [note, setNote] = useState("");
  const scopeKey = businessId ?? "platform";
  const me = useQuery({ queryKey: ["deletion-requests-me"], queryFn: async () => (await supabase.auth.getSession()).data.session?.user.id ?? null, staleTime: 60_000 });
  const viewer: Viewer = { userId: me.data ?? null, isAdmin, canManage };

  const list = useQuery({
    queryKey: ["deletion-requests", scopeKey, status, page],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const rows: DeletionRequest[] = [];
      let total = 0;
      do {
        let q = db.from("data_deletion_requests").select("*", { count: "exact" });
        if (businessId) q = q.eq("business_id", businessId);
        if (status !== "all") q = q.eq("status", status);
        const { data, error, count } = await q.order("created_at", { ascending: false }).order("id").range(page * PAGE + rows.length, page * PAGE + PAGE - 1);
        if (error) throw new Error(errorMessage(error));
        if (count == null || data == null) throw new Error("The requests could not be completely read.");
        total = count;
        if (!data.length) break;
        rows.push(...data as DeletionRequest[]);
      } while (rows.length < PAGE && page * PAGE + rows.length < total);
      return { rows, total };
    },
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["deletion-requests", scopeKey] });

  const act = useMutation({
    mutationFn: async (p: Pending) => p.kind === "cancel"
      ? call("deletion_request_cancel", { _id: p.request.id, _note: note })
      : call("deletion_request_decide", { _id: p.request.id, _decision: p.kind, _note: note }),
    onSuccess: (_r, p) => {
      toast.success(p.kind === "approve" ? "Request approved. Nothing has been removed yet." : p.kind === "reject" ? "Request rejected." : "Request cancelled.");
      setPending(null); setNote(""); refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const verify = useMutation({
    mutationFn: (id: string) => call("deletion_request_verify", { _id: id }),
    onSuccess: (r) => {
      if (r["completed"] === true) toast.success("Removal confirmed. The request is completed.");
      else toast.warning(typeof r["message"] === "string" ? r["message"] : "The record still exists.");
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const total = list.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  return (
    <div className="grid grid-cols-1 gap-4">
      {businessId && <RequestForm businessId={businessId} onSent={() => { setPage(0); refresh(); }} />}
      <SectionCard
        title={businessId ? "Deletion requests" : "Deletion & closure requests"}
        description={businessId
          ? "Every request with its status and history. Approval removes nothing by itself, and a request is completed only after the record is confirmed gone."
          : "Requests from every business. Owner-removal and account-closure requests wait for you; approval removes nothing by itself."}
        actions={<div className="flex items-center gap-2">
          <Label htmlFor={`drq-status-${scopeKey}`} className="sr-only">Status</Label>
          <select id={`drq-status-${scopeKey}`} className={selectCls} value={status} onChange={(e) => { setStatus(e.target.value as typeof status); setPage(0); }}>
            {STATUS_FILTERS.map((s) => <option key={s} value={s}>{s === "all" ? "All statuses" : s[0]?.toUpperCase() + s.slice(1)}</option>)}
          </select>
          <Button size="sm" variant="ghost" onClick={refresh} disabled={list.isFetching}><RefreshCw className={list.isFetching ? "animate-spin" : ""} /> Refresh</Button>
        </div>}
      >
        {list.isLoading ? <Loader2 className="animate-spin" /> : list.error ? (
          <p role="alert" className="text-sm text-destructive">The requests could not be loaded. {errorMessage(list.error)}</p>
        ) : !list.data?.rows.length ? <p className="text-sm text-muted-foreground">No requests{status === "all" ? " yet" : " with this status"}.</p> : (
          <ul className="grid gap-3">
            {list.data.rows.map((r) => {
              const a = requestActions(r, viewer);
              const deps = dependencyLines(r.dependencies);
              const step = nextStep(r);
              const done = completionText(r.completion_report);
              return (
                <li key={r.id} className="rounded-xl border border-border bg-surface-alt p-4 text-sm" data-testid={`request-${r.reference}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs">{r.reference}</span>
                    <StatusBadge value={r.status} />
                    <span className="font-medium">{typeLabel(r.subject_type)}</span>
                    <span className="min-w-0 break-words text-muted-foreground">{r.subject_type === "business" ? r.subject_label : `· ${r.subject_label}`}</span>
                    {!businessId && <span className="font-mono text-xs text-muted-foreground"><BusinessIdLabel id={r.business_id} fallback={r.business_id} /></span>}
                  </div>
                  <p className="mt-2 break-words">{r.reason}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Asked by {r.requested_by_email || "unknown"} on {new Date(r.created_at).toLocaleString("en-IN")} · Decided by: {reviewerLabel(r.reviewer_scope)}
                    {r.decided_at ? ` · ${r.decided_by_email || "reviewer"} on ${new Date(r.decided_at).toLocaleString("en-IN")}` : ""}
                  </p>
                  {r.decision_note && <p className="mt-1 text-xs">Reviewer's note: {r.decision_note}</p>}
                  {deps.length > 0 && <p className="mt-1 flex gap-1 text-xs text-muted-foreground"><ShieldAlert className="size-3.5 shrink-0" /> Linked records: {deps.join(", ")}</p>}
                  {step && <p className="mt-2 rounded-md border border-border bg-background p-2 text-xs">{step}</p>}
                  {done && <p className="mt-2 flex gap-1 text-xs"><CheckCircle2 className="size-3.5 shrink-0 text-primary" /> {done}</p>}
                  {(a.decide || a.cancel || a.verify) && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {a.decide && <Button size="sm" onClick={() => { setNote(""); setPending({ request: r, kind: "approve" }); }}>Approve</Button>}
                      {a.decide && <Button size="sm" variant="outline" onClick={() => { setNote(""); setPending({ request: r, kind: "reject" }); }}>Reject</Button>}
                      {a.verify && <Button size="sm" variant="outline" disabled={verify.isPending} onClick={() => verify.mutate(r.id)}>{verify.isPending && verify.variables === r.id ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Check completion</Button>}
                      {a.cancel && <Button size="sm" variant="ghost" onClick={() => { setNote(""); setPending({ request: r, kind: "cancel" }); }}>Cancel request</Button>}
                    </div>
                  )}
                  {!!r.history?.length && (
                    <details className="mt-3 text-xs">
                      <summary className="cursor-pointer text-muted-foreground">History ({r.history.length})</summary>
                      <ul className="mt-1 grid gap-1">
                        {r.history.map((h, i) => <li key={i}>{h.at ? new Date(h.at).toLocaleString("en-IN") : ""} · <span className="capitalize">{h.action}</span> · {h.by || "—"}{h.note ? ` · ${h.note.replace(/_/g, " ")}` : ""}</li>)}
                      </ul>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {total > PAGE && (
          <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
            <span>{total} requests · page {page + 1} of {pages}</span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</Button>
              <Button size="sm" variant="outline" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
            </div>
          </div>
        )}
      </SectionCard>

      <Dialog open={!!pending} onOpenChange={(o) => { if (!o && !act.isPending) setPending(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{pending?.kind === "approve" ? "Approve this request?" : pending?.kind === "reject" ? "Reject this request?" : "Cancel this request?"}</DialogTitle>
            <DialogDescription>
              {pending?.request.reference} · {pending ? typeLabel(pending.request.subject_type) : ""} · {pending?.request.subject_label}.{" "}
              {pending?.kind === "approve" ? "Approving removes nothing. The record is removed afterwards through its normal delete screen, and the request is completed only when that is confirmed." : pending?.kind === "reject" ? "The record stays exactly as it is." : "The record stays exactly as it is."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-1">
            <Label htmlFor="drq-note">{pending?.kind === "reject" ? "Why is it rejected?" : "Note (optional)"}</Label>
            <Textarea id="drq-note" value={note} maxLength={MAX_REASON} onChange={(e) => setNote(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="ghost" disabled={act.isPending} onClick={() => setPending(null)}>Back</Button>
            <Button disabled={act.isPending || (pending?.kind === "reject" && note.trim().length < 3)} onClick={() => pending && act.mutate(pending)}>
              {act.isPending && <Loader2 className="animate-spin" />} {pending?.kind === "approve" ? "Approve" : pending?.kind === "reject" ? "Reject" : "Cancel request"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function RequestForm({ businessId, onSent }: { businessId: string; onSent: () => void }) {
  const [type, setType] = useState<RequestType>("customer");
  const [subject, setSubject] = useState<Option | null>(null);
  const [term, setTerm] = useState("");
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState("");
  const search = cleanSearch(term);
  const def = REQUEST_TYPES.find((t) => t.id === type);

  const options = useQuery({
    queryKey: ["deletion-request-options", businessId, type, type === "customer" ? search : ""],
    enabled: type === "staff" || type === "owner" || (type === "customer" && search.length >= 2),
    queryFn: async (): Promise<Option[]> => {
      if (type === "customer") {
        const { data, error } = await db.from("customers").select("id, name, code, phone").eq("business_id", businessId)
          .or(`name.ilike.%${search}%,code.ilike.%${search}%,phone.ilike.%${search}%`).order("name").order("id").limit(10);
        if (error) throw new Error(errorMessage(error));
        return ((data ?? []) as { id: string; name: string; code: string; phone: string }[]).map((c) => ({ id: c.id, label: `${c.name} · ${c.code}${c.phone ? ` · ${c.phone}` : ""}`, confirm: c.code }));
      }
      if (type === "staff") {
        const data = await readAllPages<{ id: string; full_name: string }>((from, to) => db.from("staff_members").select("id, full_name").eq("business_id", businessId).is("deleted_at", null).order("full_name").order("id").range(from, to));
        return data.map((s) => ({ id: s.id, label: s.full_name, confirm: s.full_name }));
      }
      const { data, error } = await db.rpc("deletion_request_owner_options", { _business_id: businessId });
      if (error) throw new Error(errorMessage(error));
      return ((data ?? []) as { id: string; email: string }[]).map((o) => ({ id: o.id, label: o.email || "Co-owner without email", confirm: o.email || o.id }));
    },
  });

  const block = requestBlockReason({ type, subjectId: subject?.id ?? "", reason, confirm });
  const send = useMutation({
    mutationFn: () => call("deletion_request_create", { _business_id: businessId, _subject_type: type, _subject_id: type === "business" ? businessId : subject?.id ?? "", _reason: reason, _confirm: confirm }),
    onSuccess: (r) => {
      toast.success(`Request ${String(r["reference"] ?? "")} sent to the ${r["reviewer"] === "platform" ? "ReviewGeniePro admin" : "business owner or manager"}. Nothing has been removed.`);
      setSubject(null); setTerm(""); setReason(""); setConfirm(""); onSent();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const pick = (t: RequestType) => { setType(t); setSubject(null); setTerm(""); setConfirm(""); };

  return (
    <SectionCard title="Ask for a record to be removed" description="A request is reviewed before anything happens. Sending it removes nothing, and records the law requires to be kept stay protected.">
      <div className="grid gap-3 sm:max-w-xl">
        <div className="grid gap-1">
          <Label htmlFor="drq-type">What should be removed?</Label>
          <select id="drq-type" className={selectCls} value={type} onChange={(e) => pick(e.target.value as RequestType)}>
            {REQUEST_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
          <p className="text-xs text-muted-foreground">Decided by: {def ? reviewerLabel(def.reviewer) : ""}.{type === "business" ? " Only a verified owner can ask to close the account." : type === "owner" ? " Only a verified owner can ask for this. The main owner's access can't be removed this way." : ""}</p>
        </div>
        {type === "customer" && (
          <div className="grid gap-1">
            <Label htmlFor="drq-search">Find the customer</Label>
            <div className="relative"><Search className="pointer-events-none absolute left-2 top-2.5 size-4 text-muted-foreground" /><Input id="drq-search" className="pl-8" value={term} placeholder="Name, code or mobile" onChange={(e) => { setTerm(e.target.value); setSubject(null); }} /></div>
            {options.error ? <p role="alert" className="text-xs text-destructive">{errorMessage(options.error)}</p> : search.length >= 2 && !subject && (
              options.isLoading ? <Loader2 className="size-4 animate-spin" /> : !options.data?.length ? <p className="text-xs text-muted-foreground">No customer found.</p> : (
                <ul className="grid gap-1">{options.data.map((o) => <li key={o.id}><Button type="button" size="sm" variant="outline" className="h-auto w-full justify-start whitespace-normal py-1.5 text-left" onClick={() => setSubject(o)}>{o.label}</Button></li>)}</ul>
              )
            )}
            {subject && <p className="text-xs">Chosen: <span className="font-medium">{subject.label}</span></p>}
          </div>
        )}
        {(type === "staff" || type === "owner") && (
          <div className="grid gap-1">
            <Label htmlFor="drq-subject">{type === "staff" ? "Staff member" : "Co-owner"}</Label>
            {options.error ? <p role="alert" className="text-xs text-destructive">{errorMessage(options.error)}</p> : (
              <select id="drq-subject" className={selectCls} value={subject?.id ?? ""} disabled={options.isLoading} onChange={(e) => setSubject(options.data?.find((o) => o.id === e.target.value) ?? null)}>
                <option value="">{options.isLoading ? "Loading…" : !options.data?.length ? (type === "owner" ? "No co-owners" : "No staff") : "Choose…"}</option>
                {(options.data ?? []).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
            )}
          </div>
        )}
        <div className="grid gap-1">
          <Label htmlFor="drq-reason">Reason</Label>
          <Textarea id="drq-reason" value={reason} maxLength={MAX_REASON} placeholder="e.g. The customer asked us in writing to remove their details" onChange={(e) => setReason(e.target.value)} />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="drq-confirm">To confirm, type {def?.confirmHint}{subject && type !== "staff" ? `: ${subject.confirm}` : ""}</Label>
          <Input id="drq-confirm" value={confirm} autoComplete="off" onChange={(e) => setConfirm(e.target.value)} />
        </div>
        {block && (reason || confirm) && <p className="text-xs text-muted-foreground">{block}</p>}
        <div><Button disabled={!!block || send.isPending} onClick={() => send.mutate()}>{send.isPending && <Loader2 className="animate-spin" />} Send request</Button></div>
      </div>
    </SectionCard>
  );
}
