import { ReviewTrackingPanel } from "./ReviewTrackingPanel";
import { reviewEventLabel } from "@/lib/review-tracking";
import { useMemo, useState } from "react";
import { csvCell } from "@/components/manage/shared";
import { languageLabel } from "@/lib/language-script";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, Eye, RefreshCw, Search, Star, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { AnswersList } from "@/components/manage/AnswersList";
import type { Tables } from "@/integrations/supabase/types";
import { readAllPages } from "@/lib/complete-read";
import { cn } from "@/lib/utils";

type Draft = Tables<"review_drafts">;

/** AI drafts customers created. These are drafts, not published Google reviews. */
export function DraftsTab({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const key = ["drafts", businessId];
  const { data = [], isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: key,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    queryFn: () => readAllPages((from, to) => supabase.from("review_drafts").select("*").eq("business_id", businessId).order("created_at", { ascending: false }).order("id").range(from, to)),
  });
  const [search, setSearch] = useState("");
  const [detail, setDetail] = useState<Draft | null>(null);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return data;
    return data.filter((d) =>
      [d.final_text, d.draft, d.services.join(" "), d.staff_name, d.language].some((x) => x.toLowerCase().includes(q)),
    );
  }, [data, search]);

  const events = useQuery({ queryKey: ["draft-tracking-events", businessId], queryFn: () => readAllPages((from, to) => supabase.from("growth_events").select("draft_id,event,platform_name,destination_id,created_at").eq("business_id", businessId).not("draft_id", "is", null).order("created_at", { ascending: false }).order("id").range(from, to)) });
  const eventsFor = (id: string) => (events.data ?? []).filter(e => e.draft_id === id);


  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("review_drafts").delete().eq("id", id).eq("business_id", businessId);
      if (error) throw error;
    },
    onSuccess: () => {
      setDetail(null);
      void qc.invalidateQueries({ queryKey: key });
      toast.success("Draft deleted");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Couldn't delete"),
  });

  function exportCsv() {
    const head = ["Created", "Rating", "Services", "Items", "Staff", "Language", "Style", "Length", "Copied", "Tracking events", "Final text"];
    const lines = data.map((d) =>
      [d.created_at, d.rating, d.services.join("; "), d.sub_services.join("; "), d.staff_name, d.language, d.tone, d.length, d.copied, eventsFor(d.id).map(e => reviewEventLabel(e.event, e.platform_name)).join("; "), d.final_text || d.draft]
        .map(csvCell)
        .join(","),
    );
    const blob = new Blob([`\uFEFF${[head.join(","), ...lines].join("\r\n")}`], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    const url = URL.createObjectURL(blob);
    a.href = url;
    a.download = `review-drafts-${businessId}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        Drafts customers wrote with the AI. A draft is not a published review — customers post on their chosen platform themselves.
      </p>
      <ReviewTrackingPanel businessId={businessId} />
      {isError && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
          <span>Drafts couldn't be updated. Please refresh before exporting.</span>
          <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
        </div>
      )}
      {events.isError && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
          <span>Draft progress couldn't be loaded.</span>
          <Button size="sm" variant="outline" onClick={() => void events.refetch()}>Retry</Button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9" placeholder="Search drafts, services, staff…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <Button variant="glass" onClick={() => { void refetch({ cancelRefetch: false }); void events.refetch({ cancelRefetch: false }); }} disabled={isFetching || events.isFetching}>
          <RefreshCw className={cn(isFetching && "animate-spin")} /> Refresh
        </Button>
        <Button variant="glass" onClick={exportCsv} disabled={!data.length || isError || isFetching || events.isError || events.isFetching}>
          <Download /> Export CSV
        </Button>
      </div>
      <div className="glass min-w-0 max-w-full overflow-x-auto overscroll-x-contain rounded-2xl">
        <table className="w-full min-w-[720px] table-fixed tabular-nums text-sm">
          <thead className="border-b border-border text-left text-muted-foreground">
            <tr>
              <th className="w-40 p-3 font-medium">Date</th>
              <th className="w-28 p-3 font-medium">Rating</th>
              <th className="p-3 font-medium">Review</th>
              <th className="w-28 p-3 font-medium">Language</th>
              <th className="w-48 p-3 font-medium">Status</th>
              <th className="w-24 p-3" />
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={6} className="p-8 text-center text-muted-foreground">
                  Loading drafts…
                </td>
              </tr>
            )}
            {!isLoading && rows.length === 0 && (
              <tr>
                <td colSpan={6} className="p-8 text-center text-muted-foreground">
                  No drafts yet. They appear here when customers use the AI review writer.
                </td>
              </tr>
            )}
            {rows.map((d) => (
              <tr key={d.id} className="border-b border-border/60 last:border-0">
                <td className="whitespace-nowrap p-3 text-muted-foreground">{new Date(d.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</td>
                <td className="p-3">
                  <span className="inline-flex" aria-label={`${d.rating} stars`}>
                    {[1, 2, 3, 4, 5].map((i) => (
                      <Star key={i} className={cn("size-3.5", i <= d.rating ? "fill-star text-star" : "text-muted-foreground/30")} />
                    ))}
                  </span>
                </td>
                <td className="min-w-0 truncate p-3">{d.final_text || d.draft}</td>
                <td className="p-3 break-words">{languageLabel(d.language)}</td>
                <td className="p-3">
                  <div className="flex flex-wrap gap-1">
                    <Badge variant="secondary">Generated</Badge>
                    {d.copied && <Badge>Copied</Badge>}
                    {eventsFor(d.id).filter(e => ["review_platform_open", "review_returned", "review_submission_confirmed", "review_copy_failed", "review_open_failed"].includes(e.event)).map(e => <Badge key={`${e.destination_id}:${e.event}`} variant="outline">{reviewEventLabel(e.event, e.platform_name)}</Badge>)}
                    {d.approved && <Badge variant="outline">Legacy text accepted</Badge>}
                    {d.google_opened && <Badge variant="outline">Legacy Google open flag</Badge>}
                  </div>
                </td>
                <td className="whitespace-nowrap p-3 text-right">
                  <Button size="icon" variant="ghost" aria-label="View draft" onClick={() => setDetail(d)}>
                    <Eye />
                  </Button>
                  <Button size="icon" variant="ghost" aria-label="Delete draft" onClick={() => remove.mutate(d.id)} disabled={remove.isPending}>
                    <Trash2 />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Dialog open={!!detail} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent className="glass max-w-lg">
          <DialogHeader>
            <DialogTitle>Review draft</DialogTitle>
            <DialogDescription>Written with AI from what the customer chose. Customer-reported submission is not verified publication.</DialogDescription>
          </DialogHeader>
          {detail && (
            <div className="space-y-3 text-sm">
              {detail.final_text && detail.final_text !== detail.draft && (
                <>
                  <p className="font-medium">Customer's final text</p>
                  <p className="whitespace-pre-wrap rounded-xl bg-secondary/60 p-3 leading-relaxed">{detail.final_text}</p>
                </>
              )}
              <p className="font-medium">AI draft</p>
              <p className="whitespace-pre-wrap rounded-xl bg-secondary/60 p-3 leading-relaxed">{detail.draft}</p>
              <AnswersList answers={detail.answers} />
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
                {[
                  ["Services", detail.services.join(", ") || "—"],
                  ["Items", detail.sub_services.join(", ") || "—"],
                  ["Staff confirmed", detail.staff_name || "—"],
                  ["Location", detail.location_name || (detail.location_type === "other" ? `Not listed${detail.location_note ? ` — customer wrote: ${detail.location_note}` : ""}` : "—")],
                  ["Customer's words", detail.experience || "—"],
                  ["Language / style / length", `${languageLabel(detail.language)} · ${detail.tone} · ${detail.length}`],
                ].map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="break-words">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
