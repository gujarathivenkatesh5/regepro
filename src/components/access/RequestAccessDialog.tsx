import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/db";
import { requestPermission } from "@/lib/permission-requests.functions";

/** Owner asks the administrator for one permission; the admin decides in the Permissions Center. */
export function RequestAccessDialog({ businessId, permKey, label, open, onOpenChange }: { businessId: string; permKey: string; label: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const send = useServerFn(requestPermission);
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const [days, setDays] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) {
      setReason("");
      setDays("");
    }
  }, [open]);
  const submit = async () => {
    setBusy(true);
    try {
      await send({ data: { businessId, key: permKey, reason, days: days ? Number(days) : null } });
      toast.success("Request sent to the administrator");
      setReason(""); setDays("");
      onOpenChange(false);
      void qc.invalidateQueries({ queryKey: ["my-access", businessId] });
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Request access</DialogTitle>
          <DialogDescription>Ask the administrator to allow “{label}” for this business.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1"><Label htmlFor="req-reason">Why do you need it?</Label><Textarea id="req-reason" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. We want to use our own OpenAI key for review replies." /></div>
          <div className="space-y-1"><Label htmlFor="req-days">For how many days? (leave empty for ongoing)</Label><Input id="req-days" type="number" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, "").slice(0, 3))} placeholder="Ongoing" /></div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="hero" disabled={busy || reason.trim().length < 5 || (!!days && (Number(days) < 1 || Number(days) > 365))} onClick={() => void submit()}>{busy ? <Loader2 className="animate-spin" /> : <Send />} Send request</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Shown wherever an action is blocked: names the missing permission and offers the fix. */
export function BlockedNotice({ businessId, permKey, title, message, canRequest, pending, fix }: { businessId: string; permKey: string; title: string; message: string; canRequest: boolean; pending?: boolean; fix?: { label: string; href: string } | null }) {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  return (
    <div role="status" className="alert-clear-warning rounded-xl border p-4">
      <p className="font-medium">{title}</p>
      <p className="mt-1 text-sm text-foreground/85">{message}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {canRequest && (pending ? <span className="text-sm text-foreground/80">Your request is waiting for the administrator.</span> : <Button size="sm" variant="hero" onClick={() => setOpen(true)}><Send /> Request access</Button>)}
        {fix && (fix.href.startsWith("/") ? <Button size="sm" variant="glass" onClick={() => void navigate({ href: fix.href })}>{fix.label}</Button> : <Button size="sm" variant="glass" asChild><a href={fix.href}>{fix.label}</a></Button>)}
      </div>
      <RequestAccessDialog businessId={businessId} permKey={permKey} label={title.replace(/^Missing permission:\s*/, "")} open={open} onOpenChange={setOpen} />
    </div>
  );
}
