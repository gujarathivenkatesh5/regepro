import { useEffect, useRef, useState } from "react";
import { Check, Copy, Eraser, ExternalLink, Loader2, RefreshCw, RotateCcw, Sparkles, Star, Wand2, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ReviewOptions, type WriterOptions } from "@/components/review/ReviewOptions";
import { useLiveStream } from "@/hooks/use-live-stream";
import { AiThinking, useElapsed } from "@/components/ai/AiThinking";
import { copyText } from "@/components/review/copy-text";
import type { ReviewDestination, ReviewSettings } from "@/lib/review-rules";
import { REFINE_ACTIONS, type RefineAction } from "@/lib/growth-prompts";

export type GeneratedReview = { review: string; draftId: string | null; token: string | null; partial?: boolean; cancelled?: boolean };
export type ReviewStreamRequest = { id: string; input: unknown };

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
  destination,
  onApprove,
  settings,
  onRefine,
}: {
  settings?: ReviewSettings;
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
  destination: ReviewDestination;
  onApprove: (finalText: string, googleOpened: boolean) => Promise<void>;
}) {
  const [text, setText] = useState("");
  const [copied, setCopied] = useState(false);
  const [refining, setRefining] = useState<RefineAction | null>(null);
  const [typingTarget, setTypingTarget] = useState<string | null>(null);
  const [shown, setShown] = useState(0);
  const live = useLiveStream("/api/public/review-stream", { authenticated: false, keepPartial: true });
  const [streamStartedAt, setStreamStartedAt] = useState<number | null>(null);
  const elapsed = useElapsed(streamStartedAt, live.running || live.status === "idle");
  const streamFinishRef = useRef(onStreamFinish);
  const previewRef = useRef<HTMLDivElement>(null);
  const userScrolledUp = useRef(false);

  useEffect(() => { streamFinishRef.current = onStreamFinish; }, [onStreamFinish]);

  useEffect(() => {
    const request = streamRequest;
    if (!request) return;
    let active = true;
    setStreamStartedAt(Date.now());
    void live.start(request.input).then((result) => {
      if (!active) return;
      if (!result) {
        streamFinishRef.current(request.id, null, "Couldn't finish writing the review. Please try again.");
        return;
      }
      const generated: GeneratedReview = {
        review: result.text,
        draftId: result.draftId ?? null,
        token: result.token ?? null,
        ...(result.partial ? { partial: true } : {}),
        ...(result.cancelled ? { cancelled: true } : {}),
      };
      streamFinishRef.current(request.id, generated, result.error ?? null);
    });
    return () => { active = false; live.stop(); };
  }, [streamRequest, live.start, live.stop]);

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
      setText(data.review);
      setShown(data.review.length);
      setTypingTarget(null);
      userScrolledUp.current = false;
    } else {
      startTyping("");
    }
  }, [data]);

  const edited = !!data && text !== data.review;
  const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;
  const destLabel =
    destination.kind === "maps_search" ? "Copy & find on Google Maps" : "Copy & open Google review";

  async function copyOnly() {
    if (!text.trim()) return;
    const ok = await copyText(text.trim());
    if (!ok) {
      toast.error("Couldn't copy automatically. Press and hold the text to copy it.");
      return;
    }
    setCopied(true);
    toast.success("Copied");
    void onApprove(text.trim(), false);
  }

  async function copyAndGo() {
    if (!text.trim()) return;
    const ok = await copyText(text.trim());
    if (!ok) {
      toast.error("Couldn't copy automatically. Press and hold the text to copy it, then post on Google.");
      return;
    }
    setCopied(true);
    await onApprove(text.trim(), true);
    window.location.href = destination.url;
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && loading) live.stop(); onOpenChange(next); }}>
      <DialogContent className="glass max-h-[92vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{loading ? "Writing your draft…" : "Your review draft"}</DialogTitle>
          <DialogDescription>
            {loading
              ? "This takes a few seconds."
              : "This is your review: read it, change anything that isn't right, then copy it and post it yourself. Nothing is posted for you."}
          </DialogDescription>
        </DialogHeader>

        <div className="flex gap-1" aria-label={`${rating} out of 5 stars`}>
          {[1, 2, 3, 4, 5].map((i) => (
            <Star key={i} className={i <= rating ? "size-5 fill-star text-star" : "size-5 text-muted-foreground/40"} />
          ))}
        </div>

        {loading && (
          <div className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-3.5" aria-live="polite">
            {live.text ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <p className="flex items-center gap-2 text-sm font-medium text-primary">
                    <Sparkles className="size-4" aria-hidden /> {live.status === "generating" || live.status === "waiting" ? "Writing your review live…" : "Finishing your draft…"}
                  </p>
                  <span className="text-xs tabular-nums text-muted-foreground">{(elapsed / 1000).toFixed(1)} s</span>
                  <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => live.stop()}>
                    <X className="size-3.5" /> Stop
                  </Button>
                </div>
                <div className="max-h-52 overflow-y-auto whitespace-pre-wrap rounded-md border border-border bg-secondary/30 px-3 py-2 text-sm leading-relaxed" aria-live="polite">
                  {live.text}<span className="ml-0.5 inline-block h-4 w-0.5 translate-y-0.5 bg-primary animate-live-caret" aria-hidden />
                </div>
              </>
            ) : (
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                <AiThinking context="review" connecting={live.status === "connecting" || live.status === "idle"} elapsedMs={elapsed} />
                <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => live.stop()}>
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
              <RefreshCw /> Try again
            </Button>
          </div>
        )}
        {data && !loading && (
          <div className="grid gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Label htmlFor="review-draft">{isTyping ? "Writing your review…" : "Your review draft is ready"}</Label>
                {!isTyping && edited && <Badge variant="secondary" className="text-[11px]">Edited</Badge>}
                {!isTyping && data.partial && <Badge variant="outline" className="text-[11px]">Partial draft</Badge>}
                {!isTyping && !data.partial && !edited && text.trim() && <Badge variant="outline" className="text-[11px] text-primary">Ready to use</Badge>}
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
                onScroll={(e) => {
                  const el = e.currentTarget;
                  userScrolledUp.current = el.scrollHeight - el.scrollTop - el.clientHeight > 24;
                }}
                className="min-h-[12rem] max-h-60 overflow-y-auto whitespace-pre-wrap rounded-md border border-primary/40 bg-secondary/30 px-3 py-2 text-sm leading-relaxed"
                aria-live="polite"
              >
                {text.slice(0, shown)}
                <span className="ml-0.5 inline-block h-4 w-0.5 translate-y-0.5 bg-primary animate-live-caret" aria-hidden />
              </div>
            ) : (
              <Textarea
                id="review-draft"
                rows={8}
                maxLength={MAX_REVIEW_CHARS}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setCopied(false);
                }}
                className="leading-relaxed"
              />
            )}
            <div className="flex items-center justify-between text-xs text-muted-foreground">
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

        {data && !loading && onRefine && (
          <div className="grid gap-2">
            <p className="flex items-center gap-1.5 text-sm font-medium"><Wand2 className="size-4 text-primary" /> Polish your words (nothing new is added)</p>
            <div className="flex flex-wrap gap-1.5">
              {REFINE_ACTIONS.map((a) => (
                <Button key={a.id} type="button" variant="glass" size="sm" disabled={!!refining || !text.trim()} onClick={() => runRefine(a.id)}>
                  {refining === a.id && <Loader2 className="animate-spin" />}
                  {a.id === "translate" ? `Translate to ${options.language}` : a.label}
                </Button>
              ))}
            </div>
          </div>
        )}

        {!loading && (
          <details className="rounded-xl border border-border p-3">
            <summary className="cursor-pointer text-sm font-medium">Change language, style or length</summary>
            <div className="mt-3">
              <ReviewOptions value={options} onChange={onOptionsChange} idPrefix="dlg" {...(settings ? { settings } : {})} />
            </div>
          </details>
        )}

        <div className="grid gap-2 sm:grid-cols-2">
          <Button
            variant="hero"
            size="lg"
            className="sm:col-span-2"
            disabled={!data || loading || !text.trim()}
            onClick={copyAndGo}
          >
            {copied ? <Check /> : <ExternalLink />} {destLabel}
          </Button>
          <Button variant="glass" disabled={!data || loading || !text.trim()} onClick={copyOnly}>
            <Copy /> Copy only
          </Button>
          <Button variant="glass" disabled={loading} onClick={onRegenerate}>
            <RefreshCw /> Write another
          </Button>
        </div>
        {destination.kind === "maps_search" && (
          <p className="text-xs text-muted-foreground">
            This business hasn't linked its Google review page yet, so we'll open a Google Maps search for it.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
