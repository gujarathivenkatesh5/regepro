import { ConfirmIdInput } from "@/components/common/ConfirmIdInput";
import { isBusinessId } from "@/lib/business-id";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ArrowUpDown, Download, Loader2, Plus, RotateCcw, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ForceDeleteBusinessDialog } from "@/components/admin/ForceDeleteBusinessDialog";
import { confirmIdMatches, retentionDaysLeft, retentionDeadline } from "@/lib/deletion-rules";
import { listRetiredBusinessIds, reallocateBusinessId, type RetiredBusinessIdItem } from "@/lib/data-management.functions";
import { bulkForceDeleteEntities, forceDeleteEntity, listRecoveryCenter, restoreRecoveryEntity, type RecoveryItem } from "@/lib/recovery.functions";
import { errorMessage } from "@/lib/db";

type FilterTab =
  | "all"
  | "archived_biz"
  | "deleted_biz"
  | "agency"
  | "enterprise"
  | "branch"
  | "employee"
  | "landing_page"
  | "qr_nfc"
  | "feedback"
  | "expired"
  | "reallocate"
  | "audit";

/** Centralized admin-only Recovery Center for archived, soft-deleted, and permanently deleted records. */
export function DeletedItemsPanel() {
  const qc = useQueryClient();
  const fetchCenter = useServerFn(listRecoveryCenter);
  const runRestore = useServerFn(restoreRecoveryEntity);
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<FilterTab>("all");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest" | "name_asc" | "name_desc" | "type">("newest");
  const [page, setPage] = useState(0);
  const [auditPage, setAuditPage] = useState(0);
  const PAGE_SIZE = 25;
  const [selected, setSelected] = useState<Record<string, RecoveryItem>>({});
  const [purgingBiz, setPurgingBiz] = useState<RecoveryItem | null>(null);
  const [forceItem, setForceItem] = useState<RecoveryItem | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [reallocTarget, setReallocTarget] = useState<RetiredBusinessIdItem | null | "manual">(null);

  const { data, isLoading, error, refetch, dataUpdatedAt } = useQuery({ queryKey: ["recovery-center"], queryFn: () => fetchCenter() });
  const fetchRetired = useServerFn(listRetiredBusinessIds);
  const retiredQ = useQuery({ queryKey: ["retired-business-ids"], queryFn: () => fetchRetired(), enabled: tab === "reallocate" });
  const items = useMemo(() => data?.items ?? [], [data?.items]);
  const auditLogs = useMemo(() => data?.auditLogs ?? [], [data?.auditLogs]);
  const now = useMemo(() => (dataUpdatedAt ? new Date(dataUpdatedAt) : new Date()), [dataUpdatedAt]);

  const stats = useMemo(() => {
    const archived = items.filter((i) => i.state === "archived").length;
    const softDeleted = items.filter((i) => i.state === "soft_deleted").length;
    const expired = items.filter((i) => i.state === "soft_deleted" && retentionDaysLeft(i.deletedAt, now) === 0).length;
    const permanent = auditLogs.filter((a) => a.action === "force_delete").length;
    return { archived, softDeleted, recoverable: items.length - expired, expired, permanent };
  }, [items, auditLogs, now]);

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    const filtered = items.filter((r) => {
      if (tab === "archived_biz" && !(r.entityType === "business" && r.state === "archived")) return false;
      if (tab === "deleted_biz" && !(r.entityType === "business" && r.state === "soft_deleted")) return false;
      if (tab === "agency" && r.entityType !== "agency") return false;
      if (tab === "enterprise" && r.entityType !== "enterprise") return false;
      if (tab === "branch" && r.entityType !== "branch") return false;
      if (tab === "employee" && r.entityType !== "employee") return false;
      if (tab === "landing_page" && r.entityType !== "landing_page") return false;
      if (tab === "qr_nfc" && r.entityType !== "review_qr" && r.entityType !== "smart_code") return false;
      if (tab === "feedback" && r.entityType !== "feedback") return false;
      if (tab === "expired" && !(r.state === "soft_deleted" && retentionDaysLeft(r.deletedAt, now) === 0)) return false;
      if (!s) return true;
      return `${r.id} ${r.publicId} ${r.name} ${r.reason} ${r.parentLabel ?? ""} ${r.referenceId ?? ""}`.toLowerCase().includes(s);
    });
    return filtered.sort((a, b) => {
      if (sortOrder === "name_asc") return (a.name || "").localeCompare(b.name || "");
      if (sortOrder === "name_desc") return (b.name || "").localeCompare(a.name || "");
      if (sortOrder === "type") return a.entityType.localeCompare(b.entityType) || Date.parse(b.deletedAt) - Date.parse(a.deletedAt);
      const diff = Date.parse(a.deletedAt) - Date.parse(b.deletedAt);
      return sortOrder === "newest" ? -diff : diff;
    });
  }, [items, tab, q, sortOrder, now]);

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageRows = rows.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const auditTotalPages = Math.max(1, Math.ceil(auditLogs.length / PAGE_SIZE));
  const safeAuditPage = Math.min(auditPage, auditTotalPages - 1);
  const pageAuditLogs = auditLogs.slice(safeAuditPage * PAGE_SIZE, (safeAuditPage + 1) * PAGE_SIZE);

  const pageKeys = pageRows.map((r) => `${r.entityType}-${r.id}`);
  const allPageSelected = pageKeys.length > 0 && pageKeys.every((k) => !!selected[k]);
  const somePageSelected = pageKeys.some((k) => !!selected[k]);

  function toggleSelectPage(checked: boolean) {
    setSelected((prev) => {
      const next = { ...prev };
      for (const r of pageRows) {
        const k = `${r.entityType}-${r.id}`;
        if (checked) next[k] = r;
        else delete next[k];
      }
      return next;
    });
  }

  function selectAllMatching() {
    const next: Record<string, RecoveryItem> = {};
    for (const r of rows) next[`${r.entityType}-${r.id}`] = r;
    setSelected(next);
  }

  const restore = useMutation({
    mutationFn: (item: RecoveryItem) => runRestore({ data: { entityType: item.entityType, entityId: item.id } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["recovery-center"] });
      qc.invalidateQueries({ queryKey: ["admin-businesses"] });
      qc.invalidateQueries({ queryKey: ["admin-orgs"] });
      toast.success("Record restored");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const bulkRestore = useMutation({
    mutationFn: async (list: RecoveryItem[]) => {
      let succeeded = 0;
      const failed: string[] = [];
      for (const item of list) {
        try {
          await runRestore({ data: { entityType: item.entityType, entityId: item.id } });
          succeeded++;
        } catch (e) {
          failed.push(`${item.name}: ${errorMessage(e)}`);
        }
      }
      return { succeeded, failed };
    },
    onSuccess: ({ succeeded, failed }) => {
      setSelected({});
      qc.invalidateQueries({ queryKey: ["recovery-center"] });
      qc.invalidateQueries({ queryKey: ["admin-businesses"] });
      qc.invalidateQueries({ queryKey: ["admin-orgs"] });
      if (succeeded > 0) toast.success(`Restored ${succeeded} record${succeeded === 1 ? "" : "s"}`);
      if (failed.length > 0) toast.error(`Could not restore ${failed.length}: ${failed.slice(0, 2).join("; ")}`);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  function exportCsv() {
    const esc = (v: unknown) => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
    const header = ["Name", "Public ID", "Type", "State", "Original Location", "Reason", "Date", "Reference"];
    const lines = rows.map((r) => [r.name, r.publicId, r.entityType, r.state, r.parentLabel ?? "", r.reason, r.deletedAt, r.referenceId ?? ""].map(esc).join(","));
    const blob = new Blob([`\uFEFF${[header.join(","), ...lines].join("\r\n")}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `archive-recycle-center-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  const selectedList = Object.values(selected);

  const tabs: { id: FilterTab; label: string }[] = [
    { id: "all", label: `All (${items.length})` },
    { id: "archived_biz", label: "Archived Businesses" },
    { id: "deleted_biz", label: "Deleted Businesses" },
    { id: "agency", label: "Agencies" },
    { id: "enterprise", label: "Enterprises" },
    { id: "branch", label: "Branches" },
    { id: "employee", label: "Employees" },
    { id: "landing_page", label: "Landing Pages" },
    { id: "qr_nfc", label: "QR & NFC" },
    { id: "feedback", label: "Reviews & Feedback" },
    { id: "expired", label: `Expired Recovery (${stats.expired})` },
    { id: "reallocate", label: "Reallocate Business ID" },
    { id: "audit", label: `Deletion Audit (${auditLogs.length})` },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="flex min-w-0 flex-col justify-between gap-1.5 rounded-xl border border-border border-t-2 border-t-primary/45 bg-card p-3.5"><p className="text-[11px] font-semibold uppercase leading-snug tracking-wider text-muted-foreground">Archived</p><p className="font-display text-2xl font-normal tabular-nums text-foreground">{stats.archived}</p></div>
        <div className="flex min-w-0 flex-col justify-between gap-1.5 rounded-xl border border-border border-t-2 border-t-primary/45 bg-card p-3.5"><p className="text-[11px] font-semibold uppercase leading-snug tracking-wider text-muted-foreground">Soft Deleted</p><p className="font-display text-2xl font-normal tabular-nums text-foreground">{stats.softDeleted}</p></div>
        <div className="flex min-w-0 flex-col justify-between gap-1.5 rounded-xl border border-border border-t-2 border-t-primary/45 bg-card p-3.5"><p className="text-[11px] font-semibold uppercase leading-snug tracking-wider text-muted-foreground">Recoverable</p><p className="font-display text-2xl font-normal tabular-nums text-foreground">{stats.recoverable}</p></div>
        <div className="flex min-w-0 flex-col justify-between gap-1.5 rounded-xl border border-border border-t-2 border-t-primary/45 bg-card p-3.5"><p className="text-[11px] font-semibold uppercase leading-snug tracking-wider text-muted-foreground">Expired Recovery</p><p className="font-display text-2xl font-normal tabular-nums text-foreground">{stats.expired}</p></div>
        <div className="flex min-w-0 flex-col justify-between gap-1.5 rounded-xl border border-border border-t-2 border-t-primary/45 bg-card p-3.5"><p className="text-[11px] font-semibold uppercase leading-snug tracking-wider text-muted-foreground">Permanently Deleted</p><p className="font-display text-2xl font-normal tabular-nums text-foreground">{stats.permanent}</p></div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {tabs.map((t) => (
          <Button key={t.id} size="sm" variant={tab === t.id ? "default" : "glass"} onClick={() => { setTab(t.id); setPage(0); setSelected({}); }}>{t.label}</Button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9" placeholder="Search ID, name, business, reason, or deletion reference..." value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
        </div>
        <select
          aria-label="Sort deleted items"
          className="h-9 rounded-md border border-input bg-background px-2 text-sm"
          value={sortOrder}
          onChange={(e) => setSortOrder(e.target.value as typeof sortOrder)}
        >
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="name_asc">Name A–Z</option>
          <option value="name_desc">Name Z–A</option>
          <option value="type">Category</option>
        </select>
        <Button variant="glass" size="sm" onClick={exportCsv} disabled={rows.length === 0}>
          <Download /> Export CSV
        </Button>
      </div>

      {tab !== "audit" && tab !== "reallocate" && selectedList.length > 0 && (
        <div className="glass flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">{selectedList.length} selected</Badge>
            {rows.length > selectedList.length && (
              <Button variant="ghost" size="sm" onClick={selectAllMatching}>Select all {rows.length} matching</Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => setSelected({})}>Clear selection</Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="hero" size="sm" disabled={bulkRestore.isPending} onClick={() => bulkRestore.mutate(selectedList)}>
              {bulkRestore.isPending ? <Loader2 className="animate-spin" /> : <RotateCcw />} Restore selected ({selectedList.length})
            </Button>
            <Button variant="destructive" size="sm" onClick={() => setBulkDeleteOpen(true)}>
              <Trash2 /> Delete permanently ({selectedList.length})
            </Button>
          </div>
        </div>
      )}

      {tab === "reallocate" ? (
        <div className="space-y-3">
          <div className="glass flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4 text-sm">
            <div className="max-w-3xl space-y-1">
              <p className="font-semibold">Reallocate a removed Business ID (even after 1 year)</p>
              <p className="text-muted-foreground">
                Archived or soft-deleted businesses keep their exact Business ID and can be restored anytime from <b>Deleted Businesses</b>.
                If a business was <b>permanently deleted</b> and its ID retired, Master Admin can deliberately reallocate that same Business ID (and original <span className="font-mono">BIZ-XXXXXXXX</span> code) here.
              </p>
            </div>
            <Button variant="hero" size="sm" onClick={() => setReallocTarget("manual")}>
              <Plus className="size-4" /> Reallocate ID manually
            </Button>
          </div>
          {retiredQ.isLoading ? (
            <div className="glass p-6 text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="size-4 animate-spin" /> Loading retired Business IDs…</div>
          ) : retiredQ.error ? (
            <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
              <span>{errorMessage(retiredQ.error)}</span>
              <Button size="sm" variant="outline" onClick={() => void retiredQ.refetch()}>Retry</Button>
            </div>
          ) : (
            <div className="glass min-w-0 max-w-full overflow-x-auto overscroll-x-contain rounded-2xl">
              <table className="w-full min-w-[720px] text-sm tabular-nums">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr className="border-b"><th className="p-3">Business ID</th><th className="p-3">Original BID</th><th className="p-3">Last known name</th><th className="p-3">Removed</th><th className="p-3">Reason</th><th className="p-3 text-right">Action</th></tr>
                </thead>
                <tbody>
                  {(retiredQ.data ?? [])
                    .filter((r) => !q.trim() || `${r.id} ${r.bid} ${r.name} ${r.reason}`.toLowerCase().includes(q.trim().toLowerCase()))
                    .map((r) => (
                      <tr key={r.id} className="border-b last:border-0">
                        <td className="p-3 font-mono text-xs font-semibold">{r.id}</td>
                        <td className="p-3 font-mono text-xs text-muted-foreground">{r.bid || "—"}</td>
                        <td className="p-3">{r.name || "—"}</td>
                        <td className="p-3 text-xs whitespace-nowrap">{new Date(r.retiredAt).toLocaleDateString("en-IN")}</td>
                        <td className="p-3 text-xs text-muted-foreground max-w-56 truncate">{r.reason || "—"}</td>
                        <td className="p-3 text-right">
                          <Button size="sm" variant="outline" onClick={() => setReallocTarget(r)}>
                            <RotateCcw className="size-3.5" /> Reallocate same ID
                          </Button>
                        </td>
                      </tr>
                    ))}
                  {(retiredQ.data ?? []).length === 0 && (
                    <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">No retired Business IDs found. Use &ldquo;Reallocate ID manually&rdquo; if you have an older ID.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
          {reallocTarget && (
            <ReallocateBusinessIdDialog
              preset={reallocTarget === "manual" ? null : reallocTarget}
              onClose={() => setReallocTarget(null)}
            />
          )}
        </div>
      ) : tab === "audit" ? (
        <div className="glass min-w-0 max-w-full overflow-x-auto overscroll-x-contain rounded-2xl">
          <table className="w-full min-w-[760px] text-sm tabular-nums">
            <thead className="text-left text-xs text-muted-foreground"><tr className="border-b"><th className="p-3">Reference</th><th className="p-3">Entity</th><th className="p-3">Action</th><th className="p-3">Actor</th><th className="p-3">Reason</th><th className="p-3">Date</th></tr></thead>
            <tbody>
              {auditLogs.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">No deletion audit entries yet.</td></tr>}
              {pageAuditLogs.map((a) => (
                <tr key={a.id} className="border-b last:border-0">
                  <td className="p-3 font-mono text-xs">{a.reference_id}</td>
                  <td className="p-3"><p className="font-medium">{a.entity_name}</p><p className="text-xs text-muted-foreground capitalize">{a.entity_type} · {a.entity_public_id || a.entity_id}</p></td>
                  <td className="p-3"><Badge variant={a.action === "force_delete" ? "destructive" : "outline"}>{a.action.replace("_", " ")}</Badge></td>
                  <td className="p-3 text-xs">{a.actor_email || "Admin"}</td>
                  <td className="p-3 text-xs text-muted-foreground max-w-56">{a.reason || "—"}</td>
                  <td className="p-3 text-xs whitespace-nowrap">{new Date(a.created_at).toLocaleString("en-IN")}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {auditLogs.length > PAGE_SIZE && (
            <div className="flex items-center justify-between border-t px-3 py-2 text-xs text-muted-foreground">
              <span>Page {safeAuditPage + 1} of {auditTotalPages} · {auditLogs.length} entries</span>
              <div className="flex gap-1">
                <Button size="sm" variant="ghost" disabled={safeAuditPage === 0} onClick={() => setAuditPage(safeAuditPage - 1)}>Previous</Button>
                <Button size="sm" variant="ghost" disabled={safeAuditPage + 1 >= auditTotalPages} onClick={() => setAuditPage(safeAuditPage + 1)}>Next</Button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="glass min-w-0 max-w-full overflow-x-auto overscroll-x-contain rounded-2xl">
          <table className="w-full min-w-[780px] text-sm tabular-nums">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b">
                <th className="w-10 p-3">
                  <Checkbox
                    aria-label="Select all on this page"
                    checked={allPageSelected ? true : somePageSelected ? "indeterminate" : false}
                    disabled={pageRows.length === 0}
                    onCheckedChange={(v) => toggleSelectPage(!!v)}
                  />
                </th>
                <th className="p-3">Record</th><th className="p-3">Category</th><th className="p-3">Status</th><th className="p-3">Reason</th><th className="p-3">Recovery window</th><th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && <tr><td colSpan={7} className="p-6 text-center text-muted-foreground">Loading Archive & Recycle Center…</td></tr>}
              {error && <tr><td colSpan={7} className="p-6 text-center"><div role="alert" className="alert-clear-error inline-flex flex-wrap items-center gap-3 rounded-xl border px-4 py-2 text-sm"><span>{errorMessage(error)}</span><Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button></div></td></tr>}
              {!isLoading && !error && rows.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-muted-foreground">No matching archived or deleted records.</td></tr>}
              {pageRows.map((r) => {
                const left = retentionDaysLeft(r.deletedAt, now);
                const rowKey = `${r.entityType}-${r.id}`;
                return (
                  <tr key={rowKey} className="border-b last:border-0">
                    <td className="p-3">
                      <Checkbox
                        checked={!!selected[rowKey]}
                        aria-label={`Select ${r.name}`}
                        onCheckedChange={(v) => setSelected((prev) => {
                          const next = { ...prev };
                          if (v) next[rowKey] = r; else delete next[rowKey];
                          return next;
                        })}
                      />
                    </td>
                    <td className="p-3">
                      <p className="font-medium">{r.name || "Unnamed"}</p>
                      <p className="text-xs text-muted-foreground font-mono">{r.publicId}{r.parentLabel ? ` · ${r.parentLabel}` : ""}{r.referenceId ? ` · ${r.referenceId}` : ""}</p>
                    </td>
                    <td className="p-3 capitalize text-xs">{r.entityType.replace("_", " ")}</td>
                    <td className="p-3"><Badge variant={r.state === "archived" ? "secondary" : "outline"}>{r.state === "archived" ? "Archived" : "Soft Deleted"}</Badge></td>
                    <td className="max-w-56 p-3 text-xs text-muted-foreground">{r.reason || "—"}</td>
                    <td className="whitespace-nowrap p-3 text-xs">
                      {r.state === "archived" ? <Badge variant="outline">Recovery Available</Badge> : (
                        <>
                          <div>{retentionDeadline(r.deletedAt).toLocaleDateString("en-IN")}</div>
                          <div className="mt-1">{left > 0 ? <Badge variant="outline">{left} days left</Badge> : <Badge variant="secondary">Recovery Expired</Badge>}</div>
                        </>
                      )}
                    </td>
                    <td className="whitespace-nowrap p-3 text-right">
                      <Button variant="ghost" size="sm" disabled={restore.isPending} onClick={() => restore.mutate(r)}><RotateCcw /> Restore</Button>
                      <Button variant="ghost" size="sm" className="text-destructive" onClick={() => (r.entityType === "business" ? setPurgingBiz(r) : setForceItem(r))}><Trash2 /> Force delete now</Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rows.length > PAGE_SIZE && (
            <div className="flex items-center justify-between border-t px-3 py-2 text-xs text-muted-foreground">
              <span>Page {safePage + 1} of {totalPages} · {rows.length} record{rows.length === 1 ? "" : "s"}</span>
              <div className="flex gap-1">
                <Button size="sm" variant="ghost" disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>Previous</Button>
                <Button size="sm" variant="ghost" disabled={safePage + 1 >= totalPages} onClick={() => setPage(safePage + 1)}>Next</Button>
              </div>
            </div>
          )}
        </div>
      )}

      {purgingBiz && <ForceDeleteBusinessDialog business={{ id: purgingBiz.id, name: purgingBiz.name, publicId: purgingBiz.publicId, deletedAt: purgingBiz.deletedAt }} onClose={() => setPurgingBiz(null)} />}
      {forceItem && <ForceDeleteDialog item={forceItem} onClose={() => setForceItem(null)} />}
      {bulkDeleteOpen && (
        <BulkForceDeleteDialog
          items={selectedList}
          onClose={() => setBulkDeleteOpen(false)}
          onDone={() => { setSelected({}); setBulkDeleteOpen(false); }}
        />
      )}
    </div>
  );
}

function BulkForceDeleteDialog({ items, onClose, onDone }: { items: RecoveryItem[]; onClose: () => void; onDone: () => void }) {
  const qc = useQueryClient();
  const runBulk = useServerFn(bulkForceDeleteEntities);
  const [typed, setTyped] = useState("");
  const [reason, setReason] = useState("");
  const mut = useMutation({
    mutationFn: () => runBulk({
      data: {
        items: items.map((i) => ({ entityType: i.entityType, entityId: i.id, name: i.name, publicId: i.publicId })),
        confirmText: typed,
        reason,
      },
    }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["recovery-center"] });
      qc.invalidateQueries({ queryKey: ["admin-businesses"] });
      qc.invalidateQueries({ queryKey: ["admin-orgs"] });
      qc.invalidateQueries({ queryKey: ["data-management"] });
      if (res.succeeded > 0) toast.success(`Permanently deleted ${res.succeeded} record${res.succeeded === 1 ? "" : "s"}`);
      if (res.failed.length > 0) toast.error(`Could not delete ${res.failed.length}: ${res.failed.slice(0, 2).map((f) => `${f.name} (${f.error})`).join("; ")}`);
      onDone();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Permanently delete {items.length} record{items.length === 1 ? "" : "s"}?</DialogTitle>
          <DialogDescription>This permanently removes the selected records and cannot be undone. Held businesses and retired smart codes are skipped safely.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-2">
          <div className="space-y-1">
            <Label htmlFor="bulk-del-reason">Reason for permanent deletion</Label>
            <Input id="bulk-del-reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Cleanup of expired test accounts" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="bulk-del-confirm">Type <span className="font-mono font-semibold">DELETE</span> to confirm</Label>
            <Input id="bulk-del-confirm" type="text" inputMode="text" autoComplete="off" autoCorrect="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="DELETE" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="destructive" disabled={typed.trim().toUpperCase() !== "DELETE" || reason.trim().length < 3 || mut.isPending} onClick={() => mut.mutate()}>
            {mut.isPending ? <Loader2 className="animate-spin" /> : <Trash2 />} Delete permanently
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ForceDeleteDialog({ item, onClose }: { item: RecoveryItem; onClose: () => void }) {
  const qc = useQueryClient();
  const runForce = useServerFn(forceDeleteEntity);
  const [typed, setTyped] = useState("");
  const [reason, setReason] = useState("");
  const expected =
    item.entityType === "agency" || item.entityType === "enterprise" || item.entityType === "smart_code"
      ? item.publicId
      : item.entityType === "feedback"
        ? item.id.slice(0, 8)
        : item.name;
  const mut = useMutation({
    mutationFn: () => runForce({ data: { entityType: item.entityType, entityId: item.id, confirmText: typed, reason } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["recovery-center"] });
      qc.invalidateQueries({ queryKey: ["admin-orgs"] });
      toast.success("Permanently deleted and logged");
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Force Delete {item.name}?</DialogTitle>
          <DialogDescription>This permanently removes the {item.entityType} record. Permanent IDs are retired and never reused. Independently owned businesses are unlinked, not deleted.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1"><Label htmlFor="fd-reason">Reason</Label><Input id="fd-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason for permanent deletion" /></div>
          <ConfirmIdInput id="fd-confirm" expected={expected} value={typed} onChange={setTyped} label="To confirm, enter:" />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="destructive" disabled={!confirmIdMatches(typed, expected) || !reason.trim() || mut.isPending} onClick={() => mut.mutate()}>
            {mut.isPending ? <Loader2 className="animate-spin" /> : <Trash2 />} Force Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReallocateBusinessIdDialog({ preset, onClose }: { preset: RetiredBusinessIdItem | null; onClose: () => void }) {
  const qc = useQueryClient();
  const run = useServerFn(reallocateBusinessId);
  const [businessId, setBusinessId] = useState(preset?.id ?? "");
  const [bid, setBid] = useState(preset?.bid ?? "");
  const [name, setName] = useState(preset?.name ?? "");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [startTrial, setStartTrial] = useState(true);
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const normId = businessId.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  const mut = useMutation({
    mutationFn: () => run({ data: { businessId: normId, bid: bid.trim().toUpperCase(), name: name.trim(), ownerEmail: ownerEmail.trim(), businessType: "custom", startTrial, reason: reason.trim() } }),
    onSuccess: (res) => {
      toast.success(`Reallocated ${res.id} (${res.bid}) for ${res.name}`);
      void qc.invalidateQueries({ queryKey: ["retired-business-ids"] });
      void qc.invalidateQueries({ queryKey: ["admin-businesses"] });
      void qc.invalidateQueries({ queryKey: ["recovery-center"] });
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Reallocate Business ID {preset ? preset.id : ""}</DialogTitle>
          <DialogDescription>Creates a fresh workspace using the exact retired Business ID (and original BIZ code). Previous purged data is not resurrected; every action is logged in Audit Logs.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 text-sm">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1">
              <Label htmlFor="ra-id">Business ID (6 or 10 chars)</Label>
              <Input id="ra-id" value={businessId} disabled={!!preset} maxLength={10} onChange={(e) => setBusinessId(e.target.value.toUpperCase())} placeholder="e.g. MD8DSUJZS7" className="font-mono" />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="ra-bid">Original BIZ code (optional)</Label>
              <Input id="ra-bid" value={bid} onChange={(e) => setBid(e.target.value.toUpperCase())} placeholder="Auto-restore or BIZ-XXXXXXXX" className="font-mono" />
            </div>
          </div>
          <div className="grid gap-1">
            <Label htmlFor="ra-name">Business name</Label>
            <Input id="ra-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Returning business name" maxLength={120} />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="ra-email">Owner email (optional)</Label>
            <Input id="ra-email" type="email" value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} placeholder="owner@business.com" />
          </div>
          <label className="flex cursor-pointer items-center gap-2">
            <Checkbox checked={startTrial} onCheckedChange={(v) => setStartTrial(v === true)} />
            Start with a 7-day free trial (otherwise starts as inactive)
          </label>
          <div className="grid gap-1">
            <Label htmlFor="ra-reason">Reason (required)</Label>
            <Input id="ra-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Inactive customer returned after 1 year" maxLength={500} />
          </div>
          {isBusinessId(normId) && (
            <ConfirmIdInput id="ra-confirm" expected={normId} value={typed} onChange={setTyped} label="Type the Business ID to confirm:" />
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="hero" disabled={!isBusinessId(normId) || !confirmIdMatches(typed, normId) || name.trim().length < 2 || reason.trim().length < 5 || mut.isPending} onClick={() => mut.mutate()}>
            {mut.isPending ? <Loader2 className="animate-spin" /> : <RotateCcw className="size-4" />} Reallocate Business ID
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
