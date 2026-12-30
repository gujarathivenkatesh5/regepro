import { useEffect, useMemo, useRef, useState } from "react";
import { isRtlLanguage, languageLabel } from "@/lib/language-script";
import { useSavedDraft } from "@/hooks/use-saved-draft";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, Check, ChevronDown, Copy, Download, ExternalLink, Loader2, MessageSquareReply, Plus, RefreshCw, Save, Search, Sparkles, Star, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/complete-read";
import type { Tables } from "@/integrations/supabase/types";
import { generateReviewReply } from "@/lib/growth.functions";
import { Link } from "@tanstack/react-router";
import { deleteGoogleReply, getGoogleStatus, publishGoogleReply, syncGoogleReviews } from "@/lib/google-reviews.functions";
import { canPublishToGoogle } from "@/lib/google-reviews";
import { REVIEW_LANGUAGES } from "@/lib/review-rules";
import {
  averageResponseHours,
  needsEscalation,
  RESPONSE_ACTIONS,
  RESPONSE_LENGTHS,
  RESPONSE_TONES,
  responseGuidance,
  sentimentFor,
  type ResponseAction,
  type ResponseLength,
  type ResponseTone,
} from "@/lib/growth-rules";
import { copyText } from "@/components/review/copy-text";
import { emitLiveSync } from "@/lib/live-sync";
import { downloadCsv, SectionCard, SimpleSelect, Stat } from "./shared";
import { useReviewPlatforms } from "./PlatformsTab";
import { platformLabel, platformOptions } from "@/lib/review-platforms";
import { useLiveStream } from "@/hooks/use-live-stream";
import { LiveWriter, LiveWritingSettings, useLivePrefs } from "@/components/ai/LiveWriter";

type Review = Tables<"review_inbox">;
type Named = { name: string };

const STATUS_LABEL: Record<string, string> = { unanswered: "Unanswered", draft: "Reply drafted", approved: "Approved", posted: "Posted (marked by you)" };
const statusLabel = (r: { reply_status: string; published_via: string }) => (r.reply_status === "posted" && r.published_via === "google" ? "Published on Google" : STATUS_LABEL[r.reply_status]);

function Stars({ n }: { n: number }) {
  return (
    <span className="inline-flex" aria-label={`${n} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} className={i <= n ? "size-3.5 fill-star text-star" : "size-3.5 text-muted-foreground/40"} />
      ))}
    </span>
  );
}

export function ResponsesTab({ businessId, team, services, initialSource }: { businessId: string; team: Named[]; services: Named[]; initialSource?: string | undefined }) {
  const qc = useQueryClient();
  const key = ["review-inbox", businessId];
  const { data: rows = [], isLoading, error: rowsError, refetch: refetchRows } = useQuery({
    queryKey: key,
    queryFn: () =>
      readAllPages((from, to) =>
        supabase
          .from("review_inbox")
          .select("*")
          .eq("business_id", businessId)
          .order("review_date", { ascending: false })
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to),
      ),
  });
  const { data: generatedCount = 0 } = useQuery({
    queryKey: ["reply-history-count", businessId],
    queryFn: async () => {
      const { count, error } = await supabase.from("review_response_history").select("id", { count: "exact", head: true }).eq("business_id", businessId).eq("kind", "generated");
      if (error) throw error;
      return count ?? 0;
    },
  });

  const { data: platformRows = [] } = useReviewPlatforms(businessId);
  const googleStatusFn = useServerFn(getGoogleStatus);
  const syncGoogleFn = useServerFn(syncGoogleReviews);
  const [syncingGoogle, setSyncingGoogle] = useState(false);
  const inboxGoogleQ = useQuery({
    queryKey: ["google-status", businessId],
    queryFn: () => googleStatusFn({ data: { businessId } }),
  });
  async function syncFromGoogle() {
    setSyncingGoogle(true);
    try {
      const r = await syncGoogleFn({ data: { businessId } });
      toast.success(
        `Google reviews synced: ${r.added} new, ${r.updated}${r.hasMore ? " (more available — sync again)" : ""}`,
      );
      void qc.invalidateQueries({ queryKey: key });
      void inboxGoogleQ.refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Google sync failed");
      void inboxGoogleQ.refetch();
    } finally {
      setSyncingGoogle(false);
    }
  }
  const sources = useMemo(() => platformOptions(platformRows, [...new Set(rows.map((r) => r.source))]), [platformRows, rows]);
  const [q, setQ] = useState("");
  const [fRating, setFRating] = useState("all");
  const [fSent, setFSent] = useState("all");
  const [fStatus, setFStatus] = useState("all");
  const [fSource, setFSource] = useState(initialSource && /^[a-z0-9-]{2,40}$/.test(initialSource) ? initialSource : "all");
  const [fStaff, setFStaff] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (fRating === "all" || r.rating === Number(fRating)) &&
        (fSent === "all" || sentimentFor(r.rating) === fSent) &&
        (fStatus === "all" || r.reply_status === fStatus) &&
        (fSource === "all" || r.source === fSource) &&
        (fStaff === "all" || r.staff_mentioned === fStaff) &&
        (!from || r.review_date >= from) &&
        (!to || r.review_date <= to) &&
        (!s || [r.reviewer_name, r.review_text, r.service_mentioned, r.reply_text, r.notes].some((x) => x.toLowerCase().includes(s))),
    );
  }, [rows, q, fRating, fSent, fStatus, fSource, fStaff, from, to]);

  const answered = rows.filter((r) => r.reply_status === "approved" || r.reply_status === "posted").length;
  const avg = rows.length ? (rows.reduce((a, r) => a + r.rating, 0) / rows.length).toFixed(1) : "–";
  const avgHours = averageResponseHours(rows);
  const open = rows.find((r) => r.id === openId) ?? null;

  function exportCsv() {
    downloadCsv(
      `reviews_${businessId}.csv`,
      ["Date", "Source", "Reviewer", "Rating", "Sentiment", "Review", "Staff", "Service", "Reply status", "Reply", "Approved at", "Posted at", "Notes"],
      filtered.map((r) => [r.review_date, platformLabel(r.source, platformRows), r.reviewer_name, r.rating, sentimentFor(r.rating), r.review_text, r.staff_mentioned, r.service_mentioned, r.reply_status, r.reply_text, r.approved_at ?? "", r.posted_at ?? "", r.notes]),
    );
  }

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Stat label="Total reviews" value={isLoading ? "…" : rows.length} />
        <Stat label="Unanswered" value={rows.filter((r) => r.reply_status === "unanswered" || r.reply_status === "draft").length} />
        <Stat label="Answered" value={answered} />
        <Stat label="Average rating" value={avg} />
        <Stat label="Avg. reply time" value={avgHours === null ? "–" : avgHours < 48 ? `${avgHours} h` : `${Math.round(avgHours / 24)} d`} hint="From review date to approval" />
        <Stat label="Positive (4–5 stars)" value={rows.filter((r) => r.rating >= 4).length} />
        <Stat label="Neutral (3 stars)" value={rows.filter((r) => r.rating === 3).length} />
        <Stat label="Negative (1–2 stars)" value={rows.filter((r) => r.rating <= 2).length} />
        <Stat label="Replies generated" value={generatedCount} />
        <Stat label="Replies approved / posted" value={`${rows.filter((r) => r.reply_status === "approved").length} / ${rows.filter((r) => r.reply_status === "posted").length}`} />
      </div>

      <ReplySettings businessId={businessId} />

      <SectionCard
        title="Reviews inbox"
        description="Copy reviews here from Google or other sites, then write and approve replies. Publish directly when Google is connected, or post approved replies yourself."
        actions={
          <>
            {inboxGoogleQ.data?.configured && inboxGoogleQ.data?.linked && (
              <Button variant="glass" size="sm" disabled={syncingGoogle} onClick={() => void syncFromGoogle()}>
                {syncingGoogle ? <Loader2 className="animate-spin" /> : <RefreshCw />} Sync Google
              </Button>
            )}
            <Button variant="glass" size="sm" onClick={exportCsv} disabled={!filtered.length}><Download /> CSV</Button>
            <Button variant="hero" size="sm" onClick={() => setAdding(true)}><Plus /> Add review</Button>
          </>
        }
      >
        <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative sm:col-span-2 lg:col-span-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-9" placeholder="Search reviews, replies, notes" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search reviews" />
          </div>
          <SimpleSelect id="f-status" value={fStatus} onChange={setFStatus} options={[{ value: "all", label: "Any reply status" }, ...Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label }))]} />
          <SimpleSelect id="f-sent" value={fSent} onChange={setFSent} options={[{ value: "all", label: "Any sentiment" }, { value: "positive", label: "Positive" }, { value: "neutral", label: "Neutral" }, { value: "negative", label: "Negative" }]} />
          <SimpleSelect id="f-rating" value={fRating} onChange={setFRating} options={[{ value: "all", label: "Any rating" }, ...[5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: `${n} stars` }))]} />
          <SimpleSelect id="f-source" value={fSource} onChange={setFSource} className="lg:col-span-2" options={[{ value: "all", label: "Any source" }, ...sources]} />
          <SimpleSelect id="f-staff" value={fStaff} onChange={setFStaff} className="lg:col-span-2" options={[{ value: "all", label: "Any staff" }, ...team.filter((t) => t.name).map((t) => ({ value: t.name, label: t.name }))]} />
          <div className="grid min-w-0 grid-cols-1 gap-2 sm:col-span-2 sm:grid-cols-2 lg:col-span-2">
            <Input type="date" className="w-full min-w-0" aria-label="From date" value={from} onChange={(e) => setFrom(e.target.value)} />
            <Input type="date" className="w-full min-w-0" aria-label="To date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        </div>

        {rowsError ? (
          <div role="alert" className="space-y-2 py-4 text-sm text-destructive">
            <p>Reviews could not be loaded.</p>
            <Button size="sm" variant="outline" onClick={() => void refetchRows()}>Retry</Button>
          </div>
        ) : filtered.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">{rows.length ? "No reviews match these filters." : "No reviews yet. Add your latest Google reviews to start replying."}</p>
        ) : (
          <ul className="grid gap-2">
            {filtered.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => setOpenId(r.id)} className="w-full rounded-xl border border-border bg-secondary/30 p-3 text-left transition-colors hover:border-primary/50">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <Stars n={r.rating} />
                    <span className="font-medium">{r.reviewer_name || "Customer"}</span>
                    <span className="text-xs text-muted-foreground">{r.review_date} · {platformLabel(r.source, platformRows)}</span>
                    <Badge variant={r.reply_status === "unanswered" ? "destructive" : "secondary"} className="sm:ml-auto">{statusLabel(r)}</Badge>
                    {(r.escalated || needsEscalation(r.rating, r.review_text)) && <Badge variant="destructive"><AlertTriangle className="mr-1 size-3" />Needs attention</Badge>}
                  </div>
                  <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{r.review_text || "(rating only)"}</p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <AddReviewDialog open={adding} onOpenChange={setAdding} businessId={businessId} team={team} services={services} sources={sources} onSaved={() => qc.invalidateQueries({ queryKey: key })} />
      {open && <ReplyDialog review={open} onClose={() => setOpenId(null)} onChanged={() => { void qc.invalidateQueries({ queryKey: key }); void qc.invalidateQueries({ queryKey: ["reply-history-count", businessId] }); }} />}
    </div>
  );
}

const EMPTY_REPLY_SETTINGS = { brand_voice: "", response_instructions: "", response_signature: "" };
function ReplySettings({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ["reply-settings", businessId],
    queryFn: async () => {
      const { data, error } = await supabase.from("business_review_settings").select("brand_voice, response_instructions, response_signature").eq("business_id", businessId).maybeSingle();
      if (error) throw error;
      return data ?? EMPTY_REPLY_SETTINGS;
    },
  });
  const [f, setF, markSaved] = useSavedDraft(businessId, EMPTY_REPLY_SETTINGS, data);
  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("business_review_settings").upsert({ business_id: businessId, ...f }, { onConflict: "business_id" });
      if (error) throw error;
    },
    onSuccess: () => {
      markSaved(f);
      void qc.invalidateQueries({ queryKey: ["reply-settings", businessId] });
      void qc.invalidateQueries({ queryKey: ["ai-settings", businessId] });
      void qc.invalidateQueries({ queryKey: ["setup-ai-guidance", businessId] });
      emitLiveSync({ businessId, domains: ["ai"] });
      toast.success("Reply settings saved");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Couldn't save"),
  });
  if (error) return <div role="alert"><p className="text-destructive">Reply settings could not be loaded.</p><Button variant="outline" onClick={() => void refetch()}>Retry</Button></div>;
  if (isLoading) return <p className="text-muted-foreground">Loading reply settings…</p>;
  return (
    <details className="group rounded-xl border border-border bg-card p-4 sm:p-5">
      <summary className="flex cursor-pointer list-none items-center gap-2 font-semibold text-foreground [&::-webkit-details-marker]:hidden">
        <ChevronDown className="size-4 shrink-0 -rotate-90 text-muted-foreground transition-transform duration-150 group-open:rotate-0" aria-hidden />
        <span>Reply style for this business</span>
      </summary>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="rs-voice">Brand voice</Label>
          <Input id="rs-voice" maxLength={300} placeholder="e.g. warm, family-run, simple English" value={f.brand_voice} onChange={(e) => setF({ ...f, brand_voice: e.target.value })} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="rs-sign">Sign-off (optional)</Label>
          <Input id="rs-sign" maxLength={120} placeholder="e.g. — Team Annapurna" value={f.response_signature} onChange={(e) => setF({ ...f, response_signature: e.target.value })} />
        </div>
        <div className="grid gap-1.5 md:col-span-2">
          <Label htmlFor="rs-ins">Instructions for replies</Label>
          <Textarea id="rs-ins" rows={3} maxLength={2000} placeholder="e.g. For complaints, ask them to call the manager. Never offer discounts." value={f.response_instructions} onChange={(e) => setF({ ...f, response_instructions: e.target.value })} />
        </div>
        <Button variant="glass" className="justify-self-start" disabled={save.isPending} onClick={() => save.mutate()}><Save /> Save reply style</Button>
      </div>
    </details>
  );
}

function AddReviewDialog({ open, onOpenChange, businessId, team, services, onSaved, sources }: { sources: { value: string; label: string }[]; open: boolean; onOpenChange: (o: boolean) => void; businessId: string; team: Named[]; services: Named[]; onSaved: () => void }) {
  const blank = { source: "google", reviewer_name: "", rating: 5, review_text: "", review_language: "", review_date: new Date().toISOString().slice(0, 10), staff_mentioned: "", service_mentioned: "" };
  const [f, setF] = useState(blank);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setF({ ...blank, review_date: new Date().toISOString().slice(0, 10) }); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save() {
    if (!f.review_text.trim()) {
      toast.error("Enter the review text.");
      return;
    }
    setBusy(true);
    const { data: u } = await supabase.auth.getUser();
    const { error } = await supabase.from("review_inbox").insert({
      business_id: businessId,
      ...f,
      reviewer_name: f.reviewer_name.trim(),
      review_text: f.review_text.trim(),
      escalated: needsEscalation(f.rating, f.review_text),
      created_by: u.user?.id ?? null,
    });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Review added");
    onSaved();
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass max-h-[90dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add a review</DialogTitle>
          <DialogDescription>Copy a real review exactly as the customer wrote it.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
            <SimpleSelect id="ar-source" label="Where" value={f.source} onChange={(v) => setF({ ...f, source: v })} options={sources} />
            <div className="grid min-w-0 gap-1.5">
              <Label htmlFor="ar-date">Review date</Label>
              <Input id="ar-date" type="date" value={f.review_date} onChange={(e) => setF({ ...f, review_date: e.target.value })} />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="ar-name">Reviewer name</Label>
            <Input id="ar-name" maxLength={120} value={f.reviewer_name} onChange={(e) => setF({ ...f, reviewer_name: e.target.value })} />
          </div>
          <div className="grid gap-1.5">
            <span className="text-sm font-medium">Rating</span>
            <div className="flex max-w-full flex-wrap items-center gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" className="rounded-md p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`${n} stars`} aria-pressed={f.rating === n} onClick={() => setF({ ...f, rating: n })}>
                  <Star className={n <= f.rating ? "size-6 shrink-0 fill-star text-star sm:size-7" : "size-6 shrink-0 text-muted-foreground/40 sm:size-7"} />
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="ar-text">Review text</Label>
            <Textarea id="ar-text" rows={5} maxLength={5000} value={f.review_text} onChange={(e) => setF({ ...f, review_text: e.target.value })} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <SimpleSelect id="ar-staff" label="Staff mentioned" value={f.staff_mentioned || "__none"} onChange={(v) => setF({ ...f, staff_mentioned: v === "__none" ? "" : v })} options={[{ value: "__none", label: "None" }, ...team.filter((t) => t.name).map((t) => ({ value: t.name, label: t.name }))]} />
            <SimpleSelect id="ar-svc" label="Service / product" value={f.service_mentioned || "__none"} onChange={(v) => setF({ ...f, service_mentioned: v === "__none" ? "" : v })} options={[{ value: "__none", label: "Not specific" }, ...services.filter((s) => s.name).map((s) => ({ value: s.name, label: s.name }))]} />
          </div>
          <Button variant="hero" disabled={busy} onClick={save}>{busy ? <Loader2 className="animate-spin" /> : <Save />} Save review</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ReplyDialog({ review, onClose, onChanged }: { review: Review; onClose: () => void; onChanged: () => void }) {
  const gen = useServerFn(generateReviewReply);
  const [tone, setTone] = useState<ResponseTone>(review.rating <= 2 ? "empathetic" : "warm");
  const [length, setLength] = useState<ResponseLength>("short");
  const [language, setLanguage] = useState("match");
  const [text, setText] = useState(review.reply_text);
  const [alts, setAlts] = useState<string[]>([]);
  const [busy, setBusy] = useState<ResponseAction | null>(null);
  const [notes, setNotes] = useState(review.notes);
  const [escalated, setEscalated] = useState(review.escalated);
  const sensitive = needsEscalation(review.rating, review.review_text);

  useEffect(() => {
    setTone(review.rating <= 2 ? "empathetic" : "warm");
    setLength("short");
    setLanguage("match");
    setText(review.reply_text);
    setAlts([]);
    setNotes(review.notes);
    setEscalated(review.escalated);
  }, [review.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const history = useQuery({
    queryKey: ["reply-history", review.id],
    queryFn: async () => {
      const { data, error } = await supabase.from("review_response_history").select("id, kind, response_text, tone, language, created_at").eq("review_id", review.id).order("created_at", { ascending: false }).limit(30);
      if (error) throw error;
      return data ?? [];
    },
  });

  const live = useLiveStream("/api/ai/review-reply-stream");
  const { prefs: livePrefs } = useLivePrefs();
  const [liveOn, setLiveOn] = useState(true);
  const [showLive, setShowLive] = useState(false);
  const [lastAction, setLastAction] = useState<ResponseAction | null>(null);

  const generatingRef = useRef(false);
  const stoppedRef = useRef(false);
  async function run(action: ResponseAction) {
    if (generatingRef.current) return;
    generatingRef.current = true;
    stoppedRef.current = false;
    setBusy(action);
    // Live writing streams single replies; three alternatives come back together.
    if (liveOn && action !== "alternatives") {
      setShowLive(true); setAlts([]); setLastAction(action);
      const r = await live.start({ reviewId: review.id, tone, length, language, action, currentText: text });
      if (r) { setText(r.text); setShowLive(false); void history.refetch(); onChanged(); }
      else if (!stoppedRef.current) { toast.error("Couldn't write a reply — see the error below or retry."); }
      generatingRef.current = false;
      setBusy(null);
      return;
    }
    try {
      const r = await gen({ data: { reviewId: review.id, tone, length, language: language as "match", action, currentText: text } });
      if (action === "alternatives") setAlts(r.replies);
      else { setText(r.replies[0] ?? ""); setAlts([]); }
      void history.refetch();
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't write a reply");
    } finally {
      generatingRef.current = false;
      setBusy(null);
    }
  }

  async function update(status: "draft" | "approved" | "posted"): Promise<boolean> {
    if (!text.trim()) { toast.error("Write or generate a reply first."); return false; }
    const { data: u } = await supabase.auth.getUser();
    const now = new Date().toISOString();
    const patch: Partial<Review> = { reply_text: text.trim(), reply_status: status, notes, escalated };
    if (status === "approved") { patch.approved_at = now; patch.approved_by = u.user?.id ?? null; }
    if (status === "posted") { patch.posted_at = now; patch.published_via = "manual"; if (!review.approved_at) { patch.approved_at = now; patch.approved_by = u.user?.id ?? null; } }
    const { error } = await supabase.from("review_inbox").update(patch).eq("id", review.id).eq("business_id", review.business_id);
    if (error) { toast.error(error.message); return false; }
    const kind = status === "draft" ? "edited" : status;
    const { error: historyError } = await supabase.from("review_response_history").insert({ review_id: review.id, business_id: review.business_id, kind, response_text: text.trim(), tone, length, language, created_by: u.user?.id ?? null });
    if (historyError) toast.error(`Reply saved, but history could not be recorded: ${historyError.message}`);
    else toast.success(status === "draft" ? "Draft saved" : status === "approved" ? "Reply approved" : "Marked as posted");
    onChanged();
    void history.refetch();
    return true;
  }

  const publish = useServerFn(publishGoogleReply);
  const removeReply = useServerFn(deleteGoogleReply);
  const googleStatusFn = useServerFn(getGoogleStatus);
  const googleStatusQ = useQuery({
    queryKey: ["google-status", review.business_id],
    queryFn: () => googleStatusFn({ data: { businessId: review.business_id } }),
  });
  const [publishing, setPublishing] = useState(false);
  const [removingGoogle, setRemovingGoogle] = useState(false);
  const fromGoogle = review.source === "google" && !!review.external_id;
  const googleLinked = Boolean(googleStatusQ.data?.configured && googleStatusQ.data?.linked && !googleStatusQ.data?.expired);
  const canPublishOnGoogle = fromGoogle && googleLinked;
  const canDeleteOnGoogle = canPublishOnGoogle && review.reply_status === "posted" && review.published_via === "google";
  async function deleteReplyOnGoogle() {
    if (!window.confirm("Remove this reply from your Google Business Profile? You can write a new reply afterwards.")) return;
    setRemovingGoogle(true);
    try {
      await removeReply({ data: { reviewId: review.id } });
      setText("");
      toast.success("Reply removed from Google");
      onChanged();
      void history.refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't remove reply from Google");
      onChanged();
    } finally {
      setRemovingGoogle(false);
    }
  }
  async function publishNow() {
    if (!text.trim()) { toast.error("Write or generate a reply first."); return; }
    const bad = canPublishToGoogle({ ...review, reply_text: text, reply_status: "approved" });
    if (bad) { toast.error(bad); return; }
    if (!window.confirm(`Publish this reply on Google?\n\n${text.trim()}`)) return;
    if (text.trim() !== review.reply_text.trim() || (review.reply_status !== "approved" && review.reply_status !== "posted")) {
      if (!(await update("approved"))) return;
    }
    setPublishing(true);
    try {
      await publish({ data: { reviewId: review.id } });
      toast.success("Reply published on Google");
      onChanged();
      void history.refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't publish");
      onChanged();
    } finally { setPublishing(false); }
  }

  async function remove() {
    if (!window.confirm("Delete this review and its reply history?")) return;
    const { error } = await supabase.from("review_inbox").delete().eq("id", review.id).eq("business_id", review.business_id);
    if (error) { toast.error(error.message); return; }
    onChanged();
    onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="glass max-h-[90dvh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2 break-words"><MessageSquareReply className="size-5 shrink-0" /> Reply to {review.reviewer_name || "customer"}</DialogTitle>
          <DialogDescription>AI suggests; you edit and approve. Nothing is posted without your click.</DialogDescription>
        </DialogHeader>

        <div className="min-w-0 rounded-xl border border-border bg-secondary/30 p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2"><Stars n={review.rating} /><span className="min-w-0 break-words text-xs text-muted-foreground">{review.review_date} · {platformLabel(review.source)}{review.staff_mentioned ? ` · staff: ${review.staff_mentioned}` : ""}{review.service_mentioned ? ` · ${review.service_mentioned}` : ""}</span></div>
          <p className="mt-2 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{review.review_text || "(rating only)"}</p>
        </div>
        {sensitive && (
          <p className="flex items-start gap-2 rounded-xl bg-destructive/15 p-3 text-sm text-destructive">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" /> This review needs a careful, human-checked reply. Talk to the customer privately before posting anything.
          </p>
        )}
        <ul className="grid gap-1 text-xs text-muted-foreground">
          {responseGuidance(review.rating).map((g) => <li key={g}>• {g}</li>)}
        </ul>

        <div className="grid gap-3 sm:grid-cols-3">
          <SimpleSelect id="rp-tone" label="Tone" value={tone} onChange={(v) => setTone(v as ResponseTone)} options={RESPONSE_TONES.map((t) => ({ value: t.id, label: t.label }))} />
          <SimpleSelect id="rp-length" label="Length" value={length} onChange={(v) => setLength(v as ResponseLength)} options={RESPONSE_LENGTHS.map((l) => ({ value: l.id, label: l.label }))} />
          <SimpleSelect id="rp-lang" label="Language" value={language} onChange={setLanguage} options={[{ value: "match", label: "Same as the review" }, ...REVIEW_LANGUAGES.map((l) => ({ value: l, label: languageLabel(l) }))]} />
        </div>
        <div className="flex flex-wrap gap-2">
          {RESPONSE_ACTIONS.map((a) => (
            <Button key={a.id} variant={a.id === "generate" ? "hero" : "glass"} size="sm" disabled={!!busy || (a.id !== "generate" && a.id !== "alternatives" && !text.trim())} onClick={() => run(a.id)}>
              {busy === a.id ? <Loader2 className="animate-spin" /> : a.id === "generate" ? <Sparkles /> : null} {a.label}
            </Button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-2">Live writing <Switch className="shrink-0" checked={liveOn} onCheckedChange={setLiveOn} disabled={live.running} /></label>
          <LiveWritingSettings prefs={livePrefs} />
        </div>

        {showLive && (
          <div className="grid gap-2">
            <LiveWriter text={live.text} status={live.status} error={live.error} onStop={() => { stoppedRef.current = true; live.stop(); }} {...(lastAction && !busy ? { onRetry: () => void run(lastAction) } : {})} prefs={livePrefs} context="reply" />
            {!live.running && live.text && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="glass" onClick={() => { setText(live.text); setShowLive(false); }}>Use the text received so far</Button>
                <Button size="sm" variant="ghost" onClick={() => setShowLive(false)}>Dismiss</Button>
              </div>
            )}
            {!live.running && !live.text && <Button size="sm" variant="ghost" className="justify-self-start" onClick={() => setShowLive(false)}>Dismiss</Button>}
          </div>
        )}

        {alts.length > 0 && (
          <div className="grid gap-2">
            <p className="text-sm font-medium">Pick one</p>
            {alts.map((a, i) => (
              <button key={i} type="button" dir={isRtlLanguage(language) ? "rtl" : "auto"} onClick={() => { setText(a); setAlts([]); }} className="rounded-xl border border-border p-3 text-left text-sm hover:border-primary/60">{a}</button>
            ))}
          </div>
        )}

        <div className="grid gap-1.5">
          <Label htmlFor="rp-text">Reply</Label>
          <Textarea id="rp-text" dir={isRtlLanguage(language) ? "rtl" : "auto"} rows={6} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} />
          <p className="text-xs text-muted-foreground">{text.length}/4000</p>
        </div>

        <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <div className="grid gap-1.5">
            <Label htmlFor="rp-notes">Private notes</Label>
            <Input id="rp-notes" maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Called the customer on 12 Nov" />
          </div>
          <label className="flex h-9 min-h-9 items-center gap-2 self-end rounded-xl border border-border px-3 text-sm">Escalate <Switch className="shrink-0" checked={escalated} onCheckedChange={setEscalated} /></label>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="glass" disabled={Boolean(busy) || publishing || removingGoogle} onClick={() => update("draft")}><Save /> Save draft</Button>
          <Button variant="glass" disabled={Boolean(busy) || publishing || removingGoogle} onClick={() => update("approved")}><Check /> Approve</Button>
          <Button variant="glass" disabled={!text.trim()} onClick={async () => (await copyText(text.trim())) ? toast.success("Copied") : toast.error("Couldn't copy")}><Copy /> Copy</Button>
          <Button asChild variant="glass"><a href="https://business.google.com/reviews" target="_blank" rel="noreferrer"><ExternalLink /> Open Google reviews</a></Button>
          {canPublishOnGoogle && <Button variant="hero" disabled={publishing || removingGoogle || Boolean(busy)} onClick={publishNow}>{publishing ? <Loader2 className="animate-spin" /> : <ExternalLink />} {review.published_via === "google" && review.reply_status === "posted" ? "Update on Google" : "Publish on Google"}</Button>}
          {canDeleteOnGoogle && <Button variant="outline" disabled={publishing || removingGoogle || Boolean(busy)} onClick={() => void deleteReplyOnGoogle()}>{removingGoogle ? <Loader2 className="animate-spin" /> : <Trash2 />} Remove on Google</Button>}
          <Button variant={canPublishOnGoogle ? "glass" : "hero"} disabled={Boolean(busy) || publishing || removingGoogle} onClick={() => update("posted")}><Check /> I posted it</Button>
          <Button variant="ghost" className="text-destructive sm:ml-auto" onClick={remove}><Trash2 /> Delete</Button>
        </div>
        {fromGoogle && googleStatusQ.data?.configured && !googleLinked && !googleStatusQ.data?.isAdmin && (
          <p className="text-xs text-muted-foreground">
            <Link to="/api-center" search={{ tab: "accounts", business: review.business_id }} className="font-medium text-primary underline underline-offset-2">
              {googleStatusQ.data.expired ? "Reconnect your Google account" : googleStatusQ.data.connected ? "Choose your Google location" : "Connect your Google account"}
            </Link>{" "}
            to publish this reply directly on Google.
          </p>
        )}
        {review.publish_error && <p className="rounded-lg bg-destructive/15 p-2 text-xs text-destructive">Last publish attempt failed: {review.publish_error}</p>}
        {googleStatusQ.isError && <p role="alert" className="text-xs text-destructive">Couldn't check Google connection status.</p>}
        <p className="text-xs text-muted-foreground">{canPublishOnGoogle ? "This review was synced from Google: “Publish on Google” posts or updates your reply there and records it." : "“I posted it” is recorded as marked by you — automatic Google publishing isn't connected right now, so ReviewGeniePro can't post or confirm it."}</p>

        <details className="rounded-xl border border-border p-3">
          <summary className="cursor-pointer text-sm font-medium">Reply history ({history.data?.length ?? 0})</summary>
          {history.isError ? (
            <div className="mt-2 flex items-center gap-2 text-xs text-destructive">
              <span>Couldn't load reply history.</span>
              <Button size="sm" variant="outline" onClick={() => void history.refetch()}>Retry</Button>
            </div>
          ) : (
            <ul className="mt-2 grid gap-2 text-sm">
              {(history.data ?? []).map((h) => (
                <li key={h.id} className="rounded-lg bg-secondary/30 p-2">
                  <p className="text-xs text-muted-foreground">{new Date(h.created_at).toLocaleString()} · {h.kind} · {h.tone} · {h.language === "match" ? "Same as the review" : languageLabel(h.language)}</p>
                  <p className="mt-1 whitespace-pre-wrap break-words [overflow-wrap:anywhere]" dir="auto">{h.response_text}</p>
                </li>
              ))}
            </ul>
          )}
        </details>
      </DialogContent>
    </Dialog>
  );
}
