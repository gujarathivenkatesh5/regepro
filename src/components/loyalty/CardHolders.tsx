import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Download, Loader2, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SectionCard } from "@/components/manage/shared";
import { db, errorMessage } from "@/lib/db";
import { csvDownload } from "@/lib/bulk-qr/downloads";
import { pushWalletCard } from "@/lib/wallet.functions";
import { deleteWalletItem } from "@/lib/wallet-management.functions";
import { loyaltyErrorMessage } from "@/lib/loyalty-stamps";
import { CARD_EVENT_LABEL, HOLD_LABEL, cardHolderMessage, holdState, holderProblem, holdersCsvRows, reasonProblem, searchTerm, type HolderRow } from "@/lib/card-holders";
import { OwnerCorrectionDialog } from "./OwnerCorrectionDialog";

type ProgramLite = { id: string; name: string; stamps_required: number; active: boolean };
type Holder = HolderRow & { id: string; frozen_reason?: string | null; wallet_linked_at?: string | null };
type CardEvent = { id: string; kind: string; amount: number; note: string | null; created_at: string };
const COLS = "id, program_id, name, phone, code, stamps, total_stamps, rewards_available, rewards_redeemed, last_stamp_at, created_at, frozen_at, frozen_scope, frozen_reason, wallet_linked_at";
const PAGE = 50;
const SEL = "h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-sm";
type Filter = { q: string; status: "all" | "active" | "hold" | "reward"; program: string };

function scoped(businessId: string, f: Filter) {
  let q = db.from("loyalty_cards").select(COLS, { count: "exact" }).eq("business_id", businessId);
  if (f.program) q = q.eq("program_id", f.program);
  if (f.status === "active") q = q.is("frozen_at", null);
  if (f.status === "hold") q = q.not("frozen_at", "is", null);
  if (f.status === "reward") q = q.gt("rewards_available", 0);
  const term = searchTerm(f.q);
  if (term) q = q.or(`name.ilike.%${term}%,phone.ilike.%${term}%,code.ilike.%${term}%`);
  return q.order("created_at", { ascending: false }).order("id", { ascending: true });
}

/** A short reason is required for every change; it is kept in the card's history. */
export function ReasonPrompt({ title, hint, confirm, onClose, onConfirm, children, extraProblem }: { title: string; hint: string; confirm: string; onClose: () => void; onConfirm: (reason: string) => Promise<boolean>; children?: ReactNode; extraProblem?: string | null }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const problem = extraProblem ?? reasonProblem(reason);
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{hint}</DialogDescription></DialogHeader>
        <div className="grid gap-3">
          {children}
          <div className="grid gap-1.5"><Label htmlFor="reason-prompt">Reason (kept in the history)</Label><Input id="reason-prompt" maxLength={300} value={reason} disabled={busy} onChange={(e) => setReason(e.target.value)} /></div>
        </div>
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button variant="hero" disabled={busy || !!problem} onClick={async () => { setBusy(true); const ok = await onConfirm(reason.trim()); setBusy(false); if (ok) onClose(); }}>{busy && <Loader2 className="animate-spin" />} {confirm}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Owner's list of stamp-card holders: search, filter, add, correct, put on hold, release and export. */
export function CardHolders({ businessId, canWrite, canAdd, canCorrect, programs }: { businessId: string; canWrite: boolean; canAdd: boolean; canCorrect: boolean; programs: ProgramLite[] }) {
  const [draft, setDraft] = useState("");
  const [filter, setFilter] = useState<Filter>({ q: "", status: "all", program: "" });
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [exporting, setExporting] = useState(false);
  const pname = (id: string) => programs.find((p) => p.id === id)?.name ?? "Stamp card";
  const { data, error, isFetching } = useQuery({
    queryKey: ["card-holders", businessId, filter, limit],
    queryFn: async () => {
      const { data, error, count } = await scoped(businessId, filter).range(0, limit - 1);
      if (error) throw error;
      return { rows: (data ?? []) as Holder[], total: (count ?? 0) as number };
    },
    placeholderData: (prev) => prev,
  });
  const change = (next: Partial<Filter>) => { setFilter((f) => ({ ...f, ...next })); setLimit(PAGE); };
  async function exportAll() {
    setExporting(true);
    try {
      const all: Holder[] = [];
      for (;;) {
        const { data, error } = await scoped(businessId, filter).range(all.length, all.length + 999);
        if (error) throw error;
        const rows = (data ?? []) as Holder[];
        all.push(...rows);
        if (rows.length === 0 || all.length >= 100000) break;
      }
      if (all.length === 0) { toast.error("There are no card holders to export."); return; }
      csvDownload("card-holders.csv", holdersCsvRows(all, pname));
      toast.success(`Exported ${all.length} card holder${all.length === 1 ? "" : "s"}`);
    } catch (e) { toast.error(`Export failed: ${errorMessage(e)}`); } finally { setExporting(false); }
  }
  return (
    <SectionCard title="Card holders" description="Everyone with a stamp card. Open a card to see its history, correct it, or put it on hold."
      actions={<span className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={exporting} onClick={exportAll}>{exporting ? <Loader2 className="animate-spin" /> : <Download />} Export</Button>
        {canAdd && <Button size="sm" variant="hero" disabled={!programs.some((p) => p.active)} onClick={() => setAdding(true)}><Plus /> Add card holder</Button>}
      </span>}>
      <form className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_auto_auto_auto]" onSubmit={(e) => { e.preventDefault(); change({ q: draft }); }}>
        <Input aria-label="Search card holders" placeholder="Name, mobile or card code" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <select aria-label="Status" className={SEL} value={filter.status} onChange={(e) => change({ status: e.target.value as Filter["status"] })}>
          <option value="all">All cards</option><option value="active">Active</option><option value="hold">On hold</option><option value="reward">Reward ready</option>
        </select>
        <select aria-label="Stamp card" className={SEL} value={filter.program} onChange={(e) => change({ program: e.target.value })}>
          <option value="">Every stamp card</option>{programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <Button type="submit" variant="glass"><Search /> Search</Button>
      </form>
      {error ? <p className="text-sm text-destructive">Couldn't load card holders: {errorMessage(error)}</p>
        : !data ? <div className="h-24 animate-pulse rounded-xl bg-muted" />
        : data.rows.length === 0 ? <p className="py-4 text-center text-sm text-muted-foreground">{filter.q || filter.status !== "all" || filter.program ? "No card holders match this search." : "No one has joined yet."}</p>
        : (
          <>
            <p className="mb-1 text-xs text-muted-foreground">Showing {data.rows.length} of {data.total}</p>
            <ul className="divide-y divide-border text-sm">{data.rows.map((c) => {
              const st = holdState(c);
              return (
                <li key={c.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-2">
                  <span className="min-w-0"><span className="block truncate">{c.name} · {c.phone}</span><span className="block truncate text-xs text-muted-foreground">{pname(c.program_id)} · <span className="font-mono">{c.code}</span>{st !== "active" ? ` · ${HOLD_LABEL[st]}` : ""}</span></span>
                  <span className="flex shrink-0 items-center gap-2"><span className="font-medium">{c.stamps}/{programs.find((p) => p.id === c.program_id)?.stamps_required ?? "?"}{c.rewards_available > 0 ? ` · ${c.rewards_available} ready` : ""}</span><Button size="sm" variant="outline" aria-label={`Open ${c.name}`} onClick={() => setOpen(c.id)}>Open</Button></span>
                </li>
              );
            })}</ul>
            {data.rows.length < data.total && <Button className="mt-3" variant="ghost" disabled={isFetching} onClick={() => setLimit((n) => n + PAGE)}>{isFetching && <Loader2 className="animate-spin" />} Show more</Button>}
          </>
        )}
      {open && <HolderDialog businessId={businessId} cardId={open} canWrite={canWrite} canCorrect={canCorrect} programs={programs} onClose={() => setOpen(null)} />}
      {adding && <AddHolderDialog businessId={businessId} programs={programs.filter((p) => p.active)} onClose={() => setAdding(false)} />}
    </SectionCard>
  );
}

function useRefresh(businessId: string) {
  const qc = useQueryClient();
  return () => {
    for (const k of [
      "card-holders",
      "stamp-cards",
      "stamp-referrals",
      "loyalty-corrections",
      "unified-wallets",
      "business-wallet-passes",
      "stamppass-suite",
      "footfall-engine",
    ]) {
      void qc.invalidateQueries({ queryKey: [k, businessId] });
    }
    void qc.invalidateQueries({ queryKey: ["card-holder"] });
  };
}

function AddHolderDialog({ businessId, programs, onClose }: { businessId: string; programs: ProgramLite[]; onClose: () => void }) {
  const refresh = useRefresh(businessId);
  const [program, setProgram] = useState(programs[0]?.id ?? "");
  const [name, setName] = useState(""), [phone, setPhone] = useState(""), [busy, setBusy] = useState(false);
  const problem = !program ? "Choose a stamp card." : holderProblem(name, phone);
  async function save() {
    setBusy(true);
    const { data, error } = await db.rpc("owner_card_add", { _program_id: program, _name: name.trim(), _phone: phone.trim() });
    setBusy(false);
    if (error) { toast.error(loyaltyErrorMessage(error)); return; }
    toast.success(`Card created${typeof data === "string" ? ` — code ${data}` : ""}`);
    refresh(); onClose();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Add card holder</DialogTitle><DialogDescription>Creates a stamp card for a customer at the counter. They can open it later from the card link or code.</DialogDescription></DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5"><Label htmlFor="ah-program">Stamp card</Label><select id="ah-program" className={SEL} value={program} onChange={(e) => setProgram(e.target.value)}>{programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
          <div className="grid gap-1.5"><Label htmlFor="ah-name">Customer name</Label><Input id="ah-name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="grid gap-1.5"><Label htmlFor="ah-phone">Mobile number</Label><Input id="ah-phone" inputMode="tel" maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
        </div>
        <DialogFooter><Button variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button><Button variant="hero" disabled={busy || !!problem} onClick={save}>{busy && <Loader2 className="animate-spin" />} Create card</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Action = "hold" | "release" | "edit" | "unlink" | "correct" | "delete";

function HolderDialog({ businessId, cardId, canWrite, canCorrect, programs, onClose }: { businessId: string; cardId: string; canWrite: boolean; canCorrect: boolean; programs: ProgramLite[]; onClose: () => void }) {
  const refresh = useRefresh(businessId);
  const push = useServerFn(pushWalletCard);
  const removeCard = useServerFn(deleteWalletItem);
  const [action, setAction] = useState<Action | null>(null);
  const [name, setName] = useState(""), [phone, setPhone] = useState("");
  const { data, error } = useQuery({
    queryKey: ["card-holder", cardId],
    queryFn: async () => {
      const [c, e] = await Promise.all([
        db.from("loyalty_cards").select(COLS).eq("id", cardId).eq("business_id", businessId).maybeSingle(),
        db.from("loyalty_card_events").select("id, kind, amount, note, created_at").eq("card_id", cardId).order("created_at", { ascending: false }).limit(100),
      ]);
      if (c.error) throw c.error;
      if (e.error) throw e.error;
      return { card: c.data as Holder | null, events: (e.data ?? []) as CardEvent[] };
    },
  });
  const card = data?.card;
  const program = card ? programs.find((p) => p.id === card.program_id) : undefined;
  const st = card ? holdState(card) : "active";
  async function run(fn: string, args: Record<string, unknown>, done: string): Promise<boolean> {
    const { error } = await db.rpc(fn, args);
    if (error) { toast.error(cardHolderMessage(error)); return false; }
    toast.success(done);
    refresh();
    // The customer's Wallet pass shows the name and the on-hold state, so update it straight away.
    if (card) void push({ data: { code: card.code } }).catch(() => undefined);
    return true;
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>{card?.name ?? "Card holder"}</DialogTitle><DialogDescription>{card ? `${program?.name ?? "Stamp card"} · ${card.phone} · code ${card.code}` : "Loading the card…"}</DialogDescription></DialogHeader>
        {error ? <p className="text-sm text-destructive">Couldn't load this card: {errorMessage(error)}</p>
          : !data ? <div className="h-24 animate-pulse rounded-xl bg-muted" />
          : !card ? <p className="text-sm text-muted-foreground">This card no longer exists.</p>
          : (
            <div className="grid gap-4">
              <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                <div><dt className="text-xs text-muted-foreground">Stamps now</dt><dd className="font-medium">{card.stamps}/{program?.stamps_required ?? "?"}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Rewards ready</dt><dd className="font-medium">{card.rewards_available}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Rewards used</dt><dd className="font-medium">{card.rewards_redeemed}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Status</dt><dd className="font-medium">{HOLD_LABEL[st]}</dd></div>
              </dl>
              {st !== "active" && <p className="rounded-lg bg-muted p-2 text-sm text-muted-foreground">{st === "owner_hold" ? `On hold: ${card.frozen_reason ?? "no reason recorded"}. Stamps and rewards are paused until you release it.` : "This hold was placed by ReviewGeniePro. Stamps and rewards are paused; only ReviewGeniePro can release it."}</p>}
              <p className="text-xs text-muted-foreground">{card.wallet_linked_at ? "Saved in a customer's wallet account." : "Not saved in a customer wallet account."} Joined {new Date(card.created_at).toLocaleDateString()}.</p>
              {(canWrite || canCorrect) && (
                <div className="flex flex-wrap gap-2">
                  {canCorrect && <Button size="sm" variant="outline" disabled={st !== "active" || !program} onClick={() => setAction("correct")}>Correct stamps or rewards</Button>}
                  {canWrite && <Button size="sm" variant="outline" onClick={() => { setName(card.name); setPhone(card.phone); setAction("edit"); }}>Edit details</Button>}
                  {canWrite && st === "active" && <Button size="sm" variant="outline" onClick={() => setAction("hold")}>Put on hold</Button>}
                  {canWrite && st === "owner_hold" && <Button size="sm" variant="outline" onClick={() => setAction("release")}>Release hold</Button>}
                  {canWrite && card.wallet_linked_at && <Button size="sm" variant="outline" onClick={() => setAction("unlink")}>Remove from wallet account</Button>}
                  {canWrite && <Button size="sm" variant="destructive" onClick={() => setAction("delete")}>Delete card</Button>}
                </div>
              )}
              <div>
                <h3 className="mb-1 text-sm font-medium">{data.events.length >= 100 ? "History (latest 100)" : "History"}</h3>
                {data.events.length === 0 ? <p className="text-sm text-muted-foreground">Nothing recorded yet.</p> : (
                  <ul className="divide-y divide-border text-sm">{data.events.map((e) => (
                    <li key={e.id} className="grid grid-cols-1 gap-0.5 py-1.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-2">
                      <span className="min-w-0"><span className="block truncate">{CARD_EVENT_LABEL[e.kind] ?? e.kind}{e.amount ? ` (${e.amount > 0 ? "+" : ""}${e.amount})` : ""}</span>{e.note && <span className="block break-words text-xs text-muted-foreground">{e.note}</span>}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{new Date(e.created_at).toLocaleString()}</span>
                    </li>
                  ))}</ul>
                )}
              </div>
            </div>
          )}
        {card && action === "hold" && <ReasonPrompt title="Put this card on hold" hint="Stamps and rewards are paused and the customer sees that the card is on hold. Nothing is lost; you can release it any time." confirm="Put on hold" onClose={() => setAction(null)} onConfirm={(r) => run("owner_card_freeze", { _card_id: card.id, _freeze: true, _reason: r }, "Card put on hold")} />}
        {card && action === "release" && <ReasonPrompt title="Release this hold" hint="The card works again straight away." confirm="Release" onClose={() => setAction(null)} onConfirm={(r) => run("owner_card_freeze", { _card_id: card.id, _freeze: false, _reason: r }, "Hold released")} />}
        {card && action === "unlink" && <ReasonPrompt title="Remove from wallet account" hint="Use this when the card was saved in the wrong customer's wallet account. Stamps and rewards stay on the card, and the right customer can save it again." confirm="Remove" onClose={() => setAction(null)} onConfirm={(r) => run("owner_card_unlink", { _card_id: card.id, _reason: r }, "Removed from the wallet account")} />}
        {card && action === "edit" && (
          <ReasonPrompt title="Edit card holder details" hint="Corrects the name or mobile number on this card. Stamps and rewards are not changed." confirm="Save" extraProblem={holderProblem(name, phone) ?? (name.trim() === card.name && phone.trim() === card.phone ? "Nothing changed yet." : null)} onClose={() => setAction(null)} onConfirm={(r) => run("owner_card_update", { _card_id: card.id, _name: name.trim(), _phone: phone.trim(), _reason: r }, "Details saved")}>
            <div className="grid gap-1.5"><Label htmlFor="eh-name">Customer name</Label><Input id="eh-name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div className="grid gap-1.5"><Label htmlFor="eh-phone">Mobile number</Label><Input id="eh-phone" inputMode="tel" maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
          </ReasonPrompt>
        )}
        {card && program && action === "correct" && <OwnerCorrectionDialog businessId={businessId} code={card.code} name={card.name} stamps={card.stamps} rewards={card.rewards_available} required={program.stamps_required} onClose={() => setAction(null)} onSaved={refresh} />}
        {card && action === "delete" && <ReasonPrompt title="Permanently delete this card" hint="Deletes this stamp card and its history permanently (a JSON snapshot is kept in Audit Logs)." confirm="Delete card" onClose={() => setAction(null)} onConfirm={async (r) => { try { await removeCard({ data: { kind: "card", id: card.id, reason: r } }); toast.success("Card deleted"); refresh(); onClose(); return true; } catch (e) { toast.error(cardHolderMessage(e)); return false; } }} />}
      </DialogContent>
    </Dialog>
  );
}
