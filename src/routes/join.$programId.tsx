import { useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Stamp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PublicShell, Unavailable, publicHead } from "@/components/public/PublicShell";
import { getStampProgram, joinStampCard } from "@/lib/loyalty-public.functions";
import { cleanRefCode, loyaltyErrorMessage, phoneKey } from "@/lib/loyalty-stamps";

export const Route = createFileRoute("/join/$programId")({
  staticData: { sitemap: false },
  validateSearch: (s: Record<string, unknown>): { ref?: string } => { const ref = cleanRefCode(s["ref"]); return ref ? { ref } : {}; },
  loader: ({ params }) => (/^[0-9a-f-]{36}$/i.test(params.programId) ? getStampProgram({ data: { programId: params.programId } }) : null),
  head: ({ loaderData }) => publicHead(loaderData ? `Join ${loaderData.name} — ${loaderData.business_name}` : "Join stamp card", loaderData ? `Collect ${loaderData.stamps_required} stamps and get ${loaderData.reward}.` : "Digital stamp card."),
  errorComponent: () => <Unavailable what="This stamp card" />,
  notFoundComponent: () => <Unavailable what="This stamp card" />,
  component: JoinPage,
});

function JoinPage() {
  const program = Route.useLoaderData();
  const { ref } = Route.useSearch();
  const join = useServerFn(joinStampCard);
  const navigate = useNavigate();
  const [f, setF] = useState({ name: "", phone: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!program) return <Unavailable what="This stamp card" />;
  const p = program;
  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr("");
    if (!f.name.trim()) { setErr(loyaltyErrorMessage("invalid_name")); return; }
    if (!phoneKey(f.phone)) { setErr(loyaltyErrorMessage("invalid_phone")); return; }
    setBusy(true);
    try {
      const res = await join({ data: { programId: p.id, name: f.name.trim(), phone: f.phone.trim(), ...(ref ? { ref } : {}) } });
      if ("code" in res) { await navigate({ to: "/stamp-card/$code", params: { code: res.code } }); return; }
      setErr(res.error === "limited" ? "Too many tries from this device. Please wait a few minutes." : loyaltyErrorMessage(res.error));
    } catch {
      setErr("Something went wrong. Please try again.");
    } finally { setBusy(false); }
  }
  return (
    <PublicShell title={p.business_name} subtitle={p.name}>
      <div className="rounded-2xl p-5 text-white shadow-lg" style={{ background: p.color }}>
        <div className="flex items-center gap-3">
          {p.logo_url && <img src={p.logo_url} alt="" className="h-12 w-12 shrink-0 rounded-xl bg-white object-contain p-1" />}
          <div className="min-w-0"><p className="truncate font-display text-lg font-bold">{p.name}</p><p className="text-sm opacity-90">Collect {p.stamps_required} stamps → {p.reward}</p></div>
        </div>
        <div className="mt-4 grid grid-cols-5 gap-2" aria-hidden>
          {Array.from({ length: p.stamps_required }, (_, i) => <span key={i} className="grid aspect-square place-items-center rounded-full border-2 border-white/60"><Stamp className="h-4 w-4 opacity-40" /></span>)}
        </div>
      </div>
      {ref && p.referral_enabled && <p className="glass rounded-2xl p-4 text-center text-sm font-medium">A friend invited you.{p.friend_bonus_stamps ? ` You'll get ${p.friend_bonus_stamps} bonus stamp${p.friend_bonus_stamps > 1 ? "s" : ""} on your first visit.` : ""}</p>}
      {p.description && <p className="text-center text-sm text-muted-foreground">{p.description}</p>}
      <form onSubmit={submit} className="glass grid gap-3 rounded-2xl p-5">
        <div className="grid gap-1.5"><Label htmlFor="sc-name">Your name</Label><Input id="sc-name" autoComplete="name" maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div className="grid gap-1.5"><Label htmlFor="sc-phone">Mobile number</Label><Input id="sc-phone" type="tel" autoComplete="tel" inputMode="tel" maxLength={20} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
        {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
        <Button type="submit" variant="hero" disabled={busy}>{busy && <Loader2 className="animate-spin" />} Get my stamp card</Button>
        <p className="text-xs text-muted-foreground">Your number is shared only with {p.business_name} to keep your card. Already joined? Enter the same number to open your card.</p>
      </form>
    </PublicShell>
  );
}
