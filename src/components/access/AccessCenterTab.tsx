import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CheckCircle2, Lock, Search, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/manage/shared";
import { errorMessage } from "@/lib/db";
import { cancelPermissionRequest, myAccessOverview, type AccessRow } from "@/lib/permission-requests.functions";
import { RequestAccessDialog } from "./RequestAccessDialog";

const CATEGORY_LABEL: Record<string, string> = { ai: "AI", feature: "Features", integration: "Integrations", organization: "Organization", subscription: "Subscription", staff: "Staff" };
const STATUS_LABEL: Record<string, string> = { pending: "Waiting", approved: "Approved", denied: "Denied", cancelled: "Cancelled" };

/** Owner Permissions Center: every feature, whether it's on, the exact reason, and a request button. */
export function AccessCenterTab({ businessId }: { businessId: string }) {
  const get = useServerFn(myAccessOverview);
  const cancel = useServerFn(cancelPermissionRequest);
  const qc = useQueryClient();
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["my-access", businessId], queryFn: () => get({ data: { businessId } }) });
  const [q, setQ] = useState("");
  const [only, setOnly] = useState<"all" | "blocked">("all");
  const [asking, setAsking] = useState<AccessRow | null>(null);

  const groups = useMemo(() => {
    const rows = (data?.rows ?? []).filter((r) => (only === "all" || !r.allowed) && (!q || `${r.label} ${r.key}`.toLowerCase().includes(q.toLowerCase())));
    const m = new Map<string, AccessRow[]>();
    for (const r of rows) m.set(r.category, [...(m.get(r.category) ?? []), r]);
    return [...m.entries()];
  }, [data, q, only]);

  if (isLoading) return <p className="text-sm text-muted-foreground">Loading permissions…</p>;
  if (error || !data) return <div className="space-y-2"><p className="text-sm text-destructive">{errorMessage(error) || "Permissions could not be loaded."}</p><Button size="sm" variant="glass" onClick={() => void refetch()}>Try again</Button></div>;
  const blocked = data.rows.filter((r) => !r.allowed).length;

  return (
    <div className="space-y-6">
      <SectionCard title="Access & permissions" description={`Plan: ${data.plan.name}. ${blocked} of ${data.rows.length} features are not available. Each one says why, and what to do.`}>
        <div className="mb-4 flex flex-wrap gap-2">
          <div className="relative min-w-56 flex-1"><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" /><Input aria-label="Search permissions" className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search permissions, e.g. API keys, SEO, webhooks" /></div>
          <Button size="sm" variant={only === "all" ? "hero" : "glass"} onClick={() => setOnly("all")}>All</Button>
          <Button size="sm" variant={only === "blocked" ? "hero" : "glass"} onClick={() => setOnly("blocked")}>Only blocked ({blocked})</Button>
        </div>
        <div className="space-y-5">
          {groups.length === 0 && <p className="text-sm text-muted-foreground">Nothing matches.</p>}
          {groups.map(([cat, rows]) => (
            <div key={cat}>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{CATEGORY_LABEL[cat] ?? cat}</h4>
              <ul className="divide-y divide-border rounded-xl border border-border">
                {rows.map((r) => (
                  <li key={r.key} className="flex flex-wrap items-start gap-3 p-3">
                    {r.allowed ? <CheckCircle2 className="mt-0.5 h-4 w-4 text-success" aria-label="Allowed" /> : <Lock className="mt-0.5 h-4 w-4 text-warning" aria-label="Blocked" />}
                    <div className="min-w-0 flex-1">
                      <div className="font-medium">{r.label}</div>
                      {!r.allowed && <p className="text-sm text-muted-foreground"><span className="font-medium text-foreground">{r.explanation.title}.</span> {r.explanation.message}</p>}
                      {r.allowed && !r.planIncludes && <p className="text-xs text-muted-foreground">Allowed as an exception by the administrator.</p>}
                    </div>
                    {!r.allowed && (
                      <div className="flex flex-wrap gap-2">
                        {r.explanation.fix && r.explanation.fix.tab !== "access" && <Button size="sm" variant="glass" asChild><Link to="/manage/$businessId" params={{ businessId }} search={{ tab: r.explanation.fix.tab }}>{r.explanation.fix.label}</Link></Button>}
                        {r.explanation.canRequest && (r.pending ? <Badge variant="secondary">Request waiting</Badge> : <Button size="sm" variant="hero" onClick={() => setAsking(r)}><Send /> Request</Button>)}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </SectionCard>

      <SectionCard title="Your access requests" description="Requests go to the platform administrator, who can approve them for a set number of days or ongoing.">
        {data.requests.length === 0 ? <p className="text-sm text-muted-foreground">No requests yet.</p> : (
          <ul className="divide-y divide-border">
            {data.requests.map((r) => {
              const label = data.rows.find((x) => x.key === r.permission_key)?.label ?? r.permission_key;
              return (
                <li key={r.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{label}</div>
                    <div className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleString()} · {r.requested_days ? `${r.requested_days} days` : "Ongoing"}{r.expires_at ? ` · ends ${new Date(r.expires_at).toLocaleDateString()}` : ""}{r.decision_note ? ` · “${r.decision_note}”` : ""}</div>
                  </div>
                  <Badge variant={r.status === "approved" ? "default" : r.status === "denied" ? "destructive" : "secondary"}>{STATUS_LABEL[r.status] ?? r.status}</Badge>
                  {r.status === "pending" && <Button size="sm" variant="ghost" onClick={() => void cancel({ data: { id: r.id } }).then(() => { toast.success("Request cancelled"); void qc.invalidateQueries({ queryKey: ["my-access", businessId] }); }).catch((e) => toast.error(errorMessage(e)))}><X /> Cancel</Button>}
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>
      {asking && <RequestAccessDialog businessId={businessId} permKey={asking.key} label={asking.label} open={!!asking} onOpenChange={(o) => { if (!o) setAsking(null); }} />}
    </div>
  );
}
