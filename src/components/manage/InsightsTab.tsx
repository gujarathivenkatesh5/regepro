import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { Copy, Lightbulb, Loader2, Printer, Sparkles, Star } from "lucide-react";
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
  const { data, isLoading, isError, refetch } = useQuery({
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
      `- Reviews in inbox: ${inbox.length}${avgRating !== null ? ` (avg ${avgRating}/5)` : ""}`,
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

  const lists: { title: string; items: [string, number][]; isStaff?: boolean }[] = [
    { title: "Most mentioned services / products", items: services },
    { title: "Staff mentions", items: staff, isStaff: true },
    { title: "Private complaints by service (1-2 stars)", items: complaints },
  ];

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[28px] font-normal leading-9 tracking-tight text-foreground">
            Review insights
          </h1>
          <p className="mt-1 inline-flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground tabular-nums">
            <span>Reply rate: <span className="font-medium text-foreground">{replyRate}%</span></span>
            {avgRating !== null && (
              <span className="inline-flex items-center gap-1">
                · Average rating: <span className="font-medium text-foreground">{avgRating}</span>
                <Star className="size-3.5 fill-star text-star" aria-hidden />
              </span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Button size="sm" variant="outline" onClick={() => void copyRoiReport()}>
            <Copy className="size-4" /> Copy summary
          </Button>
          <Button size="sm" variant="outline" onClick={() => window.print()}>
            <Printer className="size-4" /> Print / PDF
          </Button>
          <Button size="sm" disabled={busy} onClick={run}>
            {busy ? <Loader2 className="animate-spin" /> : <Sparkles className="size-4" />} {insights ? "Refresh insights" : "Analyse reviews"}
          </Button>
        </div>
      </div>

      {isError && (
        <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
          <span>Review insights data could not be loaded cleanly.</span>
          <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat label="Reviews in inbox" value={isLoading ? "…" : inbox.length} />
        <Stat label="Unanswered" value={inbox.filter((r) => r.reply_status === "unanswered").length} />
        <Stat label="Private feedback" value={feedback.length} />
        <Stat label="Customer-approved drafts" value={drafts.filter((d) => d.approved).length} />
      </div>

      <SectionCard title="Rating trend" description="Reviews per month and average rating, from your reviews inbox.">
        {trend.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-lg border border-border/70 bg-surface-alt px-4 py-12 text-center">
            <p className="text-sm font-medium text-foreground">No reviews in the inbox yet</p>
            <p className="mt-1 max-w-sm text-xs text-muted-foreground">Sync Google reviews or import a CSV under Review platforms to visualize monthly rating trends.</p>
          </div>
        ) : (
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={trend} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="month" tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} axisLine={{ stroke: "var(--border)" }} tickLine={false} />
                <YAxis domain={[0, "auto"]} allowDecimals={false} tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8 }} />
                <Bar dataKey="reviews" name="Reviews" fill="var(--primary)" radius={[6, 6, 0, 0]} />
                <Bar dataKey="avg" name="Avg rating" fill="var(--star)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </SectionCard>

      <div className="grid gap-4 md:grid-cols-3">
        {lists.map(({ title, items, isStaff }) => {
          const maxCount = Math.max(1, ...items.map(([, v]) => v));
          return (
            <div key={title} className="rounded-xl border border-border bg-card p-5">
              <h3 className="text-sm font-semibold text-foreground">{title}</h3>
              {items.length === 0 ? (
                <div className="mt-4 rounded-lg border border-border/70 bg-surface-alt p-4 text-center text-xs text-muted-foreground">
                  No data yet.
                </div>
              ) : (
                <ul className="mt-4 grid gap-3 text-sm">
                  {items.map(([k, v]) => (
                    <li key={k} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                        <span className="flex min-w-0 items-center gap-2 font-medium text-foreground">
                          {isStaff && (
                            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent text-[11px] font-semibold uppercase text-accent-foreground">
                              {(k.trim() || "?").slice(0, 1)}
                            </span>
                          )}
                          <span className="truncate">{k}</span>
                        </span>
                        <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">{v}</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-container">
                        <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(8, Math.round((v / maxCount) * 100))}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>

      <SectionCard
        title="AI insights"
        description="Suggestions from your real reviews and feedback (last 6 months). These are AI interpretations, not verified facts."
        actions={<Button size="sm" disabled={busy} onClick={run}>{busy ? <Loader2 className="animate-spin" /> : <Sparkles className="size-4" />} {insights ? "Refresh insights" : "Analyse reviews"}</Button>}
      >
        {!insights ? (
          <div className="flex items-center gap-3 rounded-lg border border-border/70 bg-surface-alt p-4 text-sm text-muted-foreground">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground">
              <Lightbulb className="size-4" aria-hidden />
            </span>
            <span>Run an analysis to surface positive themes, friction points, and practical improvement ideas.</span>
          </div>
        ) : (
          <div className="grid min-w-0 grid-cols-1 gap-4">
            <p className="text-sm leading-relaxed">{insights.summary}</p>
            <div className="grid gap-3 md:grid-cols-2">
              {([["What customers appreciate", insights.positiveThemes], ["What customers complain about", insights.negativeThemes], ["Often mentioned", insights.frequentlyMentioned], ["Improvement ideas", insights.opportunities]] as const).map(([t, list]) => (
                <div key={t} className="rounded-lg border border-border/70 bg-surface-alt p-4">
                  <h4 className="flex items-center gap-1.5 text-sm font-semibold"><Lightbulb className="size-4 text-primary" /> {t}</h4>
                  {list.length ? <ul className="mt-2 grid gap-1 text-sm">{list.map((x) => <li key={x}>• {x}</li>)}</ul> : <p className="mt-2 text-xs text-muted-foreground">Nothing clear yet.</p>}
                </div>
              ))}
            </div>
            <p className="text-xs text-muted-foreground tabular-nums">Based on {insights.basedOn} reviews/feedback · {new Date(insights.createdAt).toLocaleString()}</p>
          </div>
        )}
      </SectionCard>
    </div>
  );
}
