import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Copy, Loader2, Settings2, Square } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { getLiveWriting, saveLiveWriting } from "@/lib/live-writing.functions";
import { DEFAULT_LIVE_PREFS, effectiveStyle, highlightsFresh, liveStage, LIVE_STATUS_LABEL, LIVE_STYLES, revealStep, type LiveStatus, type LiveWritingPrefs, type ThinkingContext } from "@/lib/live-writing";
import { AiThinking, useElapsed } from "@/components/ai/AiThinking";
import type { LiveRoute } from "@/hooks/use-live-stream";

export function useLivePrefs() {
  const load = useServerFn(getLiveWriting);
  const q = useQuery({ queryKey: ["live-writing-prefs"], queryFn: () => load(), staleTime: 5 * 60_000 });
  return { prefs: q.data?.prefs ?? DEFAULT_LIVE_PREFS, custom: q.data?.custom ?? false };
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const read = () => setReduced(mq.matches || document.documentElement.dataset["motion"] === "reduce");
    read(); mq.addEventListener("change", read);
    const obs = new MutationObserver(read);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-motion"] });
    return () => { mq.removeEventListener("change", read); obs.disconnect(); };
  }, []);
  return reduced;
}

/** Shows genuinely streamed AI text in three stages (thinking → writing live → completed) with the user's chosen reveal style. */
export function LiveWriter({ text, status, route, error, onStop, prefs, context = "general" }: { text: string; status: LiveStatus; route: LiveRoute | null; error: string; onStop: () => void; prefs: LiveWritingPrefs; context?: ThinkingContext }) {
  const reduced = useReducedMotion();
  const style = effectiveStyle(prefs, reduced);
  const [shown, setShown] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const userScrolledUp = useRef(false);
  const running = status === "connecting" || status === "waiting" || status === "generating";
  const stage = liveStage(status, text.length > 0);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [firstTextMs, setFirstTextMs] = useState<number | null>(null);
  const [totalMs, setTotalMs] = useState<number | null>(null);
  const elapsed = useElapsed(startedAt, running);

  useEffect(() => {
    if (status === "connecting") { setStartedAt(Date.now()); setFirstTextMs(null); setTotalMs(null); }
    else if (!running && startedAt !== null && totalMs === null && status !== "idle") setTotalMs(Date.now() - startedAt);
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (text && firstTextMs === null && startedAt !== null) setFirstTextMs(Date.now() - startedAt); }, [text, firstTextMs, startedAt]);
  useEffect(() => { if (!text) { setShown(0); userScrolledUp.current = false; } }, [text]);
  useEffect(() => {
    if (shown >= text.length) return;
    // Completed or stopped: show everything at once — never keep animating finished text.
    if (reduced || !running) { setShown(text.length); return; }
    const id = requestAnimationFrame(() => setShown((s) => revealStep(s, text.length, prefs.speed, style)));
    return () => cancelAnimationFrame(id);
  }, [shown, text, reduced, prefs.speed, style, running]);
  useEffect(() => {
    if (prefs.autoScroll && boxRef.current && !userScrolledUp.current) boxRef.current.scrollTop = boxRef.current.scrollHeight;
  }, [shown, prefs.autoScroll]);

  const visible = text.slice(0, shown);
  const words = useMemo(() => (style === "words" && running ? visible.split(/(\s+)/) : []), [style, visible, running]);
  const freshFrom = Math.max(0, visible.length - 24);
  const fresh = running && !reduced && highlightsFresh(style, prefs);
  const showCursor = running && stage === "writing" && (prefs.cursor || style === "minimal");

  async function copy() {
    try { await navigator.clipboard.writeText(text); toast.success("Copied"); } catch { toast.error("Couldn't copy. Select the text and copy it yourself."); }
  }

  return (
    <div className="grid gap-2 rounded-xl border border-primary/40 bg-secondary/30 p-3" aria-busy={running}>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {stage === "writing" && <Loader2 className="size-3.5 animate-spin text-primary" />}
        {stage === "completed" && <CheckCircle2 className="size-3.5 text-primary" />}
        {stage !== "thinking" && <span className="font-medium text-foreground">{stage === "writing" ? "Writing live…" : LIVE_STATUS_LABEL[status]}</span>}
        {prefs.showDetails && route && stage !== "thinking" && <span>· {route.provider} · {route.model}{route.streaming ? "" : " (sent in one piece)"}</span>}
        {stage === "completed" && totalMs !== null && <span>· {(totalMs / 1000).toFixed(1)} s{prefs.showDetails && firstTextMs !== null ? ` (first words after ${(firstTextMs / 1000).toFixed(1)} s)` : ""}</span>}
        <span className="ml-auto tabular-nums">{text.length ? `${text.length} characters` : ""}</span>
        {stage === "completed" && text && <Button size="sm" variant="ghost" onClick={copy}><Copy className="size-3" /> Copy</Button>}
        {running && <Button size="sm" variant="glass" onClick={onStop}><Square className="size-3" /> Stop</Button>}
      </div>
      {stage === "thinking" ? (
        <AiThinking context={context} connecting={status === "connecting"} elapsedMs={elapsed} />
      ) : (
        <div
          ref={boxRef}
          aria-live="polite"
          onScroll={(e) => {
            const el = e.currentTarget;
            userScrolledUp.current = el.scrollHeight - el.scrollTop - el.clientHeight > 24;
          }}
          className="max-h-60 min-h-16 overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed"
        >
          {style === "words" && running
            ? words.map((w, i) => <span key={i} className={prefs.highlight && !reduced ? "animate-live-word" : undefined}>{w}</span>)
            : fresh
              ? <>{visible.slice(0, freshFrom)}<span key={freshFrom} className="animate-live-fresh rounded-sm">{visible.slice(freshFrom)}</span></>
              : visible}
          {showCursor && <span className={`ml-0.5 inline-block h-4 translate-y-0.5 ${style === "minimal" ? "w-px bg-muted-foreground" : "w-0.5 bg-primary"} ${reduced ? "" : "animate-live-caret"}`} aria-hidden />}
        </div>
      )}
      {error && <p className="rounded-lg bg-destructive/15 p-2 text-xs text-destructive">{error}</p>}
    </div>
  );
}

/** Personal live-writing settings (saved to the signed-in user's own preferences). */
export function LiveWritingSettings({ prefs }: { prefs: LiveWritingPrefs }) {
  const save = useServerFn(saveLiveWriting);
  const qc = useQueryClient();
  const [draft, setDraft] = useState(prefs);
  useEffect(() => setDraft(prefs), [prefs]);
  async function persist(next: LiveWritingPrefs | null) {
    try { await save({ data: { prefs: next } }); await qc.invalidateQueries({ queryKey: ["live-writing-prefs"] }); toast.success(next ? "Live writing saved" : "Back to the default style"); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't save"); }
  }
  const toggle = (k: "cursor" | "highlight" | "autoScroll" | "showDetails", label: string) => (
    <label className="flex items-center justify-between gap-3 text-sm">{label}<Switch checked={draft[k]} onCheckedChange={(v) => setDraft({ ...draft, [k]: v })} /></label>
  );
  return (
    <Popover>
      <PopoverTrigger asChild><Button size="sm" variant="ghost" aria-label="Live writing settings"><Settings2 /> Writing style</Button></PopoverTrigger>
      <PopoverContent className="grid max-h-[80vh] w-72 gap-3 overflow-y-auto">
        <p className="text-sm font-medium">How live writing looks</p>
        <div className="grid gap-1.5">
          {LIVE_STYLES.map((s) => (
            <button key={s.id} type="button" onClick={() => setDraft({ ...draft, style: s.id })} className={`rounded-lg border p-2 text-left text-sm ${draft.style === s.id ? "border-primary bg-primary/10" : "border-border"}`}>
              <span className="font-medium">{s.label}</span><span className="block text-xs text-muted-foreground">{s.hint}</span>
            </button>
          ))}
        </div>
        <label className="grid gap-1 text-sm">Speed
          <input type="range" min={1} max={3} step={1} value={draft.speed} onChange={(e) => setDraft({ ...draft, speed: Number(e.target.value) })} className="accent-primary" />
        </label>
        {toggle("cursor", "Blinking cursor")}
        {toggle("highlight", "Highlight new text")}
        {toggle("autoScroll", "Follow the text")}
        {toggle("showDetails", "Show model and timing")}
        <p className="text-xs text-muted-foreground">Animations only reveal text the AI has really sent. With reduced motion on, text appears without animation.</p>
        <div className="flex gap-2">
          <Button size="sm" variant="hero" onClick={() => persist(draft)}>Save</Button>
          <Button size="sm" variant="ghost" onClick={() => persist(null)}>Use default</Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
