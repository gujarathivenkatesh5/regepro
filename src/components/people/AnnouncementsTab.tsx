import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Loader2, Megaphone, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { SectionCard, SimpleSelect } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import { can, type PermissionSet } from "@/lib/people-rules";
import { readSummary } from "@/lib/task-rules";
import { errorText, nameOf, usePeopleRefs } from "./usePeopleRefs";

const ALL = "__all__";

/** Team announcements. Posters (announcements.manage) write and see read receipts; with `myStaffId` staff read and acknowledge. */
export function AnnouncementsTab({ businessId, perms, myStaffId }: { businessId: string; perms: PermissionSet; myStaffId?: string }) {
  const qc = useQueryClient();
  const poster = can(perms, "announcements.manage") && !myStaffId;
  const refs = usePeopleRefs(businessId);
  const key = ["announcements", businessId, myStaffId ?? "manager"];
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [a, s] = await Promise.all([
        supabase.from("staff_announcements").select("*").eq("business_id", businessId).order("publish_at", { ascending: false }).limit(200),
        poster ? supabase.from("staff_members").select("id, branch_id, status").eq("business_id", businessId).is("deleted_at", null).eq("status", "active") : Promise.resolve({ data: [] as { id: string; branch_id: string | null; status: string }[], error: null }),
      ]);
      if (a.error) throw a.error;
      if (s.error) throw s.error;
      const ids = a.data.map((x) => x.id);
      const r = ids.length
        ? await supabase.from("staff_announcement_reads").select("announcement_id, staff_id, read_at, acknowledged_at").in("announcement_id", ids)
        : { data: [] as { announcement_id: string; staff_id: string; read_at: string; acknowledged_at: string | null }[], error: null };
      if (r.error) throw r.error;
      return { items: a.data, reads: r.data ?? [], staff: s.data ?? [] };
    },
  });
  const [v, setV] = useState({ title: "", body: "", urgent: false, require_ack: false, branch_id: ALL, publish_at: "" });
  const [busy, setBusy] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: key });

  if (error || refs.error) return (
    <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-sm">
      <span>{errorText(error ?? refs.error)}</span>
      <Button size="sm" variant="outline" onClick={() => { void refetch(); void refs.refetch(); }}>Retry</Button>
    </div>
  );
  if (isLoading || !data || !refs.data) return <div className="glass h-48 animate-pulse rounded-2xl" />;

  async function post() {
    if (!v.title.trim()) { toast.error("Add a title"); return; }
    setBusy(true);
    const { error } = await supabase.from("staff_announcements").insert({
      business_id: businessId, title: v.title.trim(), body: v.body, urgent: v.urgent, require_ack: v.require_ack,
      branch_id: v.branch_id === ALL ? null : v.branch_id, ...(v.publish_at ? { publish_at: new Date(v.publish_at).toISOString() } : {}),
    });
    setBusy(false);
    if (error) { toast.error(errorText(error)); return; }
    toast.success(v.publish_at ? "Announcement scheduled" : "Announcement posted");
    setV({ title: "", body: "", urgent: false, require_ack: false, branch_id: ALL, publish_at: "" });
    refresh();
  }
  async function remove(id: string) {
    if (!confirm("Delete this announcement?")) return;
    const { error } = await supabase.from("staff_announcements").delete().eq("id", id);
    if (error) toast.error(errorText(error)); else refresh();
  }
  async function mark(id: string, ack: boolean) {
    const { error } = await supabase.rpc("mark_announcement", { _id: id, _ack: ack });
    if (error) toast.error(errorText(error)); else refresh();
  }

  const now = new Date().toISOString();
  return (
    <div className="space-y-6">
      {poster && (
        <SectionCard title="Post an announcement" description="Shown to active staff on their own page. Leave the time empty to post now.">
          <div className="grid gap-3">
            <div className="grid gap-1.5"><Label htmlFor="an-title">Title</Label><Input id="an-title" maxLength={160} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></div>
            <div className="grid gap-1.5"><Label htmlFor="an-body">Message</Label><Textarea id="an-body" maxLength={4000} value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} /></div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <SimpleSelect id="an-branch" label="Who sees it" value={v.branch_id} onChange={(x) => setV({ ...v, branch_id: x })} options={[{ value: ALL, label: "Whole team" }, ...refs.data.branches.map((b) => ({ value: b.id, label: b.name }))]} />
              <div className="grid gap-1.5"><Label htmlFor="an-when">Publish at (optional)</Label><Input id="an-when" type="datetime-local" value={v.publish_at} onChange={(e) => setV({ ...v, publish_at: e.target.value })} /></div>
              <label htmlFor="an-urgent" className="flex items-center justify-between gap-2 rounded-xl border border-border/60 px-3 py-2 text-sm">Urgent<Switch id="an-urgent" className="shrink-0" checked={v.urgent} onCheckedChange={(x) => setV({ ...v, urgent: x })} /></label>
              <label htmlFor="an-ack" className="flex items-center justify-between gap-2 rounded-xl border border-border/60 px-3 py-2 text-sm">Must acknowledge<Switch id="an-ack" className="shrink-0" checked={v.require_ack} onCheckedChange={(x) => setV({ ...v, require_ack: x })} /></label>
            </div>
            <div><Button onClick={post} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Megaphone />} Post</Button></div>
          </div>
        </SectionCard>
      )}
      <SectionCard title={poster ? "Announcements" : "Team announcements"}>
        {data.items.length === 0 ? <p className="text-sm text-muted-foreground">No announcements yet.</p> : (
          <ul className="flex min-w-0 flex-col gap-3">
            {data.items.map((a) => {
              const reads = data.reads.filter((r) => r.announcement_id === a.id);
              const mine = myStaffId ? reads.find((r) => r.staff_id === myStaffId) : undefined;
              const audience = data.staff.filter((s) => !a.branch_id || s.branch_id === a.branch_id).length;
              const sum = readSummary(audience, reads);
              return (
                <li key={a.id} className="min-w-0 overflow-hidden rounded-xl border border-border/60 p-3">
                  <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="break-words font-medium">{a.title}</p>
                      <p className="break-words text-xs text-muted-foreground">{a.publish_at.slice(0, 16).replace("T", " ")} · {a.branch_id ? nameOf(refs.data!.branches, a.branch_id) : "Whole team"}</p>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-1.5">
                      {a.urgent && <Badge variant="destructive">Urgent</Badge>}
                      {a.publish_at > now && <Badge variant="secondary">Scheduled</Badge>}
                      {myStaffId && !mine && <Badge>New</Badge>}
                    </div>
                  </div>
                  {a.body && <p className="mt-2 whitespace-pre-line break-words text-sm">{a.body}</p>}
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                    {poster && <span className="text-muted-foreground">Read by {sum.read} of {sum.audience}{a.require_ack ? ` · acknowledged by ${sum.acknowledged}` : ""}</span>}
                    {poster && <Button size="sm" variant="ghost" aria-label="Delete announcement" onClick={() => remove(a.id)}><Trash2 /></Button>}
                    {myStaffId && !mine && !a.require_ack && <Button size="sm" variant="glass" onClick={() => mark(a.id, false)}><Check /> Mark as read</Button>}
                    {myStaffId && a.require_ack && !mine?.acknowledged_at && <Button size="sm" onClick={() => mark(a.id, true)}><Check /> I have read and understood</Button>}
                    {myStaffId && mine && <span className="text-xs text-muted-foreground">{mine.acknowledged_at ? "Acknowledged" : "Read"}</span>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}
