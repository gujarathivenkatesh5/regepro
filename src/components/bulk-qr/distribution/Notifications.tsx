import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Bell, Download, Radio, RefreshCw, Trash2 } from "lucide-react";
import { downloadCsvFile } from "@/lib/csv-tools";
import { emitLiveSync } from "@/lib/live-sync";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { useIsAdmin, useSession } from "@/hooks/use-auth";
import { clearAdminNotifications } from "@/lib/admin-cleanup.functions";
import { LogRetentionControl } from "@/components/admin/LogRetentionControl";
import { getAdminNotifications, markNotificationsRead, setNotificationMutes } from "@/lib/bulk-qr/distribution.functions";
import { NOTIFICATION_CATEGORIES, type NotificationCategory } from "@/lib/bulk-qr/distribution";
import { NativeSelect, fmt } from "./shared";

const KEY = ["admin-notifications"] as const;
export function useAdminNotifications(category = "", search = "", limit = 100, refetchInterval: number | false = 30_000) {
  const load = useServerFn(getAdminNotifications);
  return useQuery({ queryKey: [...KEY, category, search, limit], queryFn: () => load({ data: { category, search, limit } }), refetchInterval });
}
const catLabel = (id: string) => NOTIFICATION_CATEGORIES.find((c) => c.id === id)?.label ?? id;

/** Header bell for the Master Admin dashboard: unread count refreshes every 30 seconds. */
export function AdminNotificationBell({ onOpen }: { onOpen: () => void }) {
  const q = useAdminNotifications("", "", 1);
  const unread = q.data?.unread ?? 0;
  return <Button variant="glass" onClick={onOpen} aria-label={`Admin notifications, ${unread} unread`}><Bell />{unread > 0 && <span className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground">{unread > 99 ? "99+" : unread}</span>}</Button>;
}

const friendlyError = (err: unknown): string => {
  const raw = err instanceof Error ? err.message : String(err ?? "");
  if (/502\s+bad\s+gateway/i.test(raw)) return "The server is temporarily unavailable (502 Bad Gateway). Please retry in a moment.";
  if (/503\s+service\s+unavailable/i.test(raw)) return "The service is temporarily unavailable (503). Please retry in a moment.";
  if (/504\s+gateway\s+time-?out/i.test(raw)) return "The request timed out (504). Please retry in a moment.";
  if (/<html[\s>]/i.test(raw)) return "The server returned an unexpected error. Please retry in a moment.";
  return raw || "Something went wrong. Please retry.";
};

export function NotificationsSection({ onOpen }: { onOpen: (link: string | null) => void }) {
  const { user } = useSession();
  const isMaster = useIsAdmin(user?.id).data === true;
  const [live, setLive] = useState(true);
  const [category, setCategory] = useState(""); const [search, setSearch] = useState(""); const [limit, setLimit] = useState(100);
  const q = useAdminNotifications(category, search, limit, live ? 8_000 : false); const qc = useQueryClient(); const mark = useServerFn(markNotificationsRead);
  const clearFn = useServerFn(clearAdminNotifications);
  const m = useMutation({ mutationFn: (v: { ids?: string[]; all?: boolean }) => mark({ data: { ids: v.ids ?? [], all: v.all ?? false } }), onSuccess: () => qc.invalidateQueries({ queryKey: KEY }), onError: (e) => toast.error(friendlyError(e)) });
  const clearMut = useMutation({
    mutationFn: (mode: "read" | "older_than_30d" | "all") => clearFn({ data: { mode } }),
    onSuccess: (r) => {
      toast.success(`Cleared ${r.deleted} notification${r.deleted === 1 ? "" : "s"}.`);
      emitLiveSync({ domains: ["logs", "notifications", "admin"] });
      void qc.invalidateQueries({ queryKey: KEY });
      void qc.invalidateQueries({ queryKey: ["log-retention-single", "admin_notifications"] });
      void qc.invalidateQueries({ queryKey: ["log-retention-center"] });
    },
    onError: (e) => toast.error(friendlyError(e)),
  });
  return <div className="space-y-3">
    {isMaster && (
      <LogRetentionControl
        logKey="admin_notifications"
        label="Admin Notifications"
        onCleared={() => void qc.invalidateQueries({ queryKey: KEY })}
      />
    )}
    <div className="flex flex-wrap items-end gap-2">
      <NativeSelect id="ntf-category" label="Category" value={category} onChange={setCategory}><option value="">All (except muted)</option>{NOTIFICATION_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</NativeSelect>
      <div><Label htmlFor="ntf-search" className="text-xs">Search</Label><Input id="ntf-search" className="h-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Business, QR ID or Lead ID" /></div>
      <span role="status" className="text-sm">{q.data?.unread ?? 0} unread</span>
      <Button type="button" size="sm" variant={live ? "secondary" : "outline"} aria-pressed={live} onClick={() => setLive((v) => !v)}>
        <Radio className={`size-3.5 ${live ? "animate-pulse text-success" : "text-muted-foreground"}`} />
        {live ? "Live · 8s" : "Paused"}
      </Button>
      <Button type="button" size="sm" variant="outline" disabled={q.isFetching} onClick={() => void q.refetch()}>
        <RefreshCw className={`size-3.5 ${q.isFetching ? "animate-spin" : ""}`} /> Refresh
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={!(q.data?.items.length)}
        onClick={() =>
          downloadCsvFile(
            `admin-notifications-${new Date().toISOString().slice(0, 10)}.csv`,
            ["Created", "Category", "Title", "Business", "Lead", "QR ID", "Status", "Read", "Body"],
            (q.data?.items ?? []).map((n) => [n.created_at, n.category, n.title, n.business_name ?? "", n.lead_code ?? "", n.qr_id ?? "", n.status ?? "", n.read ? "Yes" : "No", n.body ?? ""]),
          )
        }
      >
        <Download className="size-3.5" /> Export CSV
      </Button>
      <Button size="sm" variant="outline" disabled={m.isPending} onClick={() => m.mutate({ all: true })}>Mark all as read</Button>
      {isMaster && (
        <>
          <Button
            size="sm"
            variant="outline"
            disabled={clearMut.isPending}
            onClick={() => {
              if (window.confirm("Clear all notifications you have already read?")) clearMut.mutate("read");
            }}
          >
            <Trash2 className="size-3.5" /> Clear read
          </Button>
          <Button
            size="sm"
            variant="destructive"
            disabled={clearMut.isPending || !(q.data?.items.length)}
            onClick={() => {
              if (window.confirm("Permanently clear ALL admin notifications? This cannot be undone.")) clearMut.mutate("all");
            }}
          >
            <Trash2 className="size-3.5" /> Clear all
          </Button>
        </>
      )}
    </div>
    {q.isLoading ? <p className="text-sm text-muted-foreground">Loading notifications…</p> : q.error ? <div role="alert" className="space-y-2 rounded-md border border-destructive/30 bg-destructive/10 p-3"><p className="text-sm text-destructive">{friendlyError(q.error)}</p><Button size="sm" variant="outline" onClick={() => void q.refetch()}>Retry</Button></div> :
      !q.data?.items.length ? <p className="rounded-md border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No notifications.</p> :
      <ul className="divide-y divide-border rounded-md border border-border" aria-label="Notification history">{q.data.items.map((n) => <li key={n.id} className={`grid grid-cols-1 gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_auto] ${n.read ? "" : "bg-primary/5"}`}>
        <div className="min-w-0"><p className="font-medium">{!n.read && <span className="mr-1 inline-block size-2 rounded-full bg-primary" aria-label="Unread" />}{n.title}</p>
          <p className="text-xs text-muted-foreground">{catLabel(n.category)} · {fmt(n.created_at)}{n.business_name ? ` · ${n.business_name}` : ""}{n.lead_code ? ` · ${n.lead_code}` : ""}{n.qr_id ? ` · ${n.qr_id}` : ""}{n.status ? ` · ${n.status.replace(/_/g, " ")}` : ""}</p>{n.body && <p className="text-sm">{n.body}</p>}</div>
        <div className="flex flex-wrap gap-1">{n.link && <Button size="sm" variant="outline" onClick={() => { if (!n.read) m.mutate({ ids: [n.id] }); onOpen(n.link); }}>Open record</Button>}{!n.read && <Button size="sm" variant="ghost" onClick={() => m.mutate({ ids: [n.id] })}>Mark as read</Button>}</div>
      </li>)}</ul>}
    {(q.data?.items.length ?? 0) >= limit && <Button size="sm" variant="ghost" onClick={() => setLimit(Math.min(500, limit + 100))}>Load older notifications</Button>}
  </div>;
}

export function NotificationSettings() {
  const q = useAdminNotifications("", "", 1); const save = useServerFn(setNotificationMutes); const qc = useQueryClient();
  const [muted, setMuted] = useState<NotificationCategory[] | null>(null);
  const current = muted ?? ((q.data?.muted ?? []) as NotificationCategory[]);
  const m = useMutation({ mutationFn: () => save({ data: { muted: current } }), onSuccess: async () => { toast.success("Notification preferences saved"); setMuted(null); await qc.invalidateQueries({ queryKey: KEY }); }, onError: (e) => toast.error(friendlyError(e)) });
  return <div className="max-w-2xl space-y-4">
    <section className="space-y-2"><h3 className="font-semibold">In-app notifications by category</h3><p className="text-sm text-muted-foreground">Every event is always recorded in the notification history. Muting a category only removes it from your unread count and default list.</p>
      <div className="grid gap-2 sm:grid-cols-2">{NOTIFICATION_CATEGORIES.map((c) => <label key={c.id} className="flex items-center gap-2 text-sm"><Checkbox checked={!current.includes(c.id)} onCheckedChange={(v) => setMuted(v === true ? current.filter((x) => x !== c.id) : [...current, c.id])} />{c.label}</label>)}</div>
      <Button disabled={m.isPending || q.isLoading} onClick={() => m.mutate()}>Save preferences</Button></section>
    <section className="space-y-1 rounded-md border border-border p-3 text-sm"><h3 className="font-semibold">Email, WhatsApp and SMS delivery</h3>
      <p>Email transport (SMTP / Resend fallback) is managed in <strong>Admin → Jobs &amp; Health → Email &amp; Domain Center</strong>. WhatsApp and SMS invitations stay manual handoff from the distribution lists. Every event is always recorded in the in-app notification center.</p></section>
    <section className="space-y-1 rounded-md border border-border p-3 text-sm"><h3 className="font-semibold">Invitation settings</h3><p>Trial length, management-link validity and branding are edited in the “Platform Branding &amp; CTA” tab. Invitation expiry is set per campaign in Campaign Management.</p></section>
  </div>;
}
