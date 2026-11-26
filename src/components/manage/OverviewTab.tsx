import { useQuery } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { profileCompletion } from "@/lib/review-rules";
import { recommendedTools } from "@/lib/growth-rules";
import { getBusinessType } from "@/lib/business-types";

type Business = Tables<"businesses">;

function topCounts(values: string[], n = 5) {
  const m = new Map<string, number>();
  for (const v of values) if (v) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
}

export function OverviewTab({ business, onGo }: { business: Business; onGo: (tab: string, template?: string) => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ["overview", business.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("review_drafts")
        .select("created_at, services, checklist, language, approved, google_opened")
        .eq("business_id", business.id)
        .order("created_at", { ascending: false })
        .limit(2000);
      if (error) throw error;
      return data;
    },
  });
  const rows = data ?? [];
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const month = today.slice(0, 7);
  const stats = [
    { label: "Review drafts (total)", value: rows.length },
    { label: "Today", value: rows.filter((r) => r.created_at.slice(0, 10) === today).length },
    { label: "This month", value: rows.filter((r) => r.created_at.slice(0, 7) === month).length },
    { label: "Approved by customers", value: rows.filter((r) => r.approved).length },
    { label: "Opened Google", value: rows.filter((r) => r.google_opened).length },
  ];
  const completion = profileCompletion(business);
  const lists = [
    { title: "Popular services", items: topCounts(rows.flatMap((r) => r.services)) },
    { title: "Popular checklist picks", items: topCounts(rows.flatMap((r) => r.checklist)) },
    { title: "Languages", items: topCounts(rows.map((r) => r.language)) },
  ];

  return (
    <div className="grid gap-4">
      <div className="glass flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5">
        <div className="flex items-center gap-4">
          {business.logo_url ? (
            <img src={business.logo_url} alt="" className="size-14 rounded-xl border border-border object-cover" />
          ) : null}
          <div>
            <p className="text-sm text-muted-foreground">Account status</p>
            <Badge variant={business.account_status === "active" ? "default" : "destructive"} className="mt-1 capitalize">
              {business.account_status}
            </Badge>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="glass" size="sm" onClick={() => onGo("profile")}>Edit profile</Button>
          <Button variant="glass" size="sm" onClick={() => onGo("checklist")}>Review checklist</Button>
          <Button variant="glass" size="sm" onClick={() => onGo("ai")}>AI settings</Button>
          <Button asChild variant="hero" size="sm">
            <a href={`/r/${business.id}`} target="_blank" rel="noreferrer"><ExternalLink /> Preview review page</a>
          </Button>
        </div>
      </div>

      <div className="glass rounded-2xl p-5">
        <div className="flex items-center justify-between text-sm">
          <span className="font-medium">Profile completion</span>
          <span>{completion.percent}%</span>
        </div>
        <Progress value={completion.percent} className="mt-2" />
        {completion.missing.length > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">Still missing: {completion.missing.join(", ")}</p>
        )}
      </div>

      <div className="glass rounded-2xl p-5">
        <h3 className="font-semibold">Recommended for {business.custom_business_type_name || getBusinessType(business.business_type).label}</h3>
        <p className="text-sm text-muted-foreground">Tools picked for your type of business, most useful first.</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {recommendedTools(business.business_type).map((r) => (
            <button
              key={`${r.tool}-${r.template ?? ""}`}
              type="button"
              onClick={() => onGo(r.tool, r.template)}
              className="rounded-xl border border-border bg-secondary/30 p-3 text-left transition-colors hover:border-primary/60"
            >
              <p className="text-sm font-medium">{r.label}</p>
              <p className="text-xs text-muted-foreground">{r.reason}</p>
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {stats.map((s) => (
          <div key={s.label} className="glass rounded-2xl p-4">
            <p className="text-xs text-muted-foreground">{s.label}</p>
            <p className="mt-1 font-display text-2xl font-bold">{isLoading ? "…" : s.value}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        {lists.map((l) => (
          <div key={l.title} className="glass rounded-2xl p-4">
            <h3 className="text-sm font-semibold">{l.title}</h3>
            {l.items.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">No data yet.</p>
            ) : (
              <ul className="mt-2 grid gap-1 text-sm">
                {l.items.map(([k, v]) => (
                  <li key={k} className="flex justify-between gap-2"><span className="truncate">{k}</span><span className="text-muted-foreground">{v}</span></li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
