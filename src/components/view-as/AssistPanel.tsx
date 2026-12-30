import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ChevronDown, ChevronUp, Loader2, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { assistAction } from "@/lib/view-as.functions";
import { ASSIST_ACTIONS, type AssistAction, type ViewAsSession } from "@/lib/platform-admin";
import { PasswordOnce } from "@/components/admin/OwnerAccountDialog";

type Biz = { name: string; phone: string | null; business_email: string | null; website: string | null; address: string | null; qr_message: string | null };

/** Support Assistance: only the actions allowed when the session started; each needs its own confirmation and is logged. */
export function AssistPanel({ session, business }: { session: ViewAsSession; business: Biz }) {
  const [open, setOpen] = useState<AssistAction | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const allowed = ASSIST_ACTIONS.filter((a) => session.allowed_actions.includes(a.key));
  if (!allowed.length) return null;
  return (
    <div className="alert-clear-warning mb-4 rounded-2xl border p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 font-medium"><Wrench className="size-4 text-warning" /> Support Assistance — allowed actions</p>
        <Button
          size="sm"
          variant="ghost"
          className="min-h-7 px-2 text-xs"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((v) => !v)}
        >
          {collapsed ? <><ChevronDown className="size-3.5" /> Show</> : <><ChevronUp className="size-3.5" /> Collapse</>}
        </Button>
      </div>
      {!collapsed && (
        <div className="mt-2 flex flex-wrap gap-2">
          {allowed.map((a) => <Button key={a.key} size="sm" variant="outline" onClick={() => setOpen(a.key)}>{a.label}</Button>)}
        </div>
      )}
      {open && <ActionDialog action={open} business={business} onClose={() => setOpen(null)} />}
    </div>
  );
}

function ActionDialog({ action, business, onClose }: { action: AssistAction; business: Biz; onClose: () => void }) {
  const run = useServerFn(assistAction);
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState<string | null>(null);
  const [values, setValues] = useState({ name: business.name ?? "", phone: business.phone ?? "", business_email: business.business_email ?? "", website: business.website ?? "", address: business.address ?? "" });
  const [message, setMessage] = useState(business.qr_message ?? "");
  const meta = ASSIST_ACTIONS.find((a) => a.key === action)!;

  async function confirm() {
    setBusy(true);
    try {
      const payload =
        action === "profile.update" ? { action, confirm: true as const, values }
        : action === "qr_message.update" ? { action, confirm: true as const, message }
        : { action, confirm: true as const };
      const r = await run({ data: payload });
      await qc.invalidateQueries();
      if (r.password) { setPassword(r.password); return; }
      toast.success("Done — saved to the session log");
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't do that");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{meta.label}</DialogTitle>
          <DialogDescription>This changes the business's real data. It is saved with before/after values in the View-As log.</DialogDescription>
        </DialogHeader>
        {password ? (
          <PasswordOnce password={password} login="the owner's usual login" />
        ) : action === "profile.update" ? (
          <div className="grid gap-2">
            {(["name", "phone", "business_email", "website", "address"] as const).map((k) => (
              <div key={k}><Label htmlFor={`as-${k}`}>{k.replace("_", " ")}</Label><Input id={`as-${k}`} value={values[k]} onChange={(e) => setValues({ ...values, [k]: e.target.value })} /></div>
            ))}
          </div>
        ) : action === "qr_message.update" ? (
          <div><Label htmlFor="as-qr">QR poster message</Label><Input id="as-qr" maxLength={200} value={message} onChange={(e) => setMessage(e.target.value)} /></div>
        ) : (
          <p className="text-sm">{meta.hint}. Confirm to continue.</p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>{password ? "Close" : "Cancel"}</Button>
          {!password && <Button variant="destructive" onClick={confirm} disabled={busy}>{busy && <Loader2 className="animate-spin" />} Confirm this change</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
