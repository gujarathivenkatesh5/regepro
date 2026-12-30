import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Copy, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import {
  addStudioPaymentForStaff,
  deleteStudioRowForStaff,
  listShootsWorkspaceForStaff,
  saveStudioPackageForStaff,
  saveStudioShootForStaff,
  type StaffShootPackageRow,
  type StaffShootPaymentRow,
  type StaffShootRow,
} from "@/lib/ops-suite.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { amountDue, SHOOT_LABELS, type ShootStatus } from "@/lib/operations";
import { errMsg } from "./ShareLink";
import { useBusinessLocale } from "@/components/ops/common";
import { invitationOrigin } from "@/lib/public-origin";

type Shoot = StaffShootRow;
type Pkg = StaffShootPackageRow;
type Payment = StaffShootPaymentRow;

/** Shoots pipeline with packages, payments received / due and private client gallery links. */
export function ShootsTab({
  businessId,
  hideHeading = false,
}: {
  businessId: string;
  hideHeading?: boolean;
}) {
  const qc = useQueryClient();
  const bizLocale = useBusinessLocale(businessId);
  const fmt = bizLocale.format;
  const listShootsFn = useServerFn(listShootsWorkspaceForStaff);
  const [edit, setEdit] = useState<Shoot | "new" | null>(null);
  const [filter, setFilter] = useState<"open" | "due" | "all">("open");
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ["ops", "shoots", businessId],
    queryFn: () => listShootsFn({ data: { businessId } }),
  });
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["ops", "shoots", businessId] });
    void qc.invalidateQueries({ queryKey: ["universal-ops", businessId] });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
    void qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] });
  };
  if (error) return <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-sm"><span>Could not load shoots and packages.</span><Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button></div>;
  if (isLoading || !data) return <p className="text-muted-foreground">Loading…</p>;
  const dueOf = (s: Shoot) => amountDue(Number(s.amount_total), data.payments.filter((p) => p.shoot_id === s.id).map((p) => ({ amount: Number(p.amount) })));
  const shown = data.shoots.filter((s) => filter === "all" || (filter === "due" ? s.status !== "cancelled" && dueOf(s) > 0 : !["delivered", "cancelled"].includes(s.status)));
  const totalDue = data.shoots.filter((s) => s.status !== "cancelled").reduce((a, s) => a + Math.max(0, dueOf(s)), 0);

  return (
    <div className="space-y-4">
      <div>
        {!hideHeading && <h2 className="text-2xl font-bold">Shoots, packages &amp; payments</h2>}
        <p className={hideHeading ? "text-sm text-muted-foreground" : "text-muted-foreground"}>
          Track every shoot from enquiry to delivery, money received and still due, and share galleries privately.
        </p>
      </div>
      <Tabs defaultValue="shoots" className="space-y-4">
        <div className="overflow-x-auto pb-1">
          <TabsList className="min-w-full sm:min-w-0">
            <TabsTrigger value="shoots">Shoots</TabsTrigger>
            <TabsTrigger value="packages">Packages</TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="shoots" className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              {(["open", "due", "all"] as const).map((f) => <Button type="button" key={f} size="sm" variant={filter === f ? "hero" : "glass"} onClick={() => setFilter(f)}>{f === "open" ? "In progress" : f === "due" ? "Payment due" : "All"}</Button>)}
            </div>
            <Button type="button" variant="hero" onClick={() => setEdit("new")}><Plus /> New shoot</Button>
          </div>
          <p className="text-sm">Still to collect: <b>{fmt(totalDue)}</b></p>
          {shown.length === 0 ? <p className="glass rounded-2xl p-4 text-sm text-muted-foreground">No shoots here.</p> : (
            <ul className="space-y-2">{shown.map((s) => {
              const due = dueOf(s);
              return (
                <li key={s.id} className="glass flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium">{s.title} · {s.client_name}</p>
                    <p className="text-muted-foreground">{s.shoot_date ?? "Date not set"}{s.shoot_time ? ` ${s.shoot_time}` : ""}{s.location ? ` · ${s.location}` : ""} · {data.packages.find((p) => p.id === s.package_id)?.name ?? "No package"}</p>
                    <p>Total {fmt(Number(s.amount_total))} · {due > 0 ? <span className="font-medium text-destructive">Due {fmt(due)}</span> : due < 0 ? `Overpaid ${fmt(-due)}` : "Fully paid"}</p>
                  </div>
                  <div className="flex items-center gap-2"><Badge variant="secondary">{SHOOT_LABELS[s.status as ShootStatus]}</Badge><Button type="button" size="sm" variant="glass" onClick={() => setEdit(s)}><Pencil /> Open</Button></div>
                </li>
              );
            })}</ul>
          )}
        </TabsContent>
        <TabsContent value="packages" className="mt-4"><Packages businessId={businessId} packages={data.packages} onChange={invalidate} /></TabsContent>
      </Tabs>
      {edit && <ShootDialog businessId={businessId} shoot={edit === "new" ? null : edit} packages={data.packages} payments={edit === "new" ? [] : data.payments.filter((p) => p.shoot_id === edit.id)} onClose={() => setEdit(null)} onChange={invalidate} />}
    </div>
  );
}

function Packages({ businessId, packages, onChange }: { businessId: string; packages: Pkg[]; onChange: () => void }) {
  const bizLocale = useBusinessLocale(businessId);
  const fmt = bizLocale.format;
  const savePkgFn = useServerFn(saveStudioPackageForStaff);
  const delRowFn = useServerFn(deleteStudioRowForStaff);
  const [f, setF] = useState({ name: "", price: "", hours: "", deliverables: "" });
  const add = useMutation({
    mutationFn: () =>
      savePkgFn({
        data: {
          businessId,
          name: f.name.trim(),
          price: Math.max(0, Number(f.price) || 0),
          hours: Math.max(0, Number(f.hours) || 0),
          deliverables: f.deliverables.trim().slice(0, 600),
          position: packages.length,
        },
      }),
    onSuccess: () => { setF({ name: "", price: "", hours: "", deliverables: "" }); onChange(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const upd = useMutation({
    mutationFn: async (p: { id: string; is_active?: boolean; remove?: boolean }) => {
      if (p.remove) {
        await delRowFn({ data: { businessId, table: "studio_packages", id: p.id } });
        return;
      }
      await savePkgFn({ data: { businessId, id: p.id, is_active: !!p.is_active } });
    },
    onSuccess: onChange,
    onError: (e) => toast.error(errMsg(e)),
  });
  const importSetup = useMutation({
    mutationFn: async () => {
      const res = await savePkgFn({ data: { businessId, copyFromServices: true } });
      return res.copied ?? 0;
    },
    onSuccess: (n) => { toast.success(n ? `Added ${n} — set the prices` : "Everything from Business setup is already here"); onChange(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <div className="space-y-3">
      <Button type="button" variant="glass" size="sm" disabled={importSetup.isPending} onClick={() => importSetup.mutate()}>Copy services from Business setup</Button>
      <div className="glass grid gap-2 rounded-2xl p-3 sm:grid-cols-3">
        <div><Label htmlFor="pk-name">Package</Label><Input id="pk-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Wedding Gold" maxLength={120} /></div>
        <div><Label htmlFor="pk-price">Price ({bizLocale.symbol})</Label><Input id="pk-price" type="number" min={0} value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></div>
        <div><Label htmlFor="pk-hours">Hours</Label><Input id="pk-hours" type="number" min={0} step="0.5" value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value })} /></div>
        <div className="sm:col-span-3"><Label htmlFor="pk-del">Deliverables</Label><Textarea id="pk-del" rows={2} value={f.deliverables} onChange={(e) => setF({ ...f, deliverables: e.target.value })} placeholder="e.g. 300 edited photos, 1 album, 5-min highlight film" /></div>
        <Button type="button" variant="hero" className="sm:col-span-3 sm:justify-self-start" disabled={!f.name.trim() || add.isPending} onClick={() => add.mutate()}><Plus /> Add package</Button>
      </div>
      <ul className="space-y-2">{packages.map((p) => (
        <li key={p.id} className="glass flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-sm">
          <span><b>{p.name}</b> · {fmt(Number(p.price))}{Number(p.hours) > 0 ? ` · ${p.hours} h` : ""}{p.deliverables && <span className="block text-xs text-muted-foreground">{p.deliverables}</span>}</span>
          <span className="flex items-center gap-2"><Switch checked={p.is_active} onCheckedChange={(v) => upd.mutate({ id: p.id, is_active: v })} aria-label={`${p.name} offered`} /><Button type="button" size="sm" variant="ghost" aria-label="Delete" onClick={() => confirm(`Delete ${p.name}?`) && upd.mutate({ id: p.id, remove: true })}><Trash2 /></Button></span>
        </li>
      ))}</ul>
    </div>
  );
}

function ShootDialog({ businessId, shoot, packages, payments, onClose, onChange }: { businessId: string; shoot: Shoot | null; packages: Pkg[]; payments: Payment[]; onClose: () => void; onChange: () => void }) {
  const bizLocale = useBusinessLocale(businessId);
  const fmt = bizLocale.format;
  const [f, setF] = useState({
    title: shoot?.title ?? "", client_name: shoot?.client_name ?? "", client_phone: shoot?.client_phone ?? "", client_email: shoot?.client_email ?? "",
    package_id: shoot?.package_id ?? "", shoot_date: shoot?.shoot_date ?? "", shoot_time: shoot?.shoot_time ?? "", location: shoot?.location ?? "",
    status: (shoot?.status as ShootStatus) ?? "enquiry", amount_total: String(shoot?.amount_total ?? ""), gallery_url: shoot?.gallery_url ?? "", gallery_shared: shoot?.gallery_shared ?? false, notes: shoot?.notes ?? "",
  });
  const [pay, setPay] = useState({ amount: "", method: "upi", note: "" });
  const saveShootFn = useServerFn(saveStudioShootForStaff);
  const addPayFn = useServerFn(addStudioPaymentForStaff);
  const delRowFn = useServerFn(deleteStudioRowForStaff);
  const badUrl = f.gallery_url !== "" && !/^https:\/\/\S+$/.test(f.gallery_url.trim());
  const save = useMutation({
    mutationFn: () =>
      saveShootFn({
        data: {
          businessId,
          ...(shoot ? { id: shoot.id } : {}),
          title: f.title.trim(),
          client_name: f.client_name.trim(),
          client_phone: f.client_phone.trim(),
          client_email: f.client_email.trim(),
          package_id: f.package_id || null,
          shoot_date: f.shoot_date || null,
          shoot_time: f.shoot_time.trim(),
          location: f.location.trim(),
          status: f.status,
          amount_total: Math.max(0, Number(f.amount_total) || 0),
          gallery_url: f.gallery_url.trim(),
          gallery_shared: f.gallery_shared && f.gallery_url.trim() !== "",
          notes: f.notes.trim(),
        },
      }),
    onSuccess: () => { toast.success("Saved"); onChange(); onClose(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const addPay = useMutation({
    mutationFn: async () => {
      if (!shoot) return;
      await addPayFn({
        data: {
          businessId,
          shoot_id: shoot.id,
          amount: Number(pay.amount),
          method: pay.method,
          note: pay.note.trim(),
        },
      });
    },
    onSuccess: () => { setPay({ amount: "", method: "upi", note: "" }); toast.success("Payment recorded"); onChange(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const delPay = useMutation({
    mutationFn: (id: string) => delRowFn({ data: { businessId, table: "studio_payments", id } }),
    onSuccess: onChange,
    onError: (e) => toast.error(errMsg(e)),
  });
  const due = amountDue(Number(f.amount_total) || 0, payments.map((p) => ({ amount: Number(p.amount) })));
  const galleryLink = shoot ? `${invitationOrigin()}/gallery/${shoot.gallery_token}` : "";
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{shoot ? shoot.title : "New shoot"}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><Label htmlFor="sh-title">Shoot</Label><Input id="sh-title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Brand launch or wedding coverage" maxLength={120} /></div>
          <div><Label htmlFor="sh-client">Client name</Label><Input id="sh-client" value={f.client_name} onChange={(e) => setF({ ...f, client_name: e.target.value })} maxLength={80} /></div>
          <div><Label htmlFor="sh-phone">Client phone</Label><Input id="sh-phone" value={f.client_phone} onChange={(e) => setF({ ...f, client_phone: e.target.value })} maxLength={20} /></div>
          <div><Label>Package</Label><Select value={f.package_id || "none"} onValueChange={(v) => { const p = packages.find((x) => x.id === v); setF({ ...f, package_id: v === "none" ? "" : v, amount_total: p && !f.amount_total ? String(p.price) : f.amount_total }); }}><SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="none">No package</SelectItem>{packages.map((p) => <SelectItem key={p.id} value={p.id}>{p.name} ({fmt(Number(p.price))})</SelectItem>)}</SelectContent></Select></div>
          <div><Label htmlFor="sh-total">Total amount ({bizLocale.symbol})</Label><Input id="sh-total" type="number" min={0} value={f.amount_total} onChange={(e) => setF({ ...f, amount_total: e.target.value })} /></div>
          <div><Label htmlFor="sh-date">Date</Label><Input id="sh-date" type="date" value={f.shoot_date} onChange={(e) => setF({ ...f, shoot_date: e.target.value })} /></div>
          <div><Label htmlFor="sh-time">Time</Label><Input id="sh-time" value={f.shoot_time} onChange={(e) => setF({ ...f, shoot_time: e.target.value })} placeholder="e.g. 6 pm – 11 pm" maxLength={40} /></div>
          <div className="sm:col-span-2"><Label htmlFor="sh-loc">Location</Label><Input id="sh-loc" value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} maxLength={200} /></div>
          <div><Label>Status</Label><Select value={f.status} onValueChange={(v) => setF({ ...f, status: v as ShootStatus })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{(Object.keys(SHOOT_LABELS) as ShootStatus[]).map((s) => <SelectItem key={s} value={s}>{SHOOT_LABELS[s]}</SelectItem>)}</SelectContent></Select></div>
          <div><Label htmlFor="sh-gal">Gallery link (Google Drive, Pixieset…)</Label><Input id="sh-gal" value={f.gallery_url} onChange={(e) => setF({ ...f, gallery_url: e.target.value })} placeholder="https://" />{badUrl && <p className="text-xs text-destructive">Use a full https:// link</p>}</div>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><Switch checked={f.gallery_shared} disabled={!f.gallery_url} onCheckedChange={(v) => setF({ ...f, gallery_shared: v })} /> Share gallery with the client through a private link</label>
          {shoot && f.gallery_shared && shoot.gallery_shared && <p className="flex items-center gap-2 text-xs sm:col-span-2"><code className="min-w-0 flex-1 truncate">{galleryLink}</code><Button type="button" size="sm" variant="ghost" aria-label="Copy gallery link" onClick={() => {
            if (!navigator.clipboard?.writeText) { toast.error("Could not copy"); return; }
            void navigator.clipboard.writeText(galleryLink).then(
              () => toast.success("Copied"),
              () => toast.error("Could not copy"),
            );
          }}><Copy /></Button></p>}
          <div className="sm:col-span-2"><Label htmlFor="sh-notes">Notes</Label><Textarea id="sh-notes" rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} maxLength={1000} /></div>
        </div>
        {shoot && (
          <div className="space-y-2 rounded-xl border border-border/60 p-3 text-sm">
            <p className="font-medium">Payments · {due > 0 ? <span className="text-destructive">Due {fmt(due)}</span> : "Fully paid"}</p>
            <ul>{payments.map((p) => <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-1"><span className="min-w-0 break-words">{p.paid_on} · {p.method.toUpperCase()}{p.note ? ` · ${p.note}` : ""}</span><span className="inline-flex shrink-0 items-center gap-1">{fmt(Number(p.amount))} <Button type="button" size="sm" variant="ghost" aria-label="Delete payment" onClick={() => confirm("Delete this payment?") && delPay.mutate(p.id)}><Trash2 /></Button></span></li>)}</ul>
            <div className="flex flex-wrap gap-2">
              <Input className="w-28" type="number" min={1} placeholder="Amount" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} aria-label="Payment amount" />
              <Select value={pay.method} onValueChange={(v) => setPay({ ...pay, method: v })}><SelectTrigger className="w-28"><SelectValue /></SelectTrigger><SelectContent>{["upi", "cash", "card", "bank", "other"].map((m) => <SelectItem key={m} value={m}>{m.toUpperCase()}</SelectItem>)}</SelectContent></Select>
              <Input className="min-w-[140px] flex-1" placeholder="Note (e.g. advance)" value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} maxLength={200} aria-label="Payment note" />
              <Button type="button" variant="glass" disabled={!(Number(pay.amount) > 0) || addPay.isPending} onClick={() => addPay.mutate()}>Record payment</Button>
            </div>
            <p className="text-xs text-muted-foreground">Payments you record here are for your books — no money is collected online.</p>
          </div>
        )}
        <DialogFooter><Button type="button" variant="ghost" onClick={onClose}>Close</Button><Button type="button" variant="hero" disabled={!f.title.trim() || !f.client_name.trim() || badUrl || save.isPending} onClick={() => save.mutate()}>{save.isPending && <Loader2 className="animate-spin" />} Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
