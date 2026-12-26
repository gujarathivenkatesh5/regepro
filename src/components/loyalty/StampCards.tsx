import type { LoyaltyAccess } from "@/lib/loyalty-access";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import jsQR from "jsqr";
import { toast } from "sonner";
import { Camera, Gift, Loader2, Pencil, Plus, Stamp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SectionCard, Stat } from "@/components/manage/shared";
import { ShareLink } from "@/components/operations/ShareLink";
import { db, errorMessage } from "@/lib/db";
import { useServerFn } from "@tanstack/react-start";
import { CardHolders, ReasonPrompt } from "./CardHolders";
import { REFERRAL_ACTION_HINT, REFERRAL_ACTION_LABEL, cardHolderMessage, holdState, referralActions, type ReferralAction } from "@/lib/card-holders";
import { ProgramLifecycle } from "./ProgramLifecycle";
import { pushWalletCard } from "@/lib/wallet.functions";
import { supabase } from "@/integrations/supabase/client";
import { cardCodeFrom, cooldownMinutesLeft, limitAwareMessage, loyaltyErrorMessage, REFERRAL_REJECT_LABEL, REFERRAL_STATUS_LABEL } from "@/lib/loyalty-stamps";
import { readAllPages } from "@/lib/complete-read";
import { STAMPPASS_STARTER_DESIGNS, resolveCardTheme } from "@/lib/stamppass-themes";

type Program = { id: string; name: string; status?: string; description: string; reward: string; stamps_required: number; cooldown_minutes: number; color: string; active: boolean; referral_enabled: boolean; referrer_bonus_stamps: number; friend_bonus_stamps: number; referral_monthly_limit: number };
type Card = { id: string; program_id: string; name: string; phone: string; code: string; stamps: number; total_stamps: number; rewards_available: number; rewards_redeemed: number; last_stamp_at: string | null; created_at: string; frozen_at?: string | null; frozen_scope?: string | null };
const EMPTY: Omit<Program, "id"> = { name: "", description: "", reward: "", stamps_required: 8, cooldown_minutes: 60, color: "#5574FF", active: true, referral_enabled: true, referrer_bonus_stamps: 1, friend_bonus_stamps: 1, referral_monthly_limit: 10 };

/** Digital stamp cards: programmes, join links, counter stamping/redeeming and members. */
export function StampCards({ businessId, canWrite, access }: { businessId: string; canWrite: boolean; access: LoyaltyAccess }) {
  const qc = useQueryClient();
  const key = ["stamp-cards", businessId];
  const { data, error } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [p, cards] = await Promise.all([
        db.from("loyalty_programs").select("id, name, description, reward, stamps_required, cooldown_minutes, color, active, status, referral_enabled, referrer_bonus_stamps, friend_bonus_stamps, referral_monthly_limit").eq("business_id", businessId).eq("card_type", "stamp").order("created_at", { ascending: false }),
        readAllPages<Card>((from, to) => db.from("loyalty_cards").select("id, program_id, name, phone, code, stamps, total_stamps, rewards_available, rewards_redeemed, last_stamp_at, created_at").eq("business_id", businessId).order("created_at", { ascending: false }).order("id").range(from, to)),
      ]);
      if (p.error) throw p.error;
      return { programs: (p.data ?? []) as Program[], cards };
    },
  });
  const limits = useQuery({
    queryKey: ["my-loyalty-limits", businessId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_loyalty_limits", { _business_id: businessId });
      if (error) throw error;
      return data as unknown as RefLimits;
    },
  });
  const [edit, setEdit] = useState<(Omit<Program, "id"> & { id?: string }) | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  if (error) return <SectionCard title="Stamp cards"><p className="text-sm text-destructive">Couldn't load stamp cards: {errorMessage(error)}</p></SectionCard>;
  if (!data) return <div className="glass h-40 animate-pulse rounded-2xl" />;
  const pmap = new Map(data.programs.map((p) => [p.id, p]));
  const sum = (k: "total_stamps" | "rewards_available" | "rewards_redeemed") => data.cards.reduce((a, c) => a + c[k], 0);
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Stamp card members" value={data.cards.length} />
        <Stat label="Stamps given" value={sum("total_stamps")} />
        <Stat label="Rewards ready" value={sum("rewards_available")} />
        <Stat label="Rewards used" value={sum("rewards_redeemed")} />
      </div>
      {(access.earn || access.redeem) && <Counter programs={pmap} onDone={refresh} canStamp={access.earn} canUse={access.redeem} />}
      <SectionCard title="Stamp card programmes" description="Customers scan the join QR, enter their name and mobile, and get a digital card on their phone. No app or login needed." actions={canWrite ? <Button size="sm" variant="hero" onClick={() => setEdit({ ...EMPTY })}><Plus /> New stamp card</Button> : undefined}>
        {data.programs.length === 0 ? <p className="py-4 text-center text-sm text-muted-foreground">No stamp cards yet. Example: "Buy 8 coffees, get 1 free".</p> : (
          <ul className="grid gap-3">{data.programs.map((p) => (
            <li key={p.id} className="grid gap-2 rounded-xl border border-border p-3">
              <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
                <span
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-xs font-bold shadow-xs"
                  style={{
                    backgroundColor: resolveCardTheme(p.color).background_color,
                    color: resolveCardTheme(p.color).text_color,
                    border: `2px solid ${resolveCardTheme(p.color).strip_color}`,
                  }}
                  aria-hidden
                >
                  {p.stamps_required}
                </span>
                <div className="min-w-0"><p className="truncate font-medium">{p.name} {p.status === "archived" ? <span className="text-xs text-muted-foreground">(archived)</span> : !p.active && <span className="text-xs text-muted-foreground">(off)</span>}</p><p className="truncate text-xs text-muted-foreground">{p.stamps_required} stamps → {p.reward} · wait {p.cooldown_minutes} min between stamps · {data.cards.filter((c) => c.program_id === p.id).length} members</p></div>
                {canWrite && <span className="flex shrink-0">{p.status !== "archived" && <Button size="icon" variant="ghost" aria-label={`Edit ${p.name}`} onClick={() => setEdit(p)}><Pencil /></Button>}<ProgramLifecycle program={p} onChanged={refresh} /></span>}
              </div>
              {p.active && <ShareLink path={`/join/${p.id}`} label="Join link" fileName={`join-${p.name.replace(/\W+/g, "-").toLowerCase()}`} />}
            </li>
          ))}</ul>
        )}
      </SectionCard>
      <Referrals businessId={businessId} programs={pmap} canWrite={access.referrals} />
      <CardHolders businessId={businessId} canWrite={canWrite} canAdd={access.enrol} canCorrect={access.correct} programs={data.programs} />
      {edit && <ProgramDialog businessId={businessId} limits={limits.data ?? null} value={edit} onClose={() => setEdit(null)} onSaved={refresh} />}
    </div>
  );
}

type RefLimits = { referrals_enabled: boolean; max_referrer_bonus: number; max_friend_bonus: number; max_referrals_per_month: number };

function ProgramDialog({ businessId, limits, value, onClose, onSaved }: { businessId: string; limits: RefLimits | null; value: Omit<Program, "id"> & { id?: string }; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState(value);
  const maxRb = limits?.max_referrer_bonus ?? 10, maxFb = limits?.max_friend_bonus ?? 10, maxRl = limits?.max_referrals_per_month ?? 100;
  const platformOff = limits ? !limits.referrals_enabled : false;
  const [busy, setBusy] = useState(false);
  async function save() {
    if (!f.name.trim() || !f.reward.trim()) { toast.error("Add a name and the reward"); return; }
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v || 0)));
    const row = { referral_enabled: f.referral_enabled, referrer_bonus_stamps: clamp(f.referrer_bonus_stamps, 0, maxRb), friend_bonus_stamps: clamp(f.friend_bonus_stamps, 0, maxFb), referral_monthly_limit: clamp(f.referral_monthly_limit, 0, maxRl), name: f.name.trim(), description: f.description.trim(), reward: f.reward.trim(), stamps_required: Math.min(50, Math.max(2, Math.round(f.stamps_required))), cooldown_minutes: Math.min(10080, Math.max(0, Math.round(f.cooldown_minutes))), color: /^#[0-9a-fA-F]{6}$/.test(f.color) ? f.color : "#5574FF", active: f.active };
    setBusy(true);
    const { error } = f.id ? await db.from("loyalty_programs").update(row).eq("id", f.id) : await db.from("loyalty_programs").insert({ ...row, business_id: businessId });
    setBusy(false);
    if (error) toast.error(limitAwareMessage(error, errorMessage)); else { toast.success("Stamp card saved"); onSaved(); onClose(); }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{f.id ? "Edit stamp card" : "New stamp card"}</DialogTitle><DialogDescription>Changing the number of stamps applies to future stamps; cards keep the stamps they have.</DialogDescription></DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5"><Label htmlFor="sp-name">Name</Label><Input id="sp-name" maxLength={80} placeholder="Coffee card" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div className="grid gap-1.5"><Label htmlFor="sp-reward">Reward</Label><Input id="sp-reward" maxLength={120} placeholder="1 free coffee" value={f.reward} onChange={(e) => setF({ ...f, reward: e.target.value })} /></div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="grid gap-1.5"><Label htmlFor="sp-req">Stamps needed</Label><Input id="sp-req" inputMode="numeric" value={f.stamps_required} onChange={(e) => setF({ ...f, stamps_required: Number(e.target.value) || 0 })} /></div>
            <div className="grid gap-1.5"><Label htmlFor="sp-cool">Minutes between stamps</Label><Input id="sp-cool" inputMode="numeric" value={f.cooldown_minutes} onChange={(e) => setF({ ...f, cooldown_minutes: Number(e.target.value) || 0 })} /></div>
            <div className="grid gap-1.5"><Label htmlFor="sp-color">Card colour</Label><Input id="sp-color" type="color" value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} /></div>
          </div>
          <div className="grid gap-1.5">
            <Label className="text-xs text-muted-foreground">StampPass 1.4.2 quick themes</Label>
            <div className="flex flex-wrap gap-1.5">
              {STAMPPASS_STARTER_DESIGNS.slice(0, 10).map((d) => (
                <button
                  key={d.id}
                  type="button"
                  title={`${d.name} (${d.category})`}
                  onClick={() => setF({ ...f, color: d.palette.background_color })}
                  className={`flex items-center gap-1.5 rounded-full border px-2 py-1 text-[11px] font-medium transition-colors ${
                    f.color.toLowerCase() === d.palette.background_color.toLowerCase()
                      ? "border-primary bg-primary/10 text-foreground"
                      : "border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <span
                    className="size-3 rounded-full ring-1 ring-black/15"
                    style={{ backgroundColor: d.palette.background_color }}
                    aria-hidden
                  />
                  {d.name}
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-1.5"><Label htmlFor="sp-desc">Terms shown to customers (optional)</Label><Textarea id="sp-desc" maxLength={300} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
          <div className="grid gap-3 rounded-xl border border-border p-3">
            <label className="flex items-center justify-between text-sm font-medium">Share with a friend<Switch checked={f.referral_enabled} onCheckedChange={(c) => setF({ ...f, referral_enabled: c })} /></label>
            {f.referral_enabled && (
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="grid gap-1.5"><Label htmlFor="sp-rb">Bonus stamps for sharer <span className="text-xs text-muted-foreground">(max {maxRb})</span></Label><Input id="sp-rb" inputMode="numeric" value={f.referrer_bonus_stamps} onChange={(e) => setF({ ...f, referrer_bonus_stamps: Number(e.target.value) || 0 })} /></div>
                <div className="grid gap-1.5"><Label htmlFor="sp-fb">Bonus stamps for friend <span className="text-xs text-muted-foreground">(max {maxFb})</span></Label><Input id="sp-fb" inputMode="numeric" value={f.friend_bonus_stamps} onChange={(e) => setF({ ...f, friend_bonus_stamps: Number(e.target.value) || 0 })} /></div>
                <div className="grid gap-1.5"><Label htmlFor="sp-rl">Friends per customer / 30 days <span className="text-xs text-muted-foreground">(max {maxRl})</span></Label><Input id="sp-rl" inputMode="numeric" value={f.referral_monthly_limit} onChange={(e) => setF({ ...f, referral_monthly_limit: Number(e.target.value) || 0 })} /></div>
              </div>
            )}
            <p className="text-xs text-muted-foreground">Both bonuses are given once, when the friend collects their first stamp at the counter. The same mobile number never counts.</p>
            {platformOff && <p className="text-xs font-medium text-destructive">Share with a friend is currently switched off by ReviewGeniePro, so customers won't see it even if it's on here.</p>}
          </div>
          <label className="flex items-center justify-between rounded-xl border border-border px-3 py-2 text-sm">Open for new stamps<Switch checked={f.active} onCheckedChange={(c) => setF({ ...f, active: c })} /></label>
        </div>
        <DialogFooter><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="hero" disabled={busy} onClick={save}>{busy && <Loader2 className="animate-spin" />} Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Counter({ programs, onDone, canStamp, canUse }: { programs: Map<string, Program>; onDone: () => void; canStamp: boolean; canUse: boolean }) {
  const pushWallet = useServerFn(pushWalletCard);
  const [input, setInput] = useState("");
  const [card, setCard] = useState<Card | null>(null);
  const [count, setCount] = useState(1);
  const [busy, setBusy] = useState(false);
  const [scan, setScan] = useState(false);
  async function lookup(raw: string) {
    const code = cardCodeFrom(raw);
    if (!code) { toast.error("That doesn't look like a card code"); return; }
    setBusy(true);
    const { data, error } = await db.from("loyalty_cards").select("id, program_id, name, phone, code, stamps, total_stamps, rewards_available, rewards_redeemed, last_stamp_at, created_at, frozen_at, frozen_scope").eq("code", code).maybeSingle();
    setBusy(false);
    if (error) { toast.error(errorMessage(error)); return; }
    if (!data) { toast.error(loyaltyErrorMessage("card_not_found")); setCard(null); return; }
    setInput(code);
    setCard(data as Card);
  }
  async function act(kind: "stamp" | "redeem") {
    if (!card) return;
    setBusy(true);
    const res = kind === "stamp" ? await db.rpc("loyalty_stamp", { _code: card.code, _count: count, _note: "" }) : await db.rpc("loyalty_redeem", { _code: card.code, _note: "" });
    setBusy(false);
    if (res.error) { toast.error(loyaltyErrorMessage(res.error)); return; }
    const r = res.data as { gained?: number; referral_bonus?: number };
    toast.success(kind === "redeem" ? "Reward used" : r.gained ? "Stamped — reward earned!" : "Stamped");
    if (kind === "stamp" && r.referral_bonus) toast.success(`First visit from a friend's invite — ${r.referral_bonus} bonus stamp${r.referral_bonus > 1 ? "s" : ""} added, and the friend who shared got their bonus too.`);
    // Update the customer's Google Wallet pass right away (Apple devices fetch the new pass themselves).
    void pushWallet({ data: { code: card.code } }).catch(() => undefined);
    onDone();
    await lookup(card.code);
  }
  const p = card ? programs.get(card.program_id) : undefined;
  const wait = card && p ? cooldownMinutesLeft(card.last_stamp_at, p.cooldown_minutes) : 0;
  return (
    <SectionCard title="Counter" description="Scan the customer's card QR or type the code under it.">
      <form className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-2" onSubmit={(e) => { e.preventDefault(); void lookup(input); }}>
        <Input aria-label="Card code" placeholder="Card code" value={input} onChange={(e) => setInput(e.target.value)} className="font-mono uppercase" />
        <Button type="submit" variant="glass" disabled={busy}>Find</Button>
        <Button type="button" variant="glass" onClick={() => setScan(true)}><Camera /> Scan</Button>
      </form>
      {card && p && (
        <div className="mt-3 grid gap-3 rounded-xl border border-border p-3">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2"><div className="min-w-0"><p className="truncate font-medium">{card.name}</p><p className="truncate text-xs text-muted-foreground">{p.name} · {card.phone}</p></div><p className="font-display text-xl font-bold">{card.stamps}/{p.stamps_required}</p></div>
          {card.frozen_at && <p className="rounded-lg bg-muted p-2 text-sm text-muted-foreground">{holdState(card) === "owner_hold" ? "This card is on hold. Stamps and rewards are paused until you release it under Card holders." : "This card is on hold by ReviewGeniePro. Stamps and rewards are paused until it's released."}</p>}
          {card.rewards_available > 0 && <p className="flex items-center gap-2 text-sm font-medium text-primary"><Gift className="h-4 w-4" /> {card.rewards_available} reward ready: {p.reward}</p>}
          {wait > 0 && <p className="text-xs text-muted-foreground">Stamped recently — next stamp allowed in {wait} min.</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Input aria-label="Stamps to add" className="w-20" inputMode="numeric" value={count} onChange={(e) => setCount(Math.min(10, Math.max(1, Number(e.target.value) || 1)))} />
            {canStamp && <Button variant="hero" disabled={busy || wait > 0 || !p.active} onClick={() => act("stamp")}><Stamp /> Add stamp{count > 1 ? "s" : ""}</Button>}
            {canUse && <Button variant="glass" disabled={busy || card.rewards_available < 1} onClick={() => act("redeem")}><Gift /> Use reward</Button>}
          </div>
        </div>
      )}
      {scan && <ScanDialog onClose={() => setScan(false)} onCode={(t) => { setScan(false); void lookup(t); }} />}
    </SectionCard>
  );
}

export function ScanDialog({ onClose, onCode, title = "Scan card", description = "Point the camera at the QR code on the customer's card." }: { onClose: () => void; onCode: (text: string) => void; title?: string; description?: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer = 0;
    let done = false;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: "environment" } }).then((s) => {
      stream = s;
      if (!video.current) return;
      video.current.srcObject = s;
      void video.current.play();
      timer = window.setInterval(() => {
        const v = video.current;
        if (done || !v || !ctx || v.videoWidth === 0) return;
        canvas.width = v.videoWidth; canvas.height = v.videoHeight;
        ctx.drawImage(v, 0, 0);
        const hit = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
        if (hit?.data) { done = true; onCode(hit.data); }
      }, 300);
    }).catch(() => setProblem("Camera not available. Allow camera access or type the code instead."));
    if (!navigator.mediaDevices) setProblem("Camera not available on this device. Type the code instead.");
    return () => { window.clearInterval(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, [onCode]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
        {problem ? <p className="text-sm text-destructive">{problem}</p> : <video ref={video} className="w-full rounded-xl bg-black" muted playsInline />}
      </DialogContent>
    </Dialog>
  );
}

type Referral = { id: string; program_id: string; status: string; reject_reason: string | null; referrer_bonus: number; friend_bonus: number; created_at: string; rewarded_at: string | null;
  referrer: { name: string } | null; referred: { name: string } | null };

function Referrals({ businessId, programs, canWrite }: { businessId: string; programs: Map<string, Program>; canWrite: boolean }) {
  const qc = useQueryClient();
  const [act, setAct] = useState<{ id: string; action: ReferralAction } | null>(null);
  const { data, error } = useQuery({
    queryKey: ["stamp-referrals", businessId],
    queryFn: async () => {
      const { data, error } = await db.from("loyalty_referrals")
        .select("id, program_id, status, reject_reason, referrer_bonus, friend_bonus, created_at, rewarded_at, referrer:loyalty_cards!loyalty_referrals_referrer_card_id_fkey(name), referred:loyalty_cards!loyalty_referrals_referred_card_id_fkey(name)")
        .eq("business_id", businessId).order("created_at", { ascending: false }).limit(200);
      if (error) throw error;
      return (data ?? []) as Referral[];
    },
  });
  if (error) return <SectionCard title="Share with a friend"><p className="text-sm text-destructive">Couldn't load referrals: {errorMessage(error)}</p></SectionCard>;
  if (!data) return null;
  const count = (st: string) => data.filter((r) => r.status === st).length;
  return (
    <SectionCard title="Share with a friend" description="Friends who joined through a customer's share link. Newest 200.">
      <div className="mb-3 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3"><Stat label="Joined, waiting" value={count("pending")} /><Stat label="Rewarded" value={count("rewarded")} /><Stat label="Not counted" value={count("rejected") + count("expired")} /></div>
      {data.length === 0 ? <p className="py-4 text-center text-sm text-muted-foreground">No friend invites yet. Customers see "Share with a friend" on their card.</p> : (
        <ul className="divide-y divide-border text-sm">{data.map((r) => (
          <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-2">
            <span className="min-w-0 truncate">{r.referrer?.name ?? "Customer"} → {r.referred?.name ?? "Friend"} <span className="text-xs text-muted-foreground">· {programs.get(r.program_id)?.name ?? "Programme"} · {new Date(r.created_at).toLocaleDateString()}</span></span>
            <span className="text-xs font-medium">{REFERRAL_STATUS_LABEL[r.status] ?? r.status}{r.reject_reason ? ` (${REFERRAL_REJECT_LABEL[r.reject_reason] ?? r.reject_reason})` : ""}{r.status === "rewarded" ? ` · +${r.referrer_bonus}/+${r.friend_bonus}` : ""}{canWrite && referralActions(r.status, r.reject_reason).map((a) => <Button key={a} size="sm" variant="ghost" className="ml-1" aria-label={`${REFERRAL_ACTION_LABEL[a]}: ${r.referrer?.name ?? "Customer"} to ${r.referred?.name ?? "Friend"}`} onClick={() => setAct({ id: r.id, action: a })}>{REFERRAL_ACTION_LABEL[a]}</Button>)}</span>
          </li>
        ))}</ul>
      )}
      {act && <ReasonPrompt title={`${REFERRAL_ACTION_LABEL[act.action]} — friend invite`} hint={REFERRAL_ACTION_HINT[act.action]} confirm={REFERRAL_ACTION_LABEL[act.action]} onClose={() => setAct(null)} onConfirm={async (reason) => {
        const { error } = await db.rpc("owner_referral_decide", { _referral_id: act.id, _action: act.action, _reason: reason });
        if (error) { toast.error(cardHolderMessage(error)); return false; }
        toast.success("Saved");
        for (const k of ["stamp-referrals", "stamp-cards", "card-holders"]) void qc.invalidateQueries({ queryKey: [k, businessId] });
        return true;
      }} />}
    </SectionCard>
  );
}
