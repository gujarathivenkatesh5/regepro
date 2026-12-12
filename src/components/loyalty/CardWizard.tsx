import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, ArrowRight, Award, Check, CreditCard, Gift, Loader2, Package, Crown, Stamp, Ticket, Trash2, Trophy, Wallet } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SectionCard } from "@/components/manage/shared";
import { ShareLink } from "@/components/operations/ShareLink";
import { db, errorMessage } from "@/lib/db";
import { supabase } from "@/integrations/supabase/client";
import { limitAwareMessage } from "@/lib/loyalty-stamps";
import { CARD_TYPES, OPEN_LIMITS, readStampDraft, STAMP_DEFAULTS, STAMP_STEPS, stampStepProblems, stampSummary } from "@/lib/card-wizard";
import type { CardTypeId, StampDraft, WizardLimits } from "@/lib/card-wizard";

const ICONS: Record<CardTypeId, LucideIcon> = { stamp: Stamp, points: Award, prepaid: Wallet, membership: Crown, visit_pack: Package, coupon: Ticket, gift: Gift, rewards: Trophy };
type DraftRow = { id: string; card_type: CardTypeId; step: number; data: unknown; updated_at: string };

/** Owner "Loyalty cards" hub: pick one of eight card types, start the step-by-step wizard, resume saved drafts. */
export function LoyaltyCardsHub({ businessId, canWrite }: { businessId: string; canWrite: boolean }) {
  const qc = useQueryClient();
  const key = ["loyalty-drafts", businessId];
  const drafts = useQuery({
    queryKey: key,
    enabled: canWrite,
    queryFn: async () => {
      const { data, error } = await db.from("loyalty_program_drafts").select("id, card_type, step, data, updated_at").eq("business_id", businessId).order("updated_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as DraftRow[];
    },
  });
  const limits = useQuery({
    queryKey: ["my-loyalty-limits", businessId],
    enabled: canWrite,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_loyalty_limits", { _business_id: businessId });
      if (error) throw error;
      return data as unknown as WizardLimits & { stamp_cards_enabled: boolean };
    },
  });
  const [open, setOpen] = useState<{ draft: DraftRow | null } | null>(null);
  const refresh = () => { void qc.invalidateQueries({ queryKey: key }); void qc.invalidateQueries({ queryKey: ["stamp-cards", businessId] }); };
  async function removeDraft(id: string) {
    const { error } = await db.from("loyalty_program_drafts").delete().eq("id", id);
    if (error) toast.error(errorMessage(error)); else { toast.success("Draft deleted"); refresh(); }
  }
  if (!canWrite) return null;
  const stampOff = limits.data ? !limits.data.stamp_cards_enabled : false;
  return (
    <SectionCard title="Create a loyalty card" description="Pick a card type. A few simple steps, a live preview, and you can stop any time — your progress is saved.">
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {CARD_TYPES.map((t) => {
          const Icon = ICONS[t.id];
          return (
            <li key={t.id} className="grid content-between gap-3 rounded-xl border border-border p-3">
              <div className="grid gap-1">
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-primary/10 text-primary"><Icon className="h-5 w-5" aria-hidden /></span>
                <p className="font-medium">{t.name}</p>
                <p className="text-xs text-muted-foreground">{t.blurb}</p>
                <p className="text-xs italic text-muted-foreground">e.g. {t.example}</p>
              </div>
              {t.availability === "ready" && (
                <Button size="sm" variant="hero" disabled={stampOff} onClick={() => setOpen({ draft: null })}>Create card</Button>
              )}
              {t.availability === "existing" && (
                <Button size="sm" variant="glass" onClick={() => document.getElementById("points-programme")?.scrollIntoView({ behavior: "smooth" })}>Set up points</Button>
              )}
              {t.availability === "soon" && <p className="rounded-lg bg-muted px-2 py-1.5 text-center text-xs text-muted-foreground">Coming soon</p>}
            </li>
          );
        })}
      </ul>
      {stampOff && <p className="mt-3 text-xs font-medium text-destructive">Stamp cards are switched off for this business by ReviewGeniePro.</p>}
      {drafts.error && <p className="mt-3 text-sm text-destructive">Couldn't load saved drafts: {errorMessage(drafts.error)}</p>}
      {drafts.data && drafts.data.length > 0 && (
        <div className="mt-4 grid gap-2">
          <p className="text-sm font-medium">Unfinished cards</p>
          <ul className="divide-y divide-border rounded-xl border border-border text-sm">
            {drafts.data.map((d) => {
              const name = readStampDraft(d.data).name.trim() || "Untitled card";
              const typeName = CARD_TYPES.find((t) => t.id === d.card_type)?.name ?? "Card";
              return (
                <li key={d.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3 py-2">
                  <span className="min-w-0 truncate">{name} <span className="text-xs text-muted-foreground">· {typeName} · step {Math.min(d.step, STAMP_STEPS.length - 1) + 1} of {STAMP_STEPS.length} · saved {new Date(d.updated_at).toLocaleString()}</span></span>
                  <span className="flex shrink-0 gap-1">
                    <Button size="sm" variant="glass" onClick={() => setOpen({ draft: d })}>Continue</Button>
                    <Button size="icon" variant="ghost" aria-label={`Delete draft ${name}`} onClick={() => void removeDraft(d.id)}><Trash2 /></Button>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {open && <StampCardWizard businessId={businessId} draft={open.draft} limits={limits.data ?? OPEN_LIMITS} onClose={() => { setOpen(null); refresh(); }} />}
    </SectionCard>
  );
}

function StampCardWizard({ businessId, draft, limits, onClose }: { businessId: string; draft: DraftRow | null; limits: WizardLimits; onClose: () => void }) {
  const [d, setD] = useState<StampDraft>(() => (draft ? readStampDraft(draft.data) : { ...STAMP_DEFAULTS }));
  const [step, setStep] = useState(() => Math.min(Math.max(draft?.step ?? 0, 0), STAMP_STEPS.length - 1));
  const [draftId, setDraftId] = useState<string | null>(draft?.id ?? null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">(draft ? "saved" : "idle");
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [published, setPublished] = useState<{ id: string; name: string } | null>(null);
  const startedHere = useRef(!draft);
  const dirty = useRef(false);
  const idRef = useRef(draftId);
  idRef.current = draftId;

  async function save(data: StampDraft, atStep: number): Promise<string | null> {
    setSaveState("saving");
    const res = idRef.current
      ? await db.from("loyalty_program_drafts").update({ data, step: atStep }).eq("id", idRef.current).select("id").single()
      : await db.from("loyalty_program_drafts").insert({ business_id: businessId, card_type: "stamp", data, step: atStep }).select("id").single();
    if (res.error) { setSaveState("error"); return null; }
    const id = (res.data as { id: string }).id;
    idRef.current = id;
    setDraftId(id);
    setSaveState("saved");
    dirty.current = false;
    return id;
  }

  // Autosave shortly after the owner stops typing, so closing the browser never loses progress.
  useEffect(() => {
    if (!dirty.current || published) return;
    const t = window.setTimeout(() => { void save(d, step); }, 900);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, step]);

  const set = (patch: Partial<StampDraft>) => { dirty.current = true; setProblems([]); setD((p) => ({ ...p, ...patch })); };
  const go = (to: number) => { dirty.current = true; setProblems([]); setStep(to); };
  const last = STAMP_STEPS.length - 1;
  const current = STAMP_STEPS[step] ?? STAMP_STEPS[0];

  function next() {
    const p = stampStepProblems(step, d, limits);
    if (p.length) { setProblems(p); return; }
    go(Math.min(last, step + 1));
  }
  async function saveAndClose() {
    if (await save(d, step)) { toast.success("Draft saved — continue any time from Unfinished cards"); onClose(); }
    else toast.error("Couldn't save the draft. Please try again.");
  }
  async function cancel() {
    if (startedHere.current && idRef.current) await db.from("loyalty_program_drafts").delete().eq("id", idRef.current);
    onClose();
  }
  async function publish() {
    const p = stampStepProblems(last, d, limits);
    if (p.length) { setProblems(p); return; }
    setBusy(true);
    const id = await save(d, last);
    if (!id) { setBusy(false); toast.error("Couldn't save before publishing. Please try again."); return; }
    const { data, error } = await supabase.rpc("publish_loyalty_draft", { _draft_id: id });
    setBusy(false);
    if (error) { toast.error(limitAwareMessage(error, errorMessage)); return; }
    setPublished({ id: data as string, name: d.name.trim() });
    toast.success("Stamp card is live");
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) { if (published) onClose(); else void saveAndClose(); } }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{published ? "Your stamp card is live" : "New stamp card"}</DialogTitle>
          <DialogDescription>{published ? "Share the join link or print the QR code at your counter." : `Step ${step + 1} of ${STAMP_STEPS.length}: ${current.title}${current.optional ? " (optional)" : ""}`}</DialogDescription>
        </DialogHeader>
        {published ? (
          <div className="grid gap-4">
            <ShareLink path={`/join/${published.id}`} label="Join link" fileName={`join-${published.name.replace(/\W+/g, "-").toLowerCase()}`} />
            <p className="text-sm text-muted-foreground">Customers scan the QR, type their name and mobile, and get the card on their phone. Add stamps from the Counter below.</p>
            <div className="flex justify-end"><Button variant="hero" onClick={onClose}>Done</Button></div>
          </div>
        ) : (
          <div className="grid gap-5">
            <ol className="grid grid-cols-5 gap-1" aria-label="Steps">
              {STAMP_STEPS.map((s, i) => (
                <li key={s.id} className="grid gap-1">
                  <span className={`h-1.5 rounded-full ${i <= step ? "bg-primary" : "bg-muted"}`} aria-hidden />
                  <span className={`hidden truncate text-[11px] sm:block ${i === step ? "font-medium" : "text-muted-foreground"}`} aria-current={i === step ? "step" : undefined}>{s.title}</span>
                </li>
              ))}
            </ol>
            <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_260px]">
              <div className="grid content-start gap-3">
                {step === 0 && (
                  <>
                    <div className="grid gap-1.5"><Label htmlFor="wz-name">Card name</Label><Input id="wz-name" maxLength={80} placeholder="Coffee card" value={d.name} onChange={(e) => set({ name: e.target.value })} /></div>
                    <div className="grid gap-1.5"><Label htmlFor="wz-reward">What does a full card get?</Label><Input id="wz-reward" maxLength={120} placeholder="1 free coffee" value={d.reward} onChange={(e) => set({ reward: e.target.value })} /></div>
                  </>
                )}
                {step === 1 && (
                  <>
                    <div className="grid gap-1.5"><Label htmlFor="wz-req">Stamps needed for the reward <span className="text-xs text-muted-foreground">(2–{Math.min(50, limits.max_stamps_required)})</span></Label><Input id="wz-req" inputMode="numeric" value={d.stamps_required} onChange={(e) => set({ stamps_required: Number(e.target.value) || 0 })} /></div>
                    <div className="grid gap-1.5"><Label htmlFor="wz-cool">Minutes between stamps <span className="text-xs text-muted-foreground">(stops the same visit being stamped twice)</span></Label><Input id="wz-cool" inputMode="numeric" value={d.cooldown_minutes} onChange={(e) => set({ cooldown_minutes: Number(e.target.value) || 0 })} /></div>
                    <p className="text-xs text-muted-foreground">Staff add stamps at the counter by scanning the customer's card. Cards don't expire.</p>
                  </>
                )}
                {step === 2 && (
                  <>
                    <label className="flex items-center justify-between rounded-xl border border-border px-3 py-2 text-sm font-medium">Let customers share with a friend<Switch checked={d.referral_enabled} onCheckedChange={(c) => set({ referral_enabled: c })} /></label>
                    {!limits.referrals_enabled && <p className="text-xs font-medium text-destructive">Share with a friend is switched off by ReviewGeniePro right now, so customers won't see it.</p>}
                    {d.referral_enabled && (
                      <div className="grid gap-3 sm:grid-cols-3">
                        <div className="grid gap-1.5"><Label htmlFor="wz-rb">Bonus for sharer <span className="text-xs text-muted-foreground">(max {limits.max_referrer_bonus})</span></Label><Input id="wz-rb" inputMode="numeric" value={d.referrer_bonus_stamps} onChange={(e) => set({ referrer_bonus_stamps: Number(e.target.value) || 0 })} /></div>
                        <div className="grid gap-1.5"><Label htmlFor="wz-fb">Bonus for friend <span className="text-xs text-muted-foreground">(max {limits.max_friend_bonus})</span></Label><Input id="wz-fb" inputMode="numeric" value={d.friend_bonus_stamps} onChange={(e) => set({ friend_bonus_stamps: Number(e.target.value) || 0 })} /></div>
                        <div className="grid gap-1.5"><Label htmlFor="wz-rl">Friends / 30 days <span className="text-xs text-muted-foreground">(max {limits.max_referrals_per_month})</span></Label><Input id="wz-rl" inputMode="numeric" value={d.referral_monthly_limit} onChange={(e) => set({ referral_monthly_limit: Number(e.target.value) || 0 })} /></div>
                      </div>
                    )}
                    <p className="text-xs text-muted-foreground">Both get their bonus once, when the friend collects their first stamp. You can skip this step.</p>
                  </>
                )}
                {step === 3 && (
                  <>
                    <div className="grid gap-1.5"><Label htmlFor="wz-color">Card colour</Label><Input id="wz-color" type="color" className="h-10 w-24" value={d.color} onChange={(e) => set({ color: e.target.value })} /></div>
                    <div className="grid gap-1.5"><Label htmlFor="wz-terms">Terms shown to customers (optional)</Label><Textarea id="wz-terms" maxLength={300} placeholder="One stamp per visit. Not valid with other offers." value={d.terms} onChange={(e) => set({ terms: e.target.value })} /></div>
                    <p className="text-xs text-muted-foreground">Your business name and logo are added to the card automatically.</p>
                  </>
                )}
                {step === last && (
                  <ul className="grid gap-2 text-sm">
                    <li className="font-medium">{d.name.trim() || "Untitled card"}</li>
                    {stampSummary(d, limits).map((line) => <li key={line} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />{line}</li>)}
                    {d.terms.trim() && <li className="text-xs text-muted-foreground">Terms: {d.terms.trim()}</li>}
                  </ul>
                )}
                {problems.length > 0 && <ul className="grid gap-1 rounded-lg bg-destructive/10 p-2 text-sm text-destructive" role="alert">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
              </div>
              <CardPreview d={d} />
            </div>
            <div className="grid gap-2 border-t border-border pt-3 sm:flex sm:items-center sm:justify-between">
              <p className="text-xs text-muted-foreground" aria-live="polite">{saveState === "saving" ? "Saving…" : saveState === "saved" ? "Progress saved" : saveState === "error" ? "Couldn't save progress — check your connection" : "Changes save automatically"}</p>
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="ghost" onClick={() => void cancel()}>Cancel</Button>
                <Button variant="glass" onClick={() => void saveAndClose()}>Save as draft</Button>
                {step > 0 && <Button variant="glass" onClick={() => go(step - 1)}><ArrowLeft /> Back</Button>}
                {current.optional && step < last && <Button variant="ghost" onClick={() => go(step + 1)}>Skip</Button>}
                {step < last
                  ? <Button variant="hero" onClick={next}>Continue <ArrowRight /></Button>
                  : <Button variant="hero" disabled={busy} onClick={() => void publish()}>{busy ? <Loader2 className="animate-spin" /> : <CreditCard />} Publish and activate</Button>}
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Live phone-style preview of the customer's card. The card colour is the owner's choice, so it is applied inline. */
function CardPreview({ d }: { d: StampDraft }) {
  const total = Math.min(Math.max(d.stamps_required || 0, 2), 50);
  const filled = Math.min(3, total - 1);
  return (
    <div className="mx-auto w-full max-w-[260px]" aria-label="Card preview">
      <div className="rounded-2xl p-4 text-white shadow-lg" style={{ background: /^#[0-9a-fA-F]{6}$/.test(d.color) ? d.color : "#5574FF" }}>
        <p className="text-xs opacity-80">Your business</p>
        <p className="truncate font-display text-lg font-bold">{d.name.trim() || "Card name"}</p>
        <div className="mt-3 grid grid-cols-5 gap-1.5">
          {Array.from({ length: total }, (_, i) => (
            <span key={i} className={`grid aspect-square place-items-center rounded-full border border-white/60 ${i < filled ? "bg-white/90" : "bg-white/10"}`}>
              {i < filled && <Stamp className="h-3 w-3" style={{ color: d.color }} aria-hidden />}
            </span>
          ))}
        </div>
        <p className="mt-3 text-xs opacity-90">{total} stamps → {d.reward.trim() || "your reward"}</p>
      </div>
      <p className="mt-2 text-center text-[11px] text-muted-foreground">Example with {filled} stamps collected</p>
    </div>
  );
}
