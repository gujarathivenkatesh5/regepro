import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { Copy, Lightbulb, Loader2, Printer, Sparkles } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/complete-read";
import { analyzeReviews, type ReviewInsights } from "@/lib/growth.functions";
import { SectionCard, Stat } from "./shared";
import { copyText } from "@/components/review/copy-text";

function top(values: string[], n = 6) {
  const m = new Map<string, number>();
  for (const v of values) if (v.trim()) m.set(v.trim(), (m.get(v.trim()) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
}

export function InsightsTab({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const analyze = useServerFn(analyzeReviews);
  const [busy, setBusy] = useState(false);
  const { data, isLoading } = useQuery({
    queryKey: ["insights-data", businessId],
    queryFn: async () => {
      const [inbox, feedback, drafts, saved] = await Promise.all([
        readAllPages((from, to) =>
          supabase
            .from("review_inbox")
            .select("rating, review_date, staff_mentioned, service_mentioned, reply_status")
            .eq("business_id", businessId)
            .order("id")
            .range(from, to),
        ),
        readAllPages((from, to) =>
          supabase
            .from("feedback")
            .select("rating, created_at, service")
            .eq("business_id", businessId)
            .is("deleted_at", null)
            .is("archived_at", null)
            .order("id")
            .range(from, to),
        ),
        readAllPages((from, to) =>
          supabase
            .from("review_drafts")
            .select("rating, created_at, services, staff_name, approved")
            .eq("business_id", businessId)
            .order("id")
            .range(from, to),
        ),
        supabase.from("content_generations").select("output, created_at").eq("business_id", businessId).eq("tool", "review_insights").order("created_at", { ascending: false }).limit(1),
      ]);
      let insights: ReviewInsights | null = null;
      try { insights = saved.data?.[0] ? (JSON.parse(saved.data[0].output) as ReviewInsights) : null; } catch { insights = null; }
      return { inbox, feedback, drafts, insights };
    },
  });

  const inbox = data?.inbox ?? [];
  const feedback = data?.feedback ?? [];
  const drafts = data?.drafts ?? [];
  const months = new Map<string, { month: string; reviews: number; total: number }>();
  for (const r of inbox) {
    const m = r.review_date.slice(0, 7);
    const e = months.get(m) ?? { month: m, reviews: 0, total: 0 };
    e.reviews += 1; e.total += r.rating; months.set(m, e);
  }
  const trend = [...months.values()].sort((a, b) => a.month.localeCompare(b.month)).slice(-12).map((m) => ({ month: m.month, reviews: m.reviews, avg: Math.round((m.total / m.reviews) * 10) / 10 }));
  const services = top([...inbox.map((r) => r.service_mentioned), ...feedback.map((r) => r.service), ...drafts.flatMap((r) => r.services)]);
  const staff = top([...inbox.map((r) => r.staff_mentioned), ...drafts.map((r) => r.staff_name)]);
  const complaints = top(feedback.filter((f) => f.rating <= 2).map((f) => f.service));
  const insights = data?.insights ?? null;
  const repliedCount = inbox.filter((r) => r.reply_status !== "unanswered").length;
  const replyRate = inbox.length > 0 ? Math.round((repliedCount / inbox.length) * 100) : 0;
  const avgRating =
    inbox.length > 0
      ? Math.round((inbox.reduce((sum, r) => sum + Number(r.rating || 0), 0) / inbox.length) * 10) / 10
      : null;

  async function copyRoiReport() {
    const lines = [
      `Reputation & Review Summary (${new Date().toISOString().slice(0, 10)})`,
      `- Reviews in inbox: ${inbox.length}${avgRating !== null ? ` (avg ${avgRating}★)` : ""}`,
      `- Replies handled: ${repliedCount}/${inbox.length} (${replyRate}%)`,
      `- Unanswered reviews: ${inbox.length - repliedCount}`,
      `- Customer-approved drafts: ${drafts.filter((d) => d.approved).length}`,
      `- Private feedback received: ${feedback.length}`,
      ...(services.length ? [`- Top services: ${services.slice(0, 5).map(([k, v]) => `${k} (${v})`).join(", ")}`] : []),
      ...(staff.length ? [`- Top staff mentions: ${staff.slice(0, 5).map(([k, v]) => `${k} (${v})`).join(", ")}`] : []),
    ];
    if (await copyText(lines.join("\n"))) toast.success("Reputation report copied");
    else toast.error("Couldn't copy report");
  }

  async function run() {
    setBusy(true);
    try {
      await analyze({ data: { businessId } });
      await qc.invalidateQueries({ queryKey: ["insights-data", businessId] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't analyse reviews");
    } finally {
      setBusy(false);
    }
  }

  const lists: [string, [string, number][]][] = [
    ["Most mentioned services / products", services],
    ["Staff mentions", staff],
    ["Private complaints by service (1–2★)", complaints],
  ];

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card/60 px-4 py-3 print:hidden">
        <div className="min-w-0">
          <p className="text-sm font-semibold">Shareable reputation report</p>
          <p className="text-xs text-muted-foreground">
            Reply rate: <span className="font-semibold text-foreground">{replyRate}%</span>
            {avgRating !== null ? ` · Average rating: ${avgRating}★` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => void copyRoiReport()}>
            <Copy className="size-4" /> Copy summary
          </Button>
          <Button size="sm" variant="glass" onClick={() => window.print()}>
            <Printer className="size-4" /> Print / PDF
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Reviews in inbox" value={isLoading ? "…" : inbox.length} />
        <Stat label="Unanswered" value={inbox.filter((r) => r.reply_status === "unanswered").length} />
        <Stat label="Private feedback" value={feedback.length} />
        <Stat label="Customer-approved drafts" value={drafts.filter((d) => d.approved).length} />
      </div>

      <SectionCard title="Rating trend" description="Reviews per month and average rating, from your reviews inbox.">
        {trend.length === 0 ? (
          <p className="text-sm text-muted-foreground">No reviews in the inbox yet.</p>
        ) : (
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={trend}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="month" fontSize={12} stroke="currentColor" />
                <YAxis allowDecimals={false} fontSize={12} stroke="currentColor" />
                <Tooltip contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 12 }} />
                <Bar dataKey="reviews" name="Reviews" fill="var(--primary)" radius={[6, 6, 0, 0]} />
                <Bar dataKey="avg" name="Avg rating" fill="var(--star)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </SectionCard>

      <div className="grid gap-3 md:grid-cols-3">
        {lists.map(([title, items]) => (
          <div key={title} className="glass rounded-2xl p-4">
            <h3 className="text-sm font-semibold">{title}</h3>
            {items.length === 0 ? <p className="mt-2 text-xs text-muted-foreground">No data yet.</p> : (
              <ul className="mt-2 grid gap-1 text-sm">{items.map(([k, v]) => <li key={k} className="flex justify-between gap-2"><span className="truncate">{k}</span><span className="text-muted-foreground">{v}</span></li>)}</ul>
            )}
          </div>
        ))}
      </div>

      <SectionCard
        title="AI insights"
        description="Suggestions from your real reviews and feedback (last 6 months). These are AI interpretations, not verified facts."
        actions={<Button variant="hero" size="sm" disabled={busy} onClick={run}>{busy ? <Loader2 className="animate-spin" /> : <Sparkles />} {insights ? "Refresh insights" : "Analyse reviews"}</Button>}
      >
        {!insights ? (
          <p className="text-sm text-muted-foreground">Run an analysis to see themes and improvement ideas.</p>
        ) : (
          <div className="grid gap-4">
            <p className="text-sm">{insights.summary}</p>
            <div className="grid gap-3 md:grid-cols-2">
              {([["What customers appreciate", insights.positiveThemes], ["What customers complain about", insights.negativeThemes], ["Often mentioned", insights.frequentlyMentioned], ["Improvement ideas", insights.opportunities]] as const).map(([t, list]) => (
                <div key={t} className="rounded-xl border border-border p-3">
                  <h4 className="flex items-center gap-1.5 text-sm font-semibold"><Lightbulb className="size-4 text-primary" /> {t}</h4>
                  {list.length ? <ul className="mt-2 grid gap-1 text-sm">{list.map((x) => <li key={x}>• {x}</li>)}</ul> : <p className="mt-2 text-xs text-muted-foreground">Nothing clear yet.</p>}
                </div>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">Based on {insights.basedOn} reviews/feedback · {new Date(insights.createdAt).toLocaleString()}</p>
          </div>
        )}
      </SectionCard>
    </div>
  );
}
