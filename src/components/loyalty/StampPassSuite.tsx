import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Bell,
  CalendarCheck,
  CheckCircle2,
  Dices,
  Flame,
  Gift,
  Loader2,
  Plus,
  RotateCcw,
  Sparkles,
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
import {
  CHALLENGE_LAYOUTS,
  DEFAULT_SPIN_PRIZES,
  prizeOddsPercent,
  WEEKDAYS,
  type ChallengeLayout,
  type RestPeriod,
  type SpinPrize,
} from "@/lib/stamppass-rules";
import {
  challengeCheckIn,
  collectOrUndoGift,
  getStampPassSuite,
  importLoyaltyCsv,
  issueChallengeCard,
  issueSpinCard,
  saveChallengeProgram,
  saveLoyaltyAutomations,
  saveSpinProgram,
  spinCardAddVisit,
  spinWheelDraw,
} from "@/lib/stamppass.functions";

type SuiteTab = "spin" | "challenge" | "gifts" | "automations" | "import";

export function StampPassSuite({
  businessId,
  businessName = "Your business",
  canWrite,
}: {
  businessId: string;
  businessName?: string;
  canWrite: boolean;
}) {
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
  const issueSpinFn = useServerFn(issueSpinCard);
  const visitSpinFn = useServerFn(spinCardAddVisit);
  const drawSpinFn = useServerFn(spinWheelDraw);
  const giftFn = useServerFn(collectOrUndoGift);
  const saveChalFn = useServerFn(saveChallengeProgram);
  const issueChalFn = useServerFn(issueChallengeCard);
  const checkInFn = useServerFn(challengeCheckIn);
  const saveAutoFn = useServerFn(saveLoyaltyAutomations);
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
  const stampProgs = d?.stampPrograms ?? [];
  const spinProgs = d?.spinPrograms ?? [];
  const spinCards = d?.spinCards ?? [];
  const chalProgs = d?.challengePrograms ?? [];
  const chalCards = d?.challengeCards ?? [];
  const gifts = d?.gifts ?? [];
  const pendingGifts = gifts.filter((g) => !g.redeemed_at);
  const odds = prizeOddsPercent(spinForm.prizes);

  async function run(action: () => Promise<void>, okMsg?: string) {
    setBusy(true);
    try {
      await action();
      if (okMsg) toast.success(okMsg);
      await q.refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4">
      {q.error && (
        <div role="alert" className="alert-clear-destructive flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-sm">
          <span>{q.error instanceof Error ? q.error.message : "Could not load StampPass studio."}</span>
          <Button size="sm" variant="outline" onClick={() => void q.refetch()}>Retry</Button>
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
            { id: "automations", label: "Automations", Icon: Bell, count: null },
            { id: "import", label: "CSV Import", Icon: Upload, count: null },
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
              <span className="ml-1 rounded-full bg-background/20 px-1.5 text-[11px] tabular-nums">
                {count}
              </span>
            )}
          </Button>
        ))}
      </div>

      {q.isLoading ? (
        <div className="grid place-items-center rounded-2xl border border-border bg-card py-12">
          <Loader2 className="size-5 animate-spin text-primary" />
        </div>
      ) : q.error ? (
        <p role="alert" className="alert-clear-error rounded-2xl border p-4 text-sm font-medium">
          {q.error instanceof Error ? q.error.message : "Could not load StampPass suite."}
        </p>
      ) : null}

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
                <label className="flex items-center justify-between rounded-lg border border-border bg-card px-3 text-sm">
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
                    className="min-w-[160px] flex-1"
                    value={newPrize.title}
                    onChange={(e) => setNewPrize({ ...newPrize, title: e.target.value })}
                  />
                  <Input
                    type="number"
                    min={1}
                    max={1000}
                    className="w-24"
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

          {spinProgs.length > 0 && canWrite && (
            <div className="mb-5 grid gap-2 rounded-xl border border-border bg-surface-alt/40 p-4 md:grid-cols-4">
              <select
                className="h-9 rounded-md border border-border bg-background px-2 text-sm"
                value={spinMember.programId || spinProgs[0]?.id || ""}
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
              <div className="grid gap-3 md:grid-cols-4">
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
                  <Label>Display layout</Label>
                  <select
                    className="h-9 rounded-md border border-border bg-background px-2 text-sm"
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
                  <Label>Rest allowance</Label>
                  <select
                    className="h-9 rounded-md border border-border bg-background px-2 text-sm"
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
                  <Label>Count check-in after</Label>
                  <select
                    className="h-9 rounded-md border border-border bg-background px-2 text-sm"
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
                  <Label>Evening reminder hour</Label>
                  <select
                    className="h-9 rounded-md border border-border bg-background px-2 text-sm"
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

          {chalProgs.length > 0 && canWrite && (
            <div className="mb-5 grid gap-2 rounded-xl border border-border bg-surface-alt/40 p-4 md:grid-cols-4">
              <select
                className="h-9 rounded-md border border-border bg-background px-2 text-sm"
                value={chalMember.programId || chalProgs[0]?.id || ""}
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
            <div className="grid gap-3 rounded-xl border border-border bg-surface-alt/60 p-4 md:col-span-2 md:grid-cols-4">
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
                className="h-9 rounded-md border border-border bg-background px-2 text-sm"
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
                  className="h-9 rounded-md border border-border bg-background px-2 text-sm"
                  value={csvProgramId || stampProgs[0]?.id || ""}
                  onChange={(e) => setCsvProgramId(e.target.value)}
                >
                  {stampProgs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.stamps_required} stamps)
                    </option>
                  ))}
                </select>
              )}
              {csvKind === "spin" && (
                <select
                  className="h-9 rounded-md border border-border bg-background px-2 text-sm"
                  value={csvProgramId || spinProgs[0]?.id || ""}
                  onChange={(e) => setCsvProgramId(e.target.value)}
                >
                  {spinProgs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
              {csvKind === "challenge" && (
                <select
                  className="h-9 rounded-md border border-border bg-background px-2 text-sm"
                  value={csvProgramId || chalProgs[0]?.id || ""}
                  onChange={(e) => setCsvProgramId(e.target.value)}
                >
                  {chalProgs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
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
                      toast.success(`Imported ${r.imported} customer(s)!`);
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

      {proof && (
        <LiveUsedProof
          businessName={businessName}
          customerName={proof.customerName}
          rewardTitle={proof.rewardTitle}
          onClose={() => setProof(null)}
        />
      )}
    </div>
  );
}
