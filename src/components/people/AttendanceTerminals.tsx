import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Archive, Copy, ExternalLink, Loader2, Pencil, Plus, RefreshCw, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SectionCard, SimpleSelect } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import { invitationOrigin } from "@/lib/public-origin";
import { TERMINAL_STATE_LABEL, terminalError, terminalState } from "@/lib/attendance-qr";

type Terminal = { id: string; name: string; branch_id: string | null; is_active: boolean; archived_at: string | null; last_seen_at: string | null; credentials_changed_at: string };
type Form = { id: string | null; name: string; branchId: string };
const NONE = "none";

/** Attendance QR terminals. Reads follow the table's access rules; every change goes through permission-checked database functions. */
export function AttendanceTerminals({ businessId, canManage, branchId = null }: { businessId: string; canManage: boolean; branchId?: string | null }) {
  const qc = useQueryClient();
  const key = ["attendance-terminals", businessId, branchId, canManage];
  const { data, error } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [terminals, branches, failed] = await Promise.all([
        supabase.from("attendance_terminals").select("id, name, branch_id, is_active, archived_at, last_seen_at, credentials_changed_at").eq("business_id", businessId).order("created_at", { ascending: false }).limit(200),
        supabase.from("branches").select("id, name, display_name").eq("business_id", businessId).is("deleted_at", null).is("archived_at", null).order("position"),
        canManage ? supabase.from("attendance_qr_events").select("id", { count: "exact", head: true }).eq("business_id", businessId).gte("created_at", new Date(Date.now() - 7 * 86400000).toISOString()) : Promise.resolve({ count: 0, error: null }),
      ]);
      if (terminals.error) throw terminals.error;
      if (branches.error) throw branches.error;
      if (failed.error) throw failed.error;
      return { terminals: ((terminals.data ?? []) as Terminal[]).filter(t => !branchId || t.branch_id === branchId), branches: (branches.data ?? []).filter(b => !branchId || b.id === branchId), failed: failed.count ?? 0 };
    },
  });
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [renew, setRenew] = useState<Terminal | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: key });

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    setBusy("save");
    const current = data?.terminals.find((t) => t.id === form.id);
    const res = await supabase.rpc("attendance_terminal_save", { _business_id: businessId, _id: form.id as string, _name: form.name, _branch_id: (form.branchId === NONE ? null : form.branchId) as string, _active: current?.is_active ?? true });
    setBusy("");
    if (res.error) { toast.error(terminalError(res.error.message)); return; }
    toast.success(form.id ? "Terminal saved" : "Terminal created");
    setForm(null);
    void refresh();
  }
  async function toggle(t: Terminal, on: boolean) {
    setBusy(t.id);
    const res = await supabase.rpc("attendance_terminal_save", { _business_id: businessId, _id: t.id, _name: t.name, _branch_id: t.branch_id as string, _active: on });
    setBusy("");
    if (res.error) toast.error(terminalError(res.error.message)); else { toast.success(on ? "Terminal switched on" : "Terminal switched off"); void refresh(); }
  }
  async function act(t: Terminal, action: "archive" | "restore" | "regenerate" | "link"): Promise<string | null> {
    setBusy(t.id);
    const res = await supabase.rpc("attendance_terminal_action", { _id: t.id, _action: action });
    setBusy("");
    if (res.error) { toast.error(terminalError(res.error.message)); return null; }
    if (action !== "link") void refresh();
    return (res.data as string | null) ?? "";
  }
  async function open(t: Terminal) {
    // Open the tab inside the tap so the browser doesn't block it, then point it at the private link.
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    const k = await act(t, "link");
    if (!k) { tab?.close(); return; }
    const url = `${invitationOrigin()}/attendance-display/${k}`;
    if (tab) tab.location.href = url; else window.location.href = url;
  }
  async function copy(t: Terminal) {
    const k = await act(t, "link");
    if (!k) return;
    try { await navigator.clipboard.writeText(`${invitationOrigin()}/attendance-display/${k}`); toast.success("Display link copied. Open it on the tablet or TV."); }
    catch { toast.error("Couldn't copy. Use Open display instead."); }
  }

  if (error) return <SectionCard title="Attendance QR terminals"><p role="alert" className="text-sm text-destructive">Couldn't load the terminals. Try again.</p></SectionCard>;
  if (!data) return <div className="h-32 animate-pulse rounded-2xl border border-border bg-card" />;
  const branchName = (id: string | null) => { const b = data.branches.find((x) => x.id === id); return b ? (b.display_name?.trim() || b.name) : "All locations"; };
  const list = data.terminals.filter((t) => showArchived || !t.archived_at);
  const archived = data.terminals.filter((t) => t.archived_at).length;
  const now = Date.now();

  return (
    <SectionCard title="Attendance QR terminals" description="Show a live QR on a tablet, computer or TV. The code changes every 15 seconds; staff scan it from My work to check in and out."
      actions={canManage ? <Button size="sm" variant="hero" onClick={() => setForm({ id: null, name: "", branchId: branchId ?? NONE })}><Plus /> Add terminal</Button> : undefined}>
      {list.length === 0 ? <p className="py-4 text-center text-sm text-muted-foreground">{canManage ? "No terminals yet. Add one, then open its display on the screen at your entrance." : "No attendance terminals have been set up."}</p> : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {list.map((t) => {
            const st = terminalState(t, now);
            return (
              <li key={t.id} className="grid gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <div className="min-w-0">
                  <p className="truncate font-medium">{t.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{branchName(t.branch_id)} · {TERMINAL_STATE_LABEL[st]}{t.last_seen_at && st !== "archived" ? ` · last on a screen ${new Date(t.last_seen_at).toLocaleString()}` : ""}</p>
                </div>
                {canManage && (
                  <div className="flex flex-wrap items-center gap-1">
                    {busy === t.id && <Loader2 className="size-4 animate-spin" />}
                    {!t.archived_at ? (
                      <>
                        <Switch checked={t.is_active} disabled={busy === t.id} onCheckedChange={(on) => void toggle(t, on)} aria-label={`${t.name} switched on`} />
                        <Button size="sm" variant="outline" disabled={busy === t.id} onClick={() => void open(t)}><ExternalLink /> Open display</Button>
                        <Button size="icon" variant="ghost" aria-label={`Copy display link for ${t.name}`} disabled={busy === t.id} onClick={() => void copy(t)}><Copy /></Button>
                        <Button size="icon" variant="ghost" aria-label={`Edit ${t.name}`} onClick={() => setForm({ id: t.id, name: t.name, branchId: t.branch_id ?? NONE })}><Pencil /></Button>
                        <Button size="icon" variant="ghost" aria-label={`Renew the display link for ${t.name}`} onClick={() => setRenew(t)}><RefreshCw /></Button>
                        <Button size="icon" variant="ghost" aria-label={`Archive ${t.name}`} disabled={busy === t.id} onClick={() => { if (confirm(`Archive "${t.name}"? Its display stops working. Attendance already recorded is kept.`)) void act(t, "archive").then((r) => r !== null && toast.success("Terminal archived")); }}><Archive /></Button>
                      </>
                    ) : <Button size="sm" variant="outline" disabled={busy === t.id} onClick={() => void act(t, "restore").then((r) => r !== null && toast.success("Terminal restored. Switch it on to use it."))}><RotateCcw /> Restore</Button>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        {canManage ? <span>Rejected scans in the last 7 days: <strong className="text-foreground">{data.failed}</strong> (wrong, expired or switched-off codes)</span> : <span />}
        {archived > 0 && <button type="button" className="underline" onClick={() => setShowArchived((v) => !v)}>{showArchived ? "Hide" : "Show"} archived ({archived})</button>}
      </div>

      {form && (
        <Dialog open onOpenChange={(o) => !o && setForm(null)}>
          <DialogContent>
            <form onSubmit={save} className="grid gap-4">
              <DialogHeader><DialogTitle>{form.id ? "Edit terminal" : "Add attendance terminal"}</DialogTitle><DialogDescription>Name it after where the screen stands, for example "Front desk tablet".</DialogDescription></DialogHeader>
              <div className="grid gap-1.5"><Label htmlFor="at-name">Terminal name</Label><Input id="at-name" required maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              <div className="grid gap-1.5"><Label htmlFor="at-location">Location</Label>
                <SimpleSelect id="at-location" value={form.branchId} onChange={(v) => setForm({ ...form, branchId: v })} options={[...(!branchId ? [{ value: NONE, label: "All locations" }] : []), ...data.branches.map((b) => ({ value: b.id, label: b.display_name?.trim() || b.name })), ...(form.id && form.branchId !== NONE && !data.branches.some(b => b.id === form.branchId) ? [{ value: form.branchId, label: "Existing archived location" }] : [])]} />
                <p className="text-xs text-muted-foreground">Attendance scanned here is recorded at this location.</p>
              </div>
              <DialogFooter><Button type="button" variant="ghost" onClick={() => setForm(null)}>Cancel</Button><Button type="submit" variant="hero" disabled={busy === "save"}>{busy === "save" && <Loader2 className="animate-spin" />} Save</Button></DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
      {renew && (
        <Dialog open onOpenChange={(o) => !o && setRenew(null)}>
          <DialogContent>
            <DialogHeader><DialogTitle>Renew the display link?</DialogTitle><DialogDescription>Use this if the link was shared with someone who shouldn't have it. Every screen showing "{renew.name}" stops at once, and codes from the old link no longer work. Open the display again on your screen afterwards.</DialogDescription></DialogHeader>
            <DialogFooter><Button variant="ghost" onClick={() => setRenew(null)}>Cancel</Button><Button variant="destructive" disabled={busy === renew.id} onClick={() => void act(renew, "regenerate").then((r) => { if (r !== null) { toast.success("Link renewed. Open the display again."); setRenew(null); } })}>Renew link</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </SectionCard>
  );
}
