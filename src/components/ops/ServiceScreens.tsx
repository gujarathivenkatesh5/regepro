import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Check,
  CircleDot,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  MessageCircle,
  Search,
  Send,
  ShoppingBag,
  Star,
  X,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { downloadCsv, SectionCard, Stat } from "@/components/manage/shared";
import { RecordTable, opts, type Row } from "@/components/module/RecordTable";
import { has, StatusBadge, type ModuleProps } from "./common";
import type { ModuleScreenProps } from "./registry";
import { db, errorMessage } from "@/lib/db";
import { supabase } from "@/integrations/supabase/client";
import { formatMoney } from "@/lib/crm-rules";
import { limitState } from "@/lib/plan-limits";
import { PUBLIC_PLANS, mergePlanPrices, planPriceLabel } from "@/lib/pricing";
import { publicPlanPrices } from "@/lib/pricing.functions";
import { orderActions, SERVICE_ORDER_STATUS } from "@/lib/marketplace-rules";
import { invitationOrigin } from "@/lib/public-origin";

const ORDER_MILESTONE_STEPS = [
  { key: "requested", label: "Requested" },
  { key: "quoted", label: "Quoted" },
  { key: "in_progress", label: "In progress" },
  { key: "review", label: "Review" },
  { key: "delivered", label: "Delivered" },
  { key: "completed", label: "Completed" },
] as const;

function milestoneStepIndex(status: string): number {
  if (status === "revision") return 3; // Review / changes requested
  const idx = ORDER_MILESTONE_STEPS.findIndex((s) => s.key === status);
  return idx;
}

function OrderMilestoneStepper({ status }: { status: string }) {
  const isCancelled = status === "cancelled";
  const isRevision = status === "revision";
  const activeIdx = milestoneStepIndex(status);

  return (
    <div className="rounded-xl border border-border bg-secondary/20 p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium text-muted-foreground">Order progress</span>
        {isCancelled && (
          <Badge variant="destructive" className="gap-1 text-[11px]">
            <XCircle className="size-3" aria-hidden /> Cancelled
          </Badge>
        )}
        {isRevision && (
          <Badge variant="warning" className="gap-1 text-[11px]">
            <AlertCircle className="size-3" aria-hidden /> Changes requested
          </Badge>
        )}
      </div>
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-6">
        {ORDER_MILESTONE_STEPS.map((step, idx) => {
          const done = !isCancelled && activeIdx > idx;
          const current = !isCancelled && activeIdx === idx;
          const warnCurrent = current && isRevision;
          return (
            <li
              key={step.key}
              className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs ${
                warnCurrent
                  ? "border-warning/40 bg-warning-container text-warning font-medium"
                  : current
                    ? "border-primary bg-primary/10 text-primary font-semibold"
                    : done
                      ? "border-success/30 bg-success-container/60 text-success"
                      : "border-border bg-card text-muted-foreground"
              }`}
            >
              <span className="shrink-0">
                {done ? (
                  <Check className="size-3.5" aria-hidden />
                ) : current ? (
                  <CircleDot className="size-3.5" aria-hidden />
                ) : (
                  <span className="inline-block size-2 rounded-full bg-current opacity-40" aria-hidden />
                )}
              </span>
              <span className="min-w-0 truncate">{step.label}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function MarketplaceScreen({ businessId }: ModuleProps) {
  const qc = useQueryClient();
  const { data, error } = useQuery({ queryKey: ["marketplace", businessId], queryFn: async () => {
    const [p, o] = await Promise.all([db.from("service_packages").select("*").eq("active", true).order("position"), db.from("service_orders").select("*").eq("business_id", businessId).order("created_at", { ascending: false })]);
    if (p.error) throw p.error;
    if (o.error) throw o.error;
    return { packages: (p.data ?? []) as Row[], orders: (o.data ?? []) as Row[] };
  } });
  const [ordering, setOrdering] = useState<Row | null>(null);
  const [open, setOpen] = useState<Row | null>(null);
  const [pkgSearch, setPkgSearch] = useState("");
  const [pkgCategory, setPkgCategory] = useState("all");

  const packages = data?.packages ?? [];
  const cats = [...new Set(packages.map((p) => String(p["category"])))];
  const term = pkgSearch.trim().toLowerCase();
  const filteredPackages = packages.filter((p) => {
    if (pkgCategory !== "all" && String(p["category"]) !== pkgCategory) return false;
    if (!term) return true;
    const deliverables = Array.isArray(p["deliverables"]) ? (p["deliverables"] as string[]).join(" ") : "";
    return [p["name"], p["description"], p["category"], deliverables].some((v) =>
      String(v ?? "").toLowerCase().includes(term),
    );
  });
  const visibleCats = cats.filter((c) => filteredPackages.some((p) => String(p["category"]) === c));

  if (error) return <p className="glass rounded-2xl p-6 text-sm text-destructive">{errorMessage(error)}</p>;
  return (
    <div className="grid gap-4">
      <SectionCard title="Professional services" description="Order done-for-you work from our team: websites, Google profile set-up, content, ads and more. You'll get a quote first; nothing is charged until you accept it.">
        {packages.length === 0 ? (
          <p className="text-sm text-muted-foreground">No services are listed yet.</p>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-52 flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input
                  aria-label="Search service packages"
                  placeholder="Search services, deliverables..."
                  className="pl-9 pr-8"
                  value={pkgSearch}
                  onChange={(e) => setPkgSearch(e.target.value)}
                />
                {pkgSearch && (
                  <button
                    type="button"
                    aria-label="Clear package search"
                    onClick={() => setPkgSearch("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
              {cats.length > 1 && (
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter packages by category">
                  <button
                    type="button"
                    aria-pressed={pkgCategory === "all"}
                    onClick={() => setPkgCategory("all")}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                      pkgCategory === "all"
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    All ({packages.length})
                  </button>
                  {cats.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={pkgCategory === c}
                      onClick={() => setPkgCategory(c)}
                      className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                        pkgCategory === c
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-card text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {visibleCats.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
                <span>No service packages match your current filter.</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setPkgSearch("");
                    setPkgCategory("all");
                  }}
                >
                  Reset filters
                </Button>
              </div>
            ) : (
              visibleCats.map((c) => (
                <div key={c} className="mb-4 last:mb-0">
                  <p className="mb-2 text-sm font-medium">{c}</p>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {filteredPackages
                      .filter((p) => String(p["category"]) === c)
                      .map((p) => (
                        <div key={p.id} className="flex flex-col rounded-xl border border-border p-3 text-sm">
                          <p className="font-medium">{String(p["name"])}</p>
                          <p className="mt-1 line-clamp-3 text-muted-foreground">{String(p["description"])}</p>
                          {Array.isArray(p["deliverables"]) && (p["deliverables"] as string[]).length > 0 && (
                            <ul className="mt-2 list-disc pl-4 text-xs">
                              {(p["deliverables"] as string[]).slice(0, 5).map((d) => (
                                <li key={d}>{d}</li>
                              ))}
                            </ul>
                          )}
                          <p className="mt-auto pt-2">
                            From <b>{formatMoney(Number(p["price_from"]), "INR")}</b> · {String(p["delivery_days"])} days
                          </p>
                          <Button type="button" size="sm" variant="hero" className="mt-2" onClick={() => setOrdering(p)}>
                            <ShoppingBag /> Request
                          </Button>
                        </div>
                      ))}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </SectionCard>
      <SectionCard title="My service orders">
        {(data?.orders ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No orders yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {data!.orders.map((o) => {
              const status = String(o["status"]);
              const actionNeeded = status === "quoted" || status === "review";
              return (
                <li key={o.id}>
                  <button
                    type="button"
                    className="flex w-full flex-wrap items-center gap-2 px-4 py-3 text-left text-sm transition-colors hover:bg-muted/30"
                    onClick={() => setOpen(o)}
                  >
                    <span className="font-medium">
                      {String(o["number"])} · {String(o["title"])}
                    </span>
                    <StatusBadge value={status} label={SERVICE_ORDER_STATUS[status]} />
                    {actionNeeded && (
                      <Badge variant="warning" className="gap-1 text-[11px]">
                        <AlertCircle className="size-3" aria-hidden /> Action needed
                      </Badge>
                    )}
                    {o["quoted_price"] != null && (
                      <span className="ml-auto font-medium tabular-nums">
                        {formatMoney(Number(o["quoted_price"]), "INR")}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>
      {ordering && <OrderDialog businessId={businessId} pkg={ordering} onClose={() => setOrdering(null)} onDone={() => qc.invalidateQueries({ queryKey: ["marketplace", businessId] })} />}
      {open && <OrderDetail order={open} side="business" onClose={() => setOpen(null)} onChange={() => { qc.invalidateQueries({ queryKey: ["marketplace", businessId] }); setOpen(null); }} />}
    </div>
  );
}

function OrderDialog({ businessId, pkg, onClose, onDone }: { businessId: string; pkg: Row; onClose: () => void; onDone: () => void }) {
  const [req, setReq] = useState(""); const [links, setLinks] = useState(""); const [busy, setBusy] = useState(false);
  async function send() {
    const ls = links.split(/[\s,]+/).filter((l) => /^https:\/\//i.test(l)).slice(0, 10);
    setBusy(true);
    const { error } = await db.from("service_orders").insert({ business_id: businessId, package_id: pkg.id, title: String(pkg["name"]).slice(0, 200), requirements: req, links: ls });
    setBusy(false);
    if (error) toast.error(errorMessage(error)); else { toast.success("Request sent. We'll reply with a quote."); onDone(); onClose(); }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent>
      <DialogHeader><DialogTitle>Request: {String(pkg["name"])}</DialogTitle><DialogDescription>Tell us what you need. Add links to files (Google Drive, Dropbox) instead of uploading.</DialogDescription></DialogHeader>
      <div className="grid gap-3"><div className="grid gap-1.5"><Label htmlFor="so-req">Requirements</Label><Textarea id="so-req" rows={6} maxLength={8000} value={req} onChange={(e) => setReq(e.target.value)} /></div>
        <div className="grid gap-1.5"><Label htmlFor="so-links">File links (https, one per line)</Label><Textarea id="so-links" rows={2} value={links} onChange={(e) => setLinks(e.target.value)} /></div></div>
      <DialogFooter><Button type="button" variant="hero" disabled={busy || req.trim().length < 10} onClick={send}>{busy && <Loader2 className="animate-spin" />} Send request</Button></DialogFooter>
    </DialogContent></Dialog>
  );
}

export function OrderDetail({ order, side, onClose, onChange }: { order: Row; side: "business" | "admin"; onClose: () => void; onChange: () => void }) {
  const qc = useQueryClient();
  const msgs = useQuery({
    queryKey: ["order-msgs", order.id],
    refetchInterval: 5000,
    queryFn: async () => {
      const { data, error } = await db.from("service_order_messages").select("*").eq("order_id", order.id).order("created_at");
      if (error) throw error;
      return (data ?? []) as Row[];
    },
  });
  const [msg, setMsg] = useState(""); const [note, setNote] = useState(""); const [rating, setRating] = useState(5);
  const [admin, setAdmin] = useState({ status: String(order["status"]), quoted_price: order["quoted_price"] == null ? "" : String(order["quoted_price"]), delivery_note: String(order["delivery_note"] ?? "") });
  async function post() { const { data: u } = await supabase.auth.getUser(); const { error } = await db.from("service_order_messages").insert({ order_id: order.id, author_kind: side, body: msg.trim(), created_by: u.user?.id }); if (error) toast.error(errorMessage(error)); else { setMsg(""); qc.invalidateQueries({ queryKey: ["order-msgs", order.id] }); } }
  async function act(action: string) { const { error } = await db.rpc("respond_service_order", { _id: order.id, _action: action, _note: note, _rating: action === "approve" ? rating : null }); if (error) toast.error(errorMessage(error)); else { toast.success("Done"); onChange(); } }
  async function saveAdmin() { const { error } = await db.from("service_orders").update({ status: admin.status, quoted_price: admin.quoted_price === "" ? null : Number(admin.quoted_price), delivery_note: admin.delivery_note }).eq("id", order.id); if (error) toast.error(errorMessage(error)); else { toast.success("Saved"); onChange(); } }
  const status = String(order["status"]);
  const actions = orderActions(status);
  const milestones = Array.isArray(order["milestones"]) ? (order["milestones"] as { at: string; revision?: string }[]) : [];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader><DialogTitle className="flex flex-wrap items-center gap-2"><span>{String(order["number"])} · {String(order["title"])}</span>{(status === "quoted" || status === "review") && <Badge variant="warning" className="gap-1 text-[11px]"><AlertCircle className="size-3" aria-hidden /> Action needed</Badge>}</DialogTitle><DialogDescription>{SERVICE_ORDER_STATUS[status]}{order["quoted_price"] != null ? ` · quote ${formatMoney(Number(order["quoted_price"]), "INR")}` : ""}</DialogDescription></DialogHeader>
      <div className="grid gap-3 text-sm">
        <OrderMilestoneStepper status={status} />
        <p className="whitespace-pre-wrap rounded-xl bg-secondary/40 p-3">{String(order["requirements"]) || "No requirements written."}</p>
        {Array.isArray(order["links"]) && (order["links"] as string[]).map((l) => <a key={l} className="break-all underline" href={l} target="_blank" rel="noreferrer">{l}</a>)}
        {order["delivery_note"] ? <div><p className="font-medium">Delivery</p><p className="whitespace-pre-wrap">{String(order["delivery_note"])}</p></div> : null}
        {milestones.filter((m) => m.revision).map((m, i) => <p key={i} className="text-muted-foreground">Revision asked {new Date(m.at).toLocaleDateString()}: {m.revision}</p>)}
        {side === "business" && actions.length > 0 && (
          <div className="grid gap-2 rounded-xl border border-border p-3">
            {actions.includes("approve") && <div className="flex max-w-full flex-wrap items-center gap-1">{[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" aria-label={`${n} stars`} className="rounded-md p-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setRating(n)}><Star className={`size-6 shrink-0 ${n <= rating ? "fill-current text-primary" : "text-muted-foreground"}`} /></button>)}</div>}
            {(actions.includes("approve") || actions.includes("revision")) && <Textarea aria-label="Comment" rows={2} placeholder="Comment (needed when asking for changes)" value={note} onChange={(e) => setNote(e.target.value)} />}
            <div className="flex flex-wrap gap-2">
              {actions.includes("accept_quote") && <Button type="button" size="sm" variant="hero" onClick={() => act("accept_quote")}>Accept quote</Button>}
              {actions.includes("approve") && <Button type="button" size="sm" variant="hero" onClick={() => act("approve")}>Approve delivery</Button>}
              {actions.includes("revision") && <Button type="button" size="sm" variant="glass" disabled={!note.trim()} onClick={() => act("revision")}>Ask for changes</Button>}
              {actions.includes("cancel") && <Button type="button" size="sm" variant="ghost" onClick={() => act("cancel")}>Cancel</Button>}
            </div>
          </div>
        )}
        {side === "admin" && (
          <div className="grid gap-2 rounded-xl border border-border p-3 sm:grid-cols-2">
            <div className="grid gap-1.5"><Label htmlFor="ad-st">Status</Label><select id="ad-st" className="h-9 rounded-md border border-input bg-background px-2" value={admin.status} onChange={(e) => setAdmin({ ...admin, status: e.target.value })}>{Object.entries(SERVICE_ORDER_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
            <div className="grid gap-1.5"><Label htmlFor="ad-q">Quote (₹)</Label><Input id="ad-q" inputMode="decimal" value={admin.quoted_price} onChange={(e) => setAdmin({ ...admin, quoted_price: e.target.value })} /></div>
            <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="ad-dn">Delivery note / links</Label><Textarea id="ad-dn" rows={3} value={admin.delivery_note} onChange={(e) => setAdmin({ ...admin, delivery_note: e.target.value })} /></div>
            <Button type="button" size="sm" variant="hero" onClick={saveAdmin}>Save</Button>
          </div>
        )}
        <div>
          <div className="mb-1 flex items-center justify-between">
            <p className="font-medium">Messages</p>
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              {msgs.isFetching ? (
                <Loader2 className="size-3 animate-spin" aria-hidden />
              ) : (
                <span className="size-2 rounded-full bg-success" aria-hidden />
              )}
              Live
            </span>
          </div>
          {msgs.error && <p className="mb-2 text-sm text-destructive">{errorMessage(msgs.error)}</p>}
          <ul className="grid gap-1">{(msgs.data ?? []).map((m) => <li key={m.id} className={`rounded-lg p-2 ${m["author_kind"] === side ? "bg-primary/10" : "bg-secondary/50"}`}><p className="text-xs text-muted-foreground">{m["author_kind"] === "admin" ? "Our team" : "Business"} · {new Date(String(m["created_at"])).toLocaleString()}</p><p className="whitespace-pre-wrap">{String(m["body"])}</p></li>)}</ul>
          <div className="mt-2 flex gap-2"><Input aria-label="Message" maxLength={4000} value={msg} onChange={(e) => setMsg(e.target.value)} /><Button type="button" size="icon" variant="hero" aria-label="Send message" disabled={!msg.trim()} onClick={post}><Send /></Button></div>
        </div>
      </div>
    </DialogContent></Dialog>
  );
}

export function ClientApprovalsScreen({ businessId, perms }: ModuleProps) {
  const origin = invitationOrigin();
  return <RecordTable businessId={businessId} table="client_approvals" title="Client approvals" canWrite={has(perms, "marketing.manage")} order={{ column: "created_at" }}
    description="Send a post, page, campaign or design to a client for a yes / changes answer. They don't need a login — copy the link and send it. You'll get a notification when they answer."
    stats={(rows) => [
      { label: "Waiting", value: rows.filter((r) => r["status"] === "pending").length },
      { label: "Approved", value: rows.filter((r) => r["status"] === "approved").length },
      { label: "Changes asked", value: rows.filter((r) => r["status"] === "changes_requested").length },
    ]}
    filters={[{ key: "status", label: "Status", options: opts([["pending", "Waiting"], ["approved", "Approved"], ["changes_requested", "Changes asked"]]) }]}
    fields={[
      { key: "title", label: "Title", required: true, list: true }, { key: "kind", label: "Type", type: "select", options: opts([["post", "Post"], ["page", "Page"], ["campaign", "Campaign"], ["reply", "Review reply"], ["design", "Design"], ["other", "Other"]]), default: "post", list: true },
      { key: "content", label: "Content", type: "textarea", max: 10000 }, { key: "link", label: "Preview link", type: "url" },
      { key: "status", label: "Status", list: true, form: false, render: (r) => <StatusBadge value={String(r["status"])} label={({ pending: "Waiting", approved: "Approved", changes_requested: "Changes asked" } as Record<string, string>)[String(r["status"])]} /> },
      { key: "client_comment", label: "Client said", list: true, form: false },
    ]}
    rowActions={(r) => {
      const token = String(r["token"] ?? "");
      const path = `/approve/${token}`;
      const shareUrl = `${origin}${path}`;
      const waText = `Hi, please review and approve "${String(r["title"] ?? "item")}": ${shareUrl}`;
      return (
        <span className="inline-flex items-center gap-1">
          <Button type="button" size="sm" variant="ghost" asChild>
            <a href={path} target="_blank" rel="noreferrer">
              <ExternalLink className="size-3.5" /> Preview page
            </a>
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => {
            if (!navigator.clipboard?.writeText) { toast.error("Could not copy link"); return; }
            void navigator.clipboard.writeText(shareUrl).then(
              () => toast.success("Link copied"),
              () => toast.error("Could not copy link"),
            );
          }}><Copy className="size-3.5" /> Link</Button>
          <Button type="button" size="sm" variant="ghost" asChild>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(waText)}`}
              target="_blank"
              rel="noreferrer"
              aria-label={`Share ${String(r["title"] ?? "approval")} on WhatsApp`}
            >
              <MessageCircle className="size-3.5 text-success" /> WhatsApp
            </a>
          </Button>
        </span>
      );
    }} />;
}

export function BillingScreen({ businessId, onNavigate }: ModuleScreenProps) {
  const loadPublicPlans = useServerFn(publicPlanPrices);
  const { data: livePlanRows } = useQuery({ queryKey: ["public-plan-prices"], queryFn: () => loadPublicPlans(), staleTime: 60_000 });
  const shownPlans = livePlanRows
    ? mergePlanPrices(PUBLIC_PLANS, livePlanRows).filter((p) => p.active && p.isPublic !== false)
    : PUBLIC_PLANS;
  const { data, error } = useQuery({ queryKey: ["billing", businessId], queryFn: async () => {
    const [u, a, r] = await Promise.all([db.rpc("business_usage", { _business_id: businessId }), db.from("business_addons").select("quantity, active, plan_addons(name, price, unit)").eq("business_id", businessId), db.from("billing_records").select("*").eq("business_id", businessId).order("created_at", { ascending: false })]);
    if (u.error) throw u.error;
    if (a.error) throw a.error;
    if (r.error) throw r.error;
    return { usage: ((u.data as Record<string, number | string | null>[] | null) ?? [])[0] ?? null, addons: (a.data ?? []) as unknown as { quantity: number; active: boolean; plan_addons: { name: string; price: number; unit: string } | null }[], records: (r.data ?? []) as Row[] };
  } });
  if (error) return <p className="glass rounded-2xl p-6 text-sm text-destructive">{errorMessage(error)}</p>;
  const u = data?.usage;
  const meters = u ? [
    { label: "Branches", s: limitState(Number(u["branches"]), u["max_branches"] as number | null) },
    { label: "Departments", s: limitState(Number(u["departments"]), u["max_departments"] as number | null) },
    { label: "AI review drafts this month", s: limitState(Number(u["ai_drafts_month"]), u["max_ai_drafts_month"] as number | null) },
  ] : [];
  const nearLimitMeters = meters.filter((m) => m.s.max !== null && m.s.percent >= 80);
  const records = data?.records ?? [];
  const due = records.filter((r) => r["status"] === "due").reduce((a, r) => a + Number(r["amount"]) + Number(r["tax"]), 0);

  function exportRecordsCsv() {
    downloadCsv(
      `billing_records_${businessId}.csv`,
      ["Period", "Description", "Amount", "Tax", "Total", "Status", "Method", "Reference", "Paid On"],
      records.map((r) => [
        r["period"] ?? "",
        r["description"] ?? "",
        Number(r["amount"] ?? 0),
        Number(r["tax"] ?? 0),
        Number(r["amount"] ?? 0) + Number(r["tax"] ?? 0),
        r["status"] ?? "",
        r["method"] ?? "",
        r["reference"] ?? "",
        r["paid_on"] ?? "",
      ]),
    );
  }

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3"><Stat label="Current plan" value={String(u?.["plan_name"] ?? "—")} /><Stat label="Staff limit" value={u?.["max_staff"] == null ? "Unlimited" : String(u["max_staff"])} /><Stat label="Amount due" value={formatMoney(due, "INR")} /></div>
      <SectionCard title="Usage" description="Limits are enforced by the server. Ask us to change your plan when you need more.">
        <div className="grid gap-3">
          {nearLimitMeters.length > 0 && (
            <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning-container p-3 text-xs">
              <div className="flex min-w-0 items-center gap-2 text-warning">
                <AlertTriangle className="size-4 shrink-0" aria-hidden />
                <span>
                  Approaching plan limit:{" "}
                  <strong className="font-semibold">
                    {nearLimitMeters.map((m) => `${m.label} (${m.s.percent}%)`).join(", ")}
                  </strong>
                  . Upgrade to avoid interruptions.
                </span>
              </div>
              <Button
                type="button"
                size="sm"
                variant="hero"
                onClick={() => {
                  if (onNavigate) onNavigate("plan");
                  else document.getElementById("billing-plans")?.scrollIntoView({ behavior: "smooth" });
                }}
              >
                Upgrade plan <ArrowUpRight className="size-3.5" />
              </Button>
            </div>
          )}
          {meters.map((m) => <div key={m.label} className="grid gap-1 text-sm"><div className="flex justify-between"><span>{m.label}</span><span className="text-muted-foreground">{m.s.label}</span></div><Progress value={m.s.percent} /></div>)}
        </div>
      </SectionCard>
      <div id="billing-plans">
        <SectionCard title="Plans" description="Pay online under Plan & billing. Prices and limits are set by the platform admin.">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{shownPlans.map((p) => <div key={p.id} className={`rounded-xl border p-3 text-sm ${u?.["plan_id"] === p.id ? "border-primary bg-primary/5" : "border-border"}`}><p className="font-medium">{p.name}{u?.["plan_id"] === p.id ? " · current" : ""}</p><p>{planPriceLabel(p)}</p>{p.tagline && <p className="text-xs text-muted-foreground">{p.tagline}</p>}</div>)}</div>
        </SectionCard>
      </div>
      <SectionCard title="Add-ons">{(data?.addons ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No add-ons.</p> : <ul className="grid gap-1 text-sm">{data!.addons.map((a, i) => <li key={i} className="flex justify-between"><span>{a.plan_addons?.name} × {a.quantity}{a.active ? "" : " (off)"}</span><span>{formatMoney(Number(a.plan_addons?.price ?? 0) * a.quantity, "INR")}/{a.plan_addons?.unit}</span></li>)}</ul>}</SectionCard>
      <SectionCard
        title="Billing history"
        actions={
          records.length > 0 ? (
            <Button type="button" size="sm" variant="glass" onClick={exportRecordsCsv}>
              <Download className="size-3.5" /> Export CSV
            </Button>
          ) : undefined
        }
      >
        {records.length === 0 ? <p className="text-sm text-muted-foreground">No bills yet.</p> : <ul className="grid gap-1 text-sm">{records.map((r) => <li key={r.id} className="flex flex-wrap justify-between gap-2 border-b border-border/50 py-1"><span>{String(r["period"])} · {String(r["description"])}</span><span>{formatMoney(Number(r["amount"]) + Number(r["tax"]), "INR")} <StatusBadge value={String(r["status"])} /></span></li>)}</ul>}
      </SectionCard>
    </div>
  );
}

export function AgencyScreen({ businessId }: ModuleProps) {
  const qc = useQueryClient();
  const { data, error } = useQuery({ queryKey: ["agency", businessId], queryFn: async () => {
    const { data: u, error: uErr } = await supabase.auth.getUser();
    if (uErr) throw uErr;
    const [g, m, w] = await Promise.all([db.from("business_groups").select("*").is("deleted_at", null).is("archived_at", null).neq("status", "archived").order("name"), db.from("business_group_members").select("group_id, business_id, region"), db.rpc("portfolio_stats")]);
    if (g.error) throw g.error;
    if (m.error) throw m.error;
    if (w.error) throw w.error;
    return { me: u.user?.id ?? "", groups: (g.data ?? []) as Row[], members: (m.data ?? []) as { group_id: string; business_id: string; region: string }[], places: ((w.data ?? []) as { id: string; name: string }[]) };
  } });
  const reload = () => qc.invalidateQueries({ queryKey: ["agency", businessId] });
  const blank = { name: "", kind: "agency", white_label_name: "", brand_color: "", brand_rules: "" };
  const [form, setForm] = useState<typeof blank & { id?: string }>(blank);
  const mine = (data?.groups ?? []).filter((g) => g["owner_user_id"] === data?.me);
  const validHex = /^#[0-9a-fA-F]{6}$/.test(form.brand_color);
  const swatchHex = validHex ? form.brand_color : "#0F766E";
  const previewBrandColor = validHex ? form.brand_color : "var(--primary)";

  async function save() {
    if (!form.name.trim()) return;
    if (form.brand_color && !validHex) { toast.error("Colour must look like #0F766E"); return; }
    const values = { name: form.name.trim(), kind: form.kind, white_label_name: form.white_label_name.trim(), brand_color: form.brand_color, brand_rules: form.brand_rules };
    const res = form.id ? await db.from("business_groups").update(values).eq("id", form.id) : await db.from("business_groups").insert(values);
    if (res.error) toast.error(errorMessage(res.error)); else { toast.success("Saved"); setForm(blank); reload(); }
  }
  async function join(groupId: string, bizId: string, on: boolean) {
    const res = on ? await db.from("business_group_members").insert({ group_id: groupId, business_id: bizId }) : await db.from("business_group_members").delete().eq("group_id", groupId).eq("business_id", bizId);
    if (res.error) toast.error(errorMessage(res.error)); else reload();
  }
  const name = (id: string) => data?.places.find((p) => p.id === id)?.name ?? id;
  if (error) return <p className="glass rounded-2xl p-6 text-sm text-destructive">{errorMessage(error)}</p>;
  return (
    <div className="grid gap-4">
      <SectionCard title={form.id ? "Edit group" : "Agency, franchise & group settings"} description="Group the businesses you manage. A white-label name and colour replace ours on client approval links; brand rules are shown to every member business.">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5"><Label htmlFor="ag-name">Name</Label><Input id="ag-name" maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
          <div className="grid gap-1.5"><Label htmlFor="ag-kind">Type</Label><select id="ag-kind" className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}><option value="agency">Agency</option><option value="franchise">Franchise</option><option value="group">Group of businesses</option></select></div>
          <div className="grid gap-1.5"><Label htmlFor="ag-wl">White-label name</Label><Input id="ag-wl" maxLength={120} value={form.white_label_name} onChange={(e) => setForm({ ...form, white_label_name: e.target.value })} /></div>
          <div className="grid gap-1.5">
            <Label htmlFor="ag-col">Brand colour (#RRGGBB)</Label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label="Pick brand colour"
                className="h-9 w-11 shrink-0 cursor-pointer rounded-md border border-input bg-background p-1"
                value={swatchHex}
                onChange={(e) => setForm({ ...form, brand_color: e.target.value.toUpperCase() })}
              />
              <Input id="ag-col" maxLength={7} placeholder="#0F766E" value={form.brand_color} onChange={(e) => setForm({ ...form, brand_color: e.target.value })} />
            </div>
          </div>
          <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs">
            <span className="text-muted-foreground">White-label header preview:</span>
            <span
              className="inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1 font-medium text-foreground shadow-xs"
              style={{ borderColor: previewBrandColor }}
            >
              <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: previewBrandColor }} aria-hidden />
              <span>{form.white_label_name.trim() || form.name.trim() || "White-label preview"}</span>
            </span>
          </div>
          <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="ag-rules">Central brand rules</Label><Textarea id="ag-rules" rows={3} maxLength={4000} value={form.brand_rules} onChange={(e) => setForm({ ...form, brand_rules: e.target.value })} /></div>
          <div className="flex gap-2"><Button type="button" variant="hero" disabled={!form.name.trim()} onClick={save}>Save</Button>{form.id && <Button type="button" variant="ghost" onClick={() => setForm(blank)}>New instead</Button>}</div>
        </div>
      </SectionCard>
      {mine.map((g) => (
        <SectionCard key={g.id} title={`Members of ${String(g["name"])}`} description="Tick the businesses that belong to this group. You must manage a business to add it."
          actions={<><Button type="button" size="sm" variant="glass" onClick={() => setForm({ id: g.id, name: String(g["name"]), kind: String(g["kind"]), white_label_name: String(g["white_label_name"]), brand_color: String(g["brand_color"]), brand_rules: String(g["brand_rules"]) })}>Edit</Button>
            <Button type="button" size="sm" variant="ghost" className="text-destructive" onClick={async () => { if (!confirm("Delete this group?")) return; const { error: delErr } = await db.from("business_groups").delete().eq("id", g.id); if (delErr) toast.error(errorMessage(delErr)); else { toast.success("Deleted"); reload(); } }}>Delete</Button></>}>
          <ul className="grid gap-1.5 text-sm">
            {(data?.places ?? []).map((p) => {
              const on = data!.members.some((m) => m.group_id === g.id && m.business_id === p.id);
              return (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/50 px-2.5 py-1.5">
                  <label className="flex min-w-0 items-center gap-2">
                    <input type="checkbox" checked={on} onChange={(e) => join(g.id, p.id, e.target.checked)} />
                    <span className="truncate">{p.name}</span>
                    <span className="text-xs text-muted-foreground">{p.id}</span>
                  </label>
                  <Button type="button" size="sm" variant="ghost" className="min-h-7 px-2 text-xs" asChild>
                    <a href={`/manage/${p.id}`}>
                      <ExternalLink className="size-3" /> Open workspace
                    </a>
                  </Button>
                </li>
              );
            })}
          </ul>
        </SectionCard>
      ))}
      {(data?.groups ?? []).filter((g) => g["owner_user_id"] !== data?.me).map((g) => (
        <SectionCard key={g.id} title={`${String(g["name"])} brand rules`} description={`This business belongs to ${String(g["name"])}.`}><p className="whitespace-pre-wrap text-sm">{String(g["brand_rules"]) || "No rules written."}</p>
          <p className="mt-2 text-xs text-muted-foreground">Members: {data!.members.filter((m) => m.group_id === g.id).map((m) => name(m.business_id)).join(", ")}</p></SectionCard>
      ))}
    </div>
  );
}
