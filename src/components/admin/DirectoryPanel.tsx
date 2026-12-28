import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Download, Eye, Search, Settings2 } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { getBusinessType } from "@/lib/business-types";
import { canStartViewAs, type PlatformAccess } from "@/lib/platform-admin";
import { StartViewAsDialog, type ViewAsTarget } from "@/components/view-as/StartViewAsDialog";

const PAGE = 25;

/** Business directory for every admin with businesses.view; View-As starts from here. */
export function DirectoryPanel({ access }: { access: PlatformAccess }) {
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(0);
  const [target, setTarget] = useState<ViewAsTarget | null>(null);
  const { data = [], isFetching, error, refetch } = useQuery({
    queryKey: ["platform-directory", search, status, page],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("platform_business_directory", { _search: search, _status: status, _limit: PAGE, _offset: page * PAGE });
      if (error) throw error;
      return data ?? [];
    },
  });
  const total = Number(data[0]?.total_count ?? 0);
  const pages = Math.max(1, Math.ceil(total / PAGE));

  function exportCsv() {
    const header = ["Business ID", "Name", "City", "Type", "Plan", "Account", "Subscription", "Paid until", "Owner", "Branches", "Staff", "Last activity"];
    const esc = (v: unknown) => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
    const lines = data.map((r) => [r.bid, r.name, r.city, getBusinessType(r.business_type).label, r.plan_id, r.account_status, r.subscription_status, r.paid_until ?? "", r.owner_email, r.branches, r.staff, r.last_activity ?? ""].map(esc).join(","));
    const url = URL.createObjectURL(new Blob([`\uFEFF${[header.map(esc).join(","), ...lines].join("\r\n")}`], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `business-directory-page-${page + 1}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  return (
    <div className="space-y-3">
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); setPage(0); setSearch(q.trim()); }}>
        <div className="relative min-w-60 flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search businesses" className="pl-9" placeholder="Name, ID, BID, city or owner email" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select value={status} onValueChange={(v) => { setStatus(v); setPage(0); }}>
          <SelectTrigger className="w-full sm:w-48" aria-label="Status"><SelectValue /></SelectTrigger>
          <SelectContent>
            {["all", "active", "pending", "suspended", "inactive", "archived", "demo", "expired"].map((s) => <SelectItem key={s} value={s}>{s === "all" ? "All statuses" : s}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button type="submit" variant="glass">Search</Button>
        <Button type="button" variant="ghost" onClick={exportCsv} disabled={!data.length}><Download /> CSV</Button>
      </form>
      {error && (
        <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
          <span>{error instanceof Error ? error.message : "Businesses could not be loaded."}</span>
          <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
        </div>
      )}
      <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-border bg-card">
        <table className="w-full min-w-[900px] text-sm tabular-nums">
          <thead className="border-b border-border bg-surface-alt/70 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            <tr><th className="p-3">Business</th><th className="p-3">Owner</th><th className="p-3">Plan</th><th className="p-3">Status</th><th className="p-3">Branches / staff</th><th className="p-3">Last activity</th><th className="p-3 text-right">Actions</th></tr>
          </thead>
          <tbody>
            {!isFetching && data.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-muted-foreground">No businesses match.</td></tr>}
            {data.map((r) => (
              <tr key={r.id} className="border-b border-border/60 transition-colors last:border-0 hover:bg-surface-alt/40">
                <td className="p-3"><p className="font-medium">{r.name || "Unnamed"}</p><p className="font-mono text-xs text-muted-foreground">Business ID {r.bid} · {r.city || "—"}</p></td>
                <td className="p-3"><p>{r.owner_name || "—"}</p><p className="text-xs text-muted-foreground">{r.owner_email}{r.owner_mobile ? ` · ${r.owner_mobile}` : ""}</p></td>
                <td className="p-3"><p>{r.plan_id}</p>{r.paid_until && <p className="text-xs text-muted-foreground">Paid until {new Date(r.paid_until).toLocaleDateString()}</p>}</td>
                <td className="whitespace-nowrap p-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant={r.account_status === "active" ? "success" : r.account_status === "pending" ? "warning" : r.account_status === "suspended" ? "destructive" : "outline"} className="capitalize">{r.account_status}</Badge>
                    <Badge variant={r.subscription_status === "active" ? "info" : r.subscription_status === "demo" ? "warning" : r.subscription_status === "expired" ? "destructive" : "outline"} className="capitalize">{r.subscription_status}</Badge>
                  </div>
                </td>
                <td className="p-3">{Number(r.branches)} / {Number(r.staff)}</td>
                <td className="p-3 text-xs">{r.last_activity ? new Date(r.last_activity).toLocaleString() : "—"}</td>
                <td className="p-3 text-right whitespace-nowrap">
                  <Button size="sm" variant="ghost" asChild><Link to="/admin/business/$businessId" params={{ businessId: r.id }}><Settings2 /> Manage</Link></Button>
                  {canStartViewAs(access) && (
                    <Button size="sm" variant="outline" onClick={() => setTarget({ id: r.id, bid: r.bid, name: r.name, owner_email: r.owner_email })}><Eye /> View as owner</Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        <span>{total} businesses · page {page + 1} of {pages}</span>
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
          <Button size="sm" variant="ghost" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      </div>
      {target && <StartViewAsDialog target={target} access={access} onClose={() => setTarget(null)} />}
    </div>
  );
}
