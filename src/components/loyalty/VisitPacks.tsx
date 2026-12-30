import type { LoyaltyAccess } from "@/lib/loyalty-access";
import { WalletSyncControl } from "./WalletSyncControl";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { pushWalletPack } from "@/lib/wallet.functions";
import { deleteWalletItem, setWalletItemHold } from "@/lib/wallet-management.functions";
import { toast } from "sonner";
import { Camera, Loader2, Package, RotateCcw, ShoppingBag, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SectionCard, SimpleSelect, Stat } from "@/components/manage/shared";
import { ShareLink } from "@/components/operations/ShareLink";
import { ScanDialog } from "@/components/loyalty/StampCards";
import { emitLiveSync } from "@/lib/live-sync";
import { db, errorMessage } from "@/lib/db";
import { formatMoney } from "@/lib/crm-rules";
import { ProgramLifecycle } from "./ProgramLifecycle";
import { canUseVisits, PACK_EVENT_LABEL, PACK_STATE_LABEL, packCodeFrom, packErrorMessage, packState, remainingVisits } from "@/lib/visit-packs";

type Program = { id: string; name: string; status?: string; reward: string; color: string; active: boolean; pack_visits: number; pack_price: number; pack_valid_days: number | null; visits_per_redeem: number };
type Pack = { id: string; program_id: string; name: string; phone: string; code: string; visits_total: number; visits_used: number; price_paid: number; status: string; expires_at: string | null; refunded_amount: number | null; sold_at: string; frozen_at?: string | null; frozen_scope?: string | null };
type PackEvent = { id: string; kind: string; visits: number; amount: number; note: string; reverses_event_id: string | null; created_at: string };
const PACK_COLS = "id, program_id, name, phone, code, visits_total, visits_used, price_paid, status, expires_at, refunded_amount, sold_at, frozen_at, frozen_scope";

/** Visit packs: sell at the counter, use visits, undo a visit, refund, renew; programme pause/resume; sold packs list. */
export function VisitPacks({ businessId, canWrite, access, currency }: { businessId: string; canWrite: boolean; access: LoyaltyAccess; currency: string }) {
  const qc = useQueryClient();
  const key = ["visit-packs", businessId];
  const { data, error } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [p, k] = await Promise.all([
        db.from("loyalty_programs").select("id, name, reward, color, active, status, pack_visits, pack_price, pack_valid_days, visits_per_redeem").eq("business_id", businessId).eq("card_type", "visit_pack").order("created_at", { ascending: false }),
        db.from("loyalty_visit_packs").select(PACK_COLS).eq("business_id", businessId).order("sold_at", { ascending: false }).limit(200),
      ]);
      if (p.error) throw p.error;
      if (k.error) throw k.error;
      return { programs: (p.data ?? []) as Program[], packs: (k.data ?? []) as Pack[] };
    },
  });
  const [openCode, setOpenCode] = useState<string | null>(null);
  const [sell, setSell] = useState<{ programId: string; name: string; phone: string } | null>(null);
  const refresh = () => {
    emitLiveSync({ businessId, domains: ["loyalty", "notifications"] });
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ["unified-wallets", businessId] });
    void qc.invalidateQueries({ queryKey: ["business-wallet-passes", businessId] });
    void qc.invalidateQueries({ queryKey: ["footfall-engine", businessId] });
    void qc.invalidateQueries({ queryKey: ["loyalty-drafts", businessId] });
  };
  if (error) return <SectionCard title="Visit packs"><p className="text-sm text-destructive">Couldn't load visit packs: {errorMessage(error)}</p></SectionCard>;
  if (!data) return null;
  if (data.programs.length === 0 && data.packs.length === 0) return null;
  const pmap = new Map(data.programs.map((p) => [p.id, p]));
  const money = (n: number) => formatMoney(n, currency);
  const active = data.packs.filter((k) => packState(k) === "active");
  const sales = data.packs.reduce((a, k) => a + Number(k.price_paid) - Number(k.refunded_amount ?? 0), 0);
  async function toggle(p: Program, on: boolean) {
    const { error: e } = await db
      .from("loyalty_programs")
      .update({ active: on })
      .eq("id", p.id)
      .eq("business_id", businessId);
    if (e) toast.error(errorMessage(e)); else { toast.success(on ? "Pack is on sale again" : "Pack paused — no new sales; sold packs can still be used"); void refresh(); }
  }
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="Visit packs sold"
          value={data.packs.length}
          {...(data.packs.length >= 200 ? { hint: "Showing latest 200" } : {})}
        />
        <Stat label="Active packs" value={active.length} />
        <Stat label="Visits used" value={data.packs.reduce((a, k) => a + k.visits_used, 0)} />
        <Stat label="Pack sales (after refunds)" value={money(sales)} />
      </div>
      {(access.sell || access.redeem || access.correct) && <PackCounter canSell={access.sell} programs={data.programs} onFound={setOpenCode} onSell={() => setSell({ programId: data.programs.find((p) => p.active)?.id ?? "", name: "", phone: "" })} />}
      <SectionCard title="Visit pack programmes" description="Pausing stops new sales. Packs already sold can still be used until they expire.">
        <ul className="grid gap-2">{data.programs.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border p-3">
            <span className="h-8 w-8 shrink-0 rounded-lg" style={{ background: p.color }} aria-hidden />
            <div className="min-w-[160px] flex-1"><p className="truncate font-medium">{p.name} {p.status === "archived" ? <span className="text-xs text-muted-foreground">(archived)</span> : !p.active && <span className="text-xs text-muted-foreground">(paused)</span>}</p><p className="truncate text-xs text-muted-foreground">{p.pack_visits} × {p.reward} · {money(Number(p.pack_price))} · {p.pack_valid_days ? `${p.pack_valid_days} days` : "no expiry"} · {data.packs.filter((k) => k.program_id === p.id).length} sold</p></div>
            {canWrite && <span className="flex flex-wrap items-center gap-2">{p.status !== "archived" && <label className="flex items-center gap-2 text-xs">On sale<Switch checked={p.active} onCheckedChange={(c) => void toggle(p, c)} aria-label={`${p.name} on sale`} /></label>}<ProgramLifecycle program={p} onChanged={() => void refresh()} /></span>}
          </li>
        ))}</ul>
      </SectionCard>
      <SectionCard
        title="Sold packs"
        description={
          data.packs.length >= 200
            ? "Showing latest 200. Tap a pack to use visits, undo or refund."
            : "Tap a pack to use visits, undo or refund."
        }
      >
        {data.packs.length === 0 ? <p className="py-4 text-center text-sm text-muted-foreground">No packs sold yet.</p> : (
          <ul className="divide-y divide-border text-sm">{data.packs.map((k) => {
            const st = packState(k);
            return (
              <li key={k.id}>
                <button type="button" className="grid w-full grid-cols-[minmax(0,1fr)_auto] gap-2 py-2 text-left hover:bg-muted/40" onClick={() => setOpenCode(k.code)}>
                  <span className="min-w-0 truncate">{k.name} · {k.phone} <span className="text-xs text-muted-foreground">· {pmap.get(k.program_id)?.name ?? "Pack"} · {k.code}</span></span>
                  <span className="font-medium">{remainingVisits(k)}/{k.visits_total} left{st !== "active" ? ` · ${PACK_STATE_LABEL[st]}` : ""}</span>
                </button>
              </li>
            );
          })}</ul>
        )}
      </SectionCard>
      {sell && <SellDialog programs={data.programs.filter((p) => p.active)} value={sell} money={money} onClose={() => setSell(null)} onSold={(code) => { setSell(null); void refresh(); setOpenCode(code); }} />}
      {openCode && <PackDialog businessId={businessId} code={openCode} programs={pmap} canWrite={canWrite} access={access} money={money} onClose={() => setOpenCode(null)} onChanged={refresh}
        onRenew={(k) => { setOpenCode(null); setSell({ programId: k.program_id, name: k.name, phone: k.phone }); }} />}
    </div>
  );
}

function PackCounter({ programs, onFound, onSell, canSell }: { canSell: boolean; programs: Program[]; onFound: (code: string) => void; onSell: () => void }) {
  const [input, setInput] = useState("");
  const [scan, setScan] = useState(false);
  function find(raw: string) {
    const code = packCodeFrom(raw);
    if (!code) { toast.error("That doesn't look like a pack code"); return; }
    setInput(code);
    onFound(code);
  }
  return (
    <SectionCard title="Visit packs — counter" description="Scan the customer's pack QR or type its code to use a visit." actions={canSell ? <Button size="sm" variant="hero" disabled={!programs.some((p) => p.active)} onClick={onSell}><ShoppingBag /> Sell a pack</Button> : undefined}>
      <form className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-2" onSubmit={(e) => { e.preventDefault(); find(input); }}>
        <Input aria-label="Pack code" placeholder="Pack code" value={input} onChange={(e) => setInput(e.target.value)} className="font-mono uppercase" />
        <Button type="submit" variant="glass">Find</Button>
        <Button type="button" variant="glass" onClick={() => setScan(true)}><Camera /> Scan</Button>
      </form>
      {scan && <ScanDialog onClose={() => setScan(false)} onCode={(t) => { setScan(false); find(t); }} />}
    </SectionCard>
  );
}

function SellDialog({ programs, value, money, onClose, onSold }: { programs: Program[]; value: { programId: string; name: string; phone: string }; money: (n: number) => string; onClose: () => void; onSold: (code: string) => void }) {
  const [f, setF] = useState({ ...value, programId: value.programId && programs.some((p) => p.id === value.programId) ? value.programId : (programs[0]?.id ?? "") });
  const prog = programs.find((p) => p.id === f.programId);
  const [price, setPrice] = useState(String(prog?.pack_price ?? ""));
  const [busy, setBusy] = useState(false);
  async function submit() {
    if (!prog) { toast.error("Choose a pack"); return; }
    const amount = Number(price);
    if (!Number.isFinite(amount) || amount < 0) { toast.error("Enter a valid price"); return; }
    setBusy(true);
    const { data, error } = await db.rpc("visit_pack_sell", { _program_id: prog.id, _name: f.name, _phone: f.phone, _price: amount, _note: "" });
    setBusy(false);
    if (error) { toast.error(packErrorMessage(error)); return; }
    toast.success("Pack sold");
    onSold((data as { code: string }).code);
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Sell a visit pack</DialogTitle><DialogDescription>Take payment as usual, then record the sale here. The customer gets a private link showing visits left.</DialogDescription></DialogHeader>
        <div className="grid gap-3">
          <SimpleSelect id="vp-prog" label="Pack" value={f.programId} onChange={(v) => { setF({ ...f, programId: v }); const p = programs.find((x) => x.id === v); if (p) setPrice(String(p.pack_price)); }}
            options={programs.map((p) => ({ value: p.id, label: `${p.name} — ${p.pack_visits} visits, ${money(Number(p.pack_price))}` }))} />
          <div className="grid gap-1.5"><Label htmlFor="vp-name">Customer name</Label><Input id="vp-name" maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div className="grid gap-1.5"><Label htmlFor="vp-phone">Mobile number</Label><Input id="vp-phone" inputMode="tel" maxLength={20} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
          <div className="grid gap-1.5"><Label htmlFor="vp-price">Price paid</Label><Input id="vp-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></div>
          {prog && <p className="text-xs text-muted-foreground">{prog.pack_visits} visits of {prog.reward}{prog.pack_valid_days ? `, valid ${prog.pack_valid_days} days from today` : ", no expiry"}.</p>}
        </div>
        <DialogFooter><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="hero" disabled={busy} onClick={() => void submit()}>{busy && <Loader2 className="animate-spin" />} Record sale</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PackDialog({ businessId, code, programs, canWrite, access, money, onClose, onChanged, onRenew }: { businessId: string; code: string; programs: Map<string, Program>; canWrite: boolean; access: LoyaltyAccess; money: (n: number) => string; onClose: () => void; onChanged: () => void; onRenew: (k: Pack) => void }) {
  const qc = useQueryClient();
  const key = ["visit-pack", businessId, code];
  const { data, error } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const k = await db.from("loyalty_visit_packs").select(PACK_COLS).eq("business_id", businessId).eq("code", code).maybeSingle();
      if (k.error) throw k.error;
      if (!k.data) return null;
      const e = await db.from("loyalty_visit_pack_events").select("id, kind, visits, amount, note, reverses_event_id, created_at").eq("business_id", businessId).eq("pack_id", (k.data as Pack).id).order("created_at", { ascending: false }).limit(100);
      if (e.error) throw e.error;
      return { pack: k.data as Pack, events: (e.data ?? []) as PackEvent[] };
    },
  });
  const prog = data?.pack ? programs.get(data.pack.program_id) : undefined;
  const [count, setCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [reasonFor, setReasonFor] = useState<{ kind: "undo"; eventId: string } | { kind: "refund" | "hold" | "activate" | "delete" } | null>(null);
  const pushWallet = useServerFn(pushWalletPack);
  const holdPack = useServerFn(setWalletItemHold);
  const deletePack = useServerFn(deleteWalletItem);
  // Refresh the screen, then send the change to the customer's Google Wallet pass (the scheduled job retries anything missed).
  const reload = () => { void qc.invalidateQueries({ queryKey: key }); onChanged(); if (data?.pack) void pushWallet({ data: { code: data.pack.code } }).catch(() => undefined); };
  async function use(n: number) {
    if (!data?.pack) return;
    setBusy(true);
    const { error: e } = await db.rpc("visit_pack_redeem", { _code: data.pack.code, _visits: n, _request_id: crypto.randomUUID(), _note: "" });
    setBusy(false);
    if (e) toast.error(packErrorMessage(e)); else { toast.success(`${n} visit${n > 1 ? "s" : ""} used`); reload(); }
  }
  const pack = data?.pack;
  const st = pack ? packState(pack) : "active";
  const n = count ?? prog?.visits_per_redeem ?? 1;
  const reversed = new Set((data?.events ?? []).map((e) => e.reverses_event_id).filter((x): x is string => !!x));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>Visit pack {code}</DialogTitle><DialogDescription>{prog ? `${prog.name} · ${prog.reward}` : "Visit pack"}</DialogDescription></DialogHeader>
        {error && <p className="text-sm text-destructive">Couldn't load the pack: {errorMessage(error)}</p>}
        {data === null && <p className="text-sm text-muted-foreground">No visit pack with that code for this business.</p>}
        {pack && (
          <div className="grid gap-4">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
              <div className="min-w-0"><p className="truncate font-medium">{pack.name}</p><p className="truncate text-xs text-muted-foreground">{pack.phone} · sold {new Date(pack.sold_at).toLocaleDateString()} for {money(Number(pack.price_paid))}{pack.expires_at ? ` · expires ${new Date(pack.expires_at).toLocaleDateString()}` : " · no expiry"}</p></div>
              <p className="text-right"><span className="font-display text-2xl font-bold">{remainingVisits(pack)}</span><span className="text-sm text-muted-foreground"> / {pack.visits_total} left</span></p>
            </div>
            <p className="text-sm">Used {pack.visits_used} · Status: <span className="font-medium">{PACK_STATE_LABEL[st]}</span>{pack.refunded_amount !== null ? ` (${money(Number(pack.refunded_amount))} refunded)` : ""}</p>
            {(access.redeem || access.sell || access.correct) && (
              <div className="flex flex-wrap items-center gap-2">
                {access.redeem && <><Input aria-label="Visits to use" className="w-20" inputMode="numeric" value={n} onChange={(e) => setCount(Math.min(20, Math.max(1, Number(e.target.value) || 1)))} />
                <Button variant="hero" disabled={busy || !canUseVisits(pack, n)} onClick={() => void use(n)}><Package /> Use {n} visit{n > 1 ? "s" : ""}</Button></>}
                {access.sell && <Button variant="glass" onClick={() => onRenew(pack)}><RotateCcw /> Sell another pack</Button>}
                {access.correct && pack.status === "active" && <Button variant="ghost" onClick={() => setReasonFor({ kind: "refund" })}>Refund</Button>}
                {canWrite && (pack.frozen_at
                  ? pack.frozen_scope === "owner" || !pack.frozen_scope
                    ? <Button variant="outline" onClick={() => setReasonFor({ kind: "activate" })}>Activate (release hold)</Button>
                    : <span className="rounded-md border border-border px-2 py-1 text-xs text-muted-foreground">Platform hold</span>
                  : <Button variant="outline" onClick={() => setReasonFor({ kind: "hold" })}>Put on hold</Button>)}
                {canWrite && <Button variant="destructive" onClick={() => setReasonFor({ kind: "delete" })}>Delete pack</Button>}
              </div>
            )}
            {canWrite && <WalletSyncControl kind="pack" code={code} />}
            <ShareLink path={`/visit-pack/${pack.code}`} label="Customer's pack link" fileName={`visit-pack-${pack.code}`} />
            <div className="grid gap-1">
              <p className="text-sm font-medium">History</p>
              <ul className="divide-y divide-border text-sm">{data.events.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                  <div className="min-w-0 flex-1 break-words">
                    <span>{PACK_EVENT_LABEL[e.kind] ?? e.kind}{e.visits ? ` · ${e.visits} visit${e.visits > 1 ? "s" : ""}` : ""}{e.kind === "sell" || e.kind === "refund" ? ` · ${money(Number(e.amount))}` : ""}{e.note ? ` · ${e.note}` : ""}</span>
                    <span className="block text-xs text-muted-foreground sm:ml-1 sm:inline">· {new Date(e.created_at).toLocaleString()}</span>
                  </div>
                  {access.correct && e.kind === "redeem" && pack.status === "active" && !reversed.has(e.id) && <Button size="sm" variant="ghost" onClick={() => setReasonFor({ kind: "undo", eventId: e.id })}><Undo2 /> Undo</Button>}
                </li>
              ))}</ul>
            </div>
          </div>
        )}
        {reasonFor && pack && <ReasonDialog title={reasonFor.kind === "refund" ? "Refund this pack" : reasonFor.kind === "hold" ? "Put this pack on hold" : reasonFor.kind === "activate" ? "Activate this pack" : reasonFor.kind === "delete" ? "Permanently delete this pack" : "Undo this visit"} withAmount={reasonFor.kind === "refund" ? Number(pack.price_paid) : null} money={money}
          onClose={() => setReasonFor(null)}
          onSubmit={async (reason, amount) => {
            if (reasonFor.kind === "hold" || reasonFor.kind === "activate") {
              try {
                await holdPack({ data: { kind: "pack", id: pack.id, hold: reasonFor.kind === "hold", reason } });
                toast.success(reasonFor.kind === "hold" ? "Pack put on hold" : "Pack activated");
                setReasonFor(null); reload(); return true;
              } catch (e) { toast.error(packErrorMessage(e)); return false; }
            }
            if (reasonFor.kind === "delete") {
              try {
                await deletePack({ data: { kind: "pack", id: pack.id, reason } });
                toast.success("Pack deleted");
                setReasonFor(null); onChanged(); onClose(); return true;
              } catch (e) { toast.error(packErrorMessage(e)); return false; }
            }
            const res = reasonFor.kind === "undo"
              ? await db.rpc("visit_pack_reverse", { _event_id: reasonFor.eventId, _reason: reason })
              : await db.rpc("visit_pack_refund", { _code: pack.code, _amount: amount ?? 0, _reason: reason });
            if (res.error) { toast.error(packErrorMessage(res.error)); return false; }
            toast.success(reasonFor.kind === "refund" ? "Pack refunded — it can no longer be used" : "Visit undone");
            setReasonFor(null); reload(); return true;
          }} />}
      </DialogContent>
    </Dialog>
  );
}

function ReasonDialog({ title, withAmount, money, onClose, onSubmit }: { title: string; withAmount: number | null; money: (n: number) => string; onClose: () => void; onSubmit: (reason: string, amount: number | null) => Promise<boolean> }) {
  const [reason, setReason] = useState("");
  const [amount, setAmount] = useState(withAmount === null ? "" : String(withAmount));
  const [busy, setBusy] = useState(false);
  const parsedAmount = Number(amount);
  const badAmount = withAmount !== null && (!Number.isFinite(parsedAmount) || parsedAmount < 0 || parsedAmount > withAmount);
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{withAmount === null ? "The visit goes back on the pack. This is recorded in the history." : `Record the money handed back (up to ${money(withAmount)}). The pack can't be used afterwards.`}</DialogDescription></DialogHeader>
        <div className="grid gap-3">
          {withAmount !== null && (
            <div className="grid gap-1.5">
              <Label htmlFor="vp-ramt">Amount refunded</Label>
              <Input id="vp-ramt" inputMode="decimal" disabled={busy} value={amount} onChange={(e) => setAmount(e.target.value)} />
              {badAmount && <p className="text-xs text-destructive">Enter an amount between 0 and {money(withAmount)}.</p>}
            </div>
          )}
          <div className="grid gap-1.5"><Label htmlFor="vp-reason">Reason</Label><Input id="vp-reason" maxLength={300} disabled={busy} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
        </div>
        <DialogFooter><Button variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button variant="hero" disabled={busy || badAmount || reason.trim().length < 3} onClick={async () => { setBusy(true); await onSubmit(reason.trim(), withAmount === null ? null : parsedAmount); setBusy(false); }}>{busy && <Loader2 className="animate-spin" />} Confirm</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
