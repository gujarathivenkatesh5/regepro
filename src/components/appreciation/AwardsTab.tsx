import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Award, Loader2, Plus, Printer, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SectionCard, SimpleSelect } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { can, type PermissionSet } from "@/lib/people-rules";
import { awardCandidates, awardLabel, AWARD_TYPES, periodKey, pointsByStaff, type AwardType, type Period } from "@/lib/appreciation-rules";
import { errorText } from "@/components/people/usePeopleRefs";

type AwardRow = Tables<"staff_awards">;

function esc(v: string) { return v.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]!); }

export function printCertificate(a: Pick<AwardRow, "staff_name" | "designation" | "award_type" | "title" | "period_label" | "reason" | "created_at">, businessName: string) {
  const w = window.open("", "_blank", "width=1000,height=720");
  if (!w) { toast.error("Allow pop-ups to print"); return; }
  w.opener = null;
  const title = a.title || awardLabel(a.award_type);
  w.document.write(`<!doctype html><title>${esc(title)}</title><style>
@page{size:A4 landscape;margin:12mm}body{margin:0;font-family:Georgia,serif;color:#1f2937}
.c{border:10px double #b45309;padding:48px;text-align:center;min-height:150mm;display:flex;flex-direction:column;justify-content:center}
h1{font-size:40px;margin:0;color:#b45309;letter-spacing:2px}h2{font-size:36px;margin:24px 0 4px}p{font-size:18px;margin:6px 0}.s{font-size:14px;color:#6b7280;margin-top:36px}
</style><div class="c"><p>${esc(businessName)}</p><h1>${esc(title.toUpperCase())}</h1><p>is proudly presented to</p><h2>${esc(a.staff_name)}</h2>
<p>${esc(a.designation)}</p>${a.period_label ? `<p>${esc(a.period_label)}</p>` : ""}<p style="max-width:640px;margin:18px auto">${esc(a.reason)}</p>
<p class="s">${new Date(a.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}</p></div><script>window.onload=()=>window.print()</script>`);
  w.document.close();
}

export function AwardsTab({ businessId, perms, timezone }: { businessId: string; perms: PermissionSet; timezone: string }) {
  const qc = useQueryClient();
  const manage = can(perms, "appreciation.manage");
  const key = ["awards", businessId];
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [awards, rows, staff, biz] = await Promise.all([
        supabase.from("staff_awards").select("*").eq("business_id", businessId).order("created_at", { ascending: false }),
        supabase.from("staff_appreciations").select("id, created_at, staff_id, staff_name, designation, branch_id, branch_name, department_id, department_name, rating, helpfulness, service_quality, staff_behavior, professionalism, communication, satisfaction, message").eq("business_id", businessId).neq("status", "hidden").gte("created_at", new Date(Date.now() - 400 * 86_400_000).toISOString()).limit(3000),
        supabase.from("staff_members").select("id, full_name, display_name").eq("business_id", businessId).neq("status", "revoked").order("full_name"),
        supabase.from("businesses").select("name").eq("id", businessId).maybeSingle(),
      ]);
      if (awards.error) throw awards.error;
      if (rows.error) throw rows.error;
      if (staff.error) throw staff.error;
      if (biz.error) throw biz.error;
      return { awards: awards.data ?? [], rows: rows.data ?? [], staff: staff.data ?? [], businessName: biz.data?.name ?? "" };
    },
  });
  const now = new Date();
  const prevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 15).toISOString();
  const [period, setPeriod] = useState<Period>("month");
  const [which, setWhich] = useState<"current" | "previous">("previous");
  const [form, setForm] = useState<{ staff_id: string; award_type: AwardType; title: string; period_label: string; reason: string; points: string } | null>(null);
  const [busy, setBusy] = useState(false);

  if (isLoading) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  if (error || !data) {
    return (
      <SectionCard title="Awards & recognition">
        <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-4 text-sm">
          <span>{error instanceof Error ? error.message : "Could not load awards."}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
        </div>
      </SectionCard>
    );
  }
  const ref = which === "current" ? now.toISOString()
    : period === "month" ? prevMonth
    : period === "quarter" ? new Date(now.getFullYear(), now.getMonth() - 3, 15).toISOString()
    : new Date(now.getFullYear() - 1, 6, 1).toISOString();
  const pKey = periodKey(ref, period, timezone);
  const candidates = awardCandidates(data.rows, period, pKey, 3, timezone);
  const leaderboard = pointsByStaff(data.awards);
  const typeFor: Record<Period, AwardType> = { month: "employee_of_month", quarter: "employee_of_quarter", year: "employee_of_year" };

  function open(staffId = "", reason = "") {
    setForm({ staff_id: staffId || data!.staff[0]?.id || "", award_type: typeFor[period], title: "", period_label: pKey, reason, points: "100" });
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!form?.staff_id) { toast.error("Choose an employee"); return; }
    if (form.reason.trim().length < 3) { toast.error("Write why they get this award"); return; }
    setBusy(true);
    const { error } = await supabase.from("staff_awards").insert({
      business_id: businessId, staff_id: form.staff_id, award_type: form.award_type, title: form.title.trim(),
      period_label: form.period_label.trim(), reason: form.reason.trim(), points: Math.max(0, Math.min(10000, Number(form.points) || 0)),
    });
    setBusy(false);
    if (error) toast.error(errorText(error)); else { toast.success("Award given"); setForm(null); qc.invalidateQueries({ queryKey: key }); }
  }
  async function remove(a: AwardRow) {
    if (!confirm(`Remove "${a.title || awardLabel(a.award_type)}" from ${a.staff_name}?`)) return;
    const { error } = await supabase.from("staff_awards").delete().eq("id", a.id).eq("business_id", businessId);
    if (error) toast.error(errorText(error)); else { toast.success("Removed"); qc.invalidateQueries({ queryKey: key }); }
  }

  return (
    <div className="space-y-6">
      <SectionCard title="Award suggestions" description="Based on customer appreciation only (at least 3 in the period, highest average first). You decide — consider attendance, teamwork and your own judgement too."
        actions={<>
          <SimpleSelect id="aw-period" value={period} onChange={(v) => setPeriod(v as Period)} options={[{ value: "month", label: "Month" }, { value: "quarter", label: "Quarter" }, { value: "year", label: "Year" }]} />
          <SimpleSelect id="aw-which" value={which} onChange={(v) => setWhich(v as "current" | "previous")} options={[{ value: "previous", label: "Previous" }, { value: "current", label: "Current" }]} />
        </>}>
        <p className="mb-3 text-sm text-muted-foreground">Period: <strong>{pKey}</strong></p>
        {candidates.length === 0 ? <p className="text-sm text-muted-foreground">Not enough appreciation in this period for a suggestion.</p> : (
          <ul className="grid gap-2">
            {candidates.map((c, i) => (
              <li key={c.key} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-4 py-3">
                <span><Award className="mr-1 inline size-4 text-primary" /> {i + 1}. <strong>{c.label}</strong> <span className="text-sm text-muted-foreground">— {c.why}</span></span>
                {manage && <Button type="button" size="sm" variant="glass" onClick={() => open(c.key, `Recognised by customers for outstanding service: ${c.why}.`)}>Give award</Button>}
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <SectionCard title="Awards & recognition" actions={manage ? <Button type="button" size="sm" variant="hero" onClick={() => open()} disabled={!data.staff.length}><Plus /> Give an award</Button> : undefined}>
        {data.awards.length === 0 ? <p className="text-sm text-muted-foreground">No awards yet.</p> : (
          <ul className="divide-y divide-border rounded-xl border border-border text-sm">
            {data.awards.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <div className="min-w-0">
                  <p className="font-medium">{a.title || awardLabel(a.award_type)} — {a.staff_name}</p>
                  <p className="text-xs text-muted-foreground">{[a.designation, a.period_label, `${a.points} points`, new Date(a.created_at).toLocaleDateString("en-IN")].filter(Boolean).join(" · ")}</p>
                  <p className="text-xs text-muted-foreground">{a.reason}</p>
                </div>
                <div className="flex gap-1">
                  <Button type="button" size="sm" variant="ghost" onClick={() => printCertificate(a, data.businessName)}><Printer /> Certificate</Button>
                  {manage && <Button type="button" size="sm" variant="ghost" aria-label="Remove award" onClick={() => remove(a)}><Trash2 /></Button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <SectionCard title="Reward points" description="Total points from awards. Use them for your own incentives.">
        {leaderboard.length === 0 ? <p className="text-sm text-muted-foreground">No points yet.</p> : (
          <ol className="grid gap-1 text-sm">{leaderboard.map((p, i) => <li key={p.staff_id} className="flex justify-between"><span>{i + 1}. {p.name}</span><span className="tabular-nums text-muted-foreground">{p.points} pts · {p.awards} award{p.awards === 1 ? "" : "s"}</span></li>)}</ol>
        )}
      </SectionCard>

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Give an award</DialogTitle><DialogDescription>Recorded in the activity log. The employee sees it in their 'My work' page.</DialogDescription></DialogHeader>
          {form && (
            <form id="award-form" onSubmit={save} className="grid gap-3 sm:grid-cols-2">
              <SimpleSelect id="aw-staff" label="Employee" value={form.staff_id} onChange={(v) => setForm({ ...form, staff_id: v })} options={data.staff.map((s) => ({ value: s.id, label: s.display_name || s.full_name }))} />
              <SimpleSelect id="aw-type" label="Award" value={form.award_type} onChange={(v) => setForm({ ...form, award_type: v as AwardType })} options={AWARD_TYPES.map((t) => ({ value: t.id, label: t.label }))} />
              <div className="grid gap-1.5"><Label htmlFor="aw-title">Custom title (optional)</Label><Input id="aw-title" maxLength={80} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
              <div className="grid gap-1.5"><Label htmlFor="aw-plabel">Period</Label><Input id="aw-plabel" maxLength={40} value={form.period_label} onChange={(e) => setForm({ ...form, period_label: e.target.value })} /></div>
              <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="aw-reason">Why *</Label><Textarea id="aw-reason" maxLength={600} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></div>
              <div className="grid gap-1.5"><Label htmlFor="aw-points">Reward points</Label><Input id="aw-points" type="number" min={0} max={10000} value={form.points} onChange={(e) => setForm({ ...form, points: e.target.value })} /></div>
            </form>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setForm(null)}>Cancel</Button>
            <Button type="submit" form="award-form" variant="hero" disabled={busy}>{busy && <Loader2 className="animate-spin" />} Give award</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
