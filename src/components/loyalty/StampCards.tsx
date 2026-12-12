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
import { cardCodeFrom, cooldownMinutesLeft, limitAwareMessage, loyaltyErrorMessage } from "@/lib/loyalty-stamps";

type Program = { id: string; name: string; description: string; reward: string; stamps_required: number; cooldown_minutes: number; color: string; active: boolean };
type Card = { id: string; program_id: string; name: string; phone: string; code: string; stamps: number; total_stamps: number; rewards_available: number; rewards_redeemed: number; last_stamp_at: string | null; created_at: string };
const EMPTY: Omit<Program, "id"> = { name: "", description: "", reward: "", stamps_required: 8, cooldown_minutes: 60, color: "#5574FF", active: true };

/** Digital stamp cards: programmes, join links, counter stamping/redeeming and members. */
export function StampCards({ businessId, canWrite }: { businessId: string; canWrite: boolean }) {
  const qc = useQueryClient();
  const key = ["stamp-cards", businessId];
  const { data, error } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [p, c] = await Promise.all([
        db.from("loyalty_programs").select("id, name, description, reward, stamps_required, cooldown_minutes, color, active").eq("business_id", businessId).order("created_at", { ascending: false }),
        db.from("loyalty_cards").select("id, program_id, name, phone, code, stamps, total_stamps, rewards_available, rewards_redeemed, last_stamp_at, created_at").eq("business_id", businessId).order("created_at", { ascending: false }).limit(500),
      ]);
      if (p.error) throw p.error;
      if (c.error) throw c.error;
      return { programs: (p.data ?? []) as Program[], cards: (c.data ?? []) as Card[] };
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
      {canWrite && <Counter programs={pmap} onDone={refresh} />}
      <SectionCard title="Stamp card programmes" description="Customers scan the join QR, enter their name and mobile, and get a digital card on their phone. No app or login needed." actions={canWrite ? <Button size="sm" variant="hero" onClick={() => setEdit({ ...EMPTY })}><Plus /> New stamp card</Button> : undefined}>
        {data.programs.length === 0 ? <p className="py-4 text-center text-sm text-muted-foreground">No stamp cards yet. Example: "Buy 8 coffees, get 1 free".</p> : (
          <ul className="grid gap-3">{data.programs.map((p) => (
            <li key={p.id} className="grid gap-2 rounded-xl border border-border p-3">
              <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
                <span className="h-8 w-8 shrink-0 rounded-lg" style={{ background: p.color }} aria-hidden />
                <div className="min-w-0"><p className="truncate font-medium">{p.name} {!p.active && <span className="text-xs text-muted-foreground">(off)</span>}</p><p className="truncate text-xs text-muted-foreground">{p.stamps_required} stamps → {p.reward} · wait {p.cooldown_minutes} min between stamps · {data.cards.filter((c) => c.program_id === p.id).length} members</p></div>
                {canWrite && <Button size="icon" variant="ghost" aria-label={`Edit ${p.name}`} onClick={() => setEdit(p)}><Pencil /></Button>}
              </div>
              {p.active && <ShareLink path={`/join/${p.id}`} label="Join link" fileName={`join-${p.name.replace(/\W+/g, "-").toLowerCase()}`} />}
            </li>
          ))}</ul>
        )}
      </SectionCard>
      <SectionCard title="Card holders" description="Newest 500 cards.">
        {data.cards.length === 0 ? <p className="py-4 text-center text-sm text-muted-foreground">No one has joined yet.</p> : (
          <ul className="divide-y divide-border text-sm">{data.cards.map((c) => {
            const p = pmap.get(c.program_id);
            return <li key={c.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-2"><span className="min-w-0 truncate">{c.name} · {c.phone} <span className="text-xs text-muted-foreground">· {p?.name ?? "Programme"} · {c.code}</span></span><span className="font-medium">{c.stamps}/{p?.stamps_required ?? "?"}{c.rewards_available > 0 ? ` · ${c.rewards_available} reward ready` : ""}</span></li>;
          })}</ul>
        )}
      </SectionCard>
      {edit && <ProgramDialog businessId={businessId} value={edit} onClose={() => setEdit(null)} onSaved={refresh} />}
    </div>
  );
}

function ProgramDialog({ businessId, value, onClose, onSaved }: { businessId: string; value: Omit<Program, "id"> & { id?: string }; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState(value);
  const [busy, setBusy] = useState(false);
  async function save() {
    if (!f.name.trim() || !f.reward.trim()) { toast.error("Add a name and the reward"); return; }
    const row = { name: f.name.trim(), description: f.description.trim(), reward: f.reward.trim(), stamps_required: Math.min(50, Math.max(2, Math.round(f.stamps_required))), cooldown_minutes: Math.min(10080, Math.max(0, Math.round(f.cooldown_minutes))), color: /^#[0-9a-fA-F]{6}$/.test(f.color) ? f.color : "#5574FF", active: f.active };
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
          <div className="grid gap-1.5"><Label htmlFor="sp-desc">Terms shown to customers (optional)</Label><Textarea id="sp-desc" maxLength={300} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
          <label className="flex items-center justify-between rounded-xl border border-border px-3 py-2 text-sm">Open for new stamps<Switch checked={f.active} onCheckedChange={(c) => setF({ ...f, active: c })} /></label>
        </div>
        <DialogFooter><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="hero" disabled={busy} onClick={save}>{busy && <Loader2 className="animate-spin" />} Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Counter({ programs, onDone }: { programs: Map<string, Program>; onDone: () => void }) {
  const [input, setInput] = useState("");
  const [card, setCard] = useState<Card | null>(null);
  const [count, setCount] = useState(1);
  const [busy, setBusy] = useState(false);
  const [scan, setScan] = useState(false);
  async function lookup(raw: string) {
    const code = cardCodeFrom(raw);
    if (!code) { toast.error("That doesn't look like a card code"); return; }
    setBusy(true);
    const { data, error } = await db.from("loyalty_cards").select("id, program_id, name, phone, code, stamps, total_stamps, rewards_available, rewards_redeemed, last_stamp_at, created_at").eq("code", code).maybeSingle();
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
    const r = res.data as { gained?: number };
    toast.success(kind === "redeem" ? "Reward used" : r.gained ? "Stamped — reward earned!" : "Stamped");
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
          {card.rewards_available > 0 && <p className="flex items-center gap-2 text-sm font-medium text-primary"><Gift className="h-4 w-4" /> {card.rewards_available} reward ready: {p.reward}</p>}
          {wait > 0 && <p className="text-xs text-muted-foreground">Stamped recently — next stamp allowed in {wait} min.</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Input aria-label="Stamps to add" className="w-20" inputMode="numeric" value={count} onChange={(e) => setCount(Math.min(10, Math.max(1, Number(e.target.value) || 1)))} />
            <Button variant="hero" disabled={busy || wait > 0 || !p.active} onClick={() => act("stamp")}><Stamp /> Add stamp{count > 1 ? "s" : ""}</Button>
            <Button variant="glass" disabled={busy || card.rewards_available < 1} onClick={() => act("redeem")}><Gift /> Use reward</Button>
          </div>
        </div>
      )}
      {scan && <ScanDialog onClose={() => setScan(false)} onCode={(t) => { setScan(false); void lookup(t); }} />}
    </SectionCard>
  );
}

function ScanDialog({ onClose, onCode }: { onClose: () => void; onCode: (text: string) => void }) {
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
        <DialogHeader><DialogTitle>Scan card</DialogTitle><DialogDescription>Point the camera at the QR code on the customer's card.</DialogDescription></DialogHeader>
        {problem ? <p className="text-sm text-destructive">{problem}</p> : <video ref={video} className="w-full rounded-xl bg-black" muted playsInline />}
      </DialogContent>
    </Dialog>
  );
}
