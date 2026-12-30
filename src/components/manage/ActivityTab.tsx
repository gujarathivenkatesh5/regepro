import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, Download, History, Loader2, Radio, RefreshCw, Search, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useIsAdmin, useSession } from "@/hooks/use-auth";
import { downloadCsvFile } from "@/lib/csv-tools";
import { errorMessage } from "@/lib/db";
import { emitLiveSync } from "@/lib/live-sync";
import { forceDeleteBusinessLogs } from "@/lib/business-logs.functions";
import { activityLabel } from "@/lib/plan-limits";

function describe(details: unknown): string {
  if (!details || typeof details !== "object") return "";
  const d = details as Record<string, unknown>;
  const parts: string[] = [];
  if (typeof d["name"] === "string") parts.push(d["name"]);
  if (typeof d["plan"] === "string") parts.push(`plan: ${d["plan"]}`);
  if (typeof d["role"] === "string") parts.push(`role: ${d["role"]}`);
  if (typeof d["from"] === "string" && typeof d["to"] === "string") parts.push(`${d["from"]} → ${d["to"]}`);
  if (typeof d["reason"] === "string") parts.push(d["reason"]);
  if (d["active"] === false) parts.push("inactive");
  return parts.join(" · ");
}

export function ActivityTab({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const { user } = useSession();
  const isMaster = useIsAdmin(user?.id).data === true;
  const forceFn = useServerFn(forceDeleteBusinessLogs);

  const [live, setLive] = useState(true);
  const [search, setSearch] = useState("");
  const [actionFilter, setActionFilter] = useState("all");
  const [forceOpen, setForceOpen] = useState(false);
  const [confirmPhrase, setConfirmPhrase] = useState("");
  const [reason, setReason] = useState("");

  const { data = [], isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ["activity", businessId],
    refetchInterval: live ? 8000 : false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("audit_logs")
        .select("id, action, details, created_at")
        .eq("business_id", businessId)
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return data;
    },
  });

  const actionOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of data) set.add(r.action);
    return [...set].sort();
  }, [data]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return data.filter((a) => {
      if (actionFilter !== "all" && a.action !== actionFilter) return false;
      if (!term) return true;
      const text = `${a.action} ${activityLabel(a.action)} ${describe(a.details)}`.toLowerCase();
      return text.includes(term);
    });
  }, [data, actionFilter, search]);

  const forceMut = useMutation({
    mutationFn: () =>
      forceFn({
        data: {
          businessId,
          logType: "audit_logs",
          confirmPhrase: confirmPhrase.trim(),
          reason: reason.trim(),
        },
      }),
    onSuccess: (r) => {
      toast.success(`Force deleted ${r.deleted.toLocaleString()} business activity log(s).`);
      setForceOpen(false);
      setConfirmPhrase("");
      setReason("");
      emitLiveSync({ businessId, domains: ["logs", "admin"] });
      void qc.invalidateQueries({ queryKey: ["activity", businessId] });
      void qc.invalidateQueries({ queryKey: ["audit-logs"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  function exportCsv() {
    if (!filtered.length) return;
    downloadCsvFile(
      `activity-${businessId}-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Time", "Action", "Label", "Details"],
      filtered.map((a) => [a.created_at, a.action, activityLabel(a.action), describe(a.details)]),
    );
  }

  return (
    <section className="glass space-y-4 rounded-2xl p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-lg font-semibold">
            <History className="size-5 text-primary" /> Activity log
          </h3>
          <p className="text-sm text-muted-foreground">
            {data.length >= 100
              ? "Showing the latest 100 changes to this business (live updates)."
              : "Recent changes to this business (live updates)."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant={live ? "secondary" : "outline"}
            aria-pressed={live}
            onClick={() => setLive((v) => !v)}
          >
            <Radio className={`size-3.5 ${live ? "animate-pulse text-success" : "text-muted-foreground"}`} />
            {live ? "Live · 8s" : "Paused"}
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={isFetching} onClick={() => void refetch()}>
            <RefreshCw className={`size-3.5 ${isFetching ? "animate-spin" : ""}`} /> Refresh
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={!filtered.length} onClick={exportCsv}>
            <Download className="size-3.5" /> Export CSV
          </Button>
          {isMaster && (
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={() => {
                setConfirmPhrase("");
                setReason("");
                setForceOpen(true);
              }}
            >
              <ShieldAlert className="size-3.5" /> Force delete logs
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_220px]">
        <div className="relative min-w-0">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="Search business activity logs"
            className="pl-8"
            placeholder="Filter by action or details..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          aria-label="Filter activity action"
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          className="h-9 rounded-md border border-input bg-card px-2.5 text-sm text-foreground"
        >
          <option value="all">All events</option>
          {actionOptions.map((act) => (
            <option key={act} value={act}>
              {activityLabel(act)}
            </option>
          ))}
        </select>
      </div>

      {isLoading ? (
        <div className="h-24 animate-pulse rounded-xl bg-muted" />
      ) : error ? (
        <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
          <span>Couldn't load the activity log. {errorMessage(error)}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
            Retry
          </Button>
        </div>
      ) : filtered.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {data.length ? "No activity events match the current filter." : "No activity recorded yet."}
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {filtered.map((a) => (
            <li key={a.id} className="flex min-w-0 flex-wrap items-baseline justify-between gap-2 px-4 py-2.5 text-sm">
              <span className="min-w-0 flex-1 break-words">
                <span className="font-medium">{activityLabel(a.action)}</span>{" "}
                <span className="text-muted-foreground">{describe(a.details)}</span>
              </span>
              <time className="shrink-0 text-xs text-muted-foreground" dateTime={a.created_at}>
                {new Date(a.created_at).toLocaleString()}
              </time>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={forceOpen} onOpenChange={(o) => !forceMut.isPending && setForceOpen(o)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="size-4 shrink-0" />
              Force delete business activity logs
            </DialogTitle>
            <DialogDescription>
              Permanently deletes all <code>audit_logs</code> rows for this business and writes one Master Admin audit summary row.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-1">
            <div className="grid gap-1">
              <Label htmlFor="biz-force-phrase">Type FORCE DELETE to confirm</Label>
              <Input
                id="biz-force-phrase"
                value={confirmPhrase}
                onChange={(e) => setConfirmPhrase(e.target.value)}
                placeholder="FORCE DELETE"
                autoComplete="off"
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="biz-force-reason">Reason (required, min 3 chars)</Label>
              <Input
                id="biz-force-reason"
                maxLength={300}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Clean up onboarding test entries"
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setForceOpen(false)} disabled={forceMut.isPending}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={confirmPhrase.trim().toUpperCase() !== "FORCE DELETE" || reason.trim().length < 3 || forceMut.isPending}
              onClick={() => forceMut.mutate()}
            >
              {forceMut.isPending ? <Loader2 className="animate-spin" /> : <ShieldAlert className="size-4" />}
              Force delete permanently
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
