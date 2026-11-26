import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Award, Check, EyeOff, Eye, Loader2, Sparkles, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { SectionCard, SimpleSelect, Stat, downloadCsv } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { can, type PermissionSet } from "@/lib/people-rules";
import {
  filterRows, groupBy, MIN_HIDE_REASON, needsAttention, periodKey, ratingDistribution, SUB_SCORES, summarize, topAppreciated, trend, visibleRows, type Dimension, type Period,
} from "@/lib/appreciation-rules";
import { analyzeAppreciation, type AppreciationAnalysis } from "@/lib/appreciation.functions";
import { errorText, usePeopleRefs } from "@/components/people/usePeopleRefs";

type Row = Tables<"staff_appreciations">;
const ALL = "__all__";

function Stars({ value }: { value: number | null }) {
  if (value === null) return <span className="text-muted-foreground">—</span>;
  return <span className="inline-flex items-center gap-1 tabular-nums"><Star className="size-3.5 fill-star text-star" />{value.toFixed(1)}</span>;
}

export function AppreciationTab({ businessId, perms, timezone }: { businessId: string; perms: PermissionSet; timezone: string }) {
  const qc = useQueryClient();
  const refs = usePeopleRefs(businessId);
  const manage = can(perms, "appreciation.manage");
  const key = ["appreciations", businessId];
  const { data: rows = [], isLoading } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error } = await supabase.from("staff_appreciations").select("*").eq("business_id", businessId).order("created_at", { ascending: false }).limit(2000);
      if (error) throw error;
      return data;
    },
  });
  const [f, setF] = useState({ staffId: ALL, designation: ALL, departmentId: ALL, branchId: ALL, from: "", to: "" });
  const [dim, setDim] = useState<Dimension>("employee");
  const [period, setPeriod] = useState<Period>("month");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [showHidden, setShowHidden] = useState(false);
  const [ai, setAi] = useState<AppreciationAnalysis | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const analyze = useServerFn(analyzeAppreciation);

  const allFiltered = useMemo(() => filterRows(rows, {
    ...(f.staffId !== ALL ? { staffId: f.staffId } : {}),
    ...(f.designation !== ALL ? { designation: f.designation } : {}),
    ...(f.departmentId !== ALL ? { departmentId: f.departmentId } : {}),
    ...(f.branchId !== ALL ? { branchId: f.branchId } : {}),
    ...(f.from ? { from: f.from } : {}),
    ...(f.to ? { to: f.to } : {}),
  }), [rows, f]);
  // Hidden (moderated) reviews are kept for the record but never counted.
  const filtered = useMemo(() => visibleRows(allFiltered), [allFiltered]);
  const hiddenCount = allFiltered.length - filtered.length;
  const listed = showHidden ? allFiltered : filtered;

  if (isLoading || !refs.data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const sum = summarize(filtered);
  const nowMonth = periodKey(new Date().toISOString(), "month", timezone);
  const nowQuarter = periodKey(new Date().toISOString(), "quarter", timezone);
  const nowYear = periodKey(new Date().toISOString(), "year", timezone);
  const count = (p: Period, k: string) => filtered.filter((r) => periodKey(r.created_at, p, timezone) === k).length;
  const series = trend(filtered, period, timezone).slice(-12);
  const maxCount = Math.max(1, ...series.map((s) => s.count));
  const groups = groupBy(filtered, dim);
  const dist = ratingDistribution(filtered);
  const maxDist = Math.max(1, ...dist.map((d) => d.count));
  const top = topAppreciated(filtered);
  const attention = needsAttention(filtered);
  const staffOpts = [...new Map(rows.filter((r) => r.staff_id).map((r) => [r.staff_id!, r.staff_name])).entries()].map(([value, label]) => ({ value, label }));
  const designationOpts = [...new Set(rows.map((r) => r.designation).filter(Boolean))].map((d) => ({ value: d, label: d }));

  async function moderate(r: Row, status: "new" | "seen" | "hidden") {
    let reason = "";
    if (status === "hidden") {
      reason = (window.prompt("Why hide this review? (kept on record, visible to managers only)") ?? "").trim();
      if (reason.length < MIN_HIDE_REASON) { if (reason) toast.error("Please give a short reason."); return; }
    }
    const { error } = await supabase.rpc("moderate_appreciation", { _id: r.id, _status: status, _note: notes[r.id] ?? r.internal_note, _reason: reason });
    if (error) toast.error(errorText(error)); else { toast.success(status === "hidden" ? "Review hidden" : "Saved"); qc.invalidateQueries({ queryKey: key }); }
  }
  async function runAi() {
    setAiBusy(true);
    try { setAi(await analyze({ data: { businessId, staffId: f.staffId !== ALL ? f.staffId : null } })); }
    catch (e) { toast.error(errorText(e)); } finally { setAiBusy(false); }
  }

  return (
    <div className="space-y-6">
      <SectionCard title="Staff appreciation" description="Genuine messages customers wrote about the people who served them, each saved under the staff member whose QR code was scanned. Kept separate from Google reviews and private feedback."
        actions={<Button size="sm" variant="glass" onClick={() => downloadCsv(`staff-appreciation-${businessId}.csv`,
          ["Review ID", "Submitted", "Staff ID", "Employee", "Designation", "Branch", "Department", "QR code", "Rating", ...SUB_SCORES.map((s) => s.label), "Message", "Service comment", "Customer", "Phone", "Email", "Reference", "Status", "Hidden reason", "May share", "AI-polished"],
          listed.map((r) => [r.id, r.created_at, r.staff_id ?? "", r.staff_name, r.designation, r.branch_name, r.department_name, r.qr_code, r.rating, ...SUB_SCORES.map((s) => r[s.key] ?? ""), r.message, r.service_comment, r.customer_name, r.customer_phone, r.customer_email, r.service_reference, r.status, r.moderation_reason, r.share_consent ? "yes" : "no", r.ai_polished ? "yes" : "no"]))}>Export CSV</Button>}>
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <SimpleSelect id="af-staff" label="Employee" value={f.staffId} onChange={(v) => setF({ ...f, staffId: v })} options={[{ value: ALL, label: "Everyone" }, ...staffOpts]} />
          <SimpleSelect id="af-desig" label="Designation" value={f.designation} onChange={(v) => setF({ ...f, designation: v })} options={[{ value: ALL, label: "All" }, ...designationOpts]} />
          <SimpleSelect id="af-dept" label="Department" value={f.departmentId} onChange={(v) => setF({ ...f, departmentId: v })} options={[{ value: ALL, label: "All" }, ...refs.data.departments.map((d) => ({ value: d.id, label: d.name }))]} />
          <SimpleSelect id="af-branch" label="Branch" value={f.branchId} onChange={(v) => setF({ ...f, branchId: v })} options={[{ value: ALL, label: "All" }, ...refs.data.branches.map((b) => ({ value: b.id, label: b.name }))]} />
          <div className="grid gap-1.5"><Label htmlFor="af-from">From</Label><Input id="af-from" type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></div>
          <div className="grid gap-1.5"><Label htmlFor="af-to">To</Label><Input id="af-to" type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></div>
        </div>
      </SectionCard>

      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Appreciations" value={sum.count} />
        <Stat label="Average rating" value={sum.average ?? "—"} />
        <Stat label="4–5 stars" value={sum.positive} />
        <Stat label="This month" value={count("month", nowMonth)} hint={nowMonth} />
        <Stat label="This quarter" value={count("quarter", nowQuarter)} hint={nowQuarter} />
        <Stat label="This year" value={count("year", nowYear)} hint={nowYear} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <SectionCard title="Trend" actions={<SimpleSelect id="af-period" value={period} onChange={(v) => setPeriod(v as Period)} options={[{ value: "month", label: "Monthly" }, { value: "quarter", label: "Quarterly" }, { value: "year", label: "Yearly" }]} />}>
          {series.length === 0 ? <p className="text-sm text-muted-foreground">No appreciation yet.</p> : (
            <ul className="grid gap-1.5">
              {series.map((s) => (
                <li key={s.key} className="grid grid-cols-[72px_1fr_70px] items-center gap-2 text-sm">
                  <span className="text-muted-foreground">{s.key}</span>
                  <span className="h-3 rounded-full bg-primary/70" style={{ width: `${(s.count / maxCount) * 100}%` }} aria-hidden />
                  <span className="text-right tabular-nums">{s.count} · {s.average.toFixed(1)}★</span>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
        <SectionCard title="Quality scores" description="Average of the optional questions customers answered.">
          <ul className="grid gap-2 text-sm">
            {SUB_SCORES.map((s) => <li key={s.key} className="flex justify-between"><span>{s.label}</span><Stars value={sum.sub[s.key]} /></li>)}
          </ul>
          <p className="mt-4 text-sm font-medium">Rating breakdown</p>
          <ul className="mt-2 grid gap-1.5" aria-label="Rating breakdown">
            {dist.map((d) => (
              <li key={d.stars} className="grid grid-cols-[40px_1fr_40px] items-center gap-2 text-sm">
                <span className="text-muted-foreground">{d.stars}★</span>
                <span className="h-2.5 rounded-full bg-star/70" style={{ width: `${(d.count / maxDist) * 100}%` }} aria-hidden />
                <span className="text-right tabular-nums">{d.count}</span>
              </li>
            ))}
          </ul>
        </SectionCard>
      </div>

      <SectionCard title="Breakdown" actions={<SimpleSelect id="af-dim" value={dim} onChange={(v) => setDim(v as Dimension)} options={[{ value: "employee", label: "By employee" }, { value: "designation", label: "By designation" }, { value: "department", label: "By department" }, { value: "branch", label: "By branch" }]} />}>
        {groups.length === 0 ? <p className="text-sm text-muted-foreground">Nothing to show yet.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1.5">Name</th><th>Count</th><th>Average</th>{SUB_SCORES.map((s) => <th key={s.key} className="hidden md:table-cell">{s.label}</th>)}</tr></thead>
              <tbody className="divide-y divide-border">
                {groups.map((g) => (
                  <tr key={g.key}><td className="py-1.5 font-medium">{g.label}</td><td className="tabular-nums">{g.count}</td><td><Stars value={g.average} /></td>
                    {SUB_SCORES.map((s) => <td key={s.key} className="hidden md:table-cell"><Stars value={g.sub[s.key]} /></td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <div className="grid gap-6 lg:grid-cols-2">
        <SectionCard title="Highest appreciated" description="At least 3 appreciations; by average rating, then count.">
          {top.length === 0 ? <p className="text-sm text-muted-foreground">Not enough data yet.</p> : (
            <ol className="grid gap-2 text-sm">{top.map((t, i) => <li key={t.key} className="flex items-center justify-between gap-2"><span><Award className="mr-1 inline size-4 text-primary" />{i + 1}. {t.label}</span><span className="text-muted-foreground">{t.count} · <Stars value={t.average} /></span></li>)}</ol>
          )}
        </SectionCard>
        <SectionCard title="Areas needing attention" description="Scores averaging under 3.5 from at least 3 answers. A starting point for a conversation, not a judgement.">
          {attention.length === 0 ? <p className="text-sm text-muted-foreground">Nothing stands out.</p> : (
            <ul className="grid gap-2 text-sm">{attention.slice(0, 8).map((a) => <li key={`${a.key}-${a.area}`} className="flex justify-between gap-2"><span>{a.label} — {a.area}</span><span className="text-muted-foreground">{a.average.toFixed(1)}★ ({a.answers})</span></li>)}</ul>
          )}
        </SectionCard>
      </div>

      <SectionCard title="AI strengths & themes" description="Suggestions from the messages only — not verified facts and never a reason for disciplinary action."
        actions={<Button size="sm" variant="glass" disabled={aiBusy} onClick={runAi}>{aiBusy ? <Loader2 className="animate-spin" /> : <Sparkles />} Analyse {f.staffId !== ALL ? "this employee" : "all staff"}</Button>}>
        {!ai ? <p className="text-sm text-muted-foreground">Uses the last 12 months of appreciation messages.</p> : (
          <div className="grid gap-4 text-sm md:grid-cols-2">
            <p className="md:col-span-2">{ai.summary} <span className="text-xs text-muted-foreground">(from {ai.basedOn} messages)</span></p>
            {([["Strengths", ai.strengths], ["Common themes", ai.themes], ["Could improve", ai.improvements]] as const).map(([t, items]) => (
              <div key={t}><p className="font-medium">{t}</p><ul className="mt-1 list-disc pl-5 text-muted-foreground">{items.map((x) => <li key={x}>{x}</li>)}</ul></div>
            ))}
            {ai.standouts.length > 0 && <div><p className="font-medium">Stand-out mentions</p><ul className="mt-1 list-disc pl-5 text-muted-foreground">{ai.standouts.map((x) => <li key={x.name}>{x.name}: {x.note}</li>)}</ul></div>}
          </div>
        )}
      </SectionCard>

      <SectionCard title="Latest appreciation" description="Customers' own words. They can't be edited or deleted. Managers can hide an inappropriate review with a reason; it stays on record and stops counting."
        actions={hiddenCount > 0 ? <Button size="sm" variant="ghost" onClick={() => setShowHidden(!showHidden)}>{showHidden ? <EyeOff /> : <Eye />} {showHidden ? "Hide" : "Show"} {hiddenCount} hidden</Button> : undefined}>
        {listed.length === 0 ? <p className="text-sm text-muted-foreground">No appreciation yet. Share employee QR codes to start.</p> : (
          <ul className="grid gap-3">
            {listed.slice(0, 100).map((r) => (
              <li key={r.id} className="rounded-xl border border-border p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">{r.staff_name} <span className="font-normal text-muted-foreground">· {[r.designation, r.department_name, r.branch_name].filter(Boolean).join(" · ")}</span></p>
                    <p className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleString("en-IN")}{r.customer_name && ` · from ${r.customer_name}`}{r.service_reference && ` · ref ${r.service_reference}`}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Stars value={r.rating} />
                    {r.status === "new" && <Badge>New</Badge>}
                    {r.status === "hidden" && <Badge variant="destructive">Hidden</Badge>}
                    {r.ai_polished && <Badge variant="outline">Wording tidied with AI</Badge>}
                    {r.share_consent && <Badge variant="secondary">May be shared</Badge>}
                  </div>
                </div>
                {r.status === "hidden" && r.moderation_reason && <p className="mt-1 text-xs text-muted-foreground">Hidden because: {r.moderation_reason}</p>}
                {r.message && <p className="mt-2 whitespace-pre-line text-sm">{r.message}</p>}
                {r.service_comment && <p className="mt-1 text-sm text-muted-foreground">Service: {r.service_comment}</p>}
                {(r.customer_phone || r.customer_email) && <p className="mt-1 text-xs text-muted-foreground">Contact (customer agreed): {[r.customer_phone, r.customer_email].filter(Boolean).join(" · ")}</p>}
                <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                  {SUB_SCORES.filter((s) => r[s.key] !== null).map((s) => <span key={s.key}>{s.label}: {r[s.key]}★</span>)}
                </div>
                {manage && (
                  <div className="mt-3 flex flex-wrap items-end gap-2">
                    <Textarea className="min-h-9 flex-1" rows={1} maxLength={1000} placeholder="Internal note (only managers see this)" aria-label="Internal note"
                      value={notes[r.id] ?? r.internal_note} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} />
                    {r.status !== "hidden" && <Button size="sm" variant="ghost" onClick={() => moderate(r, r.status === "new" ? "seen" : "new")}><Check /> {r.status === "new" ? "Mark seen" : "Mark new"}</Button>}
                    {r.status === "hidden"
                      ? <Button size="sm" variant="ghost" onClick={() => moderate(r, "seen")}><Eye /> Unhide</Button>
                      : <Button size="sm" variant="ghost" onClick={() => moderate(r, "hidden")}><EyeOff /> Hide</Button>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}
