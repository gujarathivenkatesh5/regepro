import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  Smartphone,
  Wallet,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SectionCard } from "@/components/manage/shared";
import { WalletManagementPanel } from "@/components/admin/WalletManagementPanel";
import { emitLiveSync } from "@/lib/live-sync";
import {
  listBusinessWalletPasses,
  retryOwnerWallet,
  type BusinessWalletPassRow,
} from "@/lib/owner-wallet.functions";

const KIND_LABEL: Record<BusinessWalletPassRow["kind"], string> = {
  card: "Stamp card",
  pack: "Visit pack",
  voucher: "Voucher",
  account: "Balance / Membership",
};

/** Business-scoped Apple & Google Wallet pass sync overview for owners and loyalty managers. */
export function BusinessWalletPassesPanel({
  businessId,
  canManage,
}: {
  businessId: string;
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const listFn = useServerFn(listBusinessWalletPasses);
  const retryFn = useServerFn(retryOwnerWallet);
  const qKey = ["business-wallet-passes", businessId];
  const q = useQuery({
    queryKey: qKey,
    queryFn: () => listFn({ data: { businessId } }),
  });

  const [kindFilter, setKindFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [busyId, setBusyId] = useState<string | null>(null);

  async function resync(row: BusinessWalletPassRow) {
    setBusyId(row.id);
    try {
      const r = await retryFn({ data: { kind: row.kind, code: row.code } });
      (r.ok ? toast.success : toast.error)(r.message);
      emitLiveSync({ businessId, domains: ["loyalty", "notifications"] });
      await Promise.all([
        qc.invalidateQueries({ queryKey: qKey }),
        qc.invalidateQueries({ queryKey: ["unified-wallets", businessId] }),
        qc.invalidateQueries({ queryKey: ["stamp-cards", businessId] }),
        qc.invalidateQueries({ queryKey: ["stamppass-suite", businessId] }),
        qc.invalidateQueries({ queryKey: ["loyalty", businessId] }),
        qc.invalidateQueries({ queryKey: ["owner-wallet-status", row.kind, row.code] }),
      ]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not re-sync pass");
    } finally {
      setBusyId(null);
    }
  }

  if (q.error) {
    return (
      <SectionCard title="Customer Wallet Passes">
        <p role="alert" className="text-sm text-destructive">
          {(q.error as Error).message}
        </p>
      </SectionCard>
    );
  }
  if (q.isLoading || !q.data) {
    return <div className="h-36 animate-pulse rounded-2xl border border-border bg-card" />;
  }

  const all = q.data.passes;
  const errCount = all.filter((p) => !!p.lastError).length;
  const pendingCount = all.filter((p) => p.pending && !p.lastError).length;
  const activeCount = all.filter((p) => p.status === "active" && !p.lastError).length;
  const filtered = all.filter((p) => {
    if (kindFilter !== "all" && p.kind !== kindFilter) return false;
    if (statusFilter === "error" && !p.lastError) return false;
    if (statusFilter === "pending" && !p.pending) return false;
    if (statusFilter === "active" && (p.status !== "active" || !!p.lastError)) return false;
    return true;
  });

  return (
    <div className="grid gap-4">
      <WalletManagementPanel businessId={businessId} canManage={canManage} />
      <SectionCard
      title="Customer Wallet Passes (Apple & Google Wallet)"
      description="Monitor every Wallet pass issued by your business, inspect sync status, and re-sync customer passes. Web cards keep working even when native wallets are not enabled."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={q.data.googleConfigured ? "default" : "outline"} className="gap-1">
            <Smartphone className="size-3" /> Google{" "}
            {q.data.googleConfigured ? "Connected" : "Optional"}
          </Badge>
          <Badge variant={q.data.appleConfigured ? "default" : "outline"} className="gap-1">
            <Wallet className="size-3" /> Apple {q.data.appleConfigured ? "Connected" : "Optional"}
          </Badge>
          <Button
            size="sm"
            variant="outline"
            disabled={q.isFetching}
            onClick={() => void q.refetch()}
          >
            <RefreshCw className={`size-3.5 ${q.isFetching ? "animate-spin" : ""}`} /> Refresh
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Card className="border-border shadow-none">
            <CardContent className="p-3">
              <p className="text-xs text-muted-foreground">Total passes</p>
              <p className="mt-1 font-display text-2xl font-bold tabular-nums">{all.length}</p>
            </CardContent>
          </Card>
          <Card className="border-border shadow-none">
            <CardContent className="p-3">
              <p className="text-xs text-muted-foreground">Active &amp; healthy</p>
              <p className="mt-1 font-display text-2xl font-bold tabular-nums text-success">
                {activeCount}
              </p>
            </CardContent>
          </Card>
          <Card className="border-border shadow-none">
            <CardContent className="p-3">
              <p className="text-xs text-muted-foreground">Pending sync</p>
              <p className="mt-1 font-display text-2xl font-bold tabular-nums text-warning">
                {pendingCount}
              </p>
            </CardContent>
          </Card>
          <Card className="border-border shadow-none">
            <CardContent className="p-3">
              <p className="text-xs text-muted-foreground">Sync errors</p>
              <p className="mt-1 font-display text-2xl font-bold tabular-nums text-destructive">
                {errCount}
              </p>
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Filter by pass type"
            className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-3 text-base sm:w-auto sm:text-xs"
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value)}
          >
            <option value="all">All card types</option>
            <option value="card">Stamp cards</option>
            <option value="pack">Visit packs</option>
            <option value="voucher">Personal vouchers</option>
            <option value="account">Balance / Memberships</option>
          </select>
          <select
            aria-label="Filter by sync status"
            className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-3 text-base sm:w-auto sm:text-xs"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All statuses</option>
            <option value="active">Active &amp; healthy</option>
            <option value="pending">Pending sync</option>
            <option value="error">Sync errors</option>
          </select>
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            No Wallet passes match this filter yet. Customers can add any active web loyalty card
            once platform Wallet credentials are configured.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Customer</TableHead>
                  <TableHead>Card</TableHead>
                  <TableHead>Platform</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Last synced</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>
                      <p className="font-medium">{p.holderName}</p>
                      <p className="font-mono text-xs text-muted-foreground">{p.code}</p>
                    </TableCell>
                    <TableCell className="text-xs">{KIND_LABEL[p.kind]}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className="capitalize">
                        {p.platform} Wallet
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {p.lastError ? (
                        <div className="space-y-0.5">
                          <Badge variant="destructive" className="gap-1 text-[10px]">
                            <AlertTriangle className="size-3" /> Sync error
                          </Badge>
                          <p className="max-w-48 truncate text-[11px] text-destructive">
                            {p.lastError}
                          </p>
                        </div>
                      ) : p.pending ? (
                        <Badge variant="secondary" className="text-[10px]">
                          Queued ({p.attempts})
                        </Badge>
                      ) : (
                        <Badge variant="default" className="gap-1 text-[10px]">
                          <CheckCircle2 className="size-3" /> {p.status}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {p.lastSynced ? new Date(p.lastSynced).toLocaleString() : "Not synced yet"}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      <div className="inline-flex items-center gap-1">
                        {canManage && (p.platform === "google" || (p.platform === "apple" && p.kind === "card")) && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyId === p.id}
                            onClick={() => void resync(p)}
                          >
                            {busyId === p.id ? (
                              <Loader2 className="size-3.5 animate-spin" />
                            ) : (
                              <RefreshCw className="size-3.5" />
                            )}{" "}
                            {p.platform === "apple" ? "Push Apple" : "Re-sync"}
                          </Button>
                        )}
                        <Button asChild size="sm" variant="ghost">
                          <Link to={p.cardUrl} target="_blank" rel="noreferrer">
                            <ExternalLink className="size-3.5" /> Card
                          </Link>
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </SectionCard>
    </div>
  );
}
