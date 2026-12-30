import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowRight,
  Award,
  Check,
  CreditCard,
  Gift,
  Loader2,
  Package,
  Percent,
  SlidersHorizontal,
  Crown,
  Stamp,
  Ticket,
  Trash2,
  Trophy,
  Wallet,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SectionCard } from "@/components/manage/shared";
import { ShareLink } from "@/components/operations/ShareLink";
import { StampCardFace } from "@/components/loyalty/StampCardFace";
import { CardFace, CardFigure } from "@/components/loyalty/CustomerCardParts";
import { db, errorMessage } from "@/lib/db";
import { supabase } from "@/integrations/supabase/client";
import { useBusinessCategoryMeta } from "@/components/ops/common";
import { loyaltyDefaultsForBusiness } from "@/lib/stamppass-themes";
import { limitAwareMessage } from "@/lib/loyalty-stamps";
import {
  CARD_DEFAULTS,
  CARD_TYPES,
  cardStepProblems,
  cardSummary,
  isWizardType,
  OPEN_LIMITS,
  readCardDraft,
  WIZARD_STEPS,
} from "@/lib/card-wizard";
import type { CardDraft, CardTypeId, WizardLimits, WizardType } from "@/lib/card-wizard";

const ICONS: Record<CardTypeId, LucideIcon> = {
  stamp: Stamp,
  points: Award,
  prepaid: Wallet,
  membership: Crown,
  visit_pack: Package,
  coupon: Ticket,
  gift: Gift,
  rewards: Trophy,
  cashback: Percent,
  custom: SlidersHorizontal,
};
type DraftRow = {
  id: string;
  card_type: CardTypeId;
  step: number;
  data: unknown;
  updated_at: string;
};

/** Owner "Loyalty cards" hub: pick one of eight card types, start the step-by-step wizard, resume saved drafts. */
export function LoyaltyCardsHub({
  businessId,
  canWrite,
  onOpenTab,
}: {
  businessId: string;
  canWrite: boolean;
  onOpenTab?: (tab: string) => void;
}) {
  const qc = useQueryClient();
  const key = ["loyalty-drafts", businessId];
  const drafts = useQuery({
    queryKey: key,
    enabled: canWrite,
    queryFn: async () => {
      const { data, error } = await db
        .from("loyalty_program_drafts")
        .select("id, card_type, step, data, updated_at")
        .eq("business_id", businessId)
        .order("updated_at", { ascending: false });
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
  const [open, setOpen] = useState<{ type: WizardType; draft: DraftRow | null } | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ["stamp-cards", businessId] });
    void qc.invalidateQueries({ queryKey: ["stamppass-suite", businessId] });
    void qc.invalidateQueries({ queryKey: ["loyalty-counter-terminals", businessId] });
    void qc.invalidateQueries({ queryKey: ["visit-packs", businessId] });
    void qc.invalidateQueries({ queryKey: ["loyalty-accounts", businessId] });
    void qc.invalidateQueries({ queryKey: ["unified-wallets", businessId] });
    void qc.invalidateQueries({ queryKey: ["wallet-form-options"] });
  };
  async function removeDraft(id: string) {
    const { error } = await db
      .from("loyalty_program_drafts")
      .delete()
      .eq("id", id)
      .eq("business_id", businessId);
    if (error) toast.error(errorMessage(error));
    else {
      toast.success("Draft deleted");
      refresh();
    }
  }
  if (!canWrite) return null;
  const stampOff = limits.data ? !limits.data.stamp_cards_enabled : false;
  return (
    <SectionCard
      title="Create a loyalty card"
      description="Pick a card type. A few simple steps, a live preview, and you can stop any time — your progress is saved."
    >
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {CARD_TYPES.map((t) => {
          const Icon = ICONS[t.id];
          return (
            <li
              key={t.id}
              className="grid content-between gap-3 rounded-xl border border-border p-3"
            >
              <div className="grid gap-1">
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-primary/10 text-primary">
                  <Icon className="h-5 w-5" aria-hidden />
                </span>
                <p className="font-medium">{t.name}</p>
                <p className="text-xs text-muted-foreground">{t.blurb}</p>
                <p className="text-xs italic text-muted-foreground">e.g. {t.example}</p>
              </div>
              {t.availability === "ready" && isWizardType(t.id) && (
                <Button
                  size="sm"
                  variant="hero"
                  disabled={t.id === "stamp" && stampOff}
                  onClick={() => {
                    if (isWizardType(t.id)) setOpen({ type: t.id, draft: null });
                  }}
                >
                  Create card
                </Button>
              )}
              {t.availability === "existing" && (
                <Button
                  size="sm"
                  variant="glass"
                  onClick={() => {
                    if (onOpenTab) {
                      onOpenTab("settings");
                    } else {
                      document
                        .getElementById("points-programme")
                        ?.scrollIntoView({ behavior: "smooth" });
                    }
                  }}
                >
                  Set up points
                </Button>
              )}
              {(t.availability === "live" || t.availability === "soon") && (
                <Button
                  size="sm"
                  variant="glass"
                  onClick={() => {
                    if (onOpenTab) {
                      onOpenTab("balances");
                      window.setTimeout(() => {
                        document
                          .getElementById(
                            t.id === "coupon" ? "personal-vouchers" : "balance-cards",
                          )
                          ?.scrollIntoView({ behavior: "smooth" });
                      }, 80);
                    } else {
                      document
                        .getElementById(t.id === "coupon" ? "personal-vouchers" : "balance-cards")
                        ?.scrollIntoView({ behavior: "smooth" });
                    }
                  }}
                >
                  {t.id === "coupon" ? "Manage personal vouchers" : "Manage balance cards"}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {stampOff && (
        <p className="mt-3 text-xs font-medium text-destructive">
          Stamp cards are switched off for this business by ReviewGeniePro.
        </p>
      )}
      {drafts.error && (
        <p className="mt-3 text-sm text-destructive">
          Couldn't load saved drafts: {errorMessage(drafts.error)}
        </p>
      )}
      {drafts.data && drafts.data.length > 0 && (
        <div className="mt-4 grid gap-2">
          <p className="text-sm font-medium">Unfinished cards</p>
          <ul className="divide-y divide-border rounded-xl border border-border text-sm">
            {drafts.data.map((d) => {
              const name = readCardDraft(d.data).name.trim() || "Untitled card";
              const steps = isWizardType(d.card_type)
                ? WIZARD_STEPS[d.card_type]
                : WIZARD_STEPS.stamp;
              const typeName = CARD_TYPES.find((t) => t.id === d.card_type)?.name ?? "Card";
              return (
                <li
                  key={d.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3 py-2"
                >
                  <span className="min-w-0 truncate">
                    {name}{" "}
                    <span className="text-xs text-muted-foreground">
                      · {typeName} · step {Math.min(d.step, steps.length - 1) + 1} of {steps.length}{" "}
                      · saved {new Date(d.updated_at).toLocaleString()}
                    </span>
                  </span>
                  <span className="flex shrink-0 gap-1">
                    {isWizardType(d.card_type) && (
                      <Button
                        size="sm"
                        variant="glass"
                        onClick={() => {
                          if (isWizardType(d.card_type)) setOpen({ type: d.card_type, draft: d });
                        }}
                      >
                        Continue
                      </Button>
                    )}
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Delete draft ${name}`}
                      onClick={() => void removeDraft(d.id)}
                    >
                      <Trash2 />
                    </Button>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {open && (
        <CardWizardDialog
          type={open.type}
          businessId={businessId}
          draft={open.draft}
          limits={limits.data ?? OPEN_LIMITS}
          onClose={() => {
            setOpen(null);
            refresh();
          }}
        />
      )}
    </SectionCard>
  );
}

function CardWizardDialog({
  type,
  businessId,
  draft,
  limits,
  onClose,
}: {
  type: WizardType;
  businessId: string;
  draft: DraftRow | null;
  limits: WizardLimits;
  onClose: () => void;
}) {
  const catMeta = useBusinessCategoryMeta(businessId);
  const loyaltyDefaults = loyaltyDefaultsForBusiness(catMeta);
  const STEPS = WIZARD_STEPS[type];
  const isPack = type === "visit_pack";
  const [d, setD] = useState<CardDraft>(() =>
    draft ? readCardDraft(draft.data) : { ...CARD_DEFAULTS },
  );
  const [step, setStep] = useState(() => Math.min(Math.max(draft?.step ?? 0, 0), STEPS.length - 1));
  const [draftId, setDraftId] = useState<string | null>(draft?.id ?? null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">(
    draft ? "saved" : "idle",
  );
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [published, setPublished] = useState<{ id: string; name: string } | null>(null);
  const startedHere = useRef(!draft);
  const dirty = useRef(false);
  const idRef = useRef(draftId);
  idRef.current = draftId;

  async function save(data: CardDraft, atStep: number): Promise<string | null> {
    setSaveState("saving");
    const res = idRef.current
      ? await db
          .from("loyalty_program_drafts")
          .update({ data, step: atStep })
          .eq("id", idRef.current)
          .eq("business_id", businessId)
          .select("id")
          .single()
      : await db
          .from("loyalty_program_drafts")
          .insert({ business_id: businessId, card_type: type, data, step: atStep })
          .select("id")
          .single();
    if (res.error) {
      setSaveState("error");
      return null;
    }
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
    const t = window.setTimeout(() => {
      void save(d, step);
    }, 900);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, step]);

  const set = (patch: Partial<CardDraft>) => {
    dirty.current = true;
    setProblems([]);
    setD((p) => ({ ...p, ...patch }));
  };
  const go = (to: number) => {
    dirty.current = true;
    setProblems([]);
    setStep(to);
  };
  const last = STEPS.length - 1;
  const current = STEPS[step] ?? STEPS[0] ?? { id: "basics", title: "", optional: false };
  const sid = current.id;

  function next() {
    const p = cardStepProblems(type, step, d, limits);
    if (p.length) {
      setProblems(p);
      return;
    }
    go(Math.min(last, step + 1));
  }
  async function saveAndClose() {
    if (await save(d, step)) {
      toast.success("Draft saved — continue any time from Unfinished cards");
      onClose();
    } else toast.error("Couldn't save the draft. Please try again.");
  }
  async function cancel() {
    if (startedHere.current && idRef.current) {
      const { error } = await db
        .from("loyalty_program_drafts")
        .delete()
        .eq("id", idRef.current)
        .eq("business_id", businessId);
      if (error) {
        toast.error(`Couldn't delete draft: ${errorMessage(error)}`);
        return;
      }
    }
    onClose();
  }
  async function publish() {
    const p = cardStepProblems(type, last, d, limits);
    if (p.length) {
      setProblems(p);
      return;
    }
    setBusy(true);
    const id = await save(d, last);
    if (!id) {
      setBusy(false);
      toast.error("Couldn't save before publishing. Please try again.");
      return;
    }
    const { data, error } = await supabase.rpc("publish_loyalty_draft", { _draft_id: id });
    setBusy(false);
    if (error) {
      toast.error(limitAwareMessage(error, errorMessage));
      return;
    }
    setPublished({ id: data as string, name: d.name.trim() });
    toast.success(isPack ? "Visit pack is ready to sell" : "Stamp card is live");
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) {
          if (published) onClose();
          else void saveAndClose();
        }
      }}
    >
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {published
              ? isPack
                ? "Your visit pack is ready"
                : "Your stamp card is live"
              : isPack
                ? "New visit pack"
                : "New stamp card"}
          </DialogTitle>
          <DialogDescription>
            {published
              ? isPack
                ? "Sell it from Visit packs → Sell a pack below."
                : "Share the join link or print the QR code at your counter."
              : `Step ${step + 1} of ${STEPS.length}: ${current.title}${current.optional ? " (optional)" : ""}`}
          </DialogDescription>
        </DialogHeader>
        {published ? (
          <div className="grid gap-4">
            {isPack ? (
              <p className="text-sm text-muted-foreground">
                When a customer buys "{published.name}", sell it at the counter. They get a private
                link showing visits left, and staff use a visit by scanning it.
              </p>
            ) : (
              <>
                <ShareLink
                  path={`/join/${published.id}`}
                  label="Join link"
                  fileName={`join-${published.name.replace(/\W+/g, "-").toLowerCase()}`}
                />
                <p className="text-sm text-muted-foreground">
                  Customers scan the QR, type their name and mobile, and get the card on their
                  phone. Add stamps from the Counter below.
                </p>
              </>
            )}
            <div className="flex justify-end">
              <Button variant="hero" onClick={onClose}>
                Done
              </Button>
            </div>
          </div>
        ) : (
          <div className="grid gap-5">
            <ol
              className={`grid gap-1 ${STEPS.length === 4 ? "grid-cols-4" : "grid-cols-5"}`}
              aria-label="Steps"
            >
              {STEPS.map((s, i) => (
                <li key={s.id} className="grid gap-1">
                  <span
                    className={`h-1.5 rounded-full ${i <= step ? "bg-primary" : "bg-muted"}`}
                    aria-hidden
                  />
                  <span
                    className={`hidden truncate text-[11px] sm:block ${i === step ? "font-medium" : "text-muted-foreground"}`}
                    aria-current={i === step ? "step" : undefined}
                  >
                    {s.title}
                  </span>
                </li>
              ))}
            </ol>
            <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_260px]">
              <div className="grid content-start gap-3">
                {sid === "basics" && !isPack && (
                  <>
                    <div className="grid gap-1.5">
                      <Label htmlFor="wz-name">Card name</Label>
                      <Input
                        id="wz-name"
                        maxLength={80}
                        placeholder={loyaltyDefaults.cardNamePlaceholder}
                        value={d.name}
                        onChange={(e) => set({ name: e.target.value })}
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="wz-reward">What does a full card get?</Label>
                      <Input
                        id="wz-reward"
                        maxLength={120}
                        placeholder={loyaltyDefaults.rewardPlaceholder}
                        value={d.reward}
                        onChange={(e) => set({ reward: e.target.value })}
                      />
                    </div>
                  </>
                )}
                {sid === "basics" && isPack && (
                  <>
                    <div className="grid gap-1.5">
                      <Label htmlFor="wz-name">Pack name</Label>
                      <Input
                        id="wz-name"
                        maxLength={80}
                        placeholder="5 haircuts pack"
                        value={d.name}
                        onChange={(e) => set({ name: e.target.value })}
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="wz-reward">What does each visit cover?</Label>
                      <Input
                        id="wz-reward"
                        maxLength={120}
                        placeholder="Haircut"
                        value={d.reward}
                        onChange={(e) => set({ reward: e.target.value })}
                      />
                    </div>
                  </>
                )}
                {sid === "pack" && (
                  <>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="grid gap-1.5">
                        <Label htmlFor="wz-visits">Visits in the pack</Label>
                        <Input
                          id="wz-visits"
                          inputMode="numeric"
                          value={d.pack_visits}
                          onChange={(e) => set({ pack_visits: Number(e.target.value) || 0 })}
                        />
                      </div>
                      <div className="grid gap-1.5">
                        <Label htmlFor="wz-price">Pack price</Label>
                        <Input
                          id="wz-price"
                          inputMode="decimal"
                          value={d.pack_price}
                          onChange={(e) => set({ pack_price: Number(e.target.value) || 0 })}
                        />
                      </div>
                      <div className="grid gap-1.5">
                        <Label htmlFor="wz-days">Valid for (days, 0 = never expires)</Label>
                        <Input
                          id="wz-days"
                          inputMode="numeric"
                          value={d.pack_valid_days}
                          onChange={(e) => set({ pack_valid_days: Number(e.target.value) || 0 })}
                        />
                      </div>
                      <div className="grid gap-1.5">
                        <Label htmlFor="wz-per">Visits used each time</Label>
                        <Input
                          id="wz-per"
                          inputMode="numeric"
                          value={d.visits_per_redeem}
                          onChange={(e) => set({ visits_per_redeem: Number(e.target.value) || 0 })}
                        />
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Validity starts on the day the pack is sold. You can sell at a different price
                      at the counter if you agree a discount.
                    </p>
                  </>
                )}
                {sid === "rules" && (
                  <>
                    <div className="grid gap-1.5">
                      <Label htmlFor="wz-req">
                        Stamps needed for the reward{" "}
                        <span className="text-xs text-muted-foreground">
                          (2–{Math.min(50, limits.max_stamps_required)})
                        </span>
                      </Label>
                      <Input
                        id="wz-req"
                        inputMode="numeric"
                        value={d.stamps_required}
                        onChange={(e) => set({ stamps_required: Number(e.target.value) || 0 })}
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="wz-cool">
                        Minutes between stamps{" "}
                        <span className="text-xs text-muted-foreground">
                          (stops the same visit being stamped twice)
                        </span>
                      </Label>
                      <Input
                        id="wz-cool"
                        inputMode="numeric"
                        value={d.cooldown_minutes}
                        onChange={(e) => set({ cooldown_minutes: Number(e.target.value) || 0 })}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Staff add stamps at the counter by scanning the customer's card. Cards don't
                      expire.
                    </p>
                  </>
                )}
                {sid === "share" && (
                  <>
                    <label className="flex items-center justify-between rounded-xl border border-border px-3 py-2 text-sm font-medium">
                      Let customers share with a friend
                      <Switch
                        checked={d.referral_enabled}
                        onCheckedChange={(c) => set({ referral_enabled: c })}
                      />
                    </label>
                    {!limits.referrals_enabled && (
                      <p className="text-xs font-medium text-destructive">
                        Share with a friend is switched off by ReviewGeniePro right now, so
                        customers won't see it.
                      </p>
                    )}
                    {d.referral_enabled && (
                      <div className="grid items-end gap-3 sm:grid-cols-3">
                        <div className="grid gap-1.5">
                          <Label htmlFor="wz-rb">
                            Bonus for sharer{" "}
                            <span className="text-xs text-muted-foreground">
                              (max {limits.max_referrer_bonus})
                            </span>
                          </Label>
                          <Input
                            id="wz-rb"
                            inputMode="numeric"
                            value={d.referrer_bonus_stamps}
                            onChange={(e) =>
                              set({ referrer_bonus_stamps: Number(e.target.value) || 0 })
                            }
                          />
                        </div>
                        <div className="grid gap-1.5">
                          <Label htmlFor="wz-fb">
                            Bonus for friend{" "}
                            <span className="text-xs text-muted-foreground">
                              (max {limits.max_friend_bonus})
                            </span>
                          </Label>
                          <Input
                            id="wz-fb"
                            inputMode="numeric"
                            value={d.friend_bonus_stamps}
                            onChange={(e) =>
                              set({ friend_bonus_stamps: Number(e.target.value) || 0 })
                            }
                          />
                        </div>
                        <div className="grid gap-1.5">
                          <Label htmlFor="wz-rl">
                            Friends / 30 days{" "}
                            <span className="text-xs text-muted-foreground">
                              (max {limits.max_referrals_per_month})
                            </span>
                          </Label>
                          <Input
                            id="wz-rl"
                            inputMode="numeric"
                            value={d.referral_monthly_limit}
                            onChange={(e) =>
                              set({ referral_monthly_limit: Number(e.target.value) || 0 })
                            }
                          />
                        </div>
                      </div>
                    )}
                    <p className="text-xs text-muted-foreground">
                      Both get their bonus once, when the friend collects their first stamp. You can
                      skip this step.
                    </p>
                  </>
                )}
                {sid === "design" && (
                  <>
                    <div className="grid gap-1.5">
                      <Label htmlFor="wz-color">Card colour</Label>
                      <Input
                        id="wz-color"
                        type="color"
                        className="h-10 w-24"
                        value={d.color}
                        onChange={(e) => set({ color: e.target.value })}
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="wz-terms">Terms shown to customers (optional)</Label>
                      <Textarea
                        id="wz-terms"
                        maxLength={300}
                        placeholder="One stamp per visit. Not valid with other offers."
                        value={d.terms}
                        onChange={(e) => set({ terms: e.target.value })}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Your business name and logo are added to the card automatically.
                    </p>
                  </>
                )}
                {sid === "review" && (
                  <ul className="grid gap-2 text-sm">
                    <li className="font-medium">
                      {d.name.trim() || (isPack ? "Untitled pack" : "Untitled card")}
                    </li>
                    {cardSummary(type, d, limits).map((line) => (
                      <li key={line} className="flex gap-2">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
                        {line}
                      </li>
                    ))}
                    {d.terms.trim() && (
                      <li className="text-xs text-muted-foreground">Terms: {d.terms.trim()}</li>
                    )}
                  </ul>
                )}
                {problems.length > 0 && (
                  <ul
                    className="alert-clear-error grid gap-1 rounded-lg border p-3 text-sm font-medium"
                    role="alert"
                  >
                    {problems.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                )}
              </div>
              {isPack ? <PackPreview d={d} /> : <CardPreview d={d} />}
            </div>
            <div className="grid gap-2 border-t border-border pt-3 sm:flex sm:items-center sm:justify-between">
              <p className="text-xs text-muted-foreground" aria-live="polite">
                {saveState === "saving"
                  ? "Saving…"
                  : saveState === "saved"
                    ? "Progress saved"
                    : saveState === "error"
                      ? "Couldn't save progress — check your connection"
                      : "Changes save automatically"}
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="ghost" onClick={() => void cancel()}>
                  Cancel
                </Button>
                <Button variant="glass" onClick={() => void saveAndClose()}>
                  Save as draft
                </Button>
                {step > 0 && (
                  <Button variant="glass" onClick={() => go(step - 1)}>
                    <ArrowLeft /> Back
                  </Button>
                )}
                {current.optional && step < last && (
                  <Button variant="ghost" onClick={() => go(step + 1)}>
                    Skip
                  </Button>
                )}
                {step < last ? (
                  <Button variant="hero" onClick={next}>
                    Continue <ArrowRight />
                  </Button>
                ) : (
                  <Button variant="hero" disabled={busy} onClick={() => void publish()}>
                    {busy ? <Loader2 className="animate-spin" /> : <CreditCard />} Publish and
                    activate
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Live preview of the customer's card, drawn with the same card the customer page uses. */
function CardPreview({ d }: { d: CardDraft }) {
  const total = Math.min(Math.max(d.stamps_required || 0, 2), 50);
  const filled = Math.min(3, total - 1);
  return (
    <div className="mx-auto w-full max-w-[280px]" aria-label="Card preview">
      <StampCardFace
        title={d.name.trim() || "Card name"}
        subtitle={`${filled} of ${total} stamps · ${d.reward.trim() || "your reward"}`}
        pill={`${Math.round((filled / total) * 100)}%`}
        stamps={filled}
        required={total}
        color={d.color}
      />
      <p className="mt-2 text-center text-[11px] text-muted-foreground">
        {total > 20
          ? `20 slots shown · ${total} total · Example with ${filled} stamps collected`
          : `Example with ${filled} stamps collected`}
      </p>
    </div>
  );
}

/** Live preview of a visit pack as the customer sees it. */
function PackPreview({ d }: { d: CardDraft }) {
  const total = Math.min(Math.max(d.pack_visits || 0, 1), 500);
  const used = Math.min(1, total - 1);
  return (
    <div className="mx-auto w-full max-w-[280px]" aria-label="Pack preview">
      <CardFace
        label="Visit pack"
        title={d.name.trim() || "Pack name"}
        subtitle={d.reward.trim() || "Service"}
        color={d.color}
      >
        <CardFigure
          value={total - used}
          unit={`of ${total} visits left`}
          note={d.pack_valid_days > 0 ? `Valid ${d.pack_valid_days} days` : "No expiry"}
        />
      </CardFace>
      <p className="mt-2 text-center text-[11px] text-muted-foreground">
        Example after {used} visit used
      </p>
    </div>
  );
}
