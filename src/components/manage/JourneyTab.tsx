import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, Loader2, Plus, RotateCcw, Save, ShieldCheck, Star, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import { SectionCard, SimpleSelect } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import { invalidateBusinessConfig } from "@/lib/config-sync";
import type { Json } from "@/integrations/supabase/types";
import {
  actionsFor,
  CONTACT_MODES,
  DEFAULT_JOURNEY,
  JOURNEY_ACTION_LABELS,
  JOURNEY_ACTIONS,
  MAX_QUESTIONS,
  newQuestionId,
  parseJourney,
  questionsFor,
  QUESTION_TYPES,
  STARS,
  type JourneyConfig,
  type JourneyQuestion,
  type StarStep,
} from "@/lib/review-journey";

const chip = "rounded-full border px-2.5 py-1 text-xs transition-colors";
const on = "border-primary bg-primary/15 text-foreground";
const off = "border-border text-muted-foreground hover:border-primary/50";
const CONTACT_LABELS = { optional: "Optional (customer decides)", required: "Required", hidden: "Don't ask" } as const;
const TYPE_LABELS = { text: "Short answer", choice: "Pick one option", yes_no: "Yes / No" } as const;

/** Owner-controlled customer journey: what each star rating shows, asks and links to. */
export function JourneyTab({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["journey", businessId],
    queryFn: async (): Promise<JourneyConfig> => {
      const { data, error } = await supabase.from("review_journeys").select("config").eq("business_id", businessId).maybeSingle();
      if (error) throw error;
      return parseJourney(data?.config);
    },
  });
  const [f, setF] = useState<JourneyConfig>(DEFAULT_JOURNEY);
  const [optionDrafts, setOptionDrafts] = useState<Record<string, string>>({});
  const [resetOpen, setResetOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (data) {
      setF(data);
      setOptionDrafts({});
    }
  }, [data]);

  const setStep = (s: (typeof STARS)[number], patch: Partial<StarStep>) =>
    setF((c) => ({ ...c, stars: { ...c.stars, [s]: { ...c.stars[s], ...patch } } }));
  const setQ = (id: string, patch: Partial<JourneyQuestion>) =>
    setF((c) => ({ ...c, questions: c.questions.map((q) => (q.id === id ? { ...q, ...patch } : q)) }));

  const parseOptionText = (raw: string) =>
    [...new Set(raw.split(",").map((x) => x.trim().slice(0, 80)).filter(Boolean))].slice(0, 12);

  async function save(next: JourneyConfig = f) {
    const resolved: JourneyConfig = {
      ...next,
      questions: next.questions.map((q) =>
        q.type === "choice" && typeof optionDrafts[q.id] === "string"
          ? { ...q, options: parseOptionText(optionDrafts[q.id]!) }
          : q,
      ),
    };
    for (const s of STARS) {
      const u = resolved.stars[s].extraLinkUrl.trim();
      if (u && !/^https:\/\/\S+$/i.test(u)) { toast.error(`${s}-star: the extra link must start with https://`); return; }
    }
    for (const q of resolved.questions) {
      if (!q.label.trim()) { toast.error("Every question needs text"); return; }
      if (q.type === "choice" && q.options.length < 2) { toast.error(`"${q.label}" needs at least two options`); return; }
    }
    const clean = parseJourney(resolved);
    setBusy(true);
    const { error } = await supabase.from("review_journeys").upsert({
      business_id: businessId,
      config: clean as unknown as NonNullable<Json>,
      updated_at: new Date().toISOString(),
    });
    setBusy(false);
    if (error) { toast.error("Couldn't save the customer journey"); return; }
    setF(clean);
    setOptionDrafts({});
    toast.success("Customer journey saved");
    void invalidateBusinessConfig(qc, businessId, ["journey"]);
  }

  if (isLoading) return <div className="glass h-40 animate-pulse rounded-2xl" />;
  if (isError) {
    return (
      <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-4 text-sm">
        <span>Customer journey settings could not be loaded. Refresh before saving to avoid overwriting your saved configuration.</span>
        <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
      </div>
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="grid min-w-0 grid-cols-1 gap-4">
        <SectionCard
          title="Customer journey"
          description="Choose what customers see after they tap each star — screens, messages, questions, links and thank-you text."
        >
          <p className="mb-4 flex items-start gap-2 rounded-xl bg-primary/10 p-3 text-sm">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
            The Google review button shows for every rating. Google doesn't allow hiding it from unhappy customers, so it's always there.
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="grid gap-1.5">
              <Label htmlFor="j-title">Rating question</Label>
              <Input id="j-title" maxLength={120} value={f.ratingTitle} onChange={(e) => setF({ ...f, ratingTitle: e.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="j-sub">Small text under it</Label>
              <Input id="j-sub" maxLength={160} value={f.ratingSubtitle} onChange={(e) => setF({ ...f, ratingSubtitle: e.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="j-google">Google button text</Label>
              <Input id="j-google" maxLength={60} placeholder="Open Google review page" value={f.googleLabel} onChange={(e) => setF({ ...f, googleLabel: e.target.value })} />
            </div>
          </div>
        </SectionCard>

        <section className="glass rounded-2xl p-5">
          <Tabs defaultValue="5" className="space-y-4">
            <div className="overflow-x-auto pb-1">
              <TabsList className="min-w-full sm:min-w-0">
                {[...STARS].reverse().map((s) => (
                  <TabsTrigger key={s} value={String(s)} aria-label={`${s} star settings`}>
                    {s} <Star className="size-3.5 fill-star text-star" />
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
            {STARS.map((s) => {
              const st = f.stars[s];
              const id = (k: string) => `j${s}-${k}`;
              return (
                <TabsContent key={s} value={String(s)} className="mt-4 grid gap-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <SimpleSelect id={id("first")} label="Opens first" value={st.first} onChange={(v) => setStep(s, { first: v as StarStep["first"] })}
                      options={JOURNEY_ACTIONS.map((a) => ({ value: a, label: JOURNEY_ACTION_LABELS[a] }))} />
                    <div className="grid content-end gap-2">
                      <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border p-2.5 text-sm">
                        <span>Offer the AI review writer</span> <Switch className="shrink-0" checked={st.allowAiWriter || st.first === "ai_review"} disabled={st.first === "ai_review"} onCheckedChange={(v) => setStep(s, { allowAiWriter: v })} />
                      </label>
                      <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border p-2.5 text-sm">
                        <span>Offer private feedback</span> <Switch className="shrink-0" checked={st.allowPrivateFeedback || st.first === "private_feedback"} disabled={st.first === "private_feedback"} onCheckedChange={(v) => setStep(s, { allowPrivateFeedback: v })} />
                      </label>
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="grid gap-1.5">
                      <Label htmlFor={id("head")}>Message heading (optional)</Label>
                      <Input id={id("head")} maxLength={120} value={st.headline} onChange={(e) => setStep(s, { headline: e.target.value })} />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor={id("msg")}>Message (optional)</Label>
                      <Textarea id={id("msg")} rows={2} maxLength={600} value={st.message} onChange={(e) => setStep(s, { message: e.target.value })} />
                    </div>
                  </div>
                  {actionsFor(st).privateFeedback && (
                    <fieldset className="grid gap-3 rounded-xl border border-border p-3">
                      <legend className="px-1 text-sm font-medium">Private feedback form</legend>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="grid gap-1.5">
                          <Label htmlFor={id("ft")}>Form title</Label>
                          <Input id={id("ft")} maxLength={120} value={st.feedbackTitle} onChange={(e) => setStep(s, { feedbackTitle: e.target.value })} />
                        </div>
                        <div className="grid gap-1.5">
                          <Label htmlFor={id("fp")}>Form text</Label>
                          <Input id={id("fp")} maxLength={300} value={st.feedbackPrompt} onChange={(e) => setStep(s, { feedbackPrompt: e.target.value })} />
                        </div>
                        <div className="grid gap-1.5">
                          <Label htmlFor={id("min")}>Minimum characters (0 = optional)</Label>
                          <Input id={id("min")} type="number" min={0} max={500} value={st.minComment}
                            onChange={(e) => setStep(s, { minComment: Math.max(0, Math.min(500, Math.round(Number(e.target.value) || 0))) })} />
                        </div>
                        <SimpleSelect id={id("contact")} label="Email / phone" value={st.contact} onChange={(v) => setStep(s, { contact: v as StarStep["contact"] })}
                          options={CONTACT_MODES.map((m) => ({ value: m, label: CONTACT_LABELS[m] }))} />
                      </div>
                      <div className="grid gap-1.5">
                        <Label htmlFor={id("ty")}>Thank-you message after sending</Label>
                        <Textarea id={id("ty")} rows={2} maxLength={400} value={st.thankYou} onChange={(e) => setStep(s, { thankYou: e.target.value })} />
                      </div>
                    </fieldset>
                  )}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="grid gap-1.5">
                      <Label htmlFor={id("ll")}>Extra button text (optional)</Label>
                      <Input id={id("ll")} maxLength={60} placeholder="e.g. Book again" value={st.extraLinkLabel} onChange={(e) => setStep(s, { extraLinkLabel: e.target.value })} />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor={id("lu")}>Extra button link</Label>
                      <Input id={id("lu")} maxLength={500} placeholder="https://" value={st.extraLinkUrl} onChange={(e) => setStep(s, { extraLinkUrl: e.target.value })} />
                    </div>
                  </div>
                  <div>
                    <Button variant="ghost" size="sm" onClick={() => setF((c) => ({ ...c, stars: { 1: st, 2: st, 3: st, 4: st, 5: st } }))}>
                      <Copy /> Use these {s}-star settings for every star
                    </Button>
                  </div>
                </TabsContent>
              );
            })}
          </Tabs>
        </section>

        <section className="glass grid gap-4 rounded-2xl p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-lg font-semibold">Your questions</h3>
              <p className="text-sm text-muted-foreground">Asked after the star tap. Pick which stars each question shows for, and optionally which screen an answer opens.</p>
            </div>
            <Button variant="glass" size="sm" disabled={f.questions.length >= MAX_QUESTIONS}
              onClick={() => setF({ ...f, questions: [...f.questions, { id: newQuestionId(), label: "", type: "yes_no", options: [], required: false, stars: [], whenAnswer: "", thenOpen: null }] })}>
              <Plus /> Add question
            </Button>
          </div>
          {!f.questions.length && <p className="text-sm text-muted-foreground">No questions yet.</p>}
          {f.questions.map((q, i) => {
            const qid = (k: string) => `q${i}-${k}`;
            const choices = q.type === "yes_no" ? ["Yes", "No"] : q.options;
            return (
              <div key={q.id} className="grid gap-3 rounded-xl border border-border p-3">
                <div className="grid min-w-0 gap-3 md:grid-cols-[minmax(0,1fr)_180px]">
                  <div className="grid gap-1.5">
                    <Label htmlFor={qid("label")}>Question {i + 1}</Label>
                    <Input id={qid("label")} maxLength={200} value={q.label} onChange={(e) => setQ(q.id, { label: e.target.value })} />
                  </div>
                  <SimpleSelect id={qid("type")} label="Answer type" value={q.type} onChange={(v) => setQ(q.id, { type: v as JourneyQuestion["type"], whenAnswer: "" })}
                    options={QUESTION_TYPES.map((t) => ({ value: t, label: TYPE_LABELS[t] }))} />
                </div>
                {q.type === "choice" && (
                  <div className="grid gap-1.5">
                    <Label htmlFor={qid("opts")}>Options (comma separated)</Label>
                    <Input
                      id={qid("opts")}
                      value={optionDrafts[q.id] ?? q.options.join(", ")}
                      onChange={(e) => {
                        const val = e.target.value;
                        setOptionDrafts((d) => ({ ...d, [q.id]: val }));
                        setQ(q.id, { options: parseOptionText(val) });
                      }}
                    />
                  </div>
                )}
                <fieldset className="grid gap-1.5">
                  <legend className="text-sm font-medium">Show for <span className="font-normal text-muted-foreground">(none = every star)</span></legend>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {STARS.map((s) => (
                      <button key={s} type="button" aria-pressed={q.stars.includes(s)} className={`inline-flex items-center gap-1 ${chip} ${q.stars.includes(s) ? on : off}`}
                        onClick={() => setQ(q.id, { stars: q.stars.includes(s) ? q.stars.filter((x) => x !== s) : [...q.stars, s].sort() })}>{s} <Star className="size-3 fill-star text-star" aria-hidden /></button>
                    ))}
                  </div>
                </fieldset>
                <div className="grid items-end gap-3 sm:grid-cols-[auto_1fr_1fr_auto]">
                  <label className="flex cursor-pointer items-center gap-2 pb-2 text-sm">
                    <Switch checked={q.required} className="shrink-0" onCheckedChange={(v) => setQ(q.id, { required: v })} /> Required
                  </label>
                  {choices.length > 0 ? (
                    <>
                      <SimpleSelect id={qid("when")} label="If the answer is" value={q.whenAnswer || "__none"} onChange={(v) => setQ(q.id, { whenAnswer: v === "__none" ? "" : v })}
                        options={[{ value: "__none", label: "No condition" }, ...choices.map((c) => ({ value: c, label: c }))]} />
                      <SimpleSelect id={qid("then")} label="Then open" value={q.thenOpen ?? "__none"} onChange={(v) => setQ(q.id, { thenOpen: v === "__none" ? null : (v as JourneyQuestion["thenOpen"]) })}
                        options={[{ value: "__none", label: "Star's usual screen" }, ...JOURNEY_ACTIONS.map((a) => ({ value: a, label: JOURNEY_ACTION_LABELS[a] }))]} />
                    </>
                  ) : <div className="sm:col-span-2" />}
                  <Button variant="ghost" size="icon" aria-label={`Delete question ${i + 1}`} onClick={() => setF({ ...f, questions: f.questions.filter((x) => x.id !== q.id) })}>
                    <Trash2 />
                  </Button>
                </div>
              </div>
            );
          })}
        </section>

        <div className="flex flex-wrap gap-2">
          <Button variant="hero" onClick={() => save()} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Save />} Save journey</Button>
          <Button variant="ghost" onClick={() => setResetOpen(true)} disabled={busy}><RotateCcw /> Reset to defaults</Button>
        </div>
        <AlertDialog open={resetOpen} onOpenChange={setResetOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Reset customer journey to defaults?</AlertDialogTitle>
              <AlertDialogDescription>This replaces your star messages and custom questions with the default journey while preserving your public page design.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => { const next = { ...DEFAULT_JOURNEY, ...(f.pageDesign ? { pageDesign: f.pageDesign } : {}) }; setF(next); setOptionDrafts({}); void save(next); }}>Reset journey</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>

      <aside className="glass grid content-start gap-3 rounded-2xl p-5 lg:sticky lg:top-20 lg:self-start">
        <h3 className="font-semibold">Summary</h3>
        <ul className="grid gap-2 text-sm">
          {[...STARS].reverse().map((s) => {
            const st = f.stars[s];
            const a = actionsFor(st);
            const extras = [a.aiWriter && st.first !== "ai_review" && "AI writer", a.privateFeedback && st.first !== "private_feedback" && "private feedback", "Google", a.extraLink && a.extraLink.label].filter(Boolean);
            const qs = questionsFor(f, s).length;
            return (
              <li key={s} className="rounded-xl bg-secondary/60 p-2.5">
                <p className="flex items-center gap-1 font-medium tabular-nums"><span>{s}</span><Star className="size-3.5 fill-star text-star" aria-hidden /><span>→ {JOURNEY_ACTION_LABELS[st.first]}</span></p>
                <p className="text-xs text-muted-foreground">Also: {extras.join(", ")}{qs ? ` · ${qs} question${qs === 1 ? "" : "s"}` : ""}</p>
              </li>
            );
          })}
        </ul>
        <p className="text-xs text-muted-foreground">Save, then open your review page to try it.</p>
      </aside>
    </div>
  );
}
