import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Gift, Loader2, Sparkles, Stamp, UserPlus } from "lucide-react";
import { StampCardFace } from "@/components/loyalty/StampCardFace";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PublicShell, Unavailable, publicHead } from "@/components/public/PublicShell";
import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { businessThemeHeadScripts } from "@/lib/theme";
import { getStampProgram, joinStampCard, recordLoyaltyShareEvent } from "@/lib/loyalty-public.functions";
import { cleanRefCode, loyaltyErrorMessage, phoneKey } from "@/lib/loyalty-stamps";
import { cleanSource } from "@/lib/growth-rules";
import type { CardPalette, StampPassIconId, StampPassShape } from "@/lib/stamppass-themes";
import { PremisesLocationGate } from "@/components/shared/PremisesLocationGate";
import { captureDeviceGps, type CapturedGps } from "@/lib/device-location";
import { playNotificationSound } from "@/lib/notification-sound";

export const Route = createFileRoute("/join/$programId")({
  staticData: { sitemap: false },
  validateSearch: (s: Record<string, unknown>): { ref?: string; src?: string } => {
    const ref = cleanRefCode(s["ref"]);
    const src = cleanSource(s["src"]);
    return { ...(ref ? { ref } : {}), ...(src ? { src } : {}) };
  },
  loader: ({ params }) => (/^[0-9a-f-]{36}$/i.test(params.programId) ? getStampProgram({ data: { programId: params.programId } }) : null),
  head: ({ loaderData }) => ({
    ...publicHead(loaderData ? `Join ${loaderData.name} — ${loaderData.business_name}` : "Join stamp card", loaderData ? `Collect ${loaderData.stamps_required} stamps and get ${loaderData.reward}.` : "Digital stamp card."),
    scripts: businessThemeHeadScripts(loaderData?.business_theme),
  }),
  errorComponent: () => <Unavailable what="This stamp card" />,
  notFoundComponent: () => <Unavailable what="This stamp card" />,
  component: JoinPage,
});

function JoinPage() {
  const program = Route.useLoaderData();
  useBusinessPageTheme(null, program?.business_theme ?? null);
  const { ref, src } = Route.useSearch();
  const join = useServerFn(joinStampCard);
  const navigate = useNavigate();
  const [f, setF] = useState({ name: "", phone: "", email: "", birthday: "" });
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [coords, setCoords] = useState<CapturedGps | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!program) return;
    void recordLoyaltyShareEvent({
      data: {
        programId: program.id,
        event: "join_view",
        channel: ref ? "referral" : (src || "direct"),
        source: src || (ref ? "referral" : "direct"),
      },
    }).catch(() => undefined);
  }, [program, ref, src]);

  if (!program) return <Unavailable what="This stamp card" />;
  const p = program;
  const emailMode = p.email_mode ?? "hidden";
  const birthdayMode = p.birthday_mode ?? "hidden";
  const isWhatsapp = p.phone_label === "whatsapp";
  const extraQuestions = Array.isArray(p.extra_questions_json) ? p.extra_questions_json : [];
  const welcomeBonus = Math.max(0, Number(p.welcome_bonus ?? 0));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr("");
    if (!f.name.trim()) { setErr(loyaltyErrorMessage("invalid_name")); return; }
    if (!phoneKey(f.phone)) { setErr(loyaltyErrorMessage("invalid_phone")); return; }
    if (emailMode === "required" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) {
      setErr("Enter a valid email address.");
      return;
    }
    for (const q of extraQuestions) {
      if (q.required && !(answers[q.label] ?? "").trim()) {
        setErr(`Please answer: ${q.label}`);
        return;
      }
    }
    setBusy(true);
    try {
      let latestCoords = coords;
      if (!latestCoords) {
        latestCoords = await captureDeviceGps();
        setCoords(latestCoords);
      }
      const res = await join({
        data: {
          programId: p.id,
          name: f.name.trim(),
          phone: f.phone.trim(),
          ...(ref ? { ref } : {}),
          ...(src ? { src } : {}),
          ...(f.email.trim() ? { email: f.email.trim() } : {}),
          ...(f.birthday.trim() ? { birthday: f.birthday.trim() } : {}),
          ...(Object.keys(answers).length > 0 ? { answers } : {}),
          coords: latestCoords,
        },
      });
      if ("code" in res) {
        void playNotificationSound("loyalty");
        await navigate({ to: "/stamp-card/$code", params: { code: res.code } });
        return;
      }
      setErr(
        res.error === "limited"
          ? "Too many tries from this device. Please wait a few minutes."
          : /^[a-z0-9_]+$/.test(res.error)
            ? loyaltyErrorMessage(res.error)
            : res.error,
      );
    } catch (err) {
      setErr(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally { setBusy(false); }
  }

  return (
    <PublicShell
      title={p.join_headline?.trim() || p.business_name}
      subtitle={p.join_welcome?.trim() || p.name}
      mark={p.logo_url
        ? <img src={p.logo_url} alt="" className="size-12 rounded-2xl border border-primary/40 bg-surface-alt object-contain p-1" />
        : <span className="grid size-12 place-items-center rounded-2xl border border-primary/40 bg-primary/15 text-primary"><Stamp className="size-6" aria-hidden /></span>}
    >
      <StampCardFace
        title={p.name}
        eyebrow={p.business_name}
        reward={p.reward}
        subtitle={`Collect ${p.stamps_required} stamps → ${p.reward}`}
        stamps={welcomeBonus}
        required={p.stamps_required}
        color={p.color}
        {...(p.palette_json && Object.keys(p.palette_json).length ? { palette: p.palette_json as Partial<CardPalette> } : {})}
        logoUrl={p.logo_url}
        stampStyle={p.stamp_style ?? "ink_seal"}
        bgPattern={p.bg_pattern ?? "rings"}
        {...(p.icon ? { icon: p.icon as StampPassIconId } : {})}
        {...(p.shape ? { shape: p.shape as StampPassShape } : {})}
        watermarkText={p.business_name}
        showWatermark={p.watermark !== false}
        {...(p.cover_image_url ? { coverImageUrl: p.cover_image_url } : {})}
        aside={<Gift className="size-5 shrink-0 opacity-85" aria-hidden />}
      />
      {welcomeBonus > 0 && (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-success/35 bg-success-container/60 px-4 py-2.5 text-center text-xs font-semibold text-foreground">
          <Sparkles className="size-4 text-success" aria-hidden />
          Join today &amp; start with {welcomeBonus} free welcome stamp{welcomeBonus === 1 ? "" : "s"}!
        </div>
      )}
      {ref && p.referral_enabled && (
        <p className="rounded-2xl border border-primary/35 bg-primary/10 p-4 text-center text-sm font-medium">
          A friend invited you.{p.friend_bonus_stamps ? ` You'll get ${p.friend_bonus_stamps} bonus stamp${p.friend_bonus_stamps > 1 ? "s" : ""} on your first visit.` : ""}
        </p>
      )}
      {p.description && <p className="text-center text-[13px] leading-[18px] text-muted-foreground">{p.description}</p>}
      <form onSubmit={submit} className="grid gap-3 rounded-2xl border border-border bg-card p-5">
        <div className="grid gap-1.5">
          <Label htmlFor="sc-name">Your name</Label>
          <Input id="sc-name" autoComplete="name" maxLength={80} placeholder="e.g. Ananya Sharma" className="h-11 rounded-lg bg-surface-alt" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="sc-phone">{isWhatsapp ? "WhatsApp number" : "Mobile number"}</Label>
          <Input id="sc-phone" type="tel" autoComplete="tel" inputMode="tel" maxLength={20} placeholder="+91 98765 43210" className="h-11 rounded-lg bg-surface-alt tabular-nums" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </div>
        {emailMode !== "hidden" && (
          <div className="grid gap-1.5">
            <Label htmlFor="sc-email">Email {emailMode === "required" ? "*" : "(optional)"}</Label>
            <Input id="sc-email" type="email" autoComplete="email" maxLength={255} placeholder="you@example.com" className="h-11 rounded-lg bg-surface-alt" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          </div>
        )}
        {birthdayMode !== "hidden" && (
          <div className="grid gap-1.5">
            <Label htmlFor="sc-bday">Birthday (optional — for birthday treats)</Label>
            <Input id="sc-bday" type="date" className="h-11 rounded-lg bg-surface-alt" value={f.birthday} onChange={(e) => setF({ ...f, birthday: e.target.value })} />
          </div>
        )}
        {extraQuestions.map((q) => {
          const opts = q.options.split(",").map((s) => s.trim()).filter(Boolean);
          return (
            <div key={q.label} className="grid gap-1.5">
              <Label htmlFor={`sc-q-${q.label}`}>
                {q.label} {q.required ? "*" : "(optional)"}
              </Label>
              {q.type === "choice" && opts.length > 0 ? (
                <select
                  id={`sc-q-${q.label}`}
                  aria-label={q.label}
                  className="h-11 w-full min-w-0 max-w-full rounded-lg border border-input bg-surface-alt px-3 text-sm"
                  value={opts.includes(answers[q.label] ?? "") ? (answers[q.label] ?? "") : ""}
                  onChange={(e) => setAnswers((a) => ({ ...a, [q.label]: e.target.value }))}
                >
                  <option value="">Choose an option</option>
                  {opts.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : (
                <Input
                  id={`sc-q-${q.label}`}
                  maxLength={200}
                  className="h-11 rounded-lg bg-surface-alt"
                  value={answers[q.label] ?? ""}
                  onChange={(e) => setAnswers((a) => ({ ...a, [q.label]: e.target.value }))}
                />
              )}
            </div>
          );
        })}
        <PremisesLocationGate
          compact
          title="Store premises verification required"
          description="Confirm you are inside the business premises to join this loyalty card."
          coords={coords}
          onCaptured={setCoords}
        />
        {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
        <Button type="submit" className="mt-1 h-12 rounded-lg font-semibold" disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <UserPlus />} Get my stamp card
        </Button>
        <p className="text-center text-[11px] leading-4 text-muted-foreground">
          Your number is shared only with {p.business_name} to keep your card. Already joined? Enter the same number to open your card.
        </p>
        {p.terms_text && (
          <p className="border-t border-border pt-2 text-center text-[11px] leading-relaxed text-muted-foreground">
            {p.terms_text}
          </p>
        )}
      </form>
    </PublicShell>
  );
}
