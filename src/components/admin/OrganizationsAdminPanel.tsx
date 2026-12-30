import { ConfirmIdInput } from "@/components/common/ConfirmIdInput";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Archive, ExternalLink, Loader2, ShieldCheck, Trash2 } from "lucide-react";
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
import { SectionCard } from "@/components/manage/shared";
import { StatusBadge } from "@/components/ops/common";
import { errorMessage } from "@/lib/db";
import { listOrganizations } from "@/lib/access-control.functions";
import {
  archiveOrDeleteEntity,
  forceDeleteEntity,
  getOrganizationImpact,
} from "@/lib/recovery.functions";

/** Every agency (AGY-…) and enterprise (ENT-…) with client and member counts. */
export function OrganizationsAdminPanel({
  onOpenAccess,
}: {
  onOpenAccess?: ((id: string, label: string) => void) | undefined;
}) {
  const qc = useQueryClient();
  const list = useServerFn(listOrganizations);
  const runAction = useServerFn(archiveOrDeleteEntity);
  const runForceDelete = useServerFn(forceDeleteEntity);
  const fetchImpact = useServerFn(getOrganizationImpact);
  const [kind, setKind] = useState<"" | "agency" | "enterprise">("");
  const [target, setTarget] = useState<{
    id: string;
    public_id: string;
    name: string;
    kind: string;
    mode: "archive" | "soft_delete";
  } | null>(null);
  const [forceTarget, setForceTarget] = useState<{
    id: string;
    public_id: string;
    name: string;
    kind: string;
  } | null>(null);
  const [reason, setReason] = useState("");
  const [forceConfirm, setForceConfirm] = useState("");
  const [forceReason, setForceReason] = useState("");
  const [childAction, setChildAction] = useState<"unlink" | "archive_children">("unlink");
  const { data, isLoading, error } = useQuery({
    queryKey: ["admin-orgs", kind],
    queryFn: () => list({ data: { kind } }),
  });
  const impact = useQuery({
    queryKey: ["org-impact", target?.id ?? forceTarget?.id],
    enabled: !!(target ?? forceTarget),
    queryFn: () => fetchImpact({ data: { orgId: (target ?? forceTarget)!.id } }),
  });
  const mut = useMutation({
    mutationFn: () =>
      runAction({
        data: {
          entityType: target!.kind === "enterprise" ? "enterprise" : "agency",
          entityId: target!.id,
          action: target!.mode,
          reason,
          childAction,
        },
      }),
    onSuccess: () => {
      toast.success(
        target?.mode === "archive"
          ? "Organization archived and moved to Recovery Center"
          : "Organization soft-deleted and moved to Recovery Center",
      );
      qc.invalidateQueries({ queryKey: ["admin-orgs"] });
      qc.invalidateQueries({ queryKey: ["recovery-center"] });
      setTarget(null);
      setReason("");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const forceMut = useMutation({
    mutationFn: () =>
      runForceDelete({
        data: {
          entityType: forceTarget!.kind === "enterprise" ? "enterprise" : "agency",
          entityId: forceTarget!.id,
          confirmText: forceConfirm.trim(),
          reason: forceReason.trim(),
        },
      }),
    onSuccess: (res) => {
      toast.success(`Organization permanently deleted (Ref: ${res.referenceId})`);
      qc.invalidateQueries({ queryKey: ["admin-orgs"] });
      qc.invalidateQueries({ queryKey: ["recovery-center"] });
      setForceTarget(null);
      setForceConfirm("");
      setForceReason("");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <SectionCard
      title="Agencies & enterprises"
      description="Agencies manage client businesses after each owner approves; enterprises run many locations with departments. IDs are permanent and never reused."
      actions={
        <select
          aria-label="Type"
          className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-sm sm:w-auto"
          value={kind}
          onChange={(e) => setKind(e.target.value as "")}
        >
          <option value="">All</option>
          <option value="agency">Agencies</option>
          <option value="enterprise">Enterprises</option>
        </select>
      }
    >
      {isLoading ? (
        <Loader2 className="animate-spin" />
      ) : error ? (
        <p className="text-sm text-destructive">{errorMessage(error)}</p>
      ) : !data?.length ? (
        <p className="text-sm text-muted-foreground">
          No agencies or enterprises yet. Owners create them from their dashboard under “Agencies &
          enterprises”.
        </p>
      ) : (
        <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
          <table className="w-full min-w-[680px] text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="py-1">Name</th>
                <th>ID</th>
                <th>Type</th>
                <th>Clients</th>
                <th>Waiting approval</th>
                <th>Members</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.map((o) => (
                <tr key={o.id} className="border-t border-border">
                  <td className="py-1.5 font-medium">{o.name}</td>
                  <td className="font-mono text-xs">{o.public_id}</td>
                  <td className="capitalize">{o.kind}</td>
                  <td>{o.clients}</td>
                  <td>{o.pending}</td>
                  <td>{o.members}</td>
                  <td>
                    <StatusBadge
                      value={o.status === "active" ? "active" : "inactive"}
                      label={o.status}
                    />
                  </td>
                  <td className="text-right whitespace-nowrap space-x-1">
                    <Button size="sm" variant="ghost" asChild>
                      <Link to="/organizations/$orgId" params={{ orgId: o.id }}>
                        <ExternalLink /> Reseller
                      </Link>
                    </Button>
                    {onOpenAccess && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => onOpenAccess(o.id, `${o.name} · ${o.public_id}`)}
                      >
                        <ShieldCheck /> Access
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setTarget({
                          id: o.id,
                          public_id: o.public_id,
                          name: o.name,
                          kind: o.kind,
                          mode: "archive",
                        });
                        setReason("");
                      }}
                    >
                      <Archive /> Archive
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-destructive"
                      onClick={() => {
                        setTarget({
                          id: o.id,
                          public_id: o.public_id,
                          name: o.name,
                          kind: o.kind,
                          mode: "soft_delete",
                        });
                        setReason("");
                        setChildAction("unlink");
                      }}
                    >
                      <Trash2 /> Delete
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-destructive"
                      onClick={() => {
                        setForceTarget({
                          id: o.id,
                          public_id: o.public_id,
                          name: o.name,
                          kind: o.kind,
                        });
                        setForceConfirm("");
                        setForceReason("");
                      }}
                    >
                      <Trash2 /> Force delete
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Dialog open={!!target} onOpenChange={(v) => !v && setTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {target?.mode === "archive" ? "Archive organization" : "Soft-delete organization"}
            </DialogTitle>
            <DialogDescription>
              {target?.name} ({target?.public_id}) will be hidden from all normal views and moved to
              the Recovery Center.
            </DialogDescription>
          </DialogHeader>
          {impact.data && (
            <div className="min-w-0 max-w-full rounded-xl border border-border bg-muted/40 p-3 text-xs space-y-1">
              <p className="font-medium">Dependency impact summary</p>
              <p>
                Linked client businesses: <strong>{impact.data.linkedBusinesses}</strong> · Team
                members: <strong>{impact.data.members}</strong> · Departments:{" "}
                <strong>{impact.data.departments}</strong>
              </p>
            </div>
          )}
          {target?.mode === "soft_delete" && (
            <div className="min-w-0 max-w-full space-y-1.5">
              <Label>Linked client businesses</Label>
              <select
                className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-background px-2 text-sm"
                value={childAction}
                onChange={(e) => setChildAction(e.target.value as "unlink" | "archive_children")}
              >
                <option value="unlink">
                  Preserve independently owned businesses (recommended)
                </option>
                <option value="archive_children">Also archive linked child businesses</option>
              </select>
            </div>
          )}
          <div className="min-w-0 max-w-full space-y-1.5">
            <Label htmlFor="org-del-reason">Reason</Label>
            <Input
              id="org-del-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Why is this organization being archived or deleted?"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" className="min-w-0 max-w-full" onClick={() => setTarget(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant={target?.mode === "soft_delete" ? "destructive" : "default"}
              className="min-w-0 max-w-full"
              disabled={!reason.trim() || mut.isPending}
              onClick={() => mut.mutate()}
            >
              {mut.isPending && <Loader2 className="animate-spin" />} Confirm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!forceTarget} onOpenChange={(v) => !v && setForceTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Force delete permanently now</DialogTitle>
            <DialogDescription>
              Permanently removes <strong>{forceTarget?.name}</strong> ({forceTarget?.public_id})
              immediately without waiting 30 days. Independently owned client businesses are
              unlinked and preserved; the permanent ID is retired.
            </DialogDescription>
          </DialogHeader>
          {impact.data && (
            <div className="min-w-0 max-w-full rounded-xl border border-border bg-muted/40 p-3 text-xs space-y-1">
              <p className="font-medium">Dependency impact summary</p>
              <p>
                Linked client businesses (will be unlinked):{" "}
                <strong>{impact.data.linkedBusinesses}</strong> · Team members:{" "}
                <strong>{impact.data.members}</strong> · Departments:{" "}
                <strong>{impact.data.departments}</strong>
              </p>
            </div>
          )}
          <ConfirmIdInput
            id="org-force-confirm"
            expected={forceTarget?.public_id ?? ""}
            alternatives={forceTarget?.name ? [forceTarget.name] : []}
            value={forceConfirm}
            onChange={setForceConfirm}
            label="To confirm, enter the organization ID (or its exact name):"
          />
          <div className="min-w-0 max-w-full space-y-1.5">
            <Label htmlFor="org-force-reason">Reason</Label>
            <Input
              id="org-force-reason"
              value={forceReason}
              onChange={(e) => setForceReason(e.target.value)}
              placeholder="Why is this organization being permanently deleted?"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" className="min-w-0 max-w-full" onClick={() => setForceTarget(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="min-w-0 max-w-full"
              disabled={
                forceMut.isPending ||
                forceReason.trim().length < 3 ||
                (forceConfirm.trim() !== forceTarget?.public_id &&
                  forceConfirm.trim() !== forceTarget?.name)
              }
              onClick={() => forceMut.mutate()}
            >
              {forceMut.isPending && <Loader2 className="animate-spin" />} Force delete now
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SectionCard>
  );
}
