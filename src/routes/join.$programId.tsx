import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Gift, Loader2, Stamp, UserPlus } from "lucide-react";
import { StampCardFace } from "@/components/loyalty/StampCardFace";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PublicShell, Unavailable, publicHead } from "@/components/public/PublicShell";
import { getStampProgram, joinStampCard, recordLoyaltyShareEvent } from "@/lib/loyalty-public.functions";
import { cleanRefCode, loyaltyErrorMessage, phoneKey } from "@/lib/loyalty-stamps";
import { cleanSource } from "@/lib/growth-rules";

export const Route = createFileRoute("/join/$programId")({
  staticData: { sitemap: false },
  validateSearch: (s: Record<string, unknown>): { ref?: string; src?: string } => {
    const ref = cleanRefCode(s["ref"]);
    const src = cleanSource(s["src"]);
    return { ...(ref ? { ref } : {}), ...(src ? { src } : {}) };
  },
  loader: ({ params }) => (/^[0-9a-f-]{36}$/i.test(params.programId) ? getStampProgram({ data: { programId: params.programId } }) : null),
  head: ({ loaderData }) => publicHead(loaderData ? `Join ${loaderData.name} — ${loaderData.business_name}` : "Join stamp card", loaderData ? `Collect ${loaderData.stamps_required} stamps and get ${loaderData.reward}.` : "Digital stamp card."),
  errorComponent: () => <Unavailable what="This stamp card" />,
  notFoundComponent: () => <Unavailable what="This stamp card" />,
  component: JoinPage,
});

function JoinPage() {
  const program = Route.useLoaderData();
  const { ref, src } = Route.useSearch();
  const join = useServerFn(joinStampCard);
  const navigate = useNavigate();
  const [f, setF] = useState({ name: "", phone: "" });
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
  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr("");
    if (!f.name.trim()) { setErr(loyaltyErrorMessage("invalid_name")); return; }
    if (!phoneKey(f.phone)) { setErr(loyaltyErrorMessage("invalid_phone")); return; }
    setBusy(true);
    try {
      const res = await join({ data: { programId: p.id, name: f.name.trim(), phone: f.phone.trim(), ...(ref ? { ref } : {}), ...(src ? { src } : {}) } });
      if ("code" in res) { await navigate({ to: "/stamp-card/$code", params: { code: res.code } }); return; }
      setErr(res.error === "limited" ? "Too many tries from this device. Please wait a few minutes." : loyaltyErrorMessage(res.error));
    } catch {
      setErr("Something went wrong. Please try again.");
    } finally { setBusy(false); }
  }
  return (
    <PublicShell title={p.business_name} subtitle={p.name}
      mark={p.logo_url
        ? <img src={p.logo_url} alt="" className="size-12 rounded-2xl border border-primary/40 bg-surface-alt object-contain p-1" />
        : <span className="grid size-12 place-items-center rounded-2xl border border-primary/40 bg-primary/15 text-primary"><Stamp className="size-6" aria-hidden /></span>}>
      <StampCardFace
        title={p.name}
        eyebrow={p.business_name}
        reward={p.reward}
        subtitle={`Collect ${p.stamps_required} stamps → ${p.reward}`}
        stamps={0}
        required={p.stamps_required}
        color={p.color}
        logoUrl={p.logo_url}
        watermarkText={p.business_name}
        bgPattern="rings"
        aside={<Gift className="size-5 shrink-0 opacity-85" aria-hidden />}
      />
      {ref && p.referral_enabled && <p className="rounded-2xl border border-primary/35 bg-primary/10 p-4 text-center text-sm font-medium">A friend invited you.{p.friend_bonus_stamps ? ` You'll get ${p.friend_bonus_stamps} bonus stamp${p.friend_bonus_stamps > 1 ? "s" : ""} on your first visit.` : ""}</p>}
      {p.description && <p className="text-center text-[13px] leading-[18px] text-muted-foreground">{p.description}</p>}
      <form onSubmit={submit} className="grid gap-3 rounded-2xl border border-border bg-card p-5">
        <div className="grid gap-1.5"><Label htmlFor="sc-name">Your name</Label><Input id="sc-name" autoComplete="name" maxLength={80} placeholder="e.g. Ananya Sharma" className="h-11 rounded-lg bg-surface-alt" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div className="grid gap-1.5"><Label htmlFor="sc-phone">Mobile number</Label><Input id="sc-phone" type="tel" autoComplete="tel" inputMode="tel" maxLength={20} placeholder="+1 555 010 1234" className="h-11 rounded-lg bg-surface-alt tabular-nums" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
        {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
        <Button type="submit" className="mt-1 h-12 rounded-lg font-semibold" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <UserPlus />} Get my stamp card</Button>
        <p className="text-center text-[11px] leading-4 text-muted-foreground">Your number is shared only with {p.business_name} to keep your card. Already joined? Enter the same number to open your card.</p>
      </form>
    </PublicShell>
  );
}
