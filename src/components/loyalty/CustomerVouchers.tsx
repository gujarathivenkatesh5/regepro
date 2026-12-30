import { WalletSyncControl } from "./WalletSyncControl";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Ban, Camera, Gift, Loader2, Ticket, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SectionCard, SimpleSelect, Stat } from "@/components/manage/shared";
import { ShareLink } from "@/components/operations/ShareLink";
import { ScanDialog } from "@/components/loyalty/StampCards";
import { pushWalletVoucher } from "@/lib/wallet.functions";
import { deleteWalletItem, setWalletItemHold } from "@/lib/wallet-management.functions";
import { emitLiveSync } from "@/lib/live-sync";
import { db, errorMessage } from "@/lib/db";
import { formatMoney } from "@/lib/crm-rules";
import { canRedeem, offerText, usesLeft, VOUCHER_EVENT_LABEL, VOUCHER_STATE_LABEL, voucherCodeFrom, voucherErrorMessage, voucherState } from "@/lib/customer-vouchers";

type Template = { id: string; code: string; description: string; discount_type: string; value: number; active: boolean };
type CV = { id: string; name: string; phone: string; code: string; title: string; kind: string; discount_type: string | null; value: number | null; reward: string;
  min_order: number; terms: string; valid_from: string | null; expires_at: string | null; max_uses: number; used_count: number; status: string; revoke_reason: string | null; issued_at: string; frozen_at?: string | null; frozen_scope?: string | null };
type CVEvent = { id: string; kind: string; amount: number; note: string; reverses_event_id: string | null; created_at: string };
const COLS = "id, name, phone, code, title, kind, discount_type, value, reward, min_order, terms, valid_from, expires_at, max_uses, used_count, status, revoke_reason, issued_at, frozen_at, frozen_scope";

/** Personal vouchers: issue to one customer, use at the counter, undo a use, cancel; each has its own private link and Wallet pass. */
export function CustomerVouchers({ businessId, canWrite, canRedeemAtCounter, canCorrect, currency }: { businessId: string; canWrite: boolean; canRedeemAtCounter: boolean; canCorrect: boolean; currency: string }) {
  const qc = useQueryClient();
  const key = ["customer-vouchers", businessId];
  const { data, error } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [t, v] = await Promise.all([
        canWrite ? db.from("vouchers").select("id, code, description, discount_type, value, active").eq("business_id", businessId).eq("active", true).order("created_at", { ascending: false }) : Promise.resolve({ data: [], error: null }),
        db.from("customer_vouchers").select(COLS).eq("business_id", businessId).order("issued_at", { ascending: false }).limit(200),
      ]);
      if (t.error) throw t.error;
      if (v.error) throw v.error;
      return { templates: (t.data ?? []) as Template[], vouchers: (v.data ?? []) as CV[] };
    },
  });
  const [openCode, setOpenCode] = useState<string | null>(null);
  const [issue, setIssue] = useState(false);
  const refresh = () => {
    emitLiveSync({ businessId, domains: ["loyalty", "notifications"] });
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ["unified-wallets", businessId] });
    void qc.invalidateQueries({ queryKey: ["business-wallet-passes", businessId] });
    void qc.invalidateQueries({ queryKey: ["footfall-engine", businessId] });
    void qc.invalidateQueries({ queryKey: ["biz-promotions", businessId] });
  };
  const money = (n: number) => formatMoney(n, currency);
  if (error) return <SectionCard title="Personal vouchers"><p className="text-sm text-destructive">Couldn't load vouchers: {errorMessage(error)}</p></SectionCard>;
  if (!data) return <div className="glass h-32 animate-pulse rounded-2xl" />;
  const ready = data.vouchers.filter((v) => voucherState(v) === "active").length;
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="Personal vouchers issued"
          value={data.vouchers.length}
          {...(data.vouchers.length >= 200 ? { hint: "Showing latest 200" } : {})}
        />
        <Stat label="Ready to use" value={ready} />
        <Stat label="Uses recorded" value={data.vouchers.reduce((a, v) => a + v.used_count, 0)} />
        <Stat label="Cancelled" value={data.vouchers.filter((v) => v.status === "revoked").length} />
      </div>
      {(canWrite || canRedeemAtCounter || canCorrect) && <Counter canIssue={canWrite} onFound={setOpenCode} onIssue={() => setIssue(true)} />}
      <SectionCard title="Personal vouchers" description="Each voucher belongs to one customer and has its own private link. Tap one to use it, undo a use or cancel it.">
        {data.vouchers.length === 0 ? <p className="py-4 text-center text-sm text-muted-foreground">No personal vouchers yet.</p> : (
          <ul className="divide-y divide-border text-sm">{data.vouchers.map((v) => {
            const st = voucherState(v);
            return (
              <li key={v.id}>
                <button type="button" className="grid w-full grid-cols-[minmax(0,1fr)_auto] gap-2 py-2 text-left hover:bg-muted/40" onClick={() => setOpenCode(v.code)}>
                  <span className="min-w-0 truncate">{v.name} · {v.phone} <span className="text-xs text-muted-foreground">· {v.title} · {v.code}</span></span>
                  <span className="font-medium">{offerText(v, money)} · {VOUCHER_STATE_LABEL[st]}</span>
                </button>
              </li>
            );
          })}</ul>
        )}
      </SectionCard>
      {issue && <IssueDialog businessId={businessId} templates={data.templates} money={money} onClose={() => setIssue(false)} onIssued={(code) => { setIssue(false); void refresh(); setOpenCode(code); }} />}
      {openCode && <VoucherDialog businessId={businessId} code={openCode} canWrite={canWrite} canCorrect={canCorrect} canUse={canRedeemAtCounter} money={money} onClose={() => setOpenCode(null)} onChanged={refresh} />}
    </div>
  );
}

function Counter({ canIssue, onFound, onIssue }: { canIssue: boolean; onFound: (code: string) => void; onIssue: () => void }) {
  const [input, setInput] = useState("");
  const [scan, setScan] = useState(false);
  function find(raw: string) {
    const code = voucherCodeFrom(raw);
    if (!code) { toast.error("That doesn't look like a voucher code"); return; }
    setInput(code);
    onFound(code);
  }
  return (
    <SectionCard title="Personal vouchers — counter" description="Scan the customer's voucher QR or type its code to use it." actions={canIssue ? <Button size="sm" variant="hero" onClick={onIssue}><Gift /> Issue a voucher</Button> : undefined}>
      <form className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-2" onSubmit={(e) => { e.preventDefault(); find(input); }}>
        <Input aria-label="Voucher code" placeholder="Voucher code" value={input} onChange={(e) => setInput(e.target.value)} className="font-mono uppercase" />
        <Button type="submit" variant="glass">Find</Button>
        <Button type="button" variant="glass" onClick={() => setScan(true)}><Camera /> Scan</Button>
      </form>
      {scan && <ScanDialog onClose={() => setScan(false)} onCode={(t) => { setScan(false); find(t); }} />}
    </SectionCard>
  );
}

function IssueDialog({ businessId, templates, money, onClose, onIssued }: { businessId: string; templates: Template[]; money: (n: number) => string; onClose: () => void; onIssued: (code: string) => void }) {
  const [f, setF] = useState({ template: "", name: "", phone: "", title: "", kind: "discount", discount_type: "percent", value: "10", reward: "", min_order: "0", expires: "", max_uses: "1", terms: "" });
  const [busy, setBusy] = useState(false);
  const fromTemplate = !!f.template;
  async function submit() {
    setBusy(true);
    const { data, error } = await db.rpc("customer_voucher_issue", {
      _business_id: businessId, _template_id: (f.template || null) as string, _name: f.name, _phone: f.phone, _title: f.title,
      _kind: f.kind, _discount_type: f.discount_type, _value: Number(f.value) || 0, _reward: f.reward, _min_order: Number(f.min_order) || 0,
      _expires_at: (f.expires ? new Date(`${f.expires}T23:59:59`).toISOString() : null) as string, _max_uses: Number(f.max_uses) || 1, _terms: f.terms,
    });
    setBusy(false);
    if (error) { toast.error(voucherErrorMessage(error)); return; }
    toast.success("Voucher issued — share the customer's link");
    onIssued((data as { code: string }).code);
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>Issue a personal voucher</DialogTitle><DialogDescription>The voucher belongs only to this customer. They get a private link with a QR code and can add it to Google Wallet.</DialogDescription></DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5 sm:grid-cols-2 sm:gap-3">
            <div className="grid gap-1.5"><Label htmlFor="cv-name">Customer name</Label><Input id="cv-name" maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
            <div className="grid gap-1.5"><Label htmlFor="cv-phone">Mobile number</Label><Input id="cv-phone" inputMode="tel" maxLength={20} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
          </div>
          <SimpleSelect id="cv-tpl" label="Start from a shop voucher (optional)" value={f.template} onChange={(v) => setF({ ...f, template: v })}
            options={[{ value: "", label: "No — type the offer" }, ...templates.map((t) => ({ value: t.id, label: `${t.code} — ${t.discount_type === "percent" ? `${t.value}% off` : `${money(Number(t.value))} off`}` }))]} />
          <div className="grid gap-1.5"><Label htmlFor="cv-title">Voucher name{fromTemplate ? " (optional)" : ""}</Label><Input id="cv-title" maxLength={80} placeholder="Birthday treat" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
          {!fromTemplate && (
            <>
              <SimpleSelect id="cv-kind" label="Type" value={f.kind} onChange={(v) => setF({ ...f, kind: v })} options={[{ value: "discount", label: "Discount" }, { value: "reward", label: "Free reward" }]} />
              {f.kind === "discount" ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <SimpleSelect id="cv-dt" label="Discount" value={f.discount_type} onChange={(v) => setF({ ...f, discount_type: v })} options={[{ value: "percent", label: "Percent off" }, { value: "amount", label: "Amount off" }]} />
                  <div className="grid gap-1.5"><Label htmlFor="cv-val">{f.discount_type === "percent" ? "Percent" : "Amount"}</Label><Input id="cv-val" inputMode="decimal" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></div>
                </div>
              ) : (
                <div className="grid gap-1.5"><Label htmlFor="cv-rew">Reward</Label><Input id="cv-rew" maxLength={200} placeholder="Free dessert" value={f.reward} onChange={(e) => setF({ ...f, reward: e.target.value })} /></div>
              )}
              <div className="grid gap-1.5"><Label htmlFor="cv-min">Minimum order (0 for none)</Label><Input id="cv-min" inputMode="decimal" value={f.min_order} onChange={(e) => setF({ ...f, min_order: e.target.value })} /></div>
            </>
          )}
          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="grid min-w-0 gap-1.5"><Label htmlFor="cv-exp">Valid until (optional)</Label><Input id="cv-exp" type="date" value={f.expires} onChange={(e) => setF({ ...f, expires: e.target.value })} /></div>
            <div className="grid min-w-0 gap-1.5"><Label htmlFor="cv-uses">Times it can be used</Label><Input id="cv-uses" inputMode="numeric" value={f.max_uses} onChange={(e) => setF({ ...f, max_uses: e.target.value })} /></div>
          </div>
          <div className="grid gap-1.5"><Label htmlFor="cv-terms">Terms (optional)</Label><Input id="cv-terms" maxLength={500} value={f.terms} onChange={(e) => setF({ ...f, terms: e.target.value })} /></div>
        </div>
        <DialogFooter><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="hero" disabled={busy} onClick={() => void submit()}>{busy && <Loader2 className="animate-spin" />} Issue voucher</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function VoucherDialog({ businessId, code, canWrite, canCorrect, canUse, money, onClose, onChanged }: { businessId: string; code: string; canWrite: boolean; canCorrect: boolean; canUse: boolean; money: (n: number) => string; onClose: () => void; onChanged: () => void }) {
  const qc = useQueryClient();
  const key = ["customer-voucher", businessId, code];
  const { data, error } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const v = await db.from("customer_vouchers").select(COLS).eq("business_id", businessId).eq("code", code).maybeSingle();
      if (v.error) throw v.error;
      if (!v.data) return null;
      const e = await db.from("customer_voucher_events").select("id, kind, amount, note, reverses_event_id, created_at").eq("business_id", businessId).eq("voucher_id", (v.data as CV).id).order("created_at", { ascending: false }).limit(100);
      if (e.error) throw e.error;
      return { v: v.data as CV, events: (e.data ?? []) as CVEvent[] };
    },
  });
  const [bill, setBill] = useState("");
  const [busy, setBusy] = useState(false);
  const [reasonFor, setReasonFor] = useState<{ kind: "undo"; eventId: string } | { kind: "revoke" | "hold" | "activate" | "delete" } | null>(null);
  const pushWallet = useServerFn(pushWalletVoucher);
  const holdVoucher = useServerFn(setWalletItemHold);
  const deleteVoucher = useServerFn(deleteWalletItem);
  // Refresh the screen, then send the change to the customer's Google Wallet pass (the scheduled job retries anything missed).
  const reload = () => { void qc.invalidateQueries({ queryKey: key }); onChanged(); void pushWallet({ data: { code } }).catch(() => undefined); };
  const v = data?.v;
  const st = v ? voucherState(v) : "active";
  const amount = Number(bill) || 0;
  async function use() {
    if (!v) return;
    setBusy(true);
    const { error: e } = await db.rpc("customer_voucher_redeem", { _code: v.code, _request_id: crypto.randomUUID(), _amount: amount, _note: "" });
    setBusy(false);
    if (e) toast.error(voucherErrorMessage(e)); else { toast.success("Voucher used"); reload(); }
  }
  const reversed = new Set((data?.events ?? []).map((e) => e.reverses_event_id).filter((x): x is string => !!x));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>Voucher {code}</DialogTitle><DialogDescription>{v ? `${v.title} · ${offerText(v, money)}` : "Personal voucher"}</DialogDescription></DialogHeader>
        {error && <p className="text-sm text-destructive">Couldn't load the voucher: {errorMessage(error)}</p>}
        {data === null && <p className="text-sm text-muted-foreground">No voucher with that code for this business.</p>}
        {v && (
          <div className="grid gap-4">
            <div className="min-w-0">
              <p className="truncate font-medium">{v.name}</p>
              <p className="text-xs text-muted-foreground">{v.phone} · issued {new Date(v.issued_at).toLocaleDateString()}{v.expires_at ? ` · valid until ${new Date(v.expires_at).toLocaleDateString()}` : " · no expiry"}{v.min_order > 0 ? ` · min order ${money(Number(v.min_order))}` : ""}</p>
            </div>
            <p className="text-sm">Status: <span className="font-medium">{VOUCHER_STATE_LABEL[st]}</span> · {usesLeft(v)} of {v.max_uses} use{v.max_uses > 1 ? "s" : ""} left{v.revoke_reason ? ` · reason: ${v.revoke_reason}` : ""}</p>
            {canUse && st === "active" && (
              <div className="grid gap-1.5">
                <div className="flex flex-wrap items-end gap-2">
                  <div className="grid gap-1.5"><Label htmlFor="cv-bill">Bill amount (optional)</Label><Input id="cv-bill" className="w-36" inputMode="decimal" value={bill} onChange={(e) => setBill(e.target.value)} /></div>
                  <Button variant="hero" disabled={busy || !canRedeem(v, amount)} onClick={() => void use()}><Ticket /> Use voucher</Button>
                </div>
                {v.min_order > 0 && amount < Number(v.min_order) && (
                  <p className="text-xs text-muted-foreground">
                    Enter a bill of at least {money(Number(v.min_order))} to use this voucher.
                  </p>
                )}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {canCorrect && v.status === "active" && <Button variant="ghost" onClick={() => setReasonFor({ kind: "revoke" })}><Ban /> Cancel this voucher</Button>}
              {canWrite && (v.frozen_at
                ? v.frozen_scope === "owner" || !v.frozen_scope
                  ? <Button variant="outline" onClick={() => setReasonFor({ kind: "activate" })}>Activate (release hold)</Button>
                  : <span className="rounded-md border border-border px-2 py-1 text-xs text-muted-foreground">Platform hold</span>
                : <Button variant="outline" onClick={() => setReasonFor({ kind: "hold" })}>Put on hold</Button>)}
              {canWrite && <Button variant="destructive" onClick={() => setReasonFor({ kind: "delete" })}>Delete voucher</Button>}
            </div>
            {canWrite && <WalletSyncControl kind="voucher" code={code} />}
            <ShareLink path={`/my-voucher/${v.code}`} label="Customer's voucher link" fileName={`voucher-${v.code}`} />
            <div className="grid gap-1">
              <p className="text-sm font-medium">History</p>
              <ul className="divide-y divide-border text-sm">{data.events.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                  <div className="min-w-0 flex-1 break-words">
                    <span>{VOUCHER_EVENT_LABEL[e.kind] ?? e.kind}{e.kind === "redeem" && Number(e.amount) > 0 ? ` · bill ${money(Number(e.amount))}` : ""}{e.note ? ` · ${e.note}` : ""}</span>
                    <span className="block text-xs text-muted-foreground sm:ml-1 sm:inline">· {new Date(e.created_at).toLocaleString()}</span>
                  </div>
                  {canCorrect && e.kind === "redeem" && !reversed.has(e.id) && <Button size="sm" variant="ghost" onClick={() => setReasonFor({ kind: "undo", eventId: e.id })}><Undo2 /> Undo</Button>}
                </li>
              ))}</ul>
            </div>
          </div>
        )}
        {reasonFor && v && <ReasonDialog title={reasonFor.kind === "revoke" ? "Cancel this voucher" : reasonFor.kind === "hold" ? "Put this voucher on hold" : reasonFor.kind === "activate" ? "Activate this voucher" : reasonFor.kind === "delete" ? "Permanently delete this voucher" : "Undo this use"}
          hint={reasonFor.kind === "revoke" ? "The customer can't use it anymore and their Wallet pass turns off. This is recorded in the history." : reasonFor.kind === "hold" ? "Pauses redemption until activated again." : reasonFor.kind === "activate" ? "Releases the hold so this voucher can be used again." : reasonFor.kind === "delete" ? "Deletes this voucher and its history permanently (snapshot kept in Audit Logs)." : "The use goes back on the voucher. This is recorded in the history."}
          onClose={() => setReasonFor(null)}
          onSubmit={async (reason) => {
            if (reasonFor.kind === "hold" || reasonFor.kind === "activate") {
              try {
                await holdVoucher({ data: { kind: "voucher", id: v.id, hold: reasonFor.kind === "hold", reason } });
                toast.success(reasonFor.kind === "hold" ? "Voucher put on hold" : "Voucher activated");
                setReasonFor(null); reload(); return;
              } catch (e) { toast.error(voucherErrorMessage(e)); return; }
            }
            if (reasonFor.kind === "delete") {
              try {
                await deleteVoucher({ data: { kind: "voucher", id: v.id, reason } });
                toast.success("Voucher deleted");
                setReasonFor(null); onChanged(); onClose(); return;
              } catch (e) { toast.error(voucherErrorMessage(e)); return; }
            }
            const res = reasonFor.kind === "undo"
              ? await db.rpc("customer_voucher_reverse", { _event_id: reasonFor.eventId, _reason: reason })
              : await db.rpc("customer_voucher_revoke", { _code: v.code, _reason: reason });
            if (res.error) { toast.error(voucherErrorMessage(res.error)); return; }
            toast.success(reasonFor.kind === "revoke" ? "Voucher cancelled" : "Use undone");
            setReasonFor(null); reload();
          }} />}
      </DialogContent>
    </Dialog>
  );
}

function ReasonDialog({ title, hint, onClose, onSubmit }: { title: string; hint: string; onClose: () => void; onSubmit: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{hint}</DialogDescription></DialogHeader>
        <div className="grid gap-1.5"><Label htmlFor="cv-reason">Reason</Label><Input id="cv-reason" maxLength={300} disabled={busy} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
        <DialogFooter><Button variant="ghost" disabled={busy} onClick={onClose}>Back</Button>
          <Button variant="hero" disabled={busy || reason.trim().length < 3} onClick={async () => { setBusy(true); await onSubmit(reason.trim()); setBusy(false); }}>{busy && <Loader2 className="animate-spin" />} Confirm</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
