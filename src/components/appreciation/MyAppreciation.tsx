import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Award, Printer, QrCode, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SectionCard, Stat } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import { awardLabel, periodKey, ratingDistribution, SUB_SCORES, summarize, trend, type SubScore } from "@/lib/appreciation-rules";
import { EmployeeQrDialog } from "./EmployeeQrDialog";
import { printCertificate } from "./AwardsTab";

type MyRow = { id: string; created_at: string; rating: number; message: string; service_comment: string; designation: string; customer_name: string } & Record<SubScore, number | null>;

/** An employee's own appreciation, awards and personal QR code. Only their own records (my_appreciations). */
export function MyAppreciation({ staffId, businessId, timezone }: { staffId: string; businessId: string; timezone: string }) {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["my-appreciation", staffId],
    queryFn: async () => {
      const [mine, awards, me, biz] = await Promise.all([
        supabase.rpc("my_appreciations", { _staff_id: staffId }),
        supabase.from("staff_awards").select("*").eq("staff_id", staffId).order("created_at", { ascending: false }),
        supabase.from("staff_members").select("full_name, display_name, designation, job_title, appreciation_code, appreciation_enabled, photo_url, show_photo").eq("id", staffId).maybeSingle(),
        supabase.from("businesses").select("name, bid, logo_url").eq("id", businessId).maybeSingle(),
      ]);
      if (mine.error) throw mine.error;
      if (awards.error) throw awards.error;
      if (me.error) throw me.error;
      if (biz.error) throw biz.error;
      const m = (mine.data ?? { allowed: false, rows: [] }) as { allowed: boolean; rows: MyRow[] };
      return { ...m, awards: awards.data ?? [], me: me.data, business: biz.data ?? { name: "", bid: "", logo_url: "" } };
    },
  });
  const [qr, setQr] = useState(false);
  if (isLoading) return <div className="glass h-40 animate-pulse rounded-2xl" />;
  if (error || !data) {
    return (
      <SectionCard title="My appreciation">
        <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-4 text-sm">
          <span>{error instanceof Error ? error.message : "Could not load your appreciation records."}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
        </div>
      </SectionCard>
    );
  }
  const now = new Date().toISOString();
  const inP = (p: "month" | "quarter" | "year") => data.rows.filter((r) => periodKey(r.created_at, p, timezone) === periodKey(now, p, timezone)).length;
  const sum = summarize(data.rows);
  const dist = ratingDistribution(data.rows);
  const maxDist = Math.max(1, ...dist.map((d) => d.count));
  const series = trend(data.rows, "month", timezone).slice(-12);
  const maxSeries = Math.max(1, ...series.map((x) => x.count));
  const points = data.awards.reduce((a, b) => a + b.points, 0);
  const name = data.me?.display_name || data.me?.full_name || "";

  return (
    <div className="space-y-6">
      {data.me?.appreciation_enabled && (
        <SectionCard title="My appreciation QR" description="Show it to customers you serve so they can thank you personally."
          actions={<Button type="button" size="sm" variant="glass" onClick={() => setQr(true)}><QrCode /> Show my QR</Button>}>
          <p className="text-sm text-muted-foreground">Customers write in their own words. Nothing is posted online automatically.</p>
        </SectionCard>
      )}
      {!data.allowed ? (
        <SectionCard title="My appreciation"><p className="text-sm text-muted-foreground">Your manager hasn't turned on showing appreciation to employees.</p></SectionCard>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="Total appreciation" value={sum.count} />
            <Stat label="Average rating" value={sum.average ?? "—"} />
            <Stat label="This month" value={inP("month")} />
            <Stat label="This quarter" value={inP("quarter")} />
            <Stat label="This year" value={inP("year")} />
            <Stat label="4–5 stars" value={sum.positive} hint="Customer satisfaction" />
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <SectionCard title="Rating breakdown">
              <ul className="grid gap-1.5" aria-label="Rating breakdown">
                {dist.map((d) => (
                  <li key={d.stars} className="grid grid-cols-[40px_1fr_40px] items-center gap-2 text-sm">
                    <span className="text-muted-foreground">{d.stars}★</span>
                    <span className="h-2.5 rounded-full bg-star/70" style={{ width: `${(d.count / maxDist) * 100}%` }} aria-hidden />
                    <span className="text-right tabular-nums">{d.count}</span>
                  </li>
                ))}
              </ul>
            </SectionCard>
            <SectionCard title="Rating trend" description="Reviews and average rating per month.">
              {series.length === 0 ? <p className="text-sm text-muted-foreground">No reviews yet.</p> : (
                <ul className="grid gap-1.5">
                  {series.map((x) => (
                    <li key={x.key} className="grid grid-cols-[72px_1fr_70px] items-center gap-2 text-sm">
                      <span className="text-muted-foreground">{x.key}</span>
                      <span className="h-2.5 rounded-full bg-primary/70" style={{ width: `${(x.count / maxSeries) * 100}%` }} aria-hidden />
                      <span className="text-right tabular-nums">{x.count} · {x.average.toFixed(1)}★</span>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>
          </div>
          <SectionCard title="What customers say about you" description="Only reviews left through your own QR code or where a customer chose you.">
            <ul className="mb-4 grid gap-1 text-sm sm:grid-cols-2">
              {SUB_SCORES.map((s) => <li key={s.key} className="flex justify-between rounded-lg border border-border px-3 py-1.5"><span>{s.label}</span><span className="tabular-nums">{sum.sub[s.key]?.toFixed(1) ?? "—"}</span></li>)}
            </ul>
            {data.rows.length === 0 ? <p className="text-sm text-muted-foreground">No appreciation yet — share your QR code with customers.</p> : (
              <ul className="grid gap-3">
                {data.rows.slice(0, 200).map((r) => (
                  <li key={r.id} className="rounded-xl border border-border p-3 text-sm">
                    <p className="flex items-center gap-1 text-xs text-muted-foreground"><Star className="size-3.5 fill-star text-star" /> {r.rating} · {new Date(r.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}{r.customer_name && ` · ${r.customer_name}`}</p>
                    {r.message && <p className="mt-1 whitespace-pre-line">{r.message}</p>}
                    {r.service_comment && <p className="mt-1 text-muted-foreground">{r.service_comment}</p>}
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </>
      )}
      <SectionCard title="My awards" {...(points ? { description: `${points} reward points` } : {})}>
        {data.awards.length === 0 ? <p className="text-sm text-muted-foreground">No awards yet.</p> : (
          <ul className="grid gap-2 text-sm">
            {data.awards.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-3 py-2">
                <span><Award className="mr-1 inline size-4 text-primary" /> {a.title || awardLabel(a.award_type)}{a.period_label && ` · ${a.period_label}`} · {a.points} pts</span>
                <Button type="button" size="sm" variant="ghost" onClick={() => printCertificate(a, data.business.name)}><Printer /> Certificate</Button>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
      {qr && data.me && <EmployeeQrDialog staff={{ name, designation: data.me.designation || data.me.job_title, code: data.me.appreciation_code, photo: data.me.show_photo ? data.me.photo_url : "" }} business={data.business} onClose={() => setQr(false)} />}
    </div>
  );
}
