import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCheck, Eye, RefreshCw, Search, Star, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage } from "@/lib/db";
import { AnswersList } from "@/components/manage/AnswersList";
import type { Tables } from "@/integrations/supabase/types";
import { cn } from "@/lib/utils";

type Feedback = Tables<"feedback">;

function Stars({ n }: { n: number }) {
  return (
    <span className="inline-flex" aria-label={`${n} stars`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} className={cn("size-3.5", i <= n ? "fill-star text-star" : "text-muted-foreground/30")} />
      ))}
    </span>
  );
}

export function FeedbackTab({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const key = ["feedback", businessId];
  const [ratingFilter, setRatingFilter] = useState("all");
  const [kindFilter, setKindFilter] = useState("all");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const { data: result, isFetching, isLoading, error, refetch } = useQuery({
    queryKey: [...key, ratingFilter, kindFilter, search, page],
    refetchInterval: 30_000,
    queryFn: async () => {
      let query = supabase.from("feedback").select("*", { count: "exact" }).eq("business_id", businessId).is("deleted_at", null).is("archived_at", null);
      if (ratingFilter !== "all") query = query.eq("rating", Number(ratingFilter));
      if (kindFilter !== "all") query = query.eq("kind", kindFilter);
      const term = search.replace(/[%_,().*\\]/g, " ").trim();
      if (term) query = query.or(["comments", "service", "sub_service", "email", "phone", "gender", "staff_name"].map((field) => `${field}.ilike.%${term}%`).join(","));
      const r = await query.order("created_at", { ascending: false }).order("id").range(page * 50, page * 50 + 49);
      if (r.error) throw r.error;
      return { rows: r.data, count: r.count ?? 0 };
    },
  });
  const summary = useQuery({ queryKey: ["feedback-summary", businessId], queryFn: async () => {
    const r = await supabase.rpc("feedback_summary", { _business_id: businessId });
    if (r.error) throw r.error;
    return r.data as { total: number; average: number; high: number; low: number };
  } });
  const data = result?.rows ?? [];
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [detail, setDetail] = useState<Feedback | null>(null);
  const [confirm, setConfirm] = useState<null | { ids: string[] | "all"; label: string }>(null);

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim().toLowerCase()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const stats = summary.data ?? { total: 0, average: 0, high: 0, low: 0 };
  const rows = data;
  useEffect(() => { setPage(0); setSelected(new Set()); }, [ratingFilter, kindFilter, search, businessId]);
  const del = useMutation({
    mutationFn: async (ids: string[] | "all") => {
      const q = supabase
        .from("feedback")
        .delete()
        .eq("business_id", businessId)
        .is("deleted_at", null)
        .is("archived_at", null);
      const { error } = ids === "all" ? await q : await q.in("id", ids);
      if (error) throw error;
    },
    onSuccess: () => {
      setSelected(new Set());
      qc.invalidateQueries({ queryKey: key });
      qc.invalidateQueries({ queryKey: ["feedback-summary", businessId] });
      toast.success("Deleted");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const markReviewed = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("feedback").update({ status: "reviewed" }).eq("id", id).eq("business_id", businessId);
      if (error) throw error;
    },
    onSuccess: () => {
      setDetail(null);
      qc.invalidateQueries({ queryKey: key });
      qc.invalidateQueries({ queryKey: ["feedback-summary", businessId] });
      toast.success("Marked as reviewed");
    },
    onError: (e) => toast.error(e.message),
  });

  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const someSelected = rows.some((r) => selected.has(r.id));

  if (error || summary.error) return <div role="alert" className="space-y-3"><p className="text-destructive">Feedback could not be loaded.</p><Button variant="outline" onClick={() => { void refetch(); void summary.refetch(); }}>Retry</Button></div>;
  if (isLoading || summary.isLoading) return <p className="text-muted-foreground">Loading feedback…</p>;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "Total feedback", value: stats.total },
          { label: "Average rating", value: stats.average.toFixed(1) },
          { label: "4+ star reviews", value: stats.high, tone: "text-success" },
          { label: "Low ratings (1–2)", value: stats.low, tone: "text-destructive" },
        ].map((s) => (
          <div key={s.label} className="glass rounded-2xl p-4">
            <p className="text-xs text-muted-foreground">{s.label}</p>
            <p className={cn("mt-1 font-display text-3xl font-bold", s.tone)}>{s.value}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9" placeholder="Search comments, service, phone…" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
        </div>
        <Select value={ratingFilter} onValueChange={setRatingFilter}>
          <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All ratings</SelectItem>
            {[5, 4, 3, 2, 1].map((n) => (
              <SelectItem key={n} value={String(n)}>{n} stars</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={kindFilter} onValueChange={setKindFilter}>
          <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            <SelectItem value="private">Private feedback</SelectItem>
            <SelectItem value="ai_review">AI reviews (older)</SelectItem>
          </SelectContent>
        </Select>
        <Button variant="glass" className="min-h-9" onClick={() => { void refetch(); void summary.refetch(); }} disabled={isFetching}>
          <RefreshCw className={cn(isFetching && "animate-spin")} /> Refresh
        </Button>
        {someSelected && (
          <Button variant="destructive" className="h-9" onClick={() => setConfirm({ ids: [...selected], label: `Delete ${selected.size} selected item(s)?` })}>
            <Trash2 /> Delete selected ({selected.size})
          </Button>
        )}
        {stats.total > 0 && (
          <Button variant="ghost" className="h-9 text-destructive" onClick={() => setConfirm({ ids: "all", label: `Delete ALL ${stats.total} active feedback record(s) for this business across all pages?` })}>
            Clear all ({stats.total})
          </Button>
        )}
      </div>

      <div className="glass min-w-0 max-w-full overflow-x-auto overscroll-x-contain rounded-2xl">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="border-b border-border text-left text-xs text-muted-foreground">
            <tr>
              <th className="p-3">
                <Checkbox
                  aria-label="Select all"
                  checked={allSelected ? true : someSelected ? "indeterminate" : false}
                  onCheckedChange={(v) => setSelected(v ? new Set(rows.map((r) => r.id)) : new Set())}
                />
              </th>
              <th className="p-3">Date</th>
              <th className="p-3">Rating</th>
              <th className="p-3">Type</th>
              <th className="p-3">Comments</th>
              <th className="p-3">Service</th>
              <th className="p-3">Status</th>
              <th className="p-3" />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={8} className="p-8 text-center text-muted-foreground">
                  {stats.total > 0 ? "No matching feedback." : "No feedback yet."}
                </td>
              </tr>
            )}
            {rows.map((f) => (
              <tr key={f.id} className={cn("border-b border-border/60 last:border-0", f.status === "new" && "bg-primary/5")}>
                <td className="p-3">
                  <Checkbox
                    aria-label="Select row"
                    checked={selected.has(f.id)}
                    onCheckedChange={(v) => {
                      const n = new Set(selected);
                      if (v) n.add(f.id);
                      else n.delete(f.id);
                      setSelected(n);
                    }}
                  />
                </td>
                <td className="whitespace-nowrap p-3 text-muted-foreground">{new Date(f.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</td>
                <td className="p-3"><Stars n={f.rating} /></td>
                <td className="p-3">
                  <Badge variant={f.kind === "private" ? "destructive" : "secondary"}>{f.kind === "private" ? "Private" : "AI review (older)"}</Badge>
                </td>
                <td className="max-w-xs p-3" title={f.comments}>{f.comments.length > 40 ? `${f.comments.slice(0, 40)}…` : f.comments}</td>
                <td className="p-3">{f.service || "General"}</td>
                <td className="p-3">
                  <Badge variant={f.status === "new" ? "default" : "outline"}>{f.status}</Badge>
                </td>
                <td className="whitespace-nowrap p-3 text-right">
                  <Button variant="ghost" size="icon" aria-label="View details" onClick={() => setDetail(f)}><Eye /></Button>
                  <Button variant="ghost" size="icon" aria-label="Delete" onClick={() => setConfirm({ ids: [f.id], label: "Delete this feedback?" })}><Trash2 /></Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <Button variant="outline" disabled={page === 0 || isFetching} onClick={() => setPage((p) => p - 1)}>Previous</Button>
        <span className="min-w-0 flex-1 text-center">Page {page + 1} · {result?.count ?? 0} matching records</span>
        <Button variant="outline" disabled={(page + 1) * 50 >= (result?.count ?? 0) || isFetching} onClick={() => setPage((p) => p + 1)}>Next</Button>
      </div>
      <Dialog open={!!detail} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent className="glass max-h-[90dvh] max-w-lg overflow-y-auto">
          <DialogHeader><DialogTitle>Feedback details</DialogTitle></DialogHeader>
          {detail && (
            <div className="space-y-3 text-sm">
              <Stars n={detail.rating} />
              <p className="whitespace-pre-wrap break-words rounded-xl bg-secondary/60 p-3 leading-relaxed">{detail.comments || "—"}</p>
              <AnswersList answers={detail.answers} />
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
                {[
                  ["Received", new Date(detail.created_at).toLocaleString("en-IN")],
                  ["Type", detail.kind === "private" ? "Private feedback" : "AI review (older record)"],
                  ["May contact", detail.consent_contact ? "Yes" : "No"],
                  ["Email", detail.email || "Not provided"],
                  ["Phone", detail.phone || "Not provided"],
                  ["Service", detail.service || "General"],
                  ["Items", detail.sub_service || "—"],
                  ["Staff praised", detail.staff_name || "—"],
                  ["Gender", detail.gender || "—"],
                  ["Status", detail.status],
                ].map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="min-w-0 [overflow-wrap:anywhere]">{v}</dd>
                  </div>
                ))}
              </dl>
              {detail.status !== "reviewed" && (
                <Button variant="hero" className="w-full" onClick={() => markReviewed.mutate(detail.id)} disabled={markReviewed.isPending}>
                  <CheckCheck /> Mark as reviewed
                </Button>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.label}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.ids === "all"
                ? "This ignores your current search and filters and permanently deletes every non-archived feedback entry for this business. This can't be undone."
                : "This can't be undone."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => confirm && del.mutate(confirm.ids)}>
              {confirm?.ids === "all" ? "Delete all feedback" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
