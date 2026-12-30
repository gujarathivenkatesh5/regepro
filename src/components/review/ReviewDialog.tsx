import { useEffect, useRef, useState } from "react";
import { isRtlLanguage, languageLabel } from "@/lib/language-script";
import { countWords } from "@/lib/review-quality";
import { Check, Copy, Eraser, ExternalLink, Globe, Loader2, RefreshCw, RotateCcw, Sparkles, Star, Wand2, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ReviewOptions, type WriterOptions } from "@/components/review/ReviewOptions";
import { useLiveStream } from "@/hooks/use-live-stream";
import { AiThinking } from "@/components/ai/AiThinking";
import { copyText, copyTextNow } from "@/components/review/copy-text";
import type { ReviewTrackingEvent } from "@/lib/review-tracking";
import { captureReviewProgress } from "@/lib/review-tracking";
import type { SharePlatform } from "@/lib/review-platforms";
import type { ReviewSettings } from "@/lib/review-rules";
import { useServerFn } from "@tanstack/react-start";
import { getReviewGeneration } from "@/lib/review-job.functions";
import { committedStreamReview, customerReviewNotice, REVIEW_MISSING_READS, REVIEW_RECOVERY_NOTICE } from "@/lib/review-job";
import { REFINE_ACTIONS, type RefineAction } from "@/lib/growth-prompts";

export type GeneratedReview = { canRetry?: boolean; notice?: string; review: string; draftId: string | null; token: string | null; partial?: boolean; cancelled?: boolean };
export type ReviewStreamRequest = { id: string; input: { businessId: string; requestKey: string } & Record<string, unknown> };

const MAX_REVIEW_CHARS = 4000;

export function ReviewDialog({
  open,
  onOpenChange,
  data,
  streamRequest,
  onStreamFinish,
  loading,
  error,
  rating,
  options,
  onOptionsChange,
  onRegenerate,
  platforms,
  onTrack,
  settings,
  onRefine,
  showLanguageChoice = false,
}: {
  settings?: ReviewSettings;
  showLanguageChoice?: boolean;
  onRefine?: (text: string, action: RefineAction) => Promise<string>;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  data: GeneratedReview | null;
  streamRequest: ReviewStreamRequest | null;
  onStreamFinish: (id: string, result: GeneratedReview | null, error: string | null) => void;
  loading: boolean;
  error: string | null;
  rating: number;
  options: WriterOptions;
  onOptionsChange: (o: WriterOptions) => void;
  onRegenerate: () => void;
  /** Where this business's customers may post, already resolved on the server for this business only. */
  platforms: SharePlatform[];
  onTrack: (event: ReviewTrackingEvent, platform?: SharePlatform, finalText?: string) => Promise<void>;
}) {
  const [text, setText] = useState("");
  const [copied, setCopied] = useState(false);
  const [platformId, setPlatformId] = useState("");
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const [returned, setReturned] = useState<Record<string, boolean>>({});
  const [trackingError, setTrackingError] = useState(false);
  const failedWrites = useRef<(() => Promise<void>)[]>([]);
  const writes = useRef(Promise.resolve());
  const trackingRef = useRef(onTrack);
  trackingRef.current = onTrack;
  const returnTarget = useRef<{ platform: SharePlatform; away: boolean } | null>(null);
  const [handoff, setHandoff] = useState<{ id: string; copied: boolean; opened: boolean } | null>(null);
  const handoffRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [refining, setRefining] = useState<RefineAction | null>(null);
  const [typingTarget, setTypingTarget] = useState<string | null>(null);
  const [shown, setShown] = useState(0);
  const live = useLiveStream("/api/public/review-stream", { authenticated: false, keepPartial: true });
  const checkJob = useServerFn(getReviewGeneration);
  const starts = useRef(new Map<string, Promise<GeneratedReview | null>>());
  const streamFinishRef = useRef(onStreamFinish);
  const previewRef = useRef<HTMLDivElement>(null);
  const userScrolledUp = useRef(false);
  // Live text is revealed smoothly as it really arrives; providers often send a short review in one or two pieces.
  const [liveShown, setLiveShown] = useState(0);
  const liveShownRef = useRef(0);
  const liveTextRef = useRef("");
  const reduceMotion = useRef(false);
  const revealFrom = useRef<{ review: string; from: number } | null>(null);

  useEffect(() => { reduceMotion.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches; }, []);
  useEffect(() => {
    liveTextRef.current = live.text;
    const received = live.text.length;
    if (liveShown > received) { liveShownRef.current = 0; setLiveShown(0); return; }
    if (liveShown === received) return;
    if (reduceMotion.current) { liveShownRef.current = received; setLiveShown(received); return; }
    const id = setTimeout(() => {
      const next = Math.min(received, liveShown + Math.max(2, Math.ceil((received - liveShown) / 40)));
      liveShownRef.current = next;
      setLiveShown(next);
    }, 20);
    return () => clearTimeout(id);
  }, [live.text, liveShown]);

  useEffect(() => { streamFinishRef.current = onStreamFinish; }, [onStreamFinish]);

  useEffect(() => {
    const request = streamRequest;
    if (!request) return;
    let active = true;
    let promise = starts.current.get(request.id);
    if (!promise) {
      promise = (async () => {
        const streamed = await live.start(request.input);
        const saved = committedStreamReview(streamed);
        if (saved) return saved;
        // Only interrupted streams need recovery reads; never replay inference.
        const released = (reason: string | null | undefined): GeneratedReview => {
          const notice = customerReviewNotice(reason);
          return { review: "", draftId: null, token: null, canRetry: true, ...(notice ? { notice } : {}) };
        };
        let missing = 0;
        for (let attempt = 0; attempt < 15; attempt++) {
          try {
            const job = await checkJob({ data: { businessId: request.input.businessId, requestId: request.id } });
            if (job.result) return { review: job.result.generated_review, draftId: job.result.review_id, token: job.result.token, canRetry: true };
            // A confirmed failure ends the wait at once instead of polling for a review that cannot arrive.
            if (job.status === "failed") return released(job.error);
            // The server never recorded this request, so nothing was started.
            if (job.status === "not_found") { if (++missing >= REVIEW_MISSING_READS) return released(streamed?.error); }
            else missing = 0;
            // Unknown outcomes get the same read-only reconciliation as running requests.
          } catch { /* Status reads may be retried; inference is never replayed. */ }
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
        return { review: streamed?.text ?? "", draftId: null, token: null, partial: true, canRetry: false, notice: REVIEW_RECOVERY_NOTICE };
      })();
      starts.current.set(request.id, promise);
    }
    void promise
      .then((result) => {
        if (!active) return;
        if (result?.draftId && result.review && !reduceMotion.current) {
          const from = Math.min(liveShownRef.current, result.review.length);
          // Continue the live reveal from where it was; restart only if the saved text differs from what streamed.
          revealFrom.current = { review: result.review, from: result.review.startsWith(liveTextRef.current.slice(0, from)) ? from : 0 };
        }
        streamFinishRef.current(request.id, result, result?.draftId ? null : result?.notice ? result.notice : result?.canRetry
          ? "The review writer was busy and no review was written. Please try again."
          : "Checking the original request is required before writing another review.");
      })
      .catch(() => {
        if (!active) return;
        streamFinishRef.current(request.id, null, "The review writer ran into an error. Please try again.");
      });
    // StrictMode re-subscribes to the same promise; it must not abort/restart inference.
    return () => { active = false; };
  }, [streamRequest, live.start, checkJob]);

  // A rewritten draft arrives in one piece, so it is shown at once: no simulated typing or artificial delay.
  const startTyping = (full: string) => {
    setText(full);
    userScrolledUp.current = false;
    setTypingTarget(null);
    setShown(full.length);
  };

  const isTyping = typingTarget !== null && shown < typingTarget.length;

  useEffect(() => {
    if (!isTyping || !typingTarget) return;
    const prevChar = shown > 0 ? typingTarget[shown - 1] : "";
    const pauseMs = prevChar === "." || prevChar === "!" || prevChar === "?" ? 95 : prevChar === "," ? 45 : 18;
    const step = Math.max(2, Math.ceil(typingTarget.length / 90));
    const id = setTimeout(() => {
      setShown((s) => {
        const next = Math.min(typingTarget.length, s + step);
        if (next >= typingTarget.length) setTypingTarget(null);
        return next;
      });
    }, pauseMs);
    return () => clearTimeout(id);
  }, [isTyping, shown, typingTarget]);

  useEffect(() => {
    const el = previewRef.current;
    if (isTyping && el && !userScrolledUp.current) el.scrollTop = el.scrollHeight;
  }, [isTyping, shown]);

  async function runRefine(action: RefineAction) {
    if (!onRefine || !text.trim() || refining) return;
    setRefining(action);
    try {
      const out = await onRefine(text.trim(), action);
      if (out) {
        startTyping(out);
        setCopied(false);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't rewrite it. Please try again.");
    } finally {
      setRefining(null);
    }
  }

  useEffect(() => {
    setCopied(false);
    if (data) {
      const reveal = revealFrom.current;
      revealFrom.current = null;
      setText(data.review);
      userScrolledUp.current = false;
      if (reveal && reveal.review === data.review && reveal.from < data.review.length) {
        setShown(reveal.from);
        setTypingTarget(data.review);
      } else {
        setShown(data.review.length);
        setTypingTarget(null);
      }
    }
  }, [data]);

  const edited = !!data && text !== data.review;
  const wordCount = countWords(text);
  const textDir = isRtlLanguage(options.language) ? "rtl" : "auto";
  const platform = platforms.find((p) => p.id === platformId) ?? platforms[0] ?? null;

  function record(event: ReviewTrackingEvent, target?: SharePlatform, finalText?: string) {
    const save = captureReviewProgress(trackingRef.current, event, target, finalText);
    writes.current = writes.current.then(async () => {
      try { await save(); }
      catch {
        try { await save(); }
        catch { failedWrites.current.push(save); setTrackingError(true); }
      }
    });
  }

  useEffect(() => {
    if (open && data?.draftId && platform) record("review_selected", platform);
  }, [open, data?.draftId, platform?.id]); // Tracking is deduplicated in the database.

  useEffect(() => {
    setConfirmed({}); setReturned({}); setHandoff(null); setTrackingError(false); returnTarget.current = null;
  }, [data?.draftId]);

  useEffect(() => {
    const leave = () => { if (returnTarget.current) returnTarget.current.away = true; };
    const back = () => {
      const target = returnTarget.current;
      if (document.visibilityState !== "visible" || !target?.away) return;
      target.away = false;
      record("review_returned", target.platform);
      setReturned(r => ({ ...r, [target.platform.id]: true }));
    };
    const visibility = () => document.visibilityState === "hidden" ? leave() : back();
    window.addEventListener("blur", leave); window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", visibility);
    return () => { window.removeEventListener("blur", leave); window.removeEventListener("focus", back); document.removeEventListener("visibilitychange", visibility); };
  }, []);

  useEffect(() => {
    if (handoff && platform && handoff.id === platform.id) {
      record("review_instructions", platform);
      handoffRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [handoff?.id, platform?.id]);

  // An edit or a different platform makes the last copy stale, so the confirmation is withdrawn.
  useEffect(() => { setHandoff(null); setCopied(false); }, [text, platformId]);

  async function copyOnly() {
    if (!text.trim()) return;
    const ok = await copyText(text);
    if (!ok) {
      record("review_copy_failed", platform ?? undefined);
      toast.error("Couldn't copy automatically. Press and hold the text to copy it.");
      return;
    }
    setCopied(true);
    toast.success("Copied");
    record("review_copied", platform ?? undefined, text.trim());
  }

  /** Copies the text as it is now and opens the chosen platform, both inside the customer's own tap. */
  function copyAndGo() {
    const finalText = text.trim();
    if (!finalText || !platform) return;
    const target = platform;
    if (!copyTextNow(text, contentRef.current)) {
      // Nothing opens by itself after a wait; the customer continues with the link shown below.
      void copyText(text).then((ok) => {
        setCopied(ok);
        setHandoff({ id: target.id, copied: ok, opened: false });
        record(ok ? "review_copied" : "review_copy_failed", target, ok ? finalText : undefined);
      });
      return;
    }
    setCopied(true);
    let opened = false;
    try {
      const tab = window.open(target.url, "_blank", "noopener,noreferrer");
      if (tab) tab.opener = null;
      // Browsers return null whenever "noopener" is in windowFeatures even when the tab opens cleanly.
      opened = true;
    } catch {
      /* the link below still works */
    }
    setHandoff({ id: target.id, copied: true, opened });
    record("review_copied", target, finalText);
    record(opened ? "review_platform_open" : "review_open_failed", target);
    if (opened) returnTarget.current = { platform: target, away: false };
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent ref={contentRef} className="glass flex max-h-[90dvh] w-[calc(100vw-1.25rem)] max-w-lg flex-col gap-0 overflow-hidden overscroll-contain rounded-3xl p-0 sm:w-full">
        <div className="shrink-0 space-y-2.5 border-b border-border/60 px-4 pb-3 pt-4 sm:px-6 sm:pt-5">
          <DialogHeader className="text-left">
            <div className="flex items-start gap-3 pr-7">
              <div className="grid size-10 shrink-0 place-items-center rounded-2xl bg-brand text-primary-foreground shadow-sm" aria-hidden>
                <Sparkles className={loading ? "size-5 animate-pulse motion-reduce:animate-none" : "size-5"} />
              </div>
              <div className="min-w-0 space-y-0.5">
                <DialogTitle className="text-base font-semibold leading-tight sm:text-lg">
                  {loading ? "Crafting your review…" : "Your review draft"}
                </DialogTitle>
                <DialogDescription className="text-xs leading-relaxed">
                  {loading
                    ? "Your draft streams in live — built only from what you picked or said."
                    : "Edit anything you like, then tap the button below to copy & post on your chosen site."}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/60 bg-secondary/25 px-3 py-1.5">
            <div className="flex items-center gap-1" aria-label={`${rating} out of 5 stars`}>
              {[1, 2, 3, 4, 5].map((i) => (
                <Star key={i} className={i <= rating ? "size-4 fill-star text-star" : "size-4 text-muted-foreground/35"} />
              ))}
              <span className="ml-1 text-xs font-semibold text-foreground">{rating}/5</span>
            </div>
            <Badge variant="outline" className="inline-flex items-center gap-1 rounded-full bg-card text-[11px] font-medium">
              <Globe className="size-3 text-primary" aria-hidden />
              <span>{languageLabel(options.language)}</span>
              {!showLanguageChoice && <span className="text-[10px] text-primary">· Auto</span>}
            </Badge>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto overscroll-contain px-4 py-3.5 sm:px-6">
          {loading && (
            <div className="space-y-3 rounded-2xl border border-primary/30 bg-gradient-to-b from-primary/[0.08] via-primary/[0.04] to-card p-4 shadow-xs" aria-live="polite">
              {live.text ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <p className="flex items-center gap-2 text-sm font-medium text-primary">
                      <Sparkles className="size-4 animate-pulse motion-reduce:animate-none" aria-hidden /> {live.status === "generating" || live.status === "waiting" ? "Writing your review live…" : "Finishing your draft…"}
                    </p>
                    <Button type="button" variant="ghost" size="sm" className="min-h-7 rounded-full px-2.5 text-xs" onClick={() => live.stop()}>
                      <X className="size-3.5" /> Stop
                    </Button>
                  </div>
                  <div className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-xl border border-border/70 bg-card/85 px-3.5 py-3 text-sm leading-relaxed" aria-live="polite">
                    {live.text.slice(0, liveShown)}<span className="ml-0.5 inline-block h-4 w-0.5 translate-y-0.5 bg-primary animate-live-caret" aria-hidden />
                  </div>
                </>
              ) : (
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                  <AiThinking context="review" connecting={live.status === "connecting" || live.status === "idle"} />
                  <Button type="button" variant="ghost" size="sm" className="min-h-7 rounded-full px-2.5 text-xs" onClick={() => live.stop()}>
                    <X className="size-3.5" /> Stop
                  </Button>
                </div>
              )}
            </div>
          )}
          {error && !loading && (
            <div className="grid gap-2 rounded-lg bg-destructive/15 p-3 text-sm text-destructive">
              <p>{error}</p>
              <Button variant="glass" size="sm" className="justify-self-start" onClick={onRegenerate}>
                <RefreshCw /> {data?.canRetry === false ? "Check original request" : "Try again"}
              </Button>
            </div>
          )}
          {data && data.review.trim() && (
            <div className="grid gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Label htmlFor="review-draft">{isTyping ? "Writing your review…" : "Your review draft is ready"}</Label>
                  {!isTyping && edited && <Badge variant="secondary" className="text-[11px]">Edited</Badge>}
                  {!isTyping && data.partial && <Badge variant="outline" className="text-[11px]">Partial draft</Badge>}
                  {!isTyping && !data.partial && !edited && text.trim() && (
                    <Badge variant="outline" className="gap-1 border-success/45 bg-success/12 text-[11px] font-medium text-foreground">
                      <Sparkles className="size-3 text-success" aria-hidden />
                      Ready to post
                    </Badge>
                  )}
                </div>
                {isTyping && (
                  <button type="button" className="text-xs text-primary hover:underline" onClick={() => { setShown(text.length); setTypingTarget(null); }}>
                    Show full draft
                  </button>
                )}
              </div>
              {isTyping ? (
                <div
                  ref={previewRef}
                  dir={textDir}
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    userScrolledUp.current = el.scrollHeight - el.scrollTop - el.clientHeight > 24;
                  }}
                  className="min-h-[9rem] max-h-52 overflow-y-auto whitespace-pre-wrap rounded-2xl border border-primary/40 bg-secondary/30 px-3.5 py-2.5 text-sm leading-relaxed"
                  aria-live="polite"
                >
                  {text.slice(0, shown)}
                  <span className="ml-0.5 inline-block h-4 w-0.5 translate-y-0.5 bg-primary animate-live-caret" aria-hidden />
                </div>
              ) : (
                <Textarea
                  id="review-draft"
                  dir={textDir}
                  rows={5}
                  maxLength={MAX_REVIEW_CHARS}
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    setCopied(false);
                  }}
                  className="min-h-[8rem] rounded-2xl border-border/80 bg-card/90 px-3.5 py-2.5 text-[15px] leading-relaxed shadow-xs focus-visible:ring-primary/40"
                />
              )}
              <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                <span>
                  {wordCount} {wordCount === 1 ? "word" : "words"} · {text.length}/{MAX_REVIEW_CHARS} chars
                </span>
                <div className="flex items-center gap-3">
                  {text.trim() && (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
                      onClick={() => { setText(""); setCopied(false); }}
                    >
                      <Eraser className="size-3" /> Clear
                    </button>
                  )}
                  {edited && (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 text-primary hover:underline"
                      onClick={() => setText(data.review)}
                    >
                      <RotateCcw className="size-3" /> Reset to AI draft
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Post review destinations sit right beneath the draft so links are immediately visible. */}
          {data && !loading && platforms.length > 0 && (
            <div className="grid gap-2 rounded-2xl border border-primary/30 bg-primary/[0.04] p-3">
              {platforms.length > 1 ? (
                <fieldset className="grid gap-2">
                  <legend className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <ExternalLink className="size-3.5 text-primary" aria-hidden />
                    Where would you like to post your review?
                  </legend>
                  <div role="radiogroup" aria-label="Review platform" className="grid gap-2 sm:grid-cols-2">
                    {platforms.map((p) => {
                      const on = p.id === platform?.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          onClick={() => setPlatformId(p.id)}
                          className={`grid min-h-11 grid-cols-[auto_minmax(0,1fr)] items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm transition-colors active:scale-[0.98] ${on ? "border-primary bg-card shadow-xs ring-1 ring-primary/30" : "border-border bg-card/60 hover:bg-card"}`}
                        >
                          <span aria-hidden className={`grid size-7 place-items-center rounded-lg text-xs font-bold ${on ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>{p.name.slice(0, 1).toUpperCase()}</span>
                          <span className="min-w-0">
                            <span className="block truncate font-medium">{p.name}</span>
                            <span className="block truncate text-xs text-muted-foreground">{p.branch || p.host}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              ) : platform ? (
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-xl bg-primary text-xs font-bold text-primary-foreground">{platform.name.slice(0, 1).toUpperCase()}</span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">Post on {platform.name}</p>
                      <p className="truncate text-xs text-muted-foreground">{platform.branch || platform.host}</p>
                    </div>
                  </div>
                  <a
                    href={platform.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      record("review_platform_open", platform);
                      returnTarget.current = { platform, away: false };
                      setHandoff({ id: platform.id, copied, opened: true });
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary/35 bg-card px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/10"
                  >
                    Open link <ExternalLink className="size-3" />
                  </a>
                </div>
              ) : null}
              {handoff && platform && handoff.id === platform.id && (
                <div ref={handoffRef} role="status" className="mt-1 grid gap-2 rounded-xl border border-border bg-card p-3 text-sm">
                  <p>
                    {!handoff.copied
                      ? "We couldn't copy the review automatically. Press and hold the text above to copy it, then continue."
                      : handoff.opened
                        ? `Review copied, and ${platform.name} opened in a new tab. Paste it there and submit it yourself. Nothing is posted for you.`
                        : `Review copied. Your browser didn't open ${platform.name}, so tap the button below, then paste and submit it there yourself.`}
                  </p>
                  <Button variant="glass" className="min-h-11" asChild>
                    <a href={platform.url} target="_blank" rel="noopener noreferrer" onClick={() => { record("review_platform_open", platform); returnTarget.current = { platform, away: false }; setHandoff({ ...handoff, opened: true }); }}>
                      <ExternalLink /> {handoff.opened ? `Open ${platform.name} again` : `Continue to ${platform.name}`}
                    </a>
                  </Button>
                  {returned[platform.id] && <p className="text-xs text-muted-foreground">Returned to your review page.</p>}
                  {handoff.opened && (confirmed[platform.id]
                    ? <p className="text-xs font-medium text-success">Submission Confirmed (Customer Reported). We haven't independently verified publication.</p>
                    : <Button variant="glass" onClick={() => { record("review_submission_confirmed", platform); setConfirmed(c => ({ ...c, [platform.id]: true })); }}>I submitted my review on {platform.name}</Button>)}
                  <p className="text-[11px] text-muted-foreground">An open attempt doesn't prove the platform loaded or the review was submitted.</p>
                </div>
              )}
              {platform?.note && <p className="text-[11px] text-muted-foreground">{platform.note}</p>}
            </div>
          )}

          {data && data.review.trim() && !loading && onRefine && (
            <div className="grid gap-2 rounded-2xl border border-border/70 bg-secondary/20 p-3">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Wand2 className="size-3.5 text-primary" aria-hidden /> Quick polish (keeps only your facts)
              </p>
              <div className="flex flex-wrap gap-1.5">
                {REFINE_ACTIONS.map((a) => (
                  <Button
                    key={a.id}
                    type="button"
                    variant="glass"
                    size="sm"
                    className="min-h-8 rounded-full px-3 text-xs"
                    disabled={!!refining || !text.trim()}
                    onClick={() => runRefine(a.id)}
                  >
                    {refining === a.id && <Loader2 className="size-3.5 animate-spin" />}
                    {a.id === "translate" ? `Translate to ${languageLabel(options.language)}` : a.label}
                  </Button>
                ))}
              </div>
            </div>
          )}

          {!loading && (showLanguageChoice || settings?.allowLengthChoice || settings?.allowToneChoice) && (
            <div className="grid gap-2.5 rounded-2xl border border-primary/20 bg-secondary/20 p-3">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Globe className="size-3.5 text-primary" aria-hidden />
                {showLanguageChoice ? "Language, length & tone" : "Length & tone"}
              </p>
              <ReviewOptions
                value={options}
                onChange={onOptionsChange}
                idPrefix="dlg"
                showLanguageChoice={showLanguageChoice}
                {...(settings ? { settings } : {})}
              />
            </div>
          )}

          {trackingError && <div role="alert" className="grid gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm"><p>Your review is safe here, but some progress updates haven't been saved.</p><Button variant="glass" size="sm" onClick={() => { const pending = failedWrites.current.splice(0); setTrackingError(false); for (const save of pending) writes.current = writes.current.then(async () => { try { await save(); } catch { failedWrites.current.push(save); setTrackingError(true); } }); }}>Retry saving progress</Button></div>}
        </div>

        {/* Sticky bottom bar: copy & post CTA is ALWAYS reachable without scrolling. */}
        <div className="shrink-0 border-t border-border/80 bg-card/95 px-4 py-3 backdrop-blur-md shadow-[var(--shadow-card)] sm:px-6">
          <div className="grid gap-2 sm:grid-cols-2">
            {platform ? (
              <Button
                variant="hero"
                size="lg"
                className="h-auto min-h-12 whitespace-normal sm:col-span-2"
                disabled={!data || loading || !text.trim()}
                onClick={copyAndGo}
              >
                {copied && handoff ? <Check /> : <ExternalLink />} Copy &amp; continue to {platform.name}
              </Button>
            ) : (
              <p className="rounded-xl border border-border px-3 py-2 text-xs text-muted-foreground sm:col-span-2">
                This business hasn't added a public review link yet. You can still copy your review.
              </p>
            )}
            <div className="grid grid-cols-2 gap-2 sm:col-span-2">
              <Button variant="glass" className="min-w-0" disabled={!data || loading || !text.trim()} onClick={copyOnly}>
                {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy only"}
              </Button>
              <Button variant="glass" className="min-w-0" disabled={loading} onClick={onRegenerate}>
                <RefreshCw /> {error && data?.canRetry === false ? "Check request" : "Write another"}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
