import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Archive,
  Copy,
  ExternalLink,
  Loader2,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { SectionCard, SimpleSelect } from "@/components/manage/shared";
import { invitationOrigin } from "@/lib/public-origin";
import {
  COUNTER_KIND_LABEL,
  COUNTER_STATE_LABEL,
  counterTerminalState,
  type CounterProgramKind,
} from "@/lib/loyalty-counter-qr";
import {
  listLoyaltyCounters,
  loyaltyCounterAction,
  saveLoyaltyCounter,
  type LoyaltyCounterTerminal,
} from "@/lib/loyalty-counter-qr.functions";

const NONE = "none";

type FormState = {
  id: string | null;
  name: string;
  branchId: string;
  programKind: CounterProgramKind;
  programId: string;
  rotationSeconds: "15" | "30" | "60";
  cooldownHours: string;
  isActive: boolean;
};

/** Live rotating QR counter displays for loyalty earn/check-in (prevents screenshot reuse). */
export function LoyaltyCounterTerminals({
  businessId,
  canWrite,
}: {
  businessId: string;
  canWrite: boolean;
}) {
  const qc = useQueryClient();
  const listFn = useServerFn(listLoyaltyCounters);
  const saveFn = useServerFn(saveLoyaltyCounter);
  const actionFn = useServerFn(loyaltyCounterAction);
  const qKey = ["loyalty-counter-terminals", businessId];

  const { data, error, isLoading } = useQuery({
    queryKey: qKey,
    queryFn: () => listFn({ data: { businessId } }),
  });

  const [form, setForm] = useState<FormState | null>(null);
  const [busy, setBusy] = useState("");
  const [showArchived, setShowArchived] = useState(false);

  const refresh = () => qc.invalidateQueries({ queryKey: qKey });

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    setBusy("save");
    try {
      await saveFn({
        data: {
          businessId,
          ...(form.id ? { id: form.id } : {}),
          name: form.name,
          branchId: form.branchId === NONE ? null : form.branchId,
          programKind: form.programKind,
          programId: form.programId === NONE ? null : form.programId,
          rotationSeconds: Number(form.rotationSeconds) as 15 | 30 | 60,
          cooldownHours: Math.max(0, Math.min(168, Number(form.cooldownHours) || 0)),
          isActive: form.isActive,
        },
      });
      toast.success(form.id ? "Loyalty counter updated" : "Loyalty counter Live QR created");
      setForm(null);
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save counter");
    } finally {
      setBusy("");
    }
  }

  async function toggle(t: LoyaltyCounterTerminal, on: boolean) {
    setBusy(t.id);
    try {
      await saveFn({
        data: {
          businessId,
          id: t.id,
          name: t.name,
          branchId: t.branch_id,
          programKind: t.program_kind,
          programId: t.program_id,
          rotationSeconds: (t.rotation_seconds === 15 || t.rotation_seconds === 60
            ? t.rotation_seconds
            : 30) as 15 | 30 | 60,
          cooldownHours: t.cooldown_hours,
          isActive: on,
        },
      });
      toast.success(on ? "Live counter switched on" : "Live counter paused");
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update counter");
    } finally {
      setBusy("");
    }
  }

  async function act(
    t: LoyaltyCounterTerminal,
    action: "link" | "regenerate" | "archive" | "restore",
  ): Promise<string | null> {
    setBusy(t.id);
    try {
      const r = await actionFn({ data: { businessId, id: t.id, action } });
      if (action !== "link") await refresh();
      return r.key;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Action failed");
      return null;
    } finally {
      setBusy("");
    }
  }

  async function openDisplay(t: LoyaltyCounterTerminal) {
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    const k = await act(t, "link");
    if (!k) {
      tab?.close();
      return;
    }
    const url = `${invitationOrigin()}/loyalty-display/${k}`;
    if (tab) tab.location.href = url;
    else window.location.href = url;
  }

  async function copyLink(t: LoyaltyCounterTerminal) {
    const k = await act(t, "link");
    if (!k) return;
    const url = `${invitationOrigin()}/loyalty-display/${k}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Counter Live QR link copied. Open it on your counter tablet or TV.");
    } catch {
      toast.error("Couldn't copy link. Use Open display instead.");
    }
  }

  if (error) {
    return (
      <SectionCard title="Loyalty counter Live QR">
        <p role="alert" className="text-sm text-destructive">
          Couldn&apos;t load loyalty counter terminals. {(error as Error).message}
        </p>
      </SectionCard>
    );
  }
  if (isLoading || !data) {
    return <div className="h-32 animate-pulse rounded-2xl border border-border bg-card" />;
  }

  const branchName = (id: string | null) => {
    const b = data.branches.find((x) => x.id === id);
    return b ? b.display_name?.trim() || b.name : "All locations";
  };
  const progOptionsFor = (kind: CounterProgramKind) => {
    if (kind === "stamp") return data.stampPrograms;
    if (kind === "spin") return data.spinPrograms;
    return data.challengePrograms;
  };
  const list = data.terminals.filter((t) => showArchived || !t.archived_at);
  const archived = data.terminals.filter((t) => t.archived_at).length;

  return (
    <SectionCard
      title="Loyalty Counter Live QR"
      description="Show an auto-rotating QR code on your billing counter tablet or TV. Customers scan it with their phone camera to earn stamps, spin visits, or streak check-ins — zero screenshot reuse."
      actions={
        canWrite ? (
          <Button
            size="sm"
            variant="hero"
            onClick={() =>
              setForm({
                id: null,
                name: "",
                branchId: NONE,
                programKind: "stamp",
                programId: data.stampPrograms[0]?.id ?? NONE,
                rotationSeconds: "30",
                cooldownHours: "6",
                isActive: true,
              })
            }
          >
            <Plus className="size-4" /> Add counter display
          </Button>
        ) : undefined
      }
    >
      {list.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border p-6 text-center">
          <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <QrCode className="size-5" />
          </div>
          <p className="text-sm font-medium">No loyalty counter Live QR displays yet</p>
          <p className="max-w-md text-xs text-muted-foreground">
            Create a counter display for your billing desk or checkout tablet. Every code rotates
            automatically with HMAC verification and cooldown protection.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {list.map((t) => {
            const st = counterTerminalState(t);
            const progLabel =
              progOptionsFor(t.program_kind).find((p) => p.id === t.program_id)?.label ??
              COUNTER_KIND_LABEL[t.program_kind];
            return (
              <li
                key={t.id}
                className="grid gap-3 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate font-medium">{t.name}</p>
                    <Badge
                      variant={
                        st === "active" ? "default" : st === "paused" ? "secondary" : "outline"
                      }
                    >
                      {COUNTER_STATE_LABEL[st]}
                    </Badge>
                    <Badge variant="outline">{progLabel}</Badge>
                  </div>
                  <p className="truncate text-xs text-muted-foreground">
                    {branchName(t.branch_id)} · Rotates every {t.rotation_seconds}s · Cooldown{" "}
                    {t.cooldown_hours}h
                    {t.last_seen_at && st !== "archived"
                      ? ` · last active ${new Date(t.last_seen_at).toLocaleString()}`
                      : ""}
                  </p>
                </div>
                {canWrite && (
                  <div className="flex flex-wrap items-center gap-1">
                    {busy === t.id && <Loader2 className="size-4 animate-spin" />}
                    {!t.archived_at ? (
                      <>
                        <Switch
                          checked={t.is_active}
                          disabled={busy === t.id}
                          onCheckedChange={(on) => void toggle(t, on)}
                          aria-label={`${t.name} live`}
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy === t.id}
                          onClick={() => void openDisplay(t)}
                        >
                          <ExternalLink className="size-3.5" /> Open live QR
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Copy display link for ${t.name}`}
                          disabled={busy === t.id}
                          onClick={() => void copyLink(t)}
                        >
                          <Copy className="size-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Edit ${t.name}`}
                          onClick={() =>
                            setForm({
                              id: t.id,
                              name: t.name,
                              branchId: t.branch_id ?? NONE,
                              programKind: t.program_kind,
                              programId: t.program_id ?? NONE,
                              rotationSeconds: String(t.rotation_seconds) as "15" | "30" | "60",
                              cooldownHours: String(t.cooldown_hours),
                              isActive: t.is_active,
                            })
                          }
                        >
                          <Pencil className="size-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          title="Renew link & signing secret"
                          aria-label={`Renew display link for ${t.name}`}
                          disabled={busy === t.id}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Renew the live QR link for "${t.name}"? Old tablet links stop working immediately.`,
                              )
                            ) {
                              void act(t, "regenerate").then((k) => {
                                if (k) toast.success("New link & secret generated.");
                              });
                            }
                          }}
                        >
                          <RefreshCw className="size-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Archive ${t.name}`}
                          disabled={busy === t.id}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Archive "${t.name}"? Its display stops working immediately. Past scans are kept.`,
                              )
                            ) {
                              void act(t, "archive").then((r) => {
                                if (r !== null) toast.success("Counter archived");
                              });
                            }
                          }}
                        >
                          <Archive className="size-4" />
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy === t.id}
                        onClick={() =>
                          void act(t, "restore").then((r) => {
                            if (r !== null)
                              toast.success("Counter restored. Switch it on to go live.");
                          })
                        }
                      >
                        <RotateCcw className="size-3.5" /> Restore
                      </Button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          Last 7 days:{" "}
          <strong className="text-foreground">{data.accepted7d} accepted</strong> ·{" "}
          <strong className="text-foreground">{data.rejected7d} rejected/duplicate</strong>
        </span>
        {archived > 0 && (
          <button
            type="button"
            className="underline hover:text-foreground"
            onClick={() => setShowArchived((v) => !v)}
          >
            {showArchived ? "Hide" : "Show"} archived ({archived})
          </button>
        )}
      </div>

      {form && (
        <Dialog open onOpenChange={(o) => !o && setForm(null)}>
          <DialogContent>
            <form onSubmit={save} className="grid gap-4">
              <DialogHeader>
                <DialogTitle>
                  {form.id ? "Edit loyalty counter" : "Add loyalty counter Live QR"}
                </DialogTitle>
                <DialogDescription>
                  Name it after where the screen stands, e.g. &ldquo;Billing counter tablet&rdquo;.
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-1.5">
                <Label htmlFor="lc-name">Counter name</Label>
                <Input
                  id="lc-name"
                  required
                  maxLength={80}
                  value={form.name}
                  placeholder="Billing counter tablet"
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="lc-branch">Location</Label>
                  <SimpleSelect
                    id="lc-branch"
                    value={form.branchId}
                    onChange={(v) => setForm({ ...form, branchId: v })}
                    options={[
                      { value: NONE, label: "All locations" },
                      ...data.branches.map((b) => ({
                        value: b.id,
                        label: b.display_name?.trim() || b.name,
                      })),
                    ]}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="lc-kind">Reward type</Label>
                  <SimpleSelect
                    id="lc-kind"
                    value={form.programKind}
                    onChange={(v) => {
                      const nextKind = v as CounterProgramKind;
                      setForm({
                        ...form,
                        programKind: nextKind,
                        programId: progOptionsFor(nextKind)[0]?.id ?? NONE,
                      });
                    }}
                    options={[
                      { value: "stamp", label: "Stamp card (+1 stamp)" },
                      { value: "spin", label: "Spin-to-Win (+1 visit)" },
                      { value: "challenge", label: "Challenge streak (check-in)" },
                    ]}
                  />
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="lc-prog">Linked program</Label>
                <SimpleSelect
                  id="lc-prog"
                  value={form.programId}
                  onChange={(v) => setForm({ ...form, programId: v })}
                  options={[
                    { value: NONE, label: "Auto (latest active program)" },
                    ...progOptionsFor(form.programKind).map((p) => ({
                      value: p.id,
                      label: p.label,
                    })),
                  ]}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="lc-rot">QR rotation</Label>
                  <SimpleSelect
                    id="lc-rot"
                    value={form.rotationSeconds}
                    onChange={(v) =>
                      setForm({ ...form, rotationSeconds: v as "15" | "30" | "60" })
                    }
                    options={[
                      { value: "15", label: "Every 15 seconds (strictest)" },
                      { value: "30", label: "Every 30 seconds (recommended)" },
                      { value: "60", label: "Every 60 seconds" },
                    ]}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="lc-cool">Cooldown per customer (hours)</Label>
                  <Input
                    id="lc-cool"
                    type="number"
                    min={0}
                    max={168}
                    value={form.cooldownHours}
                    onChange={(e) => setForm({ ...form, cooldownHours: e.target.value })}
                  />
                </div>
              </div>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setForm(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="hero" disabled={busy === "save"}>
                  {busy === "save" && <Loader2 className="size-4 animate-spin" />} Save
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </SectionCard>
  );
}
