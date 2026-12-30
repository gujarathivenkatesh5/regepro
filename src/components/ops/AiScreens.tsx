import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { copyText } from "@/components/review/copy-text";
import {
  Award,
  BadgePercent,
  BarChart3,
  Boxes,
  Briefcase,
  CalendarClock,
  ClipboardCheck,
  Copy,
  Download,
  FileSearch,
  FileText,
  Globe,
  Headset,
  KeyRound,
  Languages,
  Loader2,
  Megaphone,
  MessageCircle,
  MessageSquare,
  Plus,
  Radio,
  RefreshCw,
  Rocket,
  Save,
  Search,
  Send,
  Sparkles,
  Stamp,
  Target,
  Trash2,
  UserPlus,
  Users,
  Wallet,
  Webhook,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { AdvancedLogControls } from "@/components/shared/AdvancedLogControls";
import { useIsAdmin, useSession } from "@/hooks/use-auth";
import { clearBusinessLogs, forceDeleteBusinessLogs } from "@/lib/business-logs.functions";
import { downloadCsvFile } from "@/lib/csv-tools";
import { emitLiveSync } from "@/lib/live-sync";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { downloadCsv, SectionCard, SimpleSelect, Stat } from "@/components/manage/shared";
import { readAllPages } from "@/lib/complete-read";
import { opts, type Row } from "@/components/module/RecordTable";
import { has, StatusBadge, useCurrency, useStaffOptions, useStaffNames, type ModuleProps } from "./common";
import { db, errorMessage } from "@/lib/db";
import { askStudio, runStudioTool } from "@/lib/studio.functions";
import { cleanAiOutput } from "@/lib/ai-text-cleaner";
import { STUDIO_ASSISTANTS, STUDIO_STARTER_PROMPTS, STUDIO_TOOLS, type StudioAssistant, type StudioTool } from "@/lib/studio-prompts";
import { languageLabel } from "@/lib/language-script";
import { REVIEW_LANGUAGES } from "@/lib/review-rules";
import { attendanceInsights, type AttRow } from "@/lib/attendance-insights";
import { createApiKey, createWebhookEndpoint, deleteWebhookEndpoint, listBusinessWebhooks, testWebhook, updateWebhookEndpoint } from "@/lib/integrations.functions";
import { localDateIn } from "@/lib/people-rules";
import { REPORT_DATASETS, runReport, type ReportConfig } from "@/lib/report-builder";
import { formatMoney } from "@/lib/crm-rules";
import { getGoogleStatus } from "@/lib/google-reviews.functions";
import { INTEGRATION_CATEGORIES, integrationStatus, searchIntegrations } from "@/lib/integration-directory";
import { WEBHOOK_EVENT_IDS, type WebhookEventId } from "@/lib/webhook-rules";
import { publicOrigin } from "@/lib/public-origin";
import { OwnerConnections } from "@/components/social/OwnerConnections";

const ASSISTANT_ICONS = {
  business: Briefcase,
  sales: Target,
  support: Headset,
  workforce: Users,
  marketing: Megaphone,
  seo: Search,
  bi: BarChart3,
  loyalty: Stamp,
  bookings: CalendarClock,
  inventory: Boxes,
  finance: Wallet,
  appreciation: Award,
} as const;

const TOOL_ICONS = {
  profile_optimizer: Sparkles,
  sms_writer: MessageSquare,
  whatsapp_broadcast: MessageCircle,
  promo_offer_builder: BadgePercent,
  competitor_research: Search,
  sop_writer: ClipboardCheck,
  job_description: UserPlus,
  faq_generator: FileText,
  executive_action_plan: Rocket,
  translator: Languages,
  doc_summary: FileText,
  doc_extract: FileSearch,
} as const;

export function AiStudioScreen({ businessId, perms }: ModuleProps) {
  const ask = useServerFn(askStudio);
  const runTool = useServerFn(runStudioTool);
  const [a, setA] = useState<StudioAssistant>("business");
  const [q, setQ] = useState(""); const [lang, setLang] = useState("English");
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<{ a: StudioAssistant; q: string; answer: string; facts: string[] }[]>([]);
  const [hideLog, setHideLog] = useState(false);
  const [tool, setTool] = useState<StudioTool>("profile_optimizer");
  const [toolInput, setToolInput] = useState("");
  const [toolBusy, setToolBusy] = useState(false);
  const [toolOutput, setToolOutput] = useState<string | null>(null);
  const bizRef = useRef(businessId);
  useEffect(() => {
    if (bizRef.current !== businessId) {
      bizRef.current = businessId;
      setLog([]);
      setToolOutput(null);
      setQ("");
      setToolInput("");
      setHideLog(false);
      setBusy(false);
      setToolBusy(false);
    }
  }, [businessId]);
  const cur = STUDIO_ASSISTANTS.find((x) => x.id === a)!;
  const curTool = STUDIO_TOOLS.find((x) => x.id === tool)!;
  const starters = STUDIO_STARTER_PROMPTS[a] ?? [];
  if (!has(perms, "ai.use")) return <p className="glass rounded-2xl p-6 text-sm text-muted-foreground">AI Studio needs the “Use the AI Studio assistants” permission.</p>;
  async function send() {
    const targetBiz = businessId;
    setBusy(true);
    try {
      const r = await ask({ data: { businessId: targetBiz, assistant: a, question: q, language: lang } });
      if (bizRef.current !== targetBiz) return;
      setLog((l) => [{ a, q, answer: r.answer, facts: r.factsUsed }, ...l]);
      setQ("");
    }
    catch (e) { if (bizRef.current === targetBiz) toast.error(errorMessage(e)); }
    if (bizRef.current === targetBiz) setBusy(false);
  }
  async function sendTool() {
    const targetBiz = businessId;
    setToolBusy(true);
    try {
      const r = await runTool({ data: { businessId: targetBiz, tool, input: toolInput, language: lang } });
      if (bizRef.current !== targetBiz) return;
      setToolOutput(r.output);
    }
    catch (e) { if (bizRef.current === targetBiz) toast.error(errorMessage(e)); }
    if (bizRef.current === targetBiz) setToolBusy(false);
  }
  const toolWords = toolOutput?.trim() ? toolOutput.trim().split(/\s+/).length : 0;
  return (
    <div className="grid min-w-0 gap-4">
      <SectionCard title="AI Studio — Module Copilots" description="12 specialized assistants reading live records you are allowed to see — CRM, loyalty, bookings, inventory, finance, support, reviews, SEO, workforce, and recognition. 40 requests/person/hour.">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {STUDIO_ASSISTANTS.map((s) => {
            const Icon = ASSISTANT_ICONS[s.id];
            const active = a === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setA(s.id)}
                className={`flex min-w-0 items-start gap-2.5 rounded-xl border p-3 text-left text-sm transition-colors ${active ? "border-primary bg-primary/10" : "border-border hover:border-primary/40"}`}
              >
                <span className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg ${active ? "bg-primary/15 text-primary" : "bg-surface-alt text-muted-foreground"}`}>
                  <Icon className="size-4" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block font-medium text-foreground">{s.label}</span>
                  <span className="block text-xs text-muted-foreground">{s.hint}</span>
                </span>
              </button>
            );
          })}
        </div>
        {starters.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Try:</span>
            {starters.map((prompt) => (
              <Button key={prompt} type="button" size="sm" variant="outline" className="h-auto min-h-7 py-1 text-left text-xs" onClick={() => setQ(prompt)}>
                {prompt}
              </Button>
            ))}
          </div>
        )}
        <div className="mt-4 grid gap-2">
          <Label htmlFor="st-q">Ask the {cur.label.toLowerCase()}</Label>
          <Textarea id="st-q" rows={3} maxLength={2000} value={q} onChange={(e) => setQ(e.target.value)} placeholder={cur.hint} />
          <div className="flex flex-wrap items-center gap-2">
            <SimpleSelect id="st-lang" value={lang} onChange={setLang} className="w-full sm:w-72" options={REVIEW_LANGUAGES.map((l) => ({ value: l, label: languageLabel(l) }))} />
            <Button variant="hero" disabled={busy || q.trim().length < 3} onClick={send}>{busy ? <Loader2 className="animate-spin" /> : <Send />} Ask {cur.label}</Button>
          </div>
        </div>
      </SectionCard>
      <SectionCard title="Writing, campaign & operations tools" description="12 router-backed tools for WhatsApp campaigns, promo strategy, SOPs, hiring kits, FAQs, 30-60-90 plans, profiles, SMS, competitor notes, translation, and documents.">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {STUDIO_TOOLS.map((t) => {
            const Icon = TOOL_ICONS[t.id];
            const active = tool === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => { setTool(t.id); setToolOutput(null); }}
                className={`flex min-w-0 items-start gap-2.5 rounded-xl border p-3 text-left text-sm transition-colors ${active ? "border-primary bg-primary/10" : "border-border hover:border-primary/40"}`}
              >
                <span className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg ${active ? "bg-primary/15 text-primary" : "bg-surface-alt text-muted-foreground"}`}>
                  <Icon className="size-4" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block font-medium text-foreground">{t.label}</span>
                  <span className="block text-xs text-muted-foreground">{t.hint}</span>
                </span>
              </button>
            );
          })}
        </div>
        <div className="mt-4 grid gap-2">
          <Label htmlFor="st-tool-in">{curTool.label}</Label>
          <Textarea id="st-tool-in" rows={4} maxLength={4000} value={toolInput} onChange={(e) => setToolInput(e.target.value)} placeholder={curTool.hint} />
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="hero" disabled={toolBusy || toolInput.trim().length < 3} onClick={sendTool}>{toolBusy ? <Loader2 className="animate-spin" /> : <Send />} Run {curTool.label.toLowerCase()}</Button>
          </div>
        </div>
        {toolOutput !== null && (
          <div className="mt-4 grid gap-2.5 rounded-xl border border-border bg-background p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{curTool.label} — editable output</span>
              <span className="tabular-nums">{toolWords} word{toolWords === 1 ? "" : "s"} · {toolOutput.length} chars</span>
            </div>
            <Textarea
              aria-label="Editable AI Studio tool output"
              rows={Math.min(18, Math.max(6, toolOutput.split("\n").length + 1))}
              value={toolOutput}
              onChange={(e) => setToolOutput(e.target.value)}
              className="resize-y bg-secondary/20 text-sm leading-relaxed"
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" onClick={async () => { if (await copyText(toolOutput)) toast.success("Copied"); else toast.error("Could not copy"); }}><Copy className="size-3.5" /> Copy</Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setToolOutput(
                    cleanAiOutput(toolOutput, {
                      mode: tool === "whatsapp_broadcast" ? "whatsapp" : "plain",
                      maxBoldSpans: tool === "whatsapp_broadcast" ? 6 : 3,
                    }),
                  );
                  toast.success("Cleaned extra stars & filler");
                }}
              >
                <Sparkles className="size-3.5" /> Clean text
              </Button>
              {(tool === "whatsapp_broadcast" || tool === "sms_writer") && (
                <Button asChild size="sm" variant="outline">
                  <a href={`https://wa.me/?text=${encodeURIComponent(toolOutput)}`} target="_blank" rel="noopener noreferrer">
                    <Globe className="size-3.5" /> Share in WhatsApp
                  </a>
                </Button>
              )}
            </div>
          </div>
        )}
      </SectionCard>
      {log.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-xs text-muted-foreground">
          <span>{log.length} response{log.length === 1 ? "" : "s"} in this session (clearing removes them from screen; usage accounting remains).</span>
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setHideLog((v) => !v)}>{hideLog ? "Show conversation" : "Hide conversation"}</Button>
            <Button size="sm" variant="ghost" onClick={() => setLog([])}>Clear conversation</Button>
          </div>
        </div>
      )}
      {!hideLog && log.map((l, i) => (
        <SectionCard key={i} title={STUDIO_ASSISTANTS.find((x) => x.id === l.a)!.label} description={l.q}>
          <p className="whitespace-pre-wrap text-sm">{l.answer}</p>
          {l.facts.length > 0 && <details className="mt-3 text-xs text-muted-foreground"><summary className="cursor-pointer">Records used ({l.facts.length})</summary><ul className="mt-1 list-disc pl-4">{l.facts.map((f) => <li key={f}>{f}</li>)}</ul></details>}
          <Button size="sm" variant="ghost" className="mt-2" onClick={async () => { if (await copyText(l.answer)) toast.success("Copied"); else toast.error("Could not copy"); }}><Copy /> Copy</Button>
        </SectionCard>
      ))}
    </div>
  );
}

const KIND_LABEL: Record<string, string> = { missing_checkout: "Missing check-out", repeated_late: "Often late", impossible_travel: "Location doesn't add up", far_from_site: "Away from workplace", very_long_day: "Very long day" };
export function AttendanceInsightsScreen({ businessId, timezone }: ModuleProps) {
  const staffName = useStaffNames(businessId);
  const today = localDateIn(timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  const from = new Date(Date.parse(`${today}T12:00:00Z`) - 30 * 86_400_000).toISOString().slice(0, 10);
  const { data, isLoading, error } = useQuery({ queryKey: ["att-insights", businessId, today], queryFn: async () => {
    const { data: rows, error: e } = await db.from("attendance_records").select("id, staff_id, work_date, check_in_at, check_out_at, in_lat, in_lng, out_lat, out_lng, flags").eq("business_id", businessId).gte("work_date", from).limit(5000);
    if (e) throw e;
    return (rows ?? []) as AttRow[];
  } });
  const insights = useMemo(() => attendanceInsights(data ?? [], today), [data, today]);
  const name = (id: string) => staffName(id) ?? "Staff member";
  return (
    <SectionCard title="Attendance insights (last 30 days)" description="Patterns for a person to look at. Nothing here changes attendance or pay, and no one is penalised automatically — talk to the person first.">
      {error ? <p className="text-sm text-destructive">{errorMessage(error)}</p> : isLoading ? <Loader2 className="animate-spin" /> : insights.length === 0 ? <p className="text-sm text-muted-foreground">Nothing unusual found.</p> : (
        <ul className="grid gap-2">{insights.map((x, i) => <li key={i} className="rounded-xl border border-border p-3 text-sm"><div className="flex flex-wrap items-center gap-2"><span className="font-medium">{name(x.staff_id)}</span><StatusBadge value="pending" label={KIND_LABEL[x.kind]} /></div><p className="text-muted-foreground">{x.detail}</p><p className="text-xs text-muted-foreground">{x.dates.slice(0, 10).join(", ")}{x.dates.length > 10 ? "…" : ""}</p></li>)}</ul>
      )}
    </SectionCard>
  );
}

const TRIGGERS = opts([["lead_created", "New lead"], ["review_received", "New review"], ["ticket_created", "New support ticket"], ["appointment_booked", "New appointment"], ["shop_order_placed", "New shop order"], ["expense_submitted", "Expense submitted"], ["customer_created", "New customer"], ["leave_requested", "Leave requested"], ["low_stock", "Stock runs low"], ["invoice_overdue", "Invoice overdue"]]);
const ACTIONS = opts([["notify", "Notify the team"], ["create_task", "Create a task"], ["assign_lead", "Assign the lead"], ["set_ticket_priority", "Set ticket priority"], ["add_points", "Give loyalty points"], ["webhook", "Send to a webhook"], ["ai_reply", "Draft an AI reply to the review"]]);
const OPS = opts([["eq", "is"], ["neq", "is not"], ["contains", "contains"], ["gt", "more than"], ["lt", "less than"], ["empty", "is empty"], ["not_empty", "is filled"]]);
type Cond = { field: string; op: string; value: string };
type Act = { type: string; delay_minutes: number; params: Record<string, string> };

export function AutomationsScreen({ businessId, perms }: ModuleProps) {
  const qc = useQueryClient();
  const { user } = useSession();
  const isMaster = useIsAdmin(user?.id).data === true;
  const clearBizLogFn = useServerFn(clearBusinessLogs);
  const forceBizLogFn = useServerFn(forceDeleteBusinessLogs);
  const write = has(perms, "automation.manage");
  const staff = useStaffOptions(businessId);
  const [liveRuns, setLiveRuns] = useState(true);
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ["automations", businessId],
    refetchInterval: liveRuns ? 8000 : false,
    queryFn: async () => {
    const [a, r, w] = await Promise.all([
      db.from("automations").select("*").eq("business_id", businessId).order("created_at"),
      db.from("automation_runs").select("*").eq("business_id", businessId).order("created_at", { ascending: false }).limit(50),
      db.from("webhook_endpoints").select("id, url").eq("business_id", businessId),
    ]);
    if (a.error) throw a.error;
    if (r.error) throw r.error;
    if (w.error) throw w.error;
    return { autos: (a.data ?? []) as Row[], runs: (r.data ?? []) as Row[], hooks: (w.data ?? []) as { id: string; url: string }[] };
  } });
  const [edit, setEdit] = useState<Row | "new" | null>(null);
  const [hideRuns, setHideRuns] = useState(false);
  const reload = () => {
    emitLiveSync({ businessId, domains: ["logs", "ops"] });
    return qc.invalidateQueries({ queryKey: ["automations", businessId] });
  };
  async function toggle(r: Row, active: boolean) { const { error: e } = await db.from("automations").update({ active }).eq("id", r.id).eq("business_id", businessId); if (e) toast.error(errorMessage(e)); else reload(); }
  const names = new Map((data?.autos ?? []).map((a) => [a.id, String(a["name"])]));
  if (error) return <p className="glass rounded-2xl p-6 text-sm text-destructive">{errorMessage(error)}</p>;
  return (
    <div className="grid gap-4">
      <SectionCard title="Automations" description="When something happens, check conditions, then run actions — now or after a delay. Each event runs an automation only once. Delayed steps and webhooks run every 15 minutes."
        actions={write ? <Button size="sm" variant="hero" onClick={() => setEdit("new")}><Plus /> New automation</Button> : undefined}>
        {(data?.autos ?? []).length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">No automations yet. Example: “New 1–2 star review → notify the owner and create a task”.</p> : (
          <ul className="divide-y divide-border rounded-xl border border-border">{data!.autos.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setEdit(a)}><p className="font-medium">{String(a["name"])}</p><p className="text-xs text-muted-foreground">When: {TRIGGERS.find((t) => t.value === a["trigger_event"])?.label} · {(a["actions"] as Act[]).length} action(s) · ran {String(a["run_count"])} times</p></button>
              <Switch className="shrink-0" aria-label={`Turn ${String(a["name"])} on or off`} disabled={!write} checked={!!a["active"]} onCheckedChange={(c) => toggle(a, c)} />
            </li>))}</ul>
        )}
      </SectionCard>
      <SectionCard title="Run history" description={(data?.runs.length ?? 0) >= 50 ? "Showing latest 50 runs (live updates). Kept to prevent duplicate automation runs." : "Live automation run history."}
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <AdvancedLogControls
              title="Automation Run History"
              rowCount={(data?.runs ?? []).length}
              canClear={write}
              supportsFailed
              live={liveRuns}
              onToggleLive={() => setLiveRuns((v) => !v)}
              onRefresh={() => void refetch()}
              isRefreshing={isFetching}
              onExportCsv={() =>
                downloadCsvFile(
                  `automation-runs-${businessId}-${new Date().toISOString().slice(0, 10)}.csv`,
                  ["Time", "Automation", "Event", "Status", "Log"],
                  (data?.runs ?? []).map((r) => [
                    String(r["created_at"] ?? ""),
                    names.get(String(r["automation_id"])) ?? "Automation",
                    String(r["event"] ?? ""),
                    String(r["status"] ?? "unknown"),
                    String(r["log"] ?? ""),
                  ]),
                )
              }
              onClear={async ({ mode, olderThanDays }) => {
                const mapped = mode === "suppressed_only" ? "failed_only" : mode;
                const res = await clearBizLogFn({
                  data: {
                    businessId,
                    logType: "automation_runs",
                    mode: mapped,
                    ...(olderThanDays !== undefined ? { olderThanDays } : {}),
                  },
                });
                toast.success(`Cleared ${res.deleted} automation run log(s).`);
                await reload();
              }}
              onForceDelete={
                isMaster
                  ? async ({ confirmPhrase, reason }) => {
                      const res = await forceBizLogFn({
                        data: {
                          businessId,
                          logType: "automation_runs",
                          confirmPhrase,
                          reason,
                        },
                      });
                      toast.success(`Force deleted ${res.deleted} automation run log(s).`);
                      await reload();
                    }
                  : undefined
              }
            />
            <Button type="button" size="sm" variant="ghost" onClick={() => setHideRuns((v) => !v)}>{hideRuns ? "Show history" : "Hide history"}</Button>
          </div>
        }>
        {hideRuns ? <p className="text-sm text-muted-foreground">Automation run history hidden from view.</p> : (data?.runs ?? []).length === 0 ? <p className="text-sm text-muted-foreground">Nothing has run yet.</p> : <ul className="flex min-w-0 flex-col gap-1 text-sm">{data!.runs.map((r) => <li key={r.id} className="flex min-w-0 flex-wrap justify-between gap-2 border-b border-border/50 py-1"><span className="min-w-0 break-words">{new Date(String(r["created_at"])).toLocaleString()} · {names.get(String(r["automation_id"])) ?? "Automation"} · {String(r["event"] ?? "")}</span>{r["log"] ? <span className="min-w-0 break-words text-muted-foreground">{String(r["log"]).slice(0, 140)}</span> : null}<StatusBadge value={String(r["status"] ?? "unknown")} /></li>)}</ul>}
      </SectionCard>
      {edit && <AutomationEditor businessId={businessId} row={edit === "new" ? null : edit} staff={staff.data ?? []} hooks={data?.hooks ?? []} canWrite={write} onClose={() => setEdit(null)} onSaved={reload} />}
    </div>
  );
}

function AutomationEditor({ businessId, row, staff, hooks, canWrite, onClose, onSaved }: { businessId: string; row: Row | null; staff: { id: string; full_name: string }[]; hooks: { id: string; url: string }[]; canWrite: boolean; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(String(row?.["name"] ?? ""));
  const [trigger, setTrigger] = useState(String(row?.["trigger_event"] ?? "lead_created"));
  const [conds, setConds] = useState<Cond[]>((row?.["conditions"] as Cond[]) ?? []);
  const [acts, setActs] = useState<Act[]>(((row?.["actions"] as Act[]) ?? [{ type: "notify", delay_minutes: 0, params: { title: "New {name}" } }]).map((x) => ({ ...x, params: x.params ?? {} })));
  const [busy, setBusy] = useState(false);
  const setAct = (i: number, p: Partial<Act>) => setActs(acts.map((a, j) => (j === i ? { ...a, ...p } : a)));
  const setParam = (i: number, k: string, v: string) => setAct(i, { params: { ...acts[i]!.params, [k]: v } });
  async function save() {
    if (!name.trim() || !acts.length) { toast.error("Give it a name and at least one action"); return; }
    setBusy(true);
    const values = { name: name.trim(), trigger_event: trigger, conditions: conds.filter((c) => c.field.trim()), actions: acts.map((a) => ({ ...a, ...(a.type === "webhook" ? { endpoint_id: a.params["endpoint_id"] } : {}) })) };
    const res = row ? await db.from("automations").update(values).eq("id", row.id).eq("business_id", businessId) : await db.from("automations").insert({ ...values, business_id: businessId });
    setBusy(false);
    if (res.error) toast.error(errorMessage(res.error)); else { toast.success("Saved"); onSaved(); onClose(); }
  }
  async function remove() { if (!row || !confirm("Delete this automation?")) return; const { error } = await db.from("automations").delete().eq("id", row.id).eq("business_id", businessId); if (error) toast.error(errorMessage(error)); else { onSaved(); onClose(); } }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader><DialogTitle>{row ? "Edit automation" : "New automation"}</DialogTitle><DialogDescription>Use {"{name}"}, {"{number}"} or {"{subject}"} in titles to fill in details.</DialogDescription></DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5"><Label htmlFor="au-name">Name</Label><Input id="au-name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></div>
          <SimpleSelect id="au-trig" label="When" value={trigger} onChange={setTrigger} options={TRIGGERS} />
          <div><p className="mb-1 text-sm font-medium">Only if (all must match)</p>
            {conds.map((c, i) => <div key={i} className="mb-2 grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_140px_minmax(0,1fr)_40px]"><Input aria-label="Field" placeholder="field, e.g. rating" value={c.field} onChange={(e) => setConds(conds.map((x, j) => (j === i ? { ...x, field: e.target.value } : x)))} />
              <select aria-label="Operator" className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-sm" value={c.op} onChange={(e) => setConds(conds.map((x, j) => (j === i ? { ...x, op: e.target.value } : x)))}>{OPS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
              <Input aria-label="Value" value={c.value} onChange={(e) => setConds(conds.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} /><Button size="icon" variant="ghost" aria-label="Remove condition" onClick={() => setConds(conds.filter((_, j) => j !== i))}><X /></Button></div>)}
            <Button size="sm" variant="glass" disabled={conds.length >= 10} onClick={() => setConds([...conds, { field: trigger === "review_received" ? "rating" : "source", op: trigger === "review_received" ? "lt" : "eq", value: trigger === "review_received" ? "3" : "" }])}><Plus /> Add condition</Button></div>
          <div><p className="mb-1 text-sm font-medium">Then</p>
            {acts.map((a, i) => (
              <div key={i} className="mb-2 grid min-w-0 gap-2 rounded-xl border border-border p-3">
                <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_140px_40px]"><select aria-label="Action" className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-sm" value={a.type} onChange={(e) => setAct(i, { type: e.target.value, params: {} })}>{ACTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
                  <Input aria-label="Delay in minutes" inputMode="numeric" placeholder="delay (min)" value={a.delay_minutes || ""} onChange={(e) => setAct(i, { delay_minutes: Number(e.target.value) || 0 })} />
                  <Button size="icon" variant="ghost" aria-label="Remove action" disabled={acts.length === 1} onClick={() => setActs(acts.filter((_, j) => j !== i))}><X /></Button></div>
                {["notify", "create_task"].includes(a.type) && <Input aria-label="Title" placeholder="Title, e.g. Call {name} back" value={a.params["title"] ?? ""} onChange={(e) => setParam(i, "title", e.target.value)} />}
                {["create_task", "assign_lead"].includes(a.type) && <select aria-label="Staff" className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-sm" value={a.params["staff_id"] ?? ""} onChange={(e) => setParam(i, "staff_id", e.target.value)}><option value="">{a.type === "create_task" ? "Unassigned" : "Pick a person"}</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</select>}
                {a.type === "create_task" && <Input aria-label="Due in days" inputMode="numeric" placeholder="due in days (default 1)" value={a.params["due_days"] ?? ""} onChange={(e) => setParam(i, "due_days", e.target.value)} />}
                {a.type === "set_ticket_priority" && <select aria-label="Priority" className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-sm" value={a.params["value"] ?? "high"} onChange={(e) => setParam(i, "value", e.target.value)}>{["low", "normal", "high", "urgent"].map((p) => <option key={p} value={p}>{p}</option>)}</select>}
                {a.type === "add_points" && <Input aria-label="Points" inputMode="numeric" placeholder="points" value={a.params["points"] ?? ""} onChange={(e) => setParam(i, "points", e.target.value)} />}
                {a.type === "webhook" && <select aria-label="Webhook" className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-sm" value={a.params["endpoint_id"] ?? ""} onChange={(e) => setParam(i, "endpoint_id", e.target.value)}><option value="">Pick a webhook (add one under Integrations)</option>{hooks.map((h) => <option key={h.id} value={h.id}>{h.url}</option>)}</select>}
                {a.type === "ai_reply" && <p className="text-xs text-muted-foreground">Saves a draft reply on the review for you to check. Nothing is published automatically.</p>}
              </div>
            ))}
            <Button size="sm" variant="glass" disabled={acts.length >= 10} onClick={() => setActs([...acts, { type: "notify", delay_minutes: 0, params: {} }])}><Plus /> Add action</Button></div>
        </div>
        <DialogFooter>{row && canWrite && <Button variant="ghost" className="mr-auto text-destructive" onClick={remove}><Trash2 /> Delete</Button>}{canWrite && <Button variant="hero" disabled={busy} onClick={save}>{busy && <Loader2 className="animate-spin" />} Save</Button>}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ReportsScreen({ businessId, perms }: ModuleProps) {
  const qc = useQueryClient(); const currency = useCurrency(businessId);
  const [cfg, setCfg] = useState<ReportConfig>({ dataset: "invoices", from: new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10), to: new Date().toISOString().slice(0, 10), groupBy: "status", metric: "count" });
  const ds = REPORT_DATASETS.find((d) => d.id === cfg.dataset)!;
  const { data: rows, isLoading, error } = useQuery({
    queryKey: ["report", businessId, cfg.dataset, cfg.from, cfg.to],
    queryFn: () =>
      readAllPages<Record<string, unknown>>((from, to) =>
        db
          .from(ds.table)
          .select(ds.select)
          .eq("business_id", businessId)
          .gte(ds.date, cfg.from)
          .lte(ds.date, ds.dateIsTimestamp ? `${cfg.to}T23:59:59` : cfg.to)
          .order("id")
          .range(from, to),
      ),
  });
  const result = useMemo(() => runReport(rows ?? [], cfg), [rows, cfg]);
  const saved = useQuery({ queryKey: ["saved-reports", businessId], queryFn: async () => {
    const { data: rows, error: e } = await db.from("saved_reports").select("*").eq("business_id", businessId).order("name");
    if (e) throw e;
    return (rows ?? []) as Row[];
  } });
  const [name, setName] = useState("");
  async function save() { const { error: e } = await db.from("saved_reports").insert({ business_id: businessId, name: name.trim() || `${ds.label} by ${cfg.groupBy}`, config: cfg }); if (e) toast.error(errorMessage(e)); else { setName(""); qc.invalidateQueries({ queryKey: ["saved-reports", businessId] }); toast.success("Saved"); } }
  const money = ds.metrics.find((m) => m.id === cfg.metric)?.money;
  const fmt = (v: number) => (money ? formatMoney(v, currency) : v.toLocaleString("en-IN"));
  return (
    <div className="grid gap-4">
      <SectionCard title="Report builder" description="Pick what to look at, a date range, how to group it and what to count. Only data you are allowed to see is included.">
        <div className="grid gap-3 sm:grid-cols-5">
          <SimpleSelect id="rp-ds" label="Data" value={cfg.dataset} onChange={(v) => { const d = REPORT_DATASETS.find((x) => x.id === v)!; setCfg({ ...cfg, dataset: d.id, groupBy: d.groups[0]!.id, metric: d.metrics[0]!.id }); }} options={REPORT_DATASETS.map((d) => ({ value: d.id, label: d.label }))} />
          <div className="grid gap-1.5"><Label htmlFor="rp-from">From</Label><Input id="rp-from" type="date" value={cfg.from} onChange={(e) => setCfg({ ...cfg, from: e.target.value })} /></div>
          <div className="grid gap-1.5"><Label htmlFor="rp-to">To</Label><Input id="rp-to" type="date" value={cfg.to} onChange={(e) => setCfg({ ...cfg, to: e.target.value })} /></div>
          <SimpleSelect id="rp-g" label="Group by" value={cfg.groupBy} onChange={(v) => setCfg({ ...cfg, groupBy: v })} options={ds.groups.map((g) => ({ value: g.id, label: g.label }))} />
          <SimpleSelect id="rp-m" label="Show" value={cfg.metric} onChange={(v) => setCfg({ ...cfg, metric: v })} options={ds.metrics.map((m) => ({ value: m.id, label: m.label }))} />
        </div>
      </SectionCard>
      <SectionCard title={`${ds.label}: ${ds.metrics.find((m) => m.id === cfg.metric)?.label} by ${ds.groups.find((g) => g.id === cfg.groupBy)?.label}`}
        actions={<><Button size="sm" variant="glass" disabled={!result.rows.length} onClick={() => downloadCsv(`${cfg.dataset}-report.csv`, [ds.groups.find((g) => g.id === cfg.groupBy)!.label, "Value"], result.rows.map((r) => [r.key, String(r.value)]))}><Download /> CSV</Button>
          <Button size="sm" variant="glass" onClick={() => window.print()}>Print / PDF</Button></>}>
        {error ? <p className="text-sm text-destructive">You can't see this data.</p> : isLoading ? <Loader2 className="animate-spin" /> : result.rows.length === 0 ? <p className="text-sm text-muted-foreground">No records in this period.</p> : (
          <div className="grid gap-2">
            <Stat label="Total" value={fmt(result.total)} />
            {result.rows.map((r) => <div key={r.key} className="grid grid-cols-1 items-center gap-1 text-sm sm:grid-cols-[180px_1fr_120px] sm:gap-2"><span className="truncate">{r.key}</span><div className="h-3 rounded-full bg-secondary"><div className="h-3 rounded-full bg-primary" style={{ width: `${result.max ? (r.value / result.max) * 100 : 0}%` }} /></div><span className="text-right tabular-nums">{fmt(r.value)}</span></div>)}
          </div>
        )}
      </SectionCard>
      {has(perms, "reports.view") && (
        <SectionCard title="Saved reports">
          <div className="mb-3 flex gap-2"><Input aria-label="Report name" placeholder="Name this report" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /><Button variant="glass" onClick={save}><Save /> Save current</Button></div>
          {saved.error ? <p className="text-sm text-destructive">{errorMessage(saved.error)}</p> : (saved.data ?? []).length === 0 ? <p className="text-sm text-muted-foreground">None yet.</p> : <ul className="grid gap-1 text-sm">{saved.data!.map((s) => <li key={s.id} className="flex items-center justify-between"><button type="button" className="underline" onClick={() => setCfg(s["config"] as ReportConfig)}>{String(s["name"])}</button><Button size="icon" variant="ghost" aria-label={`Delete ${String(s["name"])}`} onClick={async () => { const { error: delErr } = await db.from("saved_reports").delete().eq("id", s.id).eq("business_id", businessId); if (delErr) toast.error(errorMessage(delErr)); else qc.invalidateQueries({ queryKey: ["saved-reports", businessId] }); }}><Trash2 /></Button></li>)}</ul>}
        </SectionCard>
      )}
    </div>
  );
}

export function IntegrationsScreen({ businessId, perms }: ModuleProps) {
  const qc = useQueryClient(); const create = useServerFn(createApiKey);
  const { user } = useSession();
  const isMaster = useIsAdmin(user?.id).data === true;
  const clearBizLogFn = useServerFn(clearBusinessLogs);
  const forceBizLogFn = useServerFn(forceDeleteBusinessLogs);
  const write = has(perms, "integrations.manage");
  const listHooks = useServerFn(listBusinessWebhooks);
  const googleStatus = useServerFn(getGoogleStatus);
  const [liveDeliveries, setLiveDeliveries] = useState(true);
  const hooks = useQuery({ queryKey: ["secure-webhooks", businessId], queryFn: () => listHooks({ data: { businessId } }), enabled: write });
  const google = useQuery({ queryKey: ["google-status", businessId], queryFn: () => googleStatus({ data: { businessId } }), enabled: write });
  const keys = useQuery({ queryKey: ["api-keys", businessId], queryFn: async () => {
    const { data, error } = await db.from("business_api_keys").select("id, label, prefix, scopes, last_used_at, revoked_at, created_at").eq("business_id", businessId).order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as Row[];
  }, enabled: write });
  const deliveries = useQuery({
    queryKey: ["webhook-deliveries", businessId],
    enabled: write,
    refetchInterval: write && liveDeliveries ? 8000 : false,
    queryFn: async () => {
      const { data, error } = await db.from("webhook_deliveries").select("*").eq("business_id", businessId).order("created_at", { ascending: false }).limit(30);
      if (error) throw error;
      return (data ?? []) as Row[];
    },
  });
  const [label, setLabel] = useState(""); const [leadsWrite, setLeadsWrite] = useState(false); const [shown, setShown] = useState<string | null>(null);
  const [search, setSearch] = useState(""); const [category, setCategory] = useState<string>("All categories");
  async function make() { try { const r = await create({ data: { businessId, label: label || "API key", scopes: leadsWrite ? ["read", "leads.write"] : ["read"] } }); setShown(r.key); setLabel(""); qc.invalidateQueries({ queryKey: ["api-keys", businessId] }); } catch (e) { toast.error(errorMessage(e)); } }
  async function revoke(id: string) { if (!confirm("Revoke this key? Apps using it will stop working.")) return; const { error } = await db.from("business_api_keys").update({ revoked_at: new Date().toISOString() }).eq("id", id).eq("business_id", businessId); if (error) toast.error(errorMessage(error)); else qc.invalidateQueries({ queryKey: ["api-keys", businessId] }); }
  const origin = publicOrigin();
  const directory = useMemo(() => searchIntegrations(search, category), [search, category]);
  const liveState = {
    canManageIntegrations: write,
    googleAvailable: google.data?.connected ?? false,
    googleConfigured: Boolean(google.data?.configured),
    googleLinked: !!google.data?.connected && !!google.data?.linked,
    googleCheckFailed: !write || !!google.error,
    webhookCount: hooks.data?.length ?? 0,
    apiKeyCount: (keys.data ?? []).filter((k) => !k["revoked_at"]).length,
  };
  return (
    <div className="grid gap-4">
      {write &&
        (google.isPending ? null : google.data?.isAdmin ? (
          <SectionCard
            title="Connected accounts"
            description="Master Admin configures developer applications only. Sign in as this business's owner or administrator to connect Google or social accounts."
            actions={
              <Button asChild size="sm" variant="outline">
                <Link to="/api-center" search={{ tab: "oauth" }}>
                  Open Developer applications
                </Link>
              </Button>
            }
          >
            <p className="text-xs text-muted-foreground">
              Once the business owner connects their own Google account and picks a location, status
              updates automatically below.
            </p>
          </SectionCard>
        ) : (
          <OwnerConnections key={businessId} businessId={businessId} />
        ))}
      <SectionCard title="Integration directory" description="Only working connections are marked connected. Account-specific services stay off until the business authorizes them.">
        <div className="mb-3 grid gap-2 sm:grid-cols-[minmax(220px,1fr)_240px]">
          <Input aria-label="Search integrations" placeholder="Search a service or capability" value={search} onChange={(e) => setSearch(e.target.value)} />
          <SimpleSelect id="integration-category" value={category} onChange={setCategory} options={INTEGRATION_CATEGORIES.map((value) => ({ value, label: value }))} />
        </div>
        {directory.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">No matching integrations.</p> : (
          <ul className="grid gap-2 sm:grid-cols-2">{directory.map((entry) => {
            const status = integrationStatus(entry, liveState);
            const tone = status.tone === "success" ? "success" : status.tone === "warning" ? "failed" : "pending";
            return <li key={entry.id} className="rounded-md border border-border p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{entry.name}</span><StatusBadge value={tone} label={status.label} /></div>
              <p className="mt-1 text-xs text-muted-foreground">{entry.capability}</p>
              <p className="mt-1 text-xs text-muted-foreground">{entry.setup}</p>
            </li>;
          })}</ul>
        )}
      </SectionCard>
      {write ? <>
        <SectionCard title="API keys" description={`Let your other software read this business's summary or add leads. Send the key as “Authorization: Bearer …”. Endpoints: GET ${origin}/api/public/v1/summary, POST ${origin}/api/public/v1/leads.`}>
          <div className="mb-3 flex flex-wrap items-center gap-2"><Input aria-label="Key name" className="max-w-xs" placeholder="Key name, e.g. Website form" maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} />
            <label className="flex items-center gap-2 text-sm"><Switch checked={leadsWrite} onCheckedChange={setLeadsWrite} /> Can add leads</label><Button variant="hero" onClick={make}><KeyRound /> Create key</Button></div>
          {shown && <div className="mb-3 rounded-xl border border-primary p-3 text-sm"><p className="font-medium">Copy this key now — it won't be shown again.</p><code className="break-all">{shown}</code><div><Button size="sm" variant="glass" className="mt-2" onClick={async () => { if (await copyText(shown)) toast.success("Copied"); else toast.error("Could not copy"); }}><Copy /> Copy</Button></div></div>}
          {keys.error && <p className="mb-2 text-sm text-destructive">{errorMessage(keys.error)}</p>}
          <ul className="grid gap-1 text-sm">{(keys.data ?? []).map((k) => <li key={k.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 py-1"><span>{String(k["label"])} · <code>{String(k["prefix"])}…</code> · {(k["scopes"] as string[]).join(", ")}</span><span className="text-xs text-muted-foreground">{k["revoked_at"] ? "revoked" : k["last_used_at"] ? `used ${new Date(String(k["last_used_at"])).toLocaleString()}` : "never used"}</span>{!k["revoked_at"] && <Button size="sm" variant="ghost" className="text-destructive" onClick={() => revoke(k.id)}>Revoke</Button>}</li>)}</ul>
        </SectionCard>
        <WebhookManager businessId={businessId} endpoints={hooks.data ?? []} loading={hooks.isLoading} onChanged={() => { void hooks.refetch(); void qc.invalidateQueries({ queryKey: ["webhook-deliveries", businessId] }); }} />
        <SectionCard
          title="Webhook log"
          description={(deliveries.data?.length ?? 0) >= 30 ? "Showing latest 30 deliveries (live updates)." : "Recent webhook deliveries (live updates)."}
          actions={
            <AdvancedLogControls
              title="Webhook Deliveries"
              rowCount={(deliveries.data ?? []).length}
              canClear={write}
              supportsFailed
              live={liveDeliveries}
              onToggleLive={() => setLiveDeliveries((v) => !v)}
              onRefresh={() => void deliveries.refetch()}
              isRefreshing={deliveries.isFetching}
              onExportCsv={() =>
                downloadCsvFile(
                  `webhook-deliveries-${businessId}-${new Date().toISOString().slice(0, 10)}.csv`,
                  ["Time", "Event", "OK", "Status Code", "Error"],
                  (deliveries.data ?? []).map((d) => [
                    String(d["created_at"] ?? ""),
                    String(d["event"] ?? ""),
                    d["ok"] ? "Yes" : "No",
                    String(d["status_code"] ?? ""),
                    String(d["response_body"] ?? d["error"] ?? ""),
                  ]),
                )
              }
              onClear={async ({ mode, olderThanDays }) => {
                const mapped = mode === "suppressed_only" ? "failed_only" : mode;
                const res = await clearBizLogFn({
                  data: {
                    businessId,
                    logType: "webhook_deliveries",
                    mode: mapped,
                    ...(olderThanDays !== undefined ? { olderThanDays } : {}),
                  },
                });
                toast.success(`Cleared ${res.deleted} webhook delivery log(s).`);
                emitLiveSync({ businessId, domains: ["logs", "ops"] });
                await qc.invalidateQueries({ queryKey: ["webhook-deliveries", businessId] });
              }}
              onForceDelete={
                isMaster
                  ? async ({ confirmPhrase, reason }) => {
                      const res = await forceBizLogFn({
                        data: {
                          businessId,
                          logType: "webhook_deliveries",
                          confirmPhrase,
                          reason,
                        },
                      });
                      toast.success(`Force deleted ${res.deleted} webhook delivery log(s).`);
                      emitLiveSync({ businessId, domains: ["logs", "ops"] });
                      await qc.invalidateQueries({ queryKey: ["webhook-deliveries", businessId] });
                    }
                  : undefined
              }
            />
          }
        >
          {deliveries.error ? <p className="text-sm text-destructive">{errorMessage(deliveries.error)}</p> : (deliveries.data ?? []).length === 0 ? <p className="text-sm text-muted-foreground">None yet.</p> : <ul className="grid gap-1 text-sm">{deliveries.data!.map((d) => <li key={d.id} className="flex justify-between gap-2"><span>{new Date(String(d["created_at"])).toLocaleString()} · {String(d["event"])}</span><StatusBadge value={d["ok"] ? "success" : "failed"} label={String(d["status_code"] ?? "error")} /></li>)}</ul>}
        </SectionCard>
      </> : <p className="text-sm text-muted-foreground">API keys and webhooks need the “Manage API keys and webhooks” permission.</p>}
    </div>
  );
}

type WebhookRow = { id: string; url: string; events: string[]; active: boolean; last_status: number | null; last_delivery_at: string | null; created_at: string; secret_last4: string };

function WebhookManager({ businessId, endpoints, loading, onChanged }: { businessId: string; endpoints: WebhookRow[]; loading: boolean; onChanged: () => void }) {
  const create = useServerFn(createWebhookEndpoint);
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<WebhookEventId[]>(["lead_created"]);
  const [shownSecret, setShownSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function toggleEvent(current: WebhookEventId[], event: WebhookEventId, enabled: boolean): WebhookEventId[] {
    return enabled ? [...new Set([...current, event])] : current.filter((item) => item !== event);
  }

  async function addEndpoint() {
    if (!url.trim() || events.length === 0) { toast.error("Add an HTTPS address and choose at least one event."); return; }
    setBusy(true);
    try {
      const result = await create({ data: { businessId, url, events } });
      setShownSecret(result.secret); setUrl(""); setEvents(["lead_created"]); onChanged();
      toast.success("Webhook created. Copy its signing key now.");
    } catch (error) { toast.error(errorMessage(error)); }
    finally { setBusy(false); }
  }

  return (
    <SectionCard title="Signed webhooks" description="Deliver selected events to public HTTPS endpoints. The signing key is shown only once; redirects and private network destinations are blocked.">
      <div className="grid gap-3">
        <div className="grid gap-2 sm:grid-cols-[minmax(220px,1fr)_auto] sm:items-end">
          <div className="grid gap-1.5"><Label htmlFor="webhook-address">HTTPS address</Label><Input id="webhook-address" type="url" value={url} onChange={(e) => setUrl(e.target.value)} maxLength={500} placeholder="https://hooks.example.com/events" /></div>
          <Button variant="hero" disabled={busy || !url.trim() || events.length === 0} onClick={() => void addEndpoint()}>{busy ? <Loader2 className="animate-spin" /> : <Plus />} Add endpoint</Button>
        </div>
        <fieldset className="grid gap-2">
          <legend className="text-sm font-medium">Events</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">{TRIGGERS.map((trigger) => {
            const event = trigger.value as WebhookEventId;
            return <label key={event} className="flex items-center gap-2 text-xs"><Switch checked={events.includes(event)} onCheckedChange={(checked) => setEvents((current) => toggleEvent(current, event, checked))} aria-label={`Send ${trigger.label} events`} />{trigger.label}</label>;
          })}</div>
        </fieldset>
        {shownSecret && <div className="rounded-md border border-primary p-3 text-sm">
          <p className="font-medium">Copy this signing key now. It will not be shown again.</p>
          <code className="mt-2 block break-all">{shownSecret}</code>
          <Button size="sm" variant="glass" className="mt-2" onClick={async () => { if (await copyText(shownSecret)) toast.success("Signing key copied"); else toast.error("Could not copy"); }}><Copy /> Copy key</Button>
        </div>}
        {loading ? <Loader2 className="animate-spin" /> : endpoints.length === 0 ? <p className="text-sm text-muted-foreground">No webhook endpoints yet.</p> : (
          <ul className="divide-y divide-border rounded-md border border-border">{endpoints.map((endpoint) => <WebhookEndpointRow key={endpoint.id} businessId={businessId} endpoint={endpoint} onChanged={onChanged} />)}</ul>
        )}
      </div>
    </SectionCard>
  );
}

function WebhookEndpointRow({ businessId, endpoint, onChanged }: { businessId: string; endpoint: WebhookRow; onChanged: () => void }) {
  const update = useServerFn(updateWebhookEndpoint);
  const remove = useServerFn(deleteWebhookEndpoint);
  const test = useServerFn(testWebhook);
  const [url, setUrl] = useState(endpoint.url);
  const [events, setEvents] = useState<WebhookEventId[]>(endpoint.events.filter((event): event is WebhookEventId => WEBHOOK_EVENT_IDS.includes(event as WebhookEventId)));
  const [active, setActive] = useState(endpoint.active);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const dirty = url !== endpoint.url || active !== endpoint.active || events.join("|") !== endpoint.events.join("|");

  async function save() {
    setBusy(true);
    try { await update({ data: { businessId, endpointId: endpoint.id, url, events, active } }); onChanged(); toast.success("Webhook updated"); setEditing(false); }
    catch (error) { toast.error(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function runTest() {
    setBusy(true);
    try { const result = await test({ data: { businessId, endpointId: endpoint.id } }); toast[result.ok ? "success" : "error"](result.ok ? `Delivered (${result.status})` : `Failed${result.status ? ` (${result.status})` : ""}`); onChanged(); }
    catch (error) { toast.error(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function deleteEndpoint() {
    if (!confirm("Remove this webhook endpoint? Future deliveries will stop.")) return;
    setBusy(true);
    try { await remove({ data: { businessId, endpointId: endpoint.id } }); onChanged(); toast.success("Webhook removed"); }
    catch (error) { toast.error(errorMessage(error)); }
    finally { setBusy(false); }
  }

  return <li className="grid gap-2 p-3 text-sm">
    <div className="flex flex-wrap items-center gap-2">
      <Input aria-label="Webhook HTTPS address" value={url} readOnly={!editing} onChange={(e) => setUrl(e.target.value)} className="min-w-56 flex-1" />
      <label className="flex items-center gap-2 text-xs"><Switch checked={active} disabled={!editing} onCheckedChange={setActive} aria-label="Webhook active" />Active</label>
      <StatusBadge value={endpoint.last_status == null ? "pending" : endpoint.last_status >= 200 && endpoint.last_status < 300 ? "success" : "failed"} label={endpoint.last_status == null ? "Not tested" : `HTTP ${endpoint.last_status}`} />
    </div>
    <p className="text-xs text-muted-foreground">{endpoint.events.map((event) => TRIGGERS.find((trigger) => trigger.value === event)?.label ?? event).join(" · ")} · signing key ends in {endpoint.secret_last4 || "••••"}</p>
    {editing && <fieldset className="grid gap-2"><legend className="text-xs font-medium">Events</legend><div className="flex flex-wrap gap-x-4 gap-y-2">{TRIGGERS.map((trigger) => {
      const event = trigger.value as WebhookEventId;
      return <label key={event} className="flex items-center gap-2 text-xs"><Switch checked={events.includes(event)} onCheckedChange={(checked) => setEvents((current) => checked ? [...new Set([...current, event])] : current.filter((item) => item !== event))} aria-label={`Include ${trigger.label}`} />{trigger.label}</label>;
    })}</div></fieldset>}
    <div className="flex flex-wrap gap-1">
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => { if (editing) { setUrl(endpoint.url); setEvents(endpoint.events.filter((event): event is WebhookEventId => WEBHOOK_EVENT_IDS.includes(event as WebhookEventId))); setActive(endpoint.active); } setEditing((value) => !value); }}>{editing ? "Cancel edit" : "Edit"}</Button>
      <Button size="sm" variant="glass" disabled={busy || dirty || !active} onClick={() => void runTest()}><Webhook /> Test</Button>
      {editing && <Button size="sm" variant="hero" disabled={busy || !dirty || events.length === 0} onClick={() => void save()}>{busy ? <Loader2 className="animate-spin" /> : <Save />} Save changes</Button>}
      <Button size="sm" variant="ghost" className="text-destructive" disabled={busy} onClick={() => void deleteEndpoint()}><Trash2 /> Remove</Button>
    </div>
  </li>;
}
