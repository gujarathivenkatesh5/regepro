import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Bell,
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  Dices,
  Flame,
  Gift,
  Loader2,
  Palette,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Progress } from "@/components/ui/progress";
import { SectionCard, Stat } from "@/components/manage/shared";
import { LiveUsedProof } from "@/components/loyalty/LiveUsedProof";
import { SpinWheel } from "@/components/loyalty/SpinWheel";
import { StampCardFace } from "@/components/loyalty/StampCardFace";
import { StampPassDesignGallery } from "@/components/loyalty/StampPassDesignGallery";
import { CardPrintKit } from "@/components/loyalty/CardPrintKit";
import { StampPassGuides } from "@/components/loyalty/StampPassGuides";
import { CardShareKit } from "@/components/loyalty/CardShareKit";
import { useBusinessCategoryMeta } from "@/components/ops/common";
import { db } from "@/lib/db";
import {
  STAMPPASS_ICONS,
  STAMPPASS_SHAPES,
  loadLocalCardDesign,
  loyaltyDefaultsForBusiness,
  saveLocalCardDesign,
  type CardPalette,
  type StampPassIconId,
  type StampPassShape,
  type WalletPlatform,
} from "@/lib/stamppass-themes";
import { removeSolidLogoBackground } from "@/lib/logo-bg-remove";
import {
  BG_PATTERNS,
  CHALLENGE_LAYOUTS,
  DEFAULT_SPIN_PRIZES,
  prizeOddsPercent,
  STAMP_STYLES,
  WEEKDAYS,
  type BgPattern,
  type ChallengeLayout,
  type EarnByMode,
  type RestPeriod,
  type SpinPrize,
  type StampStyle,
} from "@/lib/stamppass-rules";
import {
  challengeCheckIn,
  collectOrUndoGift,
  deleteChallengeCard,
  deleteChallengeProgram,
  deleteLoyaltyGift,
  deleteSpinCard,
  deleteSpinProgram,
  getStampPassSuite,
  importLoyaltyCsv,
  issueChallengeCard,
  issueSpinCard,
  saveCardEnhancement,
  saveChallengeProgram,
  saveLoyaltyAutomations,
  saveSpinProgram,
  spinCardAddVisit,
  spinWheelDraw,
  type JoinQuestionItem,
} from "@/lib/stamppass.functions";

type SuiteTab = "spin" | "challenge" | "gifts" | "design" | "automations" | "import" | "guides";

export function StampPassSuite({
  businessId,
  businessName = "Your business",
  canWrite,
}: {
  businessId: string;
  businessName?: string;
  canWrite: boolean;
}) {
  const qc = useQueryClient();
  const catMeta = useBusinessCategoryMeta(businessId);
  const loyaltyDefaults = loyaltyDefaultsForBusiness(catMeta);
  const [tab, setTab] = useState<SuiteTab>("spin");
  const [busy, setBusy] = useState(false);
  const [proof, setProof] = useState<{ customerName: string; rewardTitle: string } | null>(null);
  const [lastSpin, setLastSpin] = useState<{
    cardId: string;
    title: string;
    blank: boolean;
  } | null>(null);

  const loadFn = useServerFn(getStampPassSuite);
  const saveSpinFn = useServerFn(saveSpinProgram);
  const deleteSpinProgFn = useServerFn(deleteSpinProgram);
  const deleteSpinCardFn = useServerFn(deleteSpinCard);
  const issueSpinFn = useServerFn(issueSpinCard);
  const visitSpinFn = useServerFn(spinCardAddVisit);
  const drawSpinFn = useServerFn(spinWheelDraw);
  const giftFn = useServerFn(collectOrUndoGift);
  const deleteGiftFn = useServerFn(deleteLoyaltyGift);
  const saveChalFn = useServerFn(saveChallengeProgram);
  const deleteChalProgFn = useServerFn(deleteChallengeProgram);
  const deleteChalCardFn = useServerFn(deleteChallengeCard);
  const issueChalFn = useServerFn(issueChallengeCard);
  const checkInFn = useServerFn(challengeCheckIn);
  const saveAutoFn = useServerFn(saveLoyaltyAutomations);
  const saveEnhFn = useServerFn(saveCardEnhancement);
  const importFn = useServerFn(importLoyaltyCsv);

  const q = useQuery({
    queryKey: ["stamppass-suite", businessId],
    queryFn: () => loadFn({ data: { businessId } }),
  });

  // Form states
  const [spinForm, setSpinForm] = useState({
    name: "Lucky Spin Wheel",
    visitsPerSpin: 3,
    allowPhoneSpin: true,
    doubleDays: [] as number[],
    prizes: DEFAULT_SPIN_PRIZES as SpinPrize[],
  });
  const [newPrize, setNewPrize] = useState({ title: "", weight: 20, blank: false });
  const [spinMember, setSpinMember] = useState({ programId: "", customerName: "", phone: "" });

  const [chalForm, setChalForm] = useState({
    name: "14-Day Streak Challenge",
    reward: "Free Signature Treat",
    days: 14,
    layout: "weeks" as ChallengeLayout,
    restPer: "week" as RestPeriod,
    restDays: 1,
    closedDays: [] as number[],
    countAfterMinutes: 0 as 0 | 15 | 30 | 60 | 120,
    reminderHour: 19 as number | null,
    finishLabel: "",
    finishUrl: "",
  });
  const [chalMember, setChalMember] = useState({ programId: "", customerName: "", phone: "" });

  const [autoForm, setAutoForm] = useState({
    birthdayEnabled: false,
    birthdayGift: "Free birthday treat",
    birthdayMessage: "Happy Birthday! Show this message on your next visit for a special treat.",
    winBackEnabled: false,
    winBackDays: 30,
    winBackMessage: "We miss you! Visit us soon and enjoy a warm welcome back.",
    challengeReminderEnabled: true,
    quietStartHour: 21,
    quietEndHour: 8,
    weeklyMessageLimit: 2,
    expireWarningDays: 7,
    stationEnabled: true,
  });

  const [designProgramId, setDesignProgramId] = useState("");
  const [designForm, setDesignForm] = useState({
    stampStyle: "ink_seal" as StampStyle,
    bgPattern: "rings" as BgPattern,
    treatAt: "" as string,
    treat: "",
    earnBy: "visit" as EarnByMode,
    amountPerStamp: 100,
    doubleDays: [] as number[],
    allowPhoneRedeem: true,
    stampAgain: "owners" as "owners" | "anyone",
    expireAfterDays: 0,
  });
  const [previewLogoUrl, setPreviewLogoUrl] = useState<string | null>(null);
  const [removingBg, setRemovingBg] = useState(false);
  const [previewPlatform, setPreviewPlatform] = useState<WalletPlatform>("apple");
  const [previewProgress, setPreviewProgress] = useState(35);
  const [designColor, setDesignColor] = useState("#23352d");
  const [designIcon, setDesignIcon] = useState<StampPassIconId>(loyaltyDefaults.defaultIcon);
  const [designShape, setDesignShape] = useState<StampPassShape>("circle");
  const [designWatermark, setDesignWatermark] = useState(true);
  const [designPalette, setDesignPalette] = useState<Partial<CardPalette>>({});
  const [coverImageUrl, setCoverImageUrl] = useState("");
  const [termsText, setTermsText] = useState("");
  const [joinHeadline, setJoinHeadline] = useState("");
  const [joinWelcome, setJoinWelcome] = useState("");
  const [welcomeBonus, setWelcomeBonus] = useState(0);
  const [phoneMode, setPhoneMode] = useState<"required" | "optional" | "hidden">("required");
  const [phoneLabel, setPhoneLabel] = useState<"phone" | "whatsapp">("phone");
  const [emailMode, setEmailMode] = useState<"required" | "optional" | "hidden">("optional");
  const [birthdayMode, setBirthdayMode] = useState<"optional" | "hidden">("optional");
  const [extraQuestions, setExtraQuestions] = useState<JoinQuestionItem[]>([]);

  const [csvText, setCsvText] = useState("");
  const [csvKind, setCsvKind] = useState<"customers_only" | "stamp" | "spin" | "challenge">(
    "customers_only",
  );
  const [csvProgramId, setCsvProgramId] = useState("");
  const [csvConsent, setCsvConsent] = useState(false);
  const [csvResult, setCsvResult] = useState<{
    imported: number;
    skipped: number;
    totalRows: number;
    problems: string[];
  } | null>(null);

  useEffect(() => {
    const a = q.data?.automation;
    if (!a) return;
    setAutoForm({
      birthdayEnabled: !!a.birthday_enabled,
      birthdayGift: a.birthday_gift ?? "Free birthday treat",
      birthdayMessage: a.birthday_message ?? "",
      winBackEnabled: !!a.win_back_enabled,
      winBackDays: Number(a.win_back_days ?? 30),
      winBackMessage: a.win_back_message ?? "",
      challengeReminderEnabled: a.challenge_reminder_enabled !== false,
      quietStartHour: Number(a.quiet_start_hour ?? 21),
      quietEndHour: Number(a.quiet_end_hour ?? 8),
      weeklyMessageLimit: Number(a.weekly_message_limit ?? 2),
      expireWarningDays: Number(a.expire_warning_days ?? 7),
      stationEnabled: a.station_enabled !== false,
    });
  }, [q.data?.automation]);

  const d = q.data;
  const resolvedBizName = d?.businessName || businessName;
  const stampProgs = d?.stampPrograms ?? [];
  const spinProgs = d?.spinPrograms ?? [];
  const spinCards = d?.spinCards ?? [];
  const chalProgs = d?.challengePrograms ?? [];
  const chalCards = d?.challengeCards ?? [];
  const gifts = d?.gifts ?? [];
  const pendingGifts = gifts.filter((g) => !g.redeemed_at);
  const metrics = d?.metrics ?? { newRegulars: 0, slippingAway: 0, goneQuiet: 0, phoneRedemptions15m: 0 };
  const odds = prizeOddsPercent(spinForm.prizes);
  const activeDesignProg = stampProgs.find((p) => p.id === designProgramId) ?? stampProgs[0] ?? null;

  useEffect(() => {
    if (!activeDesignProg) return;
    const saved = (d?.enhancements ?? []).find((e) => e.program_id === activeDesignProg.id);
    setDesignForm({
      stampStyle: saved?.stamp_style ?? "ink_seal",
      bgPattern: saved?.bg_pattern ?? "none",
      treatAt: saved?.treat_at ? String(saved.treat_at) : "",
      treat: saved?.treat ?? "",
      earnBy: saved?.earn_by ?? "visit",
      amountPerStamp: Number(saved?.amount_per_stamp ?? 100),
      doubleDays: Array.isArray(saved?.double_days) ? saved.double_days : [],
      allowPhoneRedeem: saved?.allow_phone_redeem !== false,
      stampAgain: saved?.stamp_again ?? "owners",
      expireAfterDays: Number(saved?.expire_after_days ?? 0),
    });
    const localPrefs = loadLocalCardDesign(activeDesignProg.id);
    setDesignColor(activeDesignProg.color || "#23352d");
    setDesignIcon(
      (saved?.icon as StampPassIconId | undefined) ?? localPrefs.icon ?? loyaltyDefaults.defaultIcon,
    );
    setDesignShape((saved?.shape as StampPassShape | undefined) ?? localPrefs.shape ?? "circle");
    setDesignWatermark(saved?.watermark ?? (localPrefs.watermark !== false));
    setDesignPalette(
      (saved?.palette_json && Object.keys(saved.palette_json).length > 0
        ? saved.palette_json
        : localPrefs.palette) ?? {},
    );
    setCoverImageUrl(saved?.cover_image_url ?? "");
    setTermsText(saved?.terms_text ?? "");
    setJoinHeadline(saved?.join_headline ?? "");
    setJoinWelcome(saved?.join_welcome ?? "");
    setWelcomeBonus(Number(saved?.welcome_bonus ?? 0));
    setPhoneMode(saved?.phone_mode ?? "required");
    setPhoneLabel(saved?.phone_label ?? "phone");
    setEmailMode(saved?.email_mode ?? "optional");
    setBirthdayMode(saved?.birthday_mode ?? "optional");
    setExtraQuestions(Array.isArray(saved?.extra_questions_json) ? saved.extra_questions_json : []);
  }, [activeDesignProg?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (d?.businessLogoUrl && !previewLogoUrl) setPreviewLogoUrl(d.businessLogoUrl);
  }, [d?.businessLogoUrl, previewLogoUrl]);

  async function run(action: () => Promise<void>, okMsg?: string) {
    setBusy(true);
    try {
      await action();
      if (okMsg) toast.success(okMsg);
      await Promise.all([
        q.refetch(),
        qc.invalidateQueries({ queryKey: ["loyalty", businessId] }),
        qc.invalidateQueries({ queryKey: ["stamp-cards", businessId] }),
        qc.invalidateQueries({ queryKey: ["card-holders", businessId] }),
        qc.invalidateQueries({ queryKey: ["loyalty-counter-terminals", businessId] }),
        qc.invalidateQueries({ queryKey: ["footfall-engine", businessId] }),
        qc.invalidateQueries({ queryKey: ["unified-wallets", businessId] }),
      ]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4">
      {q.error && (
        <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-sm">
          <span>{q.error instanceof Error ? q.error.message : "Could not load loyalty studio."}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>Retry</Button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Spin-to-Win wheels"
          value={spinProgs.length}
          hint={`${spinCards.length} customer passes`}
        />
        <Stat
          label="Streak Challenges"
          value={chalProgs.length}
          hint={`${chalCards.length} active challengers`}
        />
        <Stat
          label="Prizes to collect"
          value={pendingGifts.length}
          hint={`${gifts.length} total gifts`}
        />
        <Stat
          label="Quiet hours"
          value={`${autoForm.quietStartHour}:00–${autoForm.quietEndHour}:00`}
          hint={`Max ${autoForm.weeklyMessageLimit}/wk per customer`}
        />
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: "spin", label: "Spin to Win", Icon: Dices, count: spinProgs.length },
            { id: "challenge", label: "Challenges", Icon: Flame, count: chalProgs.length },
            { id: "gifts", label: "Gifts & Prizes", Icon: Gift, count: pendingGifts.length },
            { id: "design", label: "Design & Share", Icon: Palette, count: stampProgs.length },
            { id: "automations", label: "Automations", Icon: Bell, count: null },
            { id: "import", label: "CSV Import", Icon: Upload, count: null },
            { id: "guides", label: "Guides", Icon: BookOpen, count: null },
          ] as const
        ).map(({ id, label, Icon, count }) => (
          <Button
            key={id}
            size="sm"
            variant={tab === id ? "default" : "outline"}
            onClick={() => setTab(id)}
          >
            <Icon className="size-4" /> {label}
            {count !== null && (
              <span
                className={`ml-1 rounded-full px-1.5 text-[11px] tabular-nums ${tab === id ? "bg-primary-foreground/20 text-primary-foreground" : "bg-muted text-foreground"}`}
              >
                {count}
              </span>
            )}
          </Button>
        ))}
      </div>

      {q.isLoading && (
        <div className="grid place-items-center rounded-2xl border border-border bg-card py-12">
          <Loader2 className="size-5 animate-spin text-primary" />
        </div>
      )}

      {/* TAB 1: SPIN TO WIN */}
      {tab === "spin" && (
        <SectionCard
          title="Spin-to-Win Prize Wheel"
          description="Visits unlock a weighted wheel spin drawn securely on the server (CSPRNG). Won prizes land in the Gifts queue for staff handover."
        >
          {canWrite && (
            <div className="mb-5 grid gap-3 rounded-xl border border-border bg-surface-alt/70 p-4">
              <div className="grid gap-3 md:grid-cols-3">
                <div className="grid gap-1">
                  <Label>Wheel name</Label>
                  <Input
                    value={spinForm.name}
                    onChange={(e) => setSpinForm({ ...spinForm, name: e.target.value })}
                  />
                </div>
                <div className="grid gap-1">
                  <Label>Visits per spin</Label>
                  <Input
                    type="number"
                    min={1}
                    max={50}
                    value={spinForm.visitsPerSpin}
                    onChange={(e) =>
                      setSpinForm({
                        ...spinForm,
                        visitsPerSpin: Math.max(1, Number(e.target.value) || 1),
                      })
                    }
                  />
                </div>
                <label className="flex min-h-9 items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm">
                  <span>Allow customer phone spin</span>
                  <Switch
                    checked={spinForm.allowPhoneSpin}
                    onCheckedChange={(c) => setSpinForm({ ...spinForm, allowPhoneSpin: c })}
                  />
                </label>
              </div>
              <div className="grid gap-1">
                <Label>Double-visit days (2× visits toward a spin)</Label>
                <div className="flex flex-wrap gap-1.5">
                  {WEEKDAYS.map((w) => {
                    const on = spinForm.doubleDays.includes(w.id);
                    return (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() =>
                          setSpinForm({
                            ...spinForm,
                            doubleDays: on
                              ? spinForm.doubleDays.filter((x) => x !== w.id)
                              : [...spinForm.doubleDays, w.id],
                          })
                        }
                        className={`rounded-md border px-2 py-1 text-xs transition-colors ${on ? "border-primary bg-primary/15 font-semibold text-primary" : "border-border text-muted-foreground"}`}
                      >
                        {w.short}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_250px] lg:items-center">
                <div className="grid gap-1.5">
                  <Label>Weighted prize slices</Label>
                  <div className="grid gap-1.5">
                    {spinForm.prizes.map((p, i) => (
                      <div
                        key={`${p.title}-${i}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs"
                      >
                        <span className="font-medium">
                          {p.title}{" "}
                          {p.blank && (
                            <Badge variant="outline" className="ml-1">
                              No prize
                            </Badge>
                          )}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="tabular-nums text-muted-foreground">
                            Weight {p.weight} ({odds[i]}%)
                          </span>
                          {spinForm.prizes.length > 2 && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                setSpinForm({
                                  ...spinForm,
                                  prizes: spinForm.prizes.filter((_, idx) => idx !== i),
                                })
                              }
                            >
                              Remove
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-2">
                  <Input
                    placeholder="New prize title"
                    className="min-w-[140px] flex-1"
                    value={newPrize.title}
                    onChange={(e) => setNewPrize({ ...newPrize, title: e.target.value })}
                  />
                  <Input
                    type="number"
                    min={1}
                    max={1000}
                    className="w-20"
                    placeholder="Weight"
                    value={newPrize.weight}
                    onChange={(e) =>
                      setNewPrize({ ...newPrize, weight: Math.max(1, Number(e.target.value) || 1) })
                    }
                  />
                  <label className="flex items-center gap-1.5 px-2 text-xs">
                    <input
                      type="checkbox"
                      checked={newPrize.blank}
                      onChange={(e) => setNewPrize({ ...newPrize, blank: e.target.checked })}
                    />{" "}
                    Blank
                  </label>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!newPrize.title.trim() || spinForm.prizes.length >= 12}
                    onClick={() => {
                      setSpinForm({
                        ...spinForm,
                        prizes: [
                          ...spinForm.prizes,
                          {
                            title: newPrize.title.trim(),
                            weight: newPrize.weight,
                            blank: newPrize.blank,
                          },
                        ],
                      });
                      setNewPrize({ title: "", weight: 20, blank: false });
                    }}
                  >
                    <Plus className="size-3.5" /> Add slice
                  </Button>
                </div>
                </div>
                <div className="rounded-xl border border-border bg-card p-3">
                  <p className="mb-1 text-center text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Live wheel preview</p>
                  <SpinWheel prizes={spinForm.prizes} size={220} disabled />
                </div>
              </div>
              <Button
                variant="hero"
                className="w-fit"
                disabled={busy || !spinForm.name.trim()}
                onClick={() =>
                  void run(
                    () => saveSpinFn({ data: { businessId, ...spinForm } }).then(() => undefined),
                    "Spin wheel created!",
                  )
                }
              >
                <Dices /> Create Spin-to-Win wheel
              </Button>
            </div>
          )}

          {spinProgs.length > 0 && (
            <div className="mb-4 flex flex-wrap gap-2">
              {spinProgs.map((p) => (
                <div key={p.id} className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5 text-xs">
                  <span className="font-medium">{p.name}</span>
                  <span className="text-muted-foreground tabular-nums">{p.visits_per_spin} visits/spin</span>
                  {canWrite && (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-6 text-destructive hover:text-destructive"
                      aria-label={`Delete wheel ${p.name}`}
                      disabled={busy}
                      onClick={() => {
                        if (!window.confirm(`Delete Spin-to-Win wheel “${p.name}” and its customer passes?`)) return;
                        void run(
                          () =>
                            deleteSpinProgFn({ data: { businessId, id: p.id } }).then(() => {
                              setSpinMember((m) => (m.programId === p.id ? { ...m, programId: "" } : m));
                            }),
                          "Spin wheel deleted",
                        );
                      }}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}

          {spinProgs.length > 0 && canWrite && (
            <div className="mb-5 grid gap-2 rounded-xl border border-border bg-surface-alt/40 p-4 sm:grid-cols-2 xl:grid-cols-4">
              <select
                aria-label="Spin wheel programme"
                className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-sm"
                value={spinProgs.some((p) => p.id === spinMember.programId) ? spinMember.programId : (spinProgs[0]?.id ?? "")}
                onChange={(e) => setSpinMember({ ...spinMember, programId: e.target.value })}
              >
                {spinProgs.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.visits_per_spin} visits/spin)
                  </option>
                ))}
              </select>
              <Input
                placeholder="Customer name"
                value={spinMember.customerName}
                onChange={(e) => setSpinMember({ ...spinMember, customerName: e.target.value })}
              />
              <Input
                placeholder="Mobile number"
                value={spinMember.phone}
                onChange={(e) => setSpinMember({ ...spinMember, phone: e.target.value })}
              />
              <Button
                disabled={
                  busy || !spinMember.customerName.trim() || spinMember.phone.trim().length < 6
                }
                onClick={() =>
                  void run(
                    () =>
                      issueSpinFn({
                        data: {
                          businessId,
                          programId: spinMember.programId || spinProgs[0]?.id || "",
                          customerName: spinMember.customerName.trim(),
                          phone: spinMember.phone.trim(),
                        },
                      }).then(() => setSpinMember({ ...spinMember, customerName: "", phone: "" })),
                    "Spin card issued!",
                  )
                }
              >
                <Plus /> Issue spin card
              </Button>
            </div>
          )}

          <div className="grid gap-2.5">
            {spinCards.map((c) => {
              const prog = spinProgs.find((p) => p.id === c.program_id);
              const need = Number(prog?.visits_per_spin ?? 3);
              const canSpin = Number(c.visits_balance) >= need;
              return (
                <article
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4"
                >
                  <div>
                    <p className="font-medium">
                      {c.customer_name}{" "}
                      <span className="ml-1 font-mono text-xs text-muted-foreground">{c.code}</span>
                    </p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {prog?.name ?? "Wheel"} · {c.visits_balance}/{need} visits ready ·{" "}
                      {c.total_spins} spins used
                    </p>
                    {lastSpin && lastSpin.cardId === c.id && (
                      <p
                        className={`mt-1 text-xs font-semibold ${lastSpin.blank ? "text-muted-foreground" : "text-success"}`}
                      >
                        {lastSpin.blank
                          ? `Spun: ${lastSpin.title} (no prize)`
                          : `Won: ${lastSpin.title} — added to Gifts queue!`}
                      </p>
                    )}
                  </div>
                  {canWrite && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          void run(() =>
                            visitSpinFn({ data: { businessId, cardId: c.id, count: 1 } }).then(
                              (r) => {
                                toast.success(
                                  r.doubled
                                    ? `Double day! +${r.added} visits`
                                    : `+${r.added} visit added`,
                                );
                              },
                            ),
                          )
                        }
                      >
                        +1 Visit
                      </Button>
                      <Button
                        size="sm"
                        variant={canSpin ? "hero" : "outline"}
                        disabled={busy || !canSpin}
                        onClick={() =>
                          void run(() =>
                            drawSpinFn({ data: { businessId, cardId: c.id, byPhone: false } }).then(
                              (r) => {
                                setLastSpin({ cardId: c.id, title: r.prize.title, blank: r.blank });
                                if (!r.blank)
                                  toast.success(`Winner! ${r.prize.title} added to Gifts`);
                                else toast(r.prize.title);
                              },
                            ),
                          )
                        }
                      >
                        <Sparkles className="size-3.5" /> Spin wheel
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-8 text-destructive hover:text-destructive"
                        aria-label={`Delete spin card ${c.code}`}
                        disabled={busy}
                        onClick={() => {
                          if (!window.confirm(`Delete spin card ${c.code} (${c.customer_name})?`)) return;
                          void run(
                            () => deleteSpinCardFn({ data: { businessId, id: c.id } }).then(() => undefined),
                            "Spin card deleted",
                          );
                        }}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  )}
                </article>
              );
            })}
            {spinCards.length === 0 && (
              <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                Create a Spin-to-Win wheel and issue your first customer card above.
              </p>
            )}
          </div>
        </SectionCard>
      )}

      {/* TAB 2: CHALLENGE STREAK CARDS (9TH TYPE) */}
      {tab === "challenge" && (
        <SectionCard
          title="Challenge Streak Cards (9th Card Type)"
          description="Come in every day for a set streak. Closed weekdays never break a streak; missed open days consume rest days before resetting."
        >
          {canWrite && (
            <div className="mb-5 grid gap-3 rounded-xl border border-border bg-surface-alt/70 p-4">
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <div className="grid gap-1">
                  <Label>Challenge name</Label>
                  <Input
                    value={chalForm.name}
                    onChange={(e) => setChalForm({ ...chalForm, name: e.target.value })}
                  />
                </div>
                <div className="grid gap-1">
                  <Label>Reward</Label>
                  <Input
                    value={chalForm.reward}
                    onChange={(e) => setChalForm({ ...chalForm, reward: e.target.value })}
                  />
                </div>
                <div className="grid gap-1">
                  <Label>Days target (3–60)</Label>
                  <Input
                    type="number"
                    min={3}
                    max={60}
                    value={chalForm.days}
                    onChange={(e) =>
                      setChalForm({
                        ...chalForm,
                        days: Math.min(60, Math.max(3, Number(e.target.value) || 7)),
                      })
                    }
                  />
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="sp-chal-layout">Display layout</Label>
                  <select
                    id="sp-chal-layout"
                    className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-sm"
                    value={chalForm.layout}
                    onChange={(e) =>
                      setChalForm({ ...chalForm, layout: e.target.value as ChallengeLayout })
                    }
                  >
                    {CHALLENGE_LAYOUTS.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-1">
                  <Label>Rest days allowed</Label>
                  <Input
                    type="number"
                    min={0}
                    max={10}
                    value={chalForm.restDays}
                    onChange={(e) =>
                      setChalForm({
                        ...chalForm,
                        restDays: Math.min(10, Math.max(0, Number(e.target.value) || 0)),
                      })
                    }
                  />
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="sp-chal-rest">Rest allowance</Label>
                  <select
                    id="sp-chal-rest"
                    className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-sm"
                    value={chalForm.restPer}
                    onChange={(e) =>
                      setChalForm({ ...chalForm, restPer: e.target.value as RestPeriod })
                    }
                  >
                    <option value="week">Per week</option>
                    <option value="total">Total challenge</option>
                  </select>
                </div>
                <div className="grid gap-1 md:col-span-2">
                  <Label>Closed weekdays (won&apos;t break streak)</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {WEEKDAYS.map((w) => {
                      const on = chalForm.closedDays.includes(w.id);
                      return (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() =>
                            setChalForm({
                              ...chalForm,
                              closedDays: on
                                ? chalForm.closedDays.filter((x) => x !== w.id)
                                : [...chalForm.closedDays, w.id],
                            })
                          }
                          className={`rounded-md border px-2 py-1 text-xs transition-colors ${on ? "border-primary bg-primary/15 font-semibold text-primary" : "border-border text-muted-foreground"}`}
                        >
                          {w.short}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="sp-chal-after">Count check-in after</Label>
                  <select
                    id="sp-chal-after"
                    className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-sm"
                    value={chalForm.countAfterMinutes}
                    onChange={(e) =>
                      setChalForm({
                        ...chalForm,
                        countAfterMinutes: Number(e.target.value) as 0 | 15 | 30 | 60 | 120,
                      })
                    }
                  >
                    <option value={0}>Immediately</option>
                    <option value={15}>15 minutes</option>
                    <option value={30}>30 minutes</option>
                    <option value={60}>1 hour</option>
                    <option value={120}>2 hours</option>
                  </select>
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="sp-chal-rem">Evening reminder hour</Label>
                  <select
                    id="sp-chal-rem"
                    className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-sm"
                    value={chalForm.reminderHour === null ? "" : String(chalForm.reminderHour)}
                    onChange={(e) =>
                      setChalForm({
                        ...chalForm,
                        reminderHour: e.target.value === "" ? null : Number(e.target.value),
                      })
                    }
                  >
                    <option value="">Off</option>
                    {[12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22].map((h) => (
                      <option key={h} value={h}>
                        {String(h).padStart(2, "0")}:00
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-1">
                  <Label>Finish button label (optional)</Label>
                  <Input
                    maxLength={40}
                    placeholder="e.g. Book celebration"
                    value={chalForm.finishLabel}
                    onChange={(e) => setChalForm({ ...chalForm, finishLabel: e.target.value })}
                  />
                </div>
                <div className="grid gap-1">
                  <Label>Finish button URL (optional)</Label>
                  <Input
                    type="url"
                    maxLength={500}
                    placeholder="https://..."
                    value={chalForm.finishUrl}
                    onChange={(e) => setChalForm({ ...chalForm, finishUrl: e.target.value })}
                  />
                </div>
              </div>
              <Button
                variant="hero"
                className="w-fit"
                disabled={busy || !chalForm.name.trim() || !chalForm.reward.trim()}
                onClick={() =>
                  void run(
                    () =>
                      saveChalFn({
                        data: {
                          businessId,
                          ...chalForm,
                          reminderHour: chalForm.reminderHour,
                          finishLabel: chalForm.finishLabel.trim() || null,
                          finishUrl: chalForm.finishUrl.trim() || null,
                          color: "#5574FF",
                        },
                      }).then(() => undefined),
                    "Challenge created!",
                  )
                }
              >
                <CalendarCheck /> Create Challenge card
              </Button>
            </div>
          )}

          {chalProgs.length > 0 && (
            <div className="mb-4 flex flex-wrap gap-2">
              {chalProgs.map((p) => (
                <div key={p.id} className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5 text-xs">
                  <span className="font-medium">{p.name}</span>
                  <span className="text-muted-foreground tabular-nums">{p.days} days</span>
                  {canWrite && (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-6 text-destructive hover:text-destructive"
                      aria-label={`Delete challenge ${p.name}`}
                      disabled={busy}
                      onClick={() => {
                        if (!window.confirm(`Delete challenge “${p.name}” and its participant cards?`)) return;
                        void run(
                          () =>
                            deleteChalProgFn({ data: { businessId, id: p.id } }).then(() => {
                              setChalMember((m) => (m.programId === p.id ? { ...m, programId: "" } : m));
                            }),
                          "Challenge deleted",
                        );
                      }}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}

          {chalProgs.length > 0 && canWrite && (
            <div className="mb-5 grid gap-2 rounded-xl border border-border bg-surface-alt/40 p-4 sm:grid-cols-2 xl:grid-cols-4">
              <select
                aria-label="Challenge programme"
                className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-sm"
                value={chalProgs.some((p) => p.id === chalMember.programId) ? chalMember.programId : (chalProgs[0]?.id ?? "")}
                onChange={(e) => setChalMember({ ...chalMember, programId: e.target.value })}
              >
                {chalProgs.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.days} days)
                  </option>
                ))}
              </select>
              <Input
                placeholder="Customer name"
                value={chalMember.customerName}
                onChange={(e) => setChalMember({ ...chalMember, customerName: e.target.value })}
              />
              <Input
                placeholder="Mobile number"
                value={chalMember.phone}
                onChange={(e) => setChalMember({ ...chalMember, phone: e.target.value })}
              />
              <Button
                disabled={
                  busy || !chalMember.customerName.trim() || chalMember.phone.trim().length < 6
                }
                onClick={() =>
                  void run(
                    () =>
                      issueChalFn({
                        data: {
                          businessId,
                          programId: chalMember.programId || chalProgs[0]?.id || "",
                          customerName: chalMember.customerName.trim(),
                          phone: chalMember.phone.trim(),
                        },
                      }).then(() => setChalMember({ ...chalMember, customerName: "", phone: "" })),
                    "Challenge card issued!",
                  )
                }
              >
                <Plus /> Enroll challenger
              </Button>
            </div>
          )}

          <div className="grid gap-2.5">
            {chalCards.map((c) => {
              const prog = chalProgs.find((p) => p.id === c.program_id);
              const target = Number(prog?.days ?? 14);
              const pct = Math.min(
                100,
                Math.round((Number(c.balance) / Math.max(1, target)) * 100),
              );
              const done = Number(c.balance) >= target;
              return (
                <article
                  key={c.id}
                  className="grid gap-2 rounded-xl border border-border bg-card p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-medium">
                        {c.customer_name}{" "}
                        <span className="ml-1 font-mono text-xs text-muted-foreground">
                          {c.code}
                        </span>
                      </p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {prog?.name ?? "Challenge"} · {c.balance}/{target} days ({pct}%) · Completed{" "}
                        {c.completed_count}×
                      </p>
                    </div>
                    {canWrite && (
                      <div className="flex gap-2">
                        {!done ? (
                          <Button
                            size="sm"
                            variant="hero"
                            disabled={busy}
                            onClick={() =>
                              void run(() =>
                                checkInFn({
                                  data: { businessId, cardId: c.id, redeem: false },
                                }).then((r) => {
                                  toast.success(
                                    r.status === "completed"
                                      ? "Challenge complete! Ready for reward."
                                      : `Day ${r.balance} checked in!`,
                                  );
                                }),
                              )
                            }
                          >
                            <Flame className="size-3.5" /> Check in today
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="hero"
                            disabled={busy}
                            onClick={() =>
                              void run(
                                () =>
                                  checkInFn({
                                    data: { businessId, cardId: c.id, redeem: true },
                                  }).then(() =>
                                    setProof({
                                      customerName: c.customer_name,
                                      rewardTitle: prog?.reward ?? "Challenge Reward",
                                    }),
                                  ),
                                "Reward redeemed!",
                              )
                            }
                          >
                            <Gift className="size-3.5" /> Claim reward
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="size-8 text-destructive hover:text-destructive"
                          aria-label={`Delete challenge card ${c.code}`}
                          disabled={busy}
                          onClick={() => {
                            if (!window.confirm(`Delete challenge card ${c.code} (${c.customer_name})?`)) return;
                            void run(
                              () => deleteChalCardFn({ data: { businessId, id: c.id } }).then(() => undefined),
                              "Challenge card deleted",
                            );
                          }}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    )}
                  </div>
                  <Progress value={pct} className="h-2" />
                </article>
              );
            })}
            {chalCards.length === 0 && (
              <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                Create a streak challenge and enroll your first customer above.
              </p>
            )}
          </div>
        </SectionCard>
      )}

      {/* TAB 3: GIFTS & WON PRIZES QUEUE */}
      {tab === "gifts" && (
        <SectionCard
          title="Gifts & Won Prizes Queue"
          description="Prizes won on Spin-to-Win wheels, birthday gifts, and intermediate stamp treats awaiting staff handover (30-day expiry)."
        >
          {gifts.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              No won prizes or pending gifts yet.
            </p>
          ) : (
            <div className="grid gap-2">
              {gifts.map((g) => {
                const redeemed = !!g.redeemed_at;
                return (
                  <article
                    key={g.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3.5"
                  >
                    <div>
                      <p className="font-medium">
                        {g.title}{" "}
                        <Badge
                          variant={redeemed ? "secondary" : "default"}
                          className="ml-1 text-[11px]"
                        >
                          {redeemed ? "Handed over" : "Waiting"}
                        </Badge>
                      </p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {g.customer_name || "Customer"} ·{" "}
                        <span className="font-mono">{g.card_code}</span> · Expires{" "}
                        {new Date(g.expires_at).toLocaleDateString()}
                      </p>
                    </div>
                    {canWrite && (
                      <div className="flex gap-2">
                        {!redeemed ? (
                          <Button
                            size="sm"
                            variant="hero"
                            disabled={busy}
                            onClick={() =>
                              void run(
                                () =>
                                  giftFn({ data: { businessId, giftId: g.id, undo: false } }).then(
                                    () =>
                                      setProof({
                                        customerName: g.customer_name || "Customer",
                                        rewardTitle: g.title,
                                      }),
                                  ),
                                "Gift handed over!",
                              )
                            }
                          >
                            <CheckCircle2 className="size-3.5" /> Hand over
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() =>
                              void run(
                                () =>
                                  giftFn({ data: { businessId, giftId: g.id, undo: true } }).then(
                                    () => undefined,
                                  ),
                                "Handover undone",
                              )
                            }
                          >
                            <RotateCcw className="size-3.5" /> Undo
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="size-8 text-destructive hover:text-destructive"
                          aria-label={`Delete gift ${g.title}`}
                          disabled={busy}
                          onClick={() => {
                            if (!window.confirm(`Delete gift “${g.title}”?`)) return;
                            void run(
                              () => deleteGiftFn({ data: { businessId, id: g.id } }).then(() => undefined),
                              "Gift deleted",
                            );
                          }}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </SectionCard>
      )}

      {/* TAB 4: AUTOMATIONS & GUARDRAILS */}
      {tab === "automations" && (
        <SectionCard
          title="Loyalty Automations & Messaging Guardrails"
          description="Configure birthday gifts, win-back inactivity messages, evening challenge streak reminders, quiet hours, and weekly message caps."
        >
          <div className="grid gap-4 md:grid-cols-2">
            <div className="grid gap-2 rounded-xl border border-border bg-surface-alt/60 p-4">
              <label className="flex items-center justify-between text-sm font-medium">
                <span>Birthday gift &amp; message</span>
                <Switch
                  disabled={!canWrite}
                  checked={autoForm.birthdayEnabled}
                  onCheckedChange={(c) => setAutoForm({ ...autoForm, birthdayEnabled: c })}
                />
              </label>
              <Input
                placeholder="Birthday gift"
                disabled={!canWrite}
                value={autoForm.birthdayGift}
                onChange={(e) => setAutoForm({ ...autoForm, birthdayGift: e.target.value })}
              />
              <Textarea
                rows={2}
                disabled={!canWrite}
                value={autoForm.birthdayMessage}
                onChange={(e) => setAutoForm({ ...autoForm, birthdayMessage: e.target.value })}
              />
            </div>
            <div className="grid gap-2 rounded-xl border border-border bg-surface-alt/60 p-4">
              <label className="flex items-center justify-between text-sm font-medium">
                <span>Win-back inactive customers</span>
                <Switch
                  disabled={!canWrite}
                  checked={autoForm.winBackEnabled}
                  onCheckedChange={(c) => setAutoForm({ ...autoForm, winBackEnabled: c })}
                />
              </label>
              <div className="flex items-center gap-2 text-xs">
                <Label>Inactive after (days)</Label>
                <Input
                  type="number"
                  min={7}
                  max={365}
                  className="w-24"
                  disabled={!canWrite}
                  value={autoForm.winBackDays}
                  onChange={(e) =>
                    setAutoForm({ ...autoForm, winBackDays: Number(e.target.value) || 30 })
                  }
                />
              </div>
              <Textarea
                rows={2}
                disabled={!canWrite}
                value={autoForm.winBackMessage}
                onChange={(e) => setAutoForm({ ...autoForm, winBackMessage: e.target.value })}
              />
            </div>
            <div className="grid items-end gap-3 rounded-xl border border-border bg-surface-alt/60 p-4 sm:grid-cols-2 md:col-span-2 xl:grid-cols-4">
              <div className="grid gap-1">
                <Label>Quiet start hour (0–23)</Label>
                <Input
                  type="number"
                  min={0}
                  max={23}
                  disabled={!canWrite}
                  value={autoForm.quietStartHour}
                  onChange={(e) =>
                    setAutoForm({ ...autoForm, quietStartHour: Number(e.target.value) || 0 })
                  }
                />
              </div>
              <div className="grid gap-1">
                <Label>Quiet end hour (0–23)</Label>
                <Input
                  type="number"
                  min={0}
                  max={23}
                  disabled={!canWrite}
                  value={autoForm.quietEndHour}
                  onChange={(e) =>
                    setAutoForm({ ...autoForm, quietEndHour: Number(e.target.value) || 0 })
                  }
                />
              </div>
              <div className="grid gap-1">
                <Label>Weekly msg limit (1–3)</Label>
                <Input
                  type="number"
                  min={1}
                  max={3}
                  disabled={!canWrite}
                  value={autoForm.weeklyMessageLimit}
                  onChange={(e) =>
                    setAutoForm({
                      ...autoForm,
                      weeklyMessageLimit: Math.min(3, Math.max(1, Number(e.target.value) || 2)),
                    })
                  }
                />
              </div>
              <div className="grid gap-1">
                <Label>Expiry warning (days)</Label>
                <Input
                  type="number"
                  min={1}
                  max={30}
                  disabled={!canWrite}
                  value={autoForm.expireWarningDays}
                  onChange={(e) =>
                    setAutoForm({ ...autoForm, expireWarningDays: Number(e.target.value) || 7 })
                  }
                />
              </div>
            </div>
            <label className="flex items-center justify-between rounded-xl border border-border p-3 text-sm">
              <span>Evening challenge streak reminder</span>
              <Switch
                disabled={!canWrite}
                checked={autoForm.challengeReminderEnabled}
                onCheckedChange={(c) => setAutoForm({ ...autoForm, challengeReminderEnabled: c })}
              />
            </label>
            <label className="flex items-center justify-between rounded-xl border border-border p-3 text-sm">
              <span>Allow self-serve counter station</span>
              <Switch
                disabled={!canWrite}
                checked={autoForm.stationEnabled}
                onCheckedChange={(c) => setAutoForm({ ...autoForm, stationEnabled: c })}
              />
            </label>
          </div>
          {canWrite && (
            <Button
              variant="hero"
              className="mt-4"
              disabled={busy}
              onClick={() =>
                void run(
                  () => saveAutoFn({ data: { businessId, ...autoForm } }).then(() => undefined),
                  "Loyalty automations saved!",
                )
              }
            >
              Save automation settings
            </Button>
          )}
        </SectionCard>
      )}

      {/* TAB 5: NATIVE CSV CUSTOMER IMPORT */}
      {tab === "import" && (
        <SectionCard
          title="Import Customers & Old Balances (CSV)"
          description="Supports comma, semicolon, or tab separators with automatic column guessing (name, email, phone, birthday, balance/stamps/points)."
        >
          <div className="grid gap-3">
            <div className="grid gap-2 md:grid-cols-3">
              <select
                aria-label="CSV import target"
                className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-sm"
                value={csvKind}
                onChange={(e) => {
                  setCsvKind(e.target.value as "customers_only" | "stamp" | "spin" | "challenge");
                  setCsvProgramId("");
                }}
              >
                <option value="customers_only">CRM Customers (with balance note)</option>
                <option value="stamp">Stamp cards (with stamp balance)</option>
                <option value="spin">Spin-to-Win cards (with visit balance)</option>
                <option value="challenge">Challenge cards (with day streak)</option>
              </select>
              {csvKind === "stamp" && (
                <select
                  aria-label="Stamp programme for CSV import"
                  disabled={stampProgs.length === 0}
                  className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-sm"
                  value={stampProgs.some((p) => p.id === csvProgramId) ? csvProgramId : (stampProgs[0]?.id ?? "")}
                  onChange={(e) => setCsvProgramId(e.target.value)}
                >
                  {stampProgs.length === 0 ? (
                    <option value="">No stamp programmes yet</option>
                  ) : (
                    stampProgs.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.stamps_required} stamps)
                      </option>
                    ))
                  )}
                </select>
              )}
              {csvKind === "spin" && (
                <select
                  aria-label="Spin wheel for CSV import"
                  disabled={spinProgs.length === 0}
                  className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-sm"
                  value={spinProgs.some((p) => p.id === csvProgramId) ? csvProgramId : (spinProgs[0]?.id ?? "")}
                  onChange={(e) => setCsvProgramId(e.target.value)}
                >
                  {spinProgs.length === 0 ? (
                    <option value="">No spin wheels yet</option>
                  ) : (
                    spinProgs.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))
                  )}
                </select>
              )}
              {csvKind === "challenge" && (
                <select
                  aria-label="Challenge programme for CSV import"
                  disabled={chalProgs.length === 0}
                  className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-sm"
                  value={chalProgs.some((p) => p.id === csvProgramId) ? csvProgramId : (chalProgs[0]?.id ?? "")}
                  onChange={(e) => setCsvProgramId(e.target.value)}
                >
                  {chalProgs.length === 0 ? (
                    <option value="">No challenges yet</option>
                  ) : (
                    chalProgs.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))
                  )}
                </select>
              )}
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={csvConsent}
                  onChange={(e) => setCsvConsent(e.target.checked)}
                />
                Customers gave offers consent
              </label>
            </div>
            <Textarea
              rows={6}
              placeholder={
                "name,phone,email,balance\nAnanya Sharma,+919876543210,ananya@example.com,5\nRavi Kumar,+919876501234,ravi@example.com,12"
              }
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
            />
            {canWrite && (
              <Button
                variant="hero"
                className="w-fit"
                disabled={busy || !csvText.trim()}
                onClick={() =>
                  void run(() =>
                    importFn({
                      data: {
                        businessId,
                        csvText,
                        targetKind: csvKind,
                        programId:
                          csvKind === "stamp"
                            ? csvProgramId || stampProgs[0]?.id || null
                            : csvKind === "spin"
                              ? csvProgramId || spinProgs[0]?.id || null
                              : csvKind === "challenge"
                                ? csvProgramId || chalProgs[0]?.id || null
                                : null,
                        hasConsent: csvConsent,
                      },
                    }).then((r) => {
                      setCsvResult(r);
                      if (r.imported > 0) toast.success(`Imported ${r.imported} customer(s)!`);
                      else toast.info(`Imported 0 rows (${r.skipped} skipped).`);
                    }),
                  )
                }
              >
                <Upload className="size-4" /> Run CSV import
              </Button>
            )}
            {csvResult && (
              <div className="rounded-xl border border-border bg-surface-alt/70 p-3 text-xs">
                <p className="font-semibold">
                  Imported {csvResult.imported} of {csvResult.totalRows} row(s) · Skipped{" "}
                  {csvResult.skipped}
                </p>
                {csvResult.problems.length > 0 && (
                  <ul className="mt-1 list-disc pl-4 text-destructive">
                    {csvResult.problems.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </SectionCard>
      )}

      {/* TAB: DESIGN, EARNING RULES, RETENTION & SHARE KIT */}
      {tab === "design" && (
        <div className="grid min-w-0 gap-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="New regulars (4+ stamps)" value={metrics.newRegulars} />
            <Stat label="Slipping away (14–30d)" value={metrics.slippingAway} />
            <Stat label="Gone quiet (30d+)" value={metrics.goneQuiet} />
            <Stat label="Used on phone (15m)" value={metrics.phoneRedemptions15m} hint="Live counter check" />
          </div>

          <SectionCard
            title="Ready-made card designs"
            description="Pick any authentic wallet card theme below to apply its colors, stamp seal style, strip pattern, icon, and shape to the live preview."
          >
            <StampPassDesignGallery
              selectedColor={designColor}
              businessName={resolvedBizName}
              onSelect={(preset) => {
                setDesignColor(preset.palette.background_color);
                setDesignIcon(preset.icon);
                setDesignShape(preset.shape);
                setDesignPalette(preset.palette);
                setDesignForm((f) => ({
                  ...f,
                  stampStyle: preset.stampStyle,
                  bgPattern: preset.pattern,
                }));
                toast.success(`Applied “${preset.name}” theme to preview — click Save design & rules to persist`);
              }}
            />
          </SectionCard>

          <SectionCard
            title="Stamp Card Design & Earning Rules"
            description="Stamp seal styles, 16 icons, shapes, 6 background patterns, watermark, milestone treats, earn-by mode, double-stamp days, and phone redemption."
          >
            {stampProgs.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Create a stamp card programme first in the Stamp Cards tab to customize its design and share kit.
              </p>
            ) : activeDesignProg ? (
              <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
                <div className="grid min-w-0 gap-4">
                  <div className="grid gap-1.5">
                    <Label htmlFor="sp-design-prog">Stamp card programme</Label>
                    <select
                      id="sp-design-prog"
                      className="h-9 w-full min-w-0 max-w-full rounded-lg border border-input bg-card px-2.5 text-sm"
                      value={activeDesignProg.id}
                      onChange={(e) => setDesignProgramId(e.target.value)}
                    >
                      {stampProgs.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.stamps_required} stamps)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="grid gap-1.5">
                      <Label>Stamp seal style</Label>
                      <div className="flex flex-wrap gap-1.5">
                        {STAMP_STYLES.map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => setDesignForm((f) => ({ ...f, stampStyle: st.id }))}
                            className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${designForm.stampStyle === st.id ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}
                          >
                            {st.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="grid gap-1.5">
                      <Label>Card background pattern</Label>
                      <div className="flex flex-wrap gap-1.5">
                        {BG_PATTERNS.map((bp) => (
                          <button
                            key={bp.id}
                            type="button"
                            onClick={() => setDesignForm((f) => ({ ...f, bgPattern: bp.id }))}
                            className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${designForm.bgPattern === bp.id ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}
                          >
                            {bp.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="grid gap-1.5">
                      <Label>Stamp icon (16 marks)</Label>
                      <div className="flex flex-wrap gap-1.5">
                        {STAMPPASS_ICONS.map((ic) => (
                          <button
                            key={ic.id}
                            type="button"
                            onClick={() => setDesignIcon(ic.id)}
                            className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${designIcon === ic.id ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}
                          >
                            {ic.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="grid content-start gap-3">
                      <div className="grid gap-1.5">
                        <Label>Slot frame shape</Label>
                        <div className="flex flex-wrap gap-1.5">
                          {STAMPPASS_SHAPES.map((sh) => (
                            <button
                              key={sh.id}
                              type="button"
                              onClick={() => setDesignShape(sh.id)}
                              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${designShape === sh.id ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}
                            >
                              {sh.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="grid gap-1">
                          <Label htmlFor="sp-card-bg" className="text-xs">Card colour</Label>
                          <Input
                            id="sp-card-bg"
                            type="color"
                            className="h-9 cursor-pointer p-1"
                            value={/^#[0-9a-f]{6}$/i.test(designColor) ? designColor : "#23352d"}
                            onChange={(e) => {
                              setDesignColor(e.target.value);
                              setDesignPalette({});
                            }}
                          />
                        </div>
                        <div className="flex items-end pb-1">
                          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
                            <Switch checked={designWatermark} onCheckedChange={setDesignWatermark} />
                            Seal watermark
                          </label>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="grid gap-1.5">
                      <Label htmlFor="sp-treat-at">Small gift at stamp # (optional)</Label>
                      <Input
                        id="sp-treat-at"
                        type="number"
                        min={1}
                        max={Math.max(1, activeDesignProg.stamps_required - 1)}
                        placeholder="e.g. 4"
                        value={designForm.treatAt}
                        onChange={(e) => setDesignForm((f) => ({ ...f, treatAt: e.target.value }))}
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="sp-treat-text">Milestone gift text</Label>
                      <Input
                        id="sp-treat-text"
                        maxLength={60}
                        placeholder="e.g. Free cookie"
                        value={designForm.treat}
                        onChange={(e) => setDesignForm((f) => ({ ...f, treat: e.target.value }))}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="grid gap-1.5">
                      <Label htmlFor="sp-earn-by">Earn stamps by</Label>
                      <select
                        id="sp-earn-by"
                        className="h-9 w-full min-w-0 rounded-lg border border-input bg-card px-2.5 text-sm"
                        value={designForm.earnBy}
                        onChange={(e) => setDesignForm((f) => ({ ...f, earnBy: e.target.value as EarnByMode }))}
                      >
                        <option value="visit">Per visit</option>
                        <option value="item">Per item (+1/+2/+3)</option>
                        <option value="amount">Per amount spent</option>
                      </select>
                    </div>
                    {designForm.earnBy === "amount" && (
                      <div className="grid gap-1.5">
                        <Label htmlFor="sp-amt-per">Spend per 1 stamp</Label>
                        <Input
                          id="sp-amt-per"
                          type="number"
                          min={1}
                          value={designForm.amountPerStamp}
                          onChange={(e) => setDesignForm((f) => ({ ...f, amountPerStamp: Number(e.target.value) || 100 }))}
                        />
                      </div>
                    )}
                    <div className="grid gap-1.5">
                      <Label htmlFor="sp-expire-days">Expire after days (0 = never)</Label>
                      <Input
                        id="sp-expire-days"
                        type="number"
                        min={0}
                        max={1825}
                        value={designForm.expireAfterDays}
                        onChange={(e) => setDesignForm((f) => ({ ...f, expireAfterDays: Math.max(0, Number(e.target.value) || 0) }))}
                      />
                    </div>
                  </div>

                  <div className="grid gap-1.5">
                    <Label>Double-stamp weekdays (2× stamps)</Label>
                    <div className="flex flex-wrap gap-1.5">
                      {WEEKDAYS.map((w) => {
                        const on = designForm.doubleDays.includes(w.id);
                        return (
                          <button
                            key={w.id}
                            type="button"
                            onClick={() =>
                              setDesignForm((f) => ({
                                ...f,
                                doubleDays: on ? f.doubleDays.filter((x) => x !== w.id) : [...f.doubleDays, w.id],
                              }))
                            }
                            className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${on ? "border-primary bg-primary/15 font-semibold text-primary" : "border-border text-muted-foreground"}`}
                          >
                            {w.short}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2.5 text-xs sm:text-sm">
                      <Label htmlFor="sp-phone-redeem" className="cursor-pointer font-normal">Customers use rewards on their phone</Label>
                      <Switch
                        id="sp-phone-redeem"
                        checked={designForm.allowPhoneRedeem}
                        onCheckedChange={(c) => setDesignForm((f) => ({ ...f, allowPhoneRedeem: c }))}
                      />
                    </div>
                    <div className="grid gap-1">
                      <Label htmlFor="sp-stamp-again" className="text-xs">Stamp again during wait time</Label>
                      <select
                        id="sp-stamp-again"
                        className="h-9 w-full min-w-0 rounded-lg border border-input bg-card px-2.5 text-sm"
                        value={designForm.stampAgain}
                        onChange={(e) => setDesignForm((f) => ({ ...f, stampAgain: e.target.value as "owners" | "anyone" }))}
                      >
                        <option value="owners">Owners only</option>
                        <option value="anyone">Any counter staff</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="grid gap-1.5">
                      <Label htmlFor="sp-cover-url">Strip cover photo URL (optional https://)</Label>
                      <Input
                        id="sp-cover-url"
                        maxLength={500}
                        placeholder="https://... (replaces strip pattern)"
                        value={coverImageUrl}
                        onChange={(e) => setCoverImageUrl(e.target.value)}
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="sp-welcome-bonus">Welcome bonus stamps (on join)</Label>
                      <Input
                        id="sp-welcome-bonus"
                        type="number"
                        min={0}
                        max={20}
                        value={welcomeBonus}
                        onChange={(e) => setWelcomeBonus(Math.max(0, Math.min(20, Number(e.target.value) || 0)))}
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 rounded-xl border border-border bg-muted/20 p-3.5">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Join page customizer &amp; fields</p>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="grid gap-1">
                        <Label htmlFor="sp-join-hl" className="text-xs">Custom headline (blank = business name)</Label>
                        <Input id="sp-join-hl" maxLength={80} value={joinHeadline} onChange={(e) => setJoinHeadline(e.target.value)} placeholder={loyaltyDefaults.clubHeadlinePlaceholder} />
                      </div>
                      <div className="grid gap-1">
                        <Label htmlFor="sp-phone-mode" className="text-xs">Phone field</Label>
                        <select id="sp-phone-mode" className="h-9 w-full min-w-0 max-w-full rounded-lg border border-input bg-card px-2.5 text-sm" value={phoneMode} onChange={(e) => setPhoneMode(e.target.value as "required" | "optional" | "hidden")}>
                          <option value="required">Required</option>
                          <option value="optional">Optional</option>
                          <option value="hidden">Do not ask</option>
                        </select>
                      </div>
                      <div className="grid gap-1">
                        <Label htmlFor="sp-phone-label" className="text-xs">Number label</Label>
                        <select id="sp-phone-label" className="h-9 w-full min-w-0 max-w-full rounded-lg border border-input bg-card px-2.5 text-sm" value={phoneLabel} onChange={(e) => setPhoneLabel(e.target.value as "phone" | "whatsapp")}>
                          <option value="phone">Mobile number</option>
                          <option value="whatsapp">WhatsApp number</option>
                        </select>
                      </div>
                      <div className="grid gap-1 sm:col-span-2">
                        <Label htmlFor="sp-join-welcome" className="text-xs">Welcome message</Label>
                        <Input id="sp-join-welcome" maxLength={300} value={joinWelcome} onChange={(e) => setJoinWelcome(e.target.value)} placeholder="Your card lives on your phone. No app to install." />
                      </div>
                      <div className="grid gap-1">
                        <Label htmlFor="sp-email-mode" className="text-xs">Email field</Label>
                        <select id="sp-email-mode" className="h-9 w-full min-w-0 max-w-full rounded-lg border border-input bg-card px-2.5 text-sm" value={emailMode} onChange={(e) => setEmailMode(e.target.value as "required" | "optional" | "hidden")}>
                          <option value="optional">Optional</option>
                          <option value="required">Required</option>
                          <option value="hidden">Do not ask</option>
                        </select>
                      </div>
                      <div className="grid gap-1">
                        <Label htmlFor="sp-bday-mode" className="text-xs">Birthday field</Label>
                        <select id="sp-bday-mode" className="h-9 w-full min-w-0 max-w-full rounded-lg border border-input bg-card px-2.5 text-sm" value={birthdayMode} onChange={(e) => setBirthdayMode(e.target.value as "optional" | "hidden")}>
                          <option value="optional">Optional</option>
                          <option value="hidden">Do not ask</option>
                        </select>
                      </div>
                    </div>
                    <div className="space-y-2 border-t border-border/70 pt-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-foreground">Extra join questions ({extraQuestions.length}/5)</span>
                        {extraQuestions.length < 5 && (
                          <Button type="button" size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs" onClick={() => setExtraQuestions((qs) => [...qs, { label: "", type: "text", required: false, options: "" }])}>
                            <Plus className="size-3" /> Add question
                          </Button>
                        )}
                      </div>
                      {extraQuestions.map((qItem, idx) => (
                        <div key={idx} className="grid gap-2 rounded-lg border border-border bg-card p-2.5 sm:grid-cols-[minmax(0,1fr)_110px_auto_auto]">
                          <Input placeholder="How did you find us?" maxLength={80} value={qItem.label} onChange={(e) => setExtraQuestions((qs) => qs.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))} />
                          <select aria-label={`Question ${idx + 1} answer type`} className="h-9 w-full min-w-0 max-w-full rounded-lg border border-input bg-card px-2 text-xs" value={qItem.type} onChange={(e) => setExtraQuestions((qs) => qs.map((x, i) => (i === idx ? { ...x, type: e.target.value as "text" | "choice" } : x)))}>
                            <option value="text">Text</option>
                            <option value="choice">Choice</option>
                          </select>
                          <label className="flex items-center gap-1 text-xs text-muted-foreground">
                            <input type="checkbox" checked={qItem.required} onChange={(e) => setExtraQuestions((qs) => qs.map((x, i) => (i === idx ? { ...x, required: e.target.checked } : x)))} />
                            Req
                          </label>
                          <Button type="button" size="icon" variant="ghost" className="size-8 text-destructive" aria-label="Remove question" onClick={() => setExtraQuestions((qs) => qs.filter((_, i) => i !== idx))}>
                            <Trash2 className="size-3.5" />
                          </Button>
                          {qItem.type === "choice" && (
                            <Input className="sm:col-span-4" placeholder="Friends, Instagram, Walked past (comma separated)" maxLength={400} value={qItem.options} onChange={(e) => setExtraQuestions((qs) => qs.map((x, i) => (i === idx ? { ...x, options: e.target.value } : x)))} />
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="grid gap-1.5">
                    <Label htmlFor="sp-terms">Card terms &amp; small print (back of pass)</Label>
                    <Textarea id="sp-terms" rows={2} maxLength={2000} value={termsText} onChange={(e) => setTermsText(e.target.value)} placeholder="e.g. Valid on dine-in & takeaway. One stamp per visit." />
                  </div>

                  {canWrite && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="hero"
                        disabled={busy}
                        onClick={() =>
                          void run(
                            async () => {
                              await saveEnhFn({
                                data: {
                                  businessId,
                                  programId: activeDesignProg.id,
                                  treatAt: designForm.treatAt ? Number(designForm.treatAt) : null,
                                  treat: designForm.treat.trim() || null,
                                  earnBy: designForm.earnBy,
                                  amountPerStamp: designForm.amountPerStamp,
                                  doubleDays: designForm.doubleDays,
                                  stampStyle: designForm.stampStyle,
                                  bgPattern: designForm.bgPattern,
                                  allowPhoneRedeem: designForm.allowPhoneRedeem,
                                  stampAgain: designForm.stampAgain,
                                  expireAfterDays: designForm.expireAfterDays,
                                  icon: designIcon,
                                  shape: designShape,
                                  watermark: designWatermark,
                                  paletteJson: designPalette as Record<string, string>,
                                  coverImageUrl: coverImageUrl.trim(),
                                  termsText: termsText.trim(),
                                  joinHeadline: joinHeadline.trim(),
                                  joinWelcome: joinWelcome.trim(),
                                  welcomeBonus,
                                  phoneMode,
                                  phoneLabel,
                                  emailMode,
                                  birthdayMode,
                                  extraQuestions: extraQuestions.filter((x) => x.label.trim().length > 0),
                                },
                              });
                              if (/^#[0-9a-f]{6}$/i.test(designColor) && designColor !== activeDesignProg.color) {
                                const { error: colorErr } = await db
                                  .from("loyalty_programs")
                                  .update({ color: designColor })
                                  .eq("id", activeDesignProg.id)
                                  .eq("business_id", businessId);
                                if (colorErr) throw colorErr;
                              }
                              saveLocalCardDesign(activeDesignProg.id, {
                                icon: designIcon,
                                shape: designShape,
                                watermark: designWatermark,
                                palette: designPalette,
                              });
                            },
                            "Card design & earning rules saved",
                          )
                        }
                      >
                        <Sparkles className="size-4" /> Save design &amp; rules
                      </Button>
                      {previewLogoUrl && (
                        <Button
                          variant="outline"
                          disabled={removingBg}
                          onClick={() => {
                            setRemovingBg(true);
                            void removeSolidLogoBackground(previewLogoUrl)
                              .then((png) => {
                                setPreviewLogoUrl(png);
                                toast.success("Logo background cleaned in preview");
                              })
                              .catch((e) => toast.error(e instanceof Error ? e.message : "Could not process logo"))
                              .finally(() => setRemovingBg(false));
                          }}
                        >
                          {removingBg ? "Cleaning…" : "Preview logo without background"}
                        </Button>
                      )}
                    </div>
                  )}
                </div>

                <div className="grid content-start gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Live wallet preview</p>
                    <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-[11px]">
                      {(["apple", "google"] as const).map((plat) => (
                        <button
                          key={plat}
                          type="button"
                          onClick={() => setPreviewPlatform(plat)}
                          className={`rounded-md px-2.5 py-1 font-medium transition-colors ${previewPlatform === plat ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"}`}
                        >
                          {plat === "apple" ? "Apple" : "Google"}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-border bg-muted/35 p-3">
                    <StampCardFace
                      title={activeDesignProg.name}
                      eyebrow={resolvedBizName}
                      reward={activeDesignProg.reward || "Free reward"}
                      subtitle={`${Math.round((previewProgress / 100) * activeDesignProg.stamps_required)} of ${activeDesignProg.stamps_required} stamps · ${activeDesignProg.reward || "Free reward"}`}
                      stamps={Math.round((previewProgress / 100) * activeDesignProg.stamps_required)}
                      required={activeDesignProg.stamps_required}
                      color={designColor}
                      palette={designPalette}
                      logoUrl={previewLogoUrl}
                      stampStyle={designForm.stampStyle}
                      bgPattern={designForm.bgPattern}
                      icon={designIcon}
                      shape={designShape}
                      platform={previewPlatform}
                      watermarkText={resolvedBizName}
                      showWatermark={designWatermark}
                      {...(coverImageUrl.trim() ? { coverImageUrl: coverImageUrl.trim() } : {})}
                      treatAt={designForm.treatAt ? Number(designForm.treatAt) : null}
                      treat={designForm.treat.trim() || null}
                    />
                  </div>
                  <label className="grid gap-1 text-xs text-muted-foreground">
                    <span className="flex justify-between font-medium text-foreground">
                      <span>Preview customer progress</span>
                      <span className="tabular-nums">{previewProgress}%</span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={previewProgress}
                      onChange={(e) => setPreviewProgress(Number(e.target.value))}
                      className="w-full cursor-pointer accent-primary"
                    />
                  </label>
                </div>
              </div>
            ) : null}
          </SectionCard>

          {activeDesignProg && (
            <SectionCard
              title="Print Kit — 4 A4 Posters & Foldable Table Tent"
              description="Printable posters (Classic, Bold, Framed, Minimal) and two-sided foldable A4 triangle table tent with tracked QR codes."
            >
              <CardPrintKit
                businessName={resolvedBizName}
                programId={activeDesignProg.id}
                programName={activeDesignProg.name}
                reward={activeDesignProg.reward || "a free reward"}
                color={designColor}
                palette={designPalette}
                logoUrl={previewLogoUrl}
                placeholderHeadline={loyaltyDefaults.exampleHint.replace('No stamp cards yet. Example: "', "").replace('".', "")}
              />
            </SectionCard>
          )}

          {activeDesignProg && (
            <SectionCard
              title="Share Kit & Website Widgets"
              description="Generate a 1080×1920 Instagram Story PNG with tracked QR, copy channel links, or embed 5 no-script loyalty widgets on any website."
            >
              <CardShareKit
                businessName={resolvedBizName}
                programId={activeDesignProg.id}
                programName={activeDesignProg.name}
                reward={activeDesignProg.reward || "a free reward"}
                accentColor={designColor || "#1C2AC8"}
                logoUrl={previewLogoUrl}
              />
            </SectionCard>
          )}
        </div>
      )}

      {tab === "guides" && (
        <SectionCard
          title="Loyalty & Card Owner Guides"
          description="Step-by-step instructions covering card design, counter stamping, phone swipe redemption, posters, table tents, Spin-to-Win, Challenges, Share Kit, automations, and CSV import."
        >
          <StampPassGuides />
        </SectionCard>
      )}

      {proof && (
        <LiveUsedProof
          businessName={resolvedBizName}
          customerName={proof.customerName}
          rewardTitle={proof.rewardTitle}
          onClose={() => setProof(null)}
        />
      )}
    </div>
  );
}
