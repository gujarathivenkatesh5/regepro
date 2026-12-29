import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Eye, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { startViewAs } from "@/lib/view-as.functions";
import { ASSIST_ACTIONS, hasPerm, VIEW_AS_MINUTES, type PlatformAccess } from "@/lib/platform-admin";

export type ViewAsTarget = { id: string; bid?: string | null; name: string; owner_email: string };

export function StartViewAsDialog({ target, access, onClose }: { target: ViewAsTarget; access: PlatformAccess; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [minutes, setMinutes] = useState("30");
  const [mode, setMode] = useState<"read_only" | "assist">("read_only");
  const [actions, setActions] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const start = useServerFn(startViewAs);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const canAssist = hasPerm(access, "viewas.assist");
  const expires = new Date(Date.now() + Number(minutes) * 60000);

  async function go() {
    if (reason.trim().length < 5) { toast.error("Write why you need to view this business (at least 5 characters)"); return; }
    if (mode === "assist" && actions.length === 0) { toast.error("Pick at least one action to allow"); return; }
    setBusy(true);
    try {
      await start({ data: { businessId: target.id, reason: reason.trim(), minutes: Number(minutes), mode, actions: mode === "assist" ? actions : [] } });
      await qc.invalidateQueries();
      toast.success("View-As started");
      onClose();
      navigate({ to: "/manage/$businessId", params: { businessId: target.id } });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't start View-As");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>View this business as its owner</DialogTitle>
          <DialogDescription>You stay signed in as yourself. The owner's password and sessions are never used.</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1 rounded-xl border border-border p-3 text-sm">
          <dt className="text-muted-foreground">Business</dt><dd>{target.name || "—"}</dd>
          <dt className="text-muted-foreground">Business ID</dt><dd className="font-mono">{target.bid || "—"}</dd>
          <dt className="text-muted-foreground">Owner</dt><dd>{target.owner_email || "No owner email"}</dd>
          <dt className="text-muted-foreground">Your role</dt><dd>{access.role ?? "Admin"}</dd>
          <dt className="text-muted-foreground">Access</dt>
          <dd>{mode === "assist" ? "Read-only, plus only the actions you tick below (each one confirmed and logged)" : "Read-only. Nothing can be saved, paid, published or deleted"}</dd>
          <dt className="text-muted-foreground">Hidden</dt><dd>Payroll, HR documents, staff advances, keys and integrations</dd>
          <dt className="text-muted-foreground">Ends at</dt><dd>{expires.toLocaleTimeString()}</dd>
        </dl>
        <div className="space-y-3">
          <div>
            <Label htmlFor="va-reason">Reason (saved in the activity log)</Label>
            <Textarea id="va-reason" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Owner asked why their QR poster shows the old phone number" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Time limit</Label>
              <Select value={minutes} onValueChange={setMinutes}>
                <SelectTrigger aria-label="Time limit"><SelectValue /></SelectTrigger>
                <SelectContent>{VIEW_AS_MINUTES.map((m) => <SelectItem key={m} value={String(m)}>{m} minutes</SelectItem>)}</SelectContent>
              </Select>
            </div>
            {canAssist && (
              <div>
                <Label>Mode</Label>
                <Select value={mode} onValueChange={(v) => setMode(v as "read_only" | "assist")}>
                  <SelectTrigger aria-label="Mode"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="read_only">Read-only</SelectItem>
                    <SelectItem value="assist">Support Assistance</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          {mode === "assist" && (
            <fieldset className="space-y-2 rounded-xl border border-border p-3">
              <legend className="px-1 text-sm font-medium">Actions you may take</legend>
              {ASSIST_ACTIONS.map((a) => (
                <label key={a.key} className="flex items-start gap-2 text-sm">
                  <Checkbox checked={actions.includes(a.key)} onCheckedChange={(v) => setActions(v ? [...actions, a.key] : actions.filter((x) => x !== a.key))} />
                  <span><span className="font-medium">{a.label}</span><span className="block text-xs text-muted-foreground">{a.hint}</span></span>
                </label>
              ))}
            </fieldset>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="hero" onClick={go} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Eye />} Start View-As</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
