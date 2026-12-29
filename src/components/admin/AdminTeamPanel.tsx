import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  Mail,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  UserPlus,
} from "lucide-react";
import {
  changeAdminRole,
  deleteAuthAccount,
  invitePlatformAdmin,
  listAuthAccountsForDeletion,
  listMasterAdmins,
  removeMasterAdmin,
  setPlatformAdminPassword,
} from "@/lib/admin.functions";
import { useIsAdmin, useSession } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import {
  builtinRoleDefault,
  cleanPermissions,
  PERMISSION_GROUPS,
  PLATFORM_PERMISSIONS,
  rolePermissionDiff,
} from "@/lib/platform-admin";
import { RoleMatrixPanel } from "./RoleMatrixPanel";

type Role = { id: string; key: string | null; name: string; description: string; permissions: string[]; is_system: boolean; read_only: boolean; active: boolean };
type RoleDraft = { id: string | null; key?: string | null; is_system?: boolean; read_only?: boolean; name: string; description: string; permissions: string[]; active: boolean };
type CredResult = {
  email: string;
  roleLabel: string;
  password: string | null;
  created: boolean;
  emailSent: boolean;
  emailError: string | null;
  emailProvider?: string | null | undefined;
  fallbackUsed?: boolean | undefined;
};
type DeleteTarget = {
  userId: string;
  email: string;
  fullName: string;
  isMaster: boolean;
  platformRole: string | null;
  ownerBusinesses: number;
  staffCount: number;
};

const MASTER_OPTION = "__master__";
const permLabel = (k: string) => PLATFORM_PERMISSIONS.find((p) => p.key === k)?.label ?? k;

/** Admin Team & Roles: invite Master Admins (Main Admin only) & delegated admins, email credentials, edit roles, and remove stuck user accounts. */
export function AdminTeamPanel() {
  const qc = useQueryClient();
  const { user } = useSession();
  const { data: isMaster } = useIsAdmin(user?.id);

  const [email, setEmail] = useState("");
  const [roleId, setRoleId] = useState("");
  const [note, setNote] = useState("");
  const [sendInviteMail, setSendInviteMail] = useState(true);
  const [draft, setDraft] = useState<RoleDraft | null>(null);
  const [permQuery, setPermQuery] = useState("");
  const [credModal, setCredModal] = useState<CredResult | null>(null);

  // Stuck user account deletion state (Main Admin only).
  const [acctSearch, setAcctSearch] = useState("");
  const [acctQuery, setAcctQuery] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [confirmEmail, setConfirmEmail] = useState("");
  const [removeOwnerLinks, setRemoveOwnerLinks] = useState(true);

  const setAdminPasswordFn = useServerFn(setPlatformAdminPassword);
  const inviteAdminFn = useServerFn(invitePlatformAdmin);
  const listMastersFn = useServerFn(listMasterAdmins);
  const removeMasterFn = useServerFn(removeMasterAdmin);
  const changeRoleFn = useServerFn(changeAdminRole);
  const listAccountsFn = useServerFn(listAuthAccountsForDeletion);
  const deleteAccountFn = useServerFn(deleteAuthAccount);

  const roles = useQuery({
    queryKey: ["platform-roles"],
    queryFn: async (): Promise<Role[]> => {
      const { data, error } = await supabase
        .from("platform_admin_roles")
        .select("id, key, name, description, permissions, is_system, read_only, active")
        .order("is_system", { ascending: false })
        .order("created_at");
      if (error) throw error;
      return data;
    },
  });
  const admins = useQuery({
    queryKey: ["platform-admins"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("platform_admins")
        .select("id, user_id, email, role_id, active, note, created_at")
        .order("created_at");
      if (error) throw error;
      return data;
    },
  });
  const masters = useQuery({
    queryKey: ["master-admins"],
    enabled: !!isMaster,
    queryFn: () => listMastersFn(),
  });
  const accounts = useQuery({
    queryKey: ["admin-auth-accounts", acctQuery],
    enabled: !!isMaster,
    queryFn: () => listAccountsFn({ data: { search: acctQuery } }),
  });

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["platform-roles"] });
    void qc.invalidateQueries({ queryKey: ["platform-admins"] });
    void qc.invalidateQueries({ queryKey: ["master-admins"] });
    void qc.invalidateQueries({ queryKey: ["admin-auth-accounts"] });
  };

  const resetPw = useMutation({
    mutationFn: (args: { email: string; roleLabel: string }) =>
      setAdminPasswordFn({ data: { email: args.email, password: "", sendEmail: true, roleLabel: args.roleLabel } }),
    onSuccess: (res, vars) => {
      setCredModal({
        email: res.email,
        roleLabel: vars.roleLabel,
        password: res.password,
        created: res.created,
        emailSent: res.emailSent,
        emailError: res.emailError,
        emailProvider: res.emailProvider,
        fallbackUsed: res.fallbackUsed,
      });
      if (res.emailSent)
        toast.success(
          `Password updated and emailed to ${res.email}${res.fallbackUsed ? ` via ${res.emailProvider?.toUpperCase()} fallback` : ""}`,
        );
      else toast.warning(`Password updated for ${res.email}, but email was not sent.`);
      refresh();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not set password"),
  });

  const inviteMut = useMutation({
    mutationFn: () =>
      inviteAdminFn({
        data: {
          email: email.trim(),
          roleId,
          note: note.trim(),
          sendEmail: sendInviteMail,
        },
      }),
    onSuccess: (res) => {
      setEmail("");
      setNote("");
      setCredModal({
        email: res.email,
        roleLabel: res.roleLabel,
        password: res.password,
        created: res.created,
        emailSent: res.emailSent,
        emailError: res.emailError,
        emailProvider: res.emailProvider,
        fallbackUsed: res.fallbackUsed,
      });
      if (res.emailSent)
        toast.success(
          `${res.roleLabel} access granted and emailed to ${res.email}${res.fallbackUsed ? ` via ${res.emailProvider?.toUpperCase()} fallback` : ""}`,
        );
      else toast.success(`${res.roleLabel} access granted to ${res.email}`);
      refresh();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not invite admin"),
  });

  const removeMasterMut = useMutation({
    mutationFn: (userId: string) => removeMasterFn({ data: { userId } }),
    onSuccess: () => {
      toast.success("Master Admin access removed");
      refresh();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not remove Master Admin"),
  });

  const changeRoleMut = useMutation({
    mutationFn: (args: { userId: string; targetRoleId: string }) => changeRoleFn({ data: args }),
    onSuccess: (res) => {
      if (res.direction === "unchanged") return;
      const verb =
        res.direction === "upgrade"
          ? "Upgraded"
          : res.direction === "downgrade"
            ? "Downgraded"
            : "Changed role";
      toast.success(`${verb}: ${res.fromRole} → ${res.toRole}`);
      refresh();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not change admin role"),
  });

  const deleteAcctMut = useMutation({
    mutationFn: () =>
      deleteAccountFn({
        data: {
          userId: deleteTarget!.userId,
          confirmEmail: confirmEmail.trim(),
          removeOwnerLinks,
        },
      }),
    onSuccess: (res) => {
      toast.success(`Deleted ${res.email}. They can now create a fresh account again.`);
      setDeleteTarget(null);
      setConfirmEmail("");
      refresh();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not delete account"),
  });

  const run = useMutation({
    mutationFn: async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
      const { error } = await fn();
      if (error) throw new Error(error.message);
    },
    onSuccess: refresh,
    onError: (e) => toast.error(e instanceof Error ? e.message : "Action failed"),
  });

  const roleName = (id: string) => roles.data?.find((r) => r.id === id)?.name ?? "—";

  const filteredPermGroups = useMemo(() => {
    const q = permQuery.trim().toLowerCase();
    return PERMISSION_GROUPS.map((g) => ({
      group: g,
      perms: PLATFORM_PERMISSIONS.filter(
        (p) =>
          p.group === g &&
          (!q || `${p.label} ${p.hint} ${p.key} ${p.group}`.toLowerCase().includes(q)),
      ),
    })).filter((x) => x.perms.length > 0);
  }, [permQuery]);

  function addAdmin() {
    if (!email.trim() || !roleId) {
      toast.error("Enter their email and pick a role");
      return;
    }
    if (roleId === MASTER_OPTION && !window.confirm(`Grant FULL Master Admin control to ${email.trim()}? They will be able to access every business, payment, credential, and platform setting.`)) {
      return;
    }
    inviteMut.mutate();
  }

  const modifiedBuiltins = useMemo(
    () =>
      (roles.data ?? []).filter((r) => {
        if (!r.is_system) return false;
        const def = builtinRoleDefault(r.key);
        if (!def) return false;
        return !r.active || !rolePermissionDiff(r.permissions, def.permissions).isDefault;
      }),
    [roles.data],
  );

  function resetBuiltinRole(r: Role) {
    const def = builtinRoleDefault(r.key);
    if (!def) return;
    const diff = rolePermissionDiff(r.permissions, def.permissions);
    const parts: string[] = [];
    if (diff.added.length) parts.push(`remove ${diff.added.length} extra permission(s)`);
    if (diff.removed.length) parts.push(`restore ${diff.removed.length} default permission(s)`);
    if (!r.active) parts.push("switch the role back on");
    if (
      !window.confirm(
        `Reset "${r.name}" to its default permissions (${def.permissions.length})? This will ${parts.join(", ") || "restore default settings"} straight away.`,
      )
    ) {
      return;
    }
    run.mutate(
      () =>
        supabase.rpc("platform_role_save", {
          _id: r.id,
          _name: def.name,
          _description: def.description,
          _permissions: def.permissions,
          _active: true,
        }),
      {
        onSuccess: () => toast.success(`${def.name} restored to default permissions`),
      },
    );
  }

  async function resetAllBuiltinRoles() {
    if (!modifiedBuiltins.length) return;
    if (
      !window.confirm(
        `Reset all ${modifiedBuiltins.length} modified built-in role(s) (${modifiedBuiltins.map((r) => r.name).join(", ")}) back to their default permissions right now?`,
      )
    ) {
      return;
    }
    try {
      for (const r of modifiedBuiltins) {
        const def = builtinRoleDefault(r.key);
        if (!def) continue;
        const { error } = await supabase.rpc("platform_role_save", {
          _id: r.id,
          _name: def.name,
          _description: def.description,
          _permissions: def.permissions,
          _active: true,
        });
        if (error) throw new Error(`${r.name}: ${error.message}`);
      }
      toast.success(`Restored ${modifiedBuiltins.length} built-in role(s) to defaults`);
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not reset built-in roles");
      refresh();
    }
  }

  function saveRole() {
    if (!draft) return;
    if (!draft.name.trim()) {
      toast.error("Give the role a name");
      return;
    }
    const before = roles.data?.find((r) => r.id === draft.id)?.permissions ?? [];
    const added = draft.permissions.filter((p) => !before.includes(p)).length;
    const removed = before.filter((p) => !draft.permissions.includes(p)).length;
    if (
      draft.id &&
      (added || removed) &&
      !window.confirm(
        `Save "${draft.name.trim()}"? ${added} permission(s) added and ${removed} removed for every admin with this role, straight away.`,
      )
    ) {
      return;
    }
    run.mutate(
      () =>
        supabase.rpc("platform_role_save", {
          _id: draft.id as string,
          _name: draft.name.trim(),
          _description: draft.description,
          _permissions: cleanPermissions(draft.permissions),
          _active: draft.active,
        }),
      {
        onSuccess: () => {
          toast.success("Role saved");
          setDraft(null);
          setPermQuery("");
        },
      },
    );
  }

  return (
    <div className="space-y-6">
      {(roles.error || admins.error) && (
        <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-sm">
          <span className="flex items-center gap-2">
            <AlertTriangle className="size-4 shrink-0 text-destructive" />
            {(roles.error as Error)?.message || (admins.error as Error)?.message || "Could not load admin team data."}
          </span>
          <Button size="sm" variant="outline" onClick={refresh}>Retry</Button>
        </div>
      )}

      {/* Invite / Add Admin (supports Master Admin for Main Admin!) */}
      <section className="glass rounded-2xl p-4 sm:p-5">
        <h2 className="font-display text-lg font-semibold">Invite or add an admin</h2>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Works for both brand-new emails (creates a login with a one-time password) and existing accounts.{" "}
          {isMaster
            ? "As Master Admin, you can also invite another Master Admin with full platform control."
            : "Only a Master Admin can invite Master Admins or Super Admins."}
        </p>
        <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-[1fr_16rem_1fr_auto]">
          <Input
            type="email"
            placeholder="Their email"
            aria-label="Admin email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Select value={roleId} onValueChange={setRoleId}>
            <SelectTrigger aria-label="Admin role">
              <SelectValue placeholder="Pick a role" />
            </SelectTrigger>
            <SelectContent>
              {isMaster && (
                <SelectItem value={MASTER_OPTION}>
                  Master Admin (Full platform control)
                </SelectItem>
              )}
              {(roles.data ?? [])
                .filter((r) => r.active)
                .map((r) => {
                  const isSuper = r.permissions.includes("admins.manage");
                  const blocked = !isMaster && isSuper;
                  return (
                    <SelectItem key={r.id} value={r.id} disabled={blocked}>
                      {r.name}{blocked ? " (Master Admin only)" : ""}
                    </SelectItem>
                  );
                })}
            </SelectContent>
          </Select>
          <Input
            placeholder="Note (optional)"
            aria-label="Note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <Button variant="hero" onClick={addAdmin} disabled={inviteMut.isPending || run.isPending}>
            {inviteMut.isPending ? <Loader2 className="animate-spin" /> : <UserPlus />}
            {inviteMut.isPending ? "Inviting…" : "Invite admin"}
          </Button>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
            <Checkbox
              checked={sendInviteMail}
              onCheckedChange={(v) => setSendInviteMail(v === true)}
            />
            <Mail className="size-3.5 text-primary" />
            <span>Send invitation email with login link &amp; credentials (when SMTP is configured)</span>
          </label>
          {roleId === MASTER_OPTION && (
            <Badge variant="destructive" className="gap-1 text-[11px]">
              <ShieldAlert className="size-3" /> Full unrestricted access
            </Badge>
          )}
        </div>
      </section>

      {/* Master Admins list (Main Admin only) */}
      {isMaster && (
        <section className="glass rounded-2xl">
          <div className="border-b border-border px-4 py-3">
            <h2 className="font-display text-base font-semibold">Master Admins</h2>
            <p className="text-xs text-muted-foreground">
              Full platform access across every business, credential, billing tool, and security setting.
            </p>
          </div>
          <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
          <table className="w-full min-w-[600px] text-sm">
            <thead className="border-b border-border text-left text-xs text-muted-foreground">
              <tr>
                <th className="p-3">Account</th>
                <th className="p-3">Level</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {masters.isLoading && (
                <tr><td colSpan={4} className="p-4 text-center text-muted-foreground">Loading Master Admins…</td></tr>
              )}
              {masters.error && (
                <tr><td colSpan={4} className="p-4 text-center"><div role="alert" className="alert-clear-error inline-flex items-center gap-3 rounded-lg border px-3 py-1.5 text-xs"><span>{(masters.error as Error).message}</span><Button size="sm" variant="outline" onClick={() => void masters.refetch()}>Retry</Button></div></td></tr>
              )}
              {masters.data?.map((m) => (
                <tr key={m.id} className="border-b border-border/60 last:border-0">
                  <td className="p-3 font-medium">
                    <span>{m.email}</span>
                    {m.isSelf && <Badge variant="outline" className="ml-2 text-[10px]">You</Badge>}
                    {m.isRoot && <Badge variant="secondary" className="ml-2 text-[10px]">Root</Badge>}
                  </td>
                  <td className="p-3">
                    {m.isRoot || m.isSelf ? (
                      <Badge variant="destructive" className="text-[11px]">Master Admin</Badge>
                    ) : (
                      <Select
                        value={MASTER_OPTION}
                        disabled={changeRoleMut.isPending}
                        onValueChange={(targetRoleId) => {
                          if (targetRoleId === MASTER_OPTION) return;
                          const nextName = roleName(targetRoleId);
                          if (
                            window.confirm(
                              `Downgrade ${m.email} from Master Admin to ${nextName}? They will lose Master-only controls straight away.`,
                            )
                          ) {
                            changeRoleMut.mutate({ userId: m.userId, targetRoleId });
                          }
                        }}
                      >
                        <SelectTrigger className="w-56" aria-label={`Role for ${m.email}`}>
                          <SelectValue>Master Admin</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={MASTER_OPTION}>
                            Master Admin (Full control)
                          </SelectItem>
                          {(roles.data ?? [])
                            .filter((r) => r.active)
                            .map((r) => (
                              <SelectItem key={r.id} value={r.id}>
                                {r.name}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                    )}
                  </td>
                  <td className="p-3 text-xs text-muted-foreground">
                    {m.confirmed ? "Confirmed" : "Unconfirmed"}
                    {m.lastSignInAt ? ` · Last sign-in ${new Date(m.lastSignInAt).toLocaleDateString()}` : ""}
                  </td>
                  <td className="p-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        title="Reset & email one-time password"
                        aria-label={`Reset password for ${m.email}`}
                        disabled={resetPw.isPending || m.isSelf}
                        onClick={() => {
                          if (window.confirm(`Generate & email a new one-time password for ${m.email}?`)) {
                            resetPw.mutate({ email: m.email, roleLabel: "Master Admin" });
                          }
                        }}
                      >
                        <KeyRound className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                        title={m.isRoot ? "Primary root admin cannot be removed" : m.isSelf ? "You cannot remove yourself" : "Remove Master Admin access"}
                        aria-label={`Remove Master Admin ${m.email}`}
                        disabled={m.isRoot || m.isSelf || removeMasterMut.isPending}
                        onClick={() => {
                          if (window.confirm(`Remove Master Admin access from ${m.email}? Their login stays active.`)) {
                            removeMasterMut.mutate(m.userId);
                          }
                        }}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </section>
      )}

      {/* Delegated Admin team table */}
      <section className="glass rounded-2xl">
        <div className="border-b border-border px-4 py-3">
          <h2 className="font-display text-base font-semibold">Delegated admin team</h2>
          <p className="text-xs text-muted-foreground">
            Super Admin, Support Admin, Finance Admin, Auditor, and custom roles.
          </p>
        </div>
        <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
        <table className="w-full min-w-[720px] text-sm tabular-nums">
          <thead className="border-b border-border text-left text-xs text-muted-foreground">
            <tr>
              <th className="p-3">Admin</th>
              <th className="p-3">Role</th>
              <th className="p-3">Can open</th>
              <th className="p-3">Access on</th>
              <th className="p-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {admins.data?.length === 0 && (
              <tr><td colSpan={5} className="p-6 text-center text-muted-foreground">No delegated admins yet.</td></tr>
            )}
            {admins.data?.map((a) => {
              const role = roles.data?.find((r) => r.id === a.role_id);
              const isSelf = a.user_id === user?.id;
              const targetIsSuper = Boolean(role?.permissions.includes("admins.manage"));
              const rowLocked = isSelf || (!isMaster && targetIsSuper);
              return (
                <tr key={a.id} className="border-b border-border/60 last:border-0">
                  <td className="p-3">
                    <p className="font-medium">
                      {a.email}
                      {isSelf && <Badge variant="outline" className="ml-2 text-[10px]">You</Badge>}
                    </p>
                    {a.note && <p className="text-xs text-muted-foreground">{a.note}</p>}
                  </td>
                  <td className="p-3">
                    <Select
                      value={a.role_id}
                      disabled={changeRoleMut.isPending || run.isPending || rowLocked}
                      onValueChange={(v) => {
                        if (v === a.role_id) return;
                        if (v === MASTER_OPTION) {
                          if (!isMaster) return;
                          if (
                            window.confirm(
                              `Upgrade ${a.email} from ${roleName(a.role_id)} to Master Admin (FULL platform control)?`,
                            )
                          ) {
                            changeRoleMut.mutate({ userId: a.user_id, targetRoleId: MASTER_OPTION });
                          }
                          return;
                        }
                        if (isMaster) {
                          const nextName = roleName(v);
                          if (
                            window.confirm(
                              `Change ${a.email} from ${roleName(a.role_id)} to ${nextName}? Changes apply straight away.`,
                            )
                          ) {
                            changeRoleMut.mutate({ userId: a.user_id, targetRoleId: v });
                          }
                          return;
                        }
                        run.mutate(() =>
                          supabase.rpc("platform_admin_update", { _id: a.id, _role_id: v, _active: a.active }),
                        );
                      }}
                    >
                      <SelectTrigger className="w-56" aria-label={`Role for ${a.email}`}>
                        <SelectValue>{roleName(a.role_id)}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {isMaster && (
                          <SelectItem value={MASTER_OPTION}>
                            Master Admin (Full control)
                          </SelectItem>
                        )}
                        {(roles.data ?? []).map((r) => {
                          const superBlocked = !isMaster && r.permissions.includes("admins.manage") && r.id !== a.role_id;
                          return (
                            <SelectItem
                              key={r.id}
                              value={r.id}
                              disabled={Boolean((!r.active && r.id !== a.role_id) || superBlocked)}
                            >
                              {r.name}{r.active ? "" : " (off)"}{superBlocked ? " (Master only)" : ""}
                            </SelectItem>
                          );
                        })}
                      </SelectContent>
                    </Select>
                  </td>
                  <td className="max-w-sm p-3 text-xs text-muted-foreground">
                    {role && !role.active
                      ? "Role switched off — no access"
                      : `${role?.permissions.length ?? 0} permission(s)${role?.permissions.length ? `: ${role.permissions.slice(0, 5).map(permLabel).join(", ")}${role.permissions.length > 5 ? "…" : ""}` : ""}`}
                  </td>
                  <td className="p-3">
                    <Switch
                      checked={a.active}
                      disabled={rowLocked || run.isPending}
                      aria-label={`Access for ${a.email}`}
                      onCheckedChange={(v) =>
                        run.mutate(() =>
                          supabase.rpc("platform_admin_update", { _id: a.id, _role_id: a.role_id, _active: v }),
                        )
                      }
                    />
                  </td>
                  <td className="p-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        aria-label={`Create or reset password for ${a.email}`}
                        title={!isMaster ? "Only a Master Admin can reset admin passwords" : isSelf ? "Use Account settings to change your own password" : "Reset & email one-time password"}
                        disabled={!isMaster || isSelf || resetPw.isPending}
                        onClick={() => {
                          if (window.confirm(`Generate & email a new one-time password for ${a.email}? This replaces their existing password.`)) {
                            resetPw.mutate({ email: a.email, roleLabel: roleName(a.role_id) });
                          }
                        }}
                      >
                        <KeyRound className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                        title={isSelf ? "You cannot remove yourself" : !isMaster && targetIsSuper ? "Only a Master Admin can remove a Super Admin" : "Remove from admin team"}
                        aria-label={`Remove ${a.email}`}
                        disabled={rowLocked || run.isPending}
                        onClick={() => {
                          if (window.confirm(`Remove ${a.email} from the admin team?`)) {
                            run.mutate(() =>
                              supabase.rpc("platform_admin_update", { _id: a.id, _role_id: a.role_id, _active: false, _remove: true }),
                            );
                          }
                        }}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </section>

      {/* Admin roles */}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold">Admin roles</h2>
            <p className="text-xs text-muted-foreground">
              Built-in roles can be widened temporarily and restored to their default permissions in one click.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {isMaster && modifiedBuiltins.length > 0 && (
              <Button variant="outline" size="sm" disabled={run.isPending} onClick={() => void resetAllBuiltinRoles()}>
                <RotateCcw /> Reset all defaults ({modifiedBuiltins.length})
              </Button>
            )}
            <Button
              variant="glass"
              onClick={() => {
                setPermQuery("");
                setDraft({ id: null, key: null, is_system: false, read_only: false, name: "", description: "", permissions: [], active: true });
              }}
            >
              <Plus /> New role
            </Button>
          </div>
        </div>
        <div className="mt-3 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {roles.data?.map((r) => {
            const def = r.is_system ? builtinRoleDefault(r.key) : null;
            const diff = def ? rolePermissionDiff(r.permissions, def.permissions) : null;
            const modified = Boolean(def && (!r.active || (diff && !diff.isDefault)));
            return (
              <div key={r.id} className="glass rounded-2xl p-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <p className="break-words font-medium">{r.name}</p>
                    <p className="break-words text-xs text-muted-foreground">{r.description}</p>
                  </div>
                  <div className="flex flex-wrap gap-1 sm:shrink-0 sm:justify-end">
                    {!r.active && <Badge variant="outline">Off</Badge>}
                    {r.read_only && <Badge variant="outline">Read-only</Badge>}
                    {def && (
                      <Badge variant={modified ? "secondary" : "outline"} className={modified ? "border-warning/50 bg-warning/15 text-foreground" : ""}>
                        {modified && diff
                          ? `Modified${diff.added.length ? ` +${diff.added.length}` : ""}${diff.removed.length ? ` -${diff.removed.length}` : ""}`
                          : "Default"}
                      </Badge>
                    )}
                    {r.is_system ? <Badge variant="secondary">Built-in</Badge> : <Badge>Custom</Badge>}
                  </div>
                </div>
                <p className="mt-2 line-clamp-3 text-xs text-muted-foreground">
                  {r.permissions.length} permission(s): {r.permissions.map(permLabel).join(" · ") || "No access"}
                </p>
                {def && modified && diff && (
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Default: {def.permissions.length} permission(s)
                    {diff.added.length > 0 && (
                      <>
                        {" "}· Extra: {diff.added.slice(0, 3).map(permLabel).join(", ")}
                        {diff.added.length > 3 ? ` +${diff.added.length - 3} more` : ""}
                      </>
                    )}
                    {diff.removed.length > 0 && (
                      <>
                        {" "}· Missing: {diff.removed.slice(0, 3).map(permLabel).join(", ")}
                        {diff.removed.length > 3 ? ` +${diff.removed.length - 3} more` : ""}
                      </>
                    )}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setPermQuery("");
                      setDraft({
                        id: r.id,
                        key: r.key,
                        is_system: r.is_system,
                        read_only: r.read_only,
                        name: r.name,
                        description: r.description,
                        permissions: r.permissions,
                        active: r.active,
                      });
                    }}
                  >
                    <Pencil /> Edit
                  </Button>
                  {def && isMaster && (
                    <Button
                      size="sm"
                      variant={modified ? "outline" : "ghost"}
                      disabled={!modified || run.isPending}
                      onClick={() => resetBuiltinRole(r)}
                      title={modified ? `Restore ${def.name} to default (${def.permissions.length} permissions)` : "Already at default permissions"}
                    >
                      <RotateCcw /> Reset default
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setPermQuery("");
                      setDraft({ id: null, key: null, is_system: false, read_only: false, name: `${r.name} (copy)`, description: r.description, permissions: r.permissions, active: true });
                    }}
                  >
                    <Copy /> Duplicate
                  </Button>
                  {!r.is_system && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      aria-label={`Delete ${r.name}`}
                      onClick={() => {
                        if (window.confirm(`Delete the role ${r.name}?`)) {
                          run.mutate(() => supabase.rpc("platform_role_delete", { _id: r.id }));
                        }
                      }}
                    >
                      <Trash2 />
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Delete stuck user account dashboard (Main Admin only) */}
      {isMaster && (
        <section className="glass rounded-2xl p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-semibold">Delete / Reset Stuck User Accounts</h2>
              <p className="mt-0.5 text-sm text-muted-foreground">
                Permanently remove a stuck or broken login account so the person can register again cleanly with the same email. Businesses, reviews, feedback, and audit history are preserved.
              </p>
            </div>
          </div>
          <form
            className="mt-3 flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setAcctQuery(acctSearch.trim());
            }}
          >
            <div className="relative min-w-[220px] flex-1 sm:max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-9"
                placeholder="Search by email or name…"
                aria-label="Search accounts to delete"
                value={acctSearch}
                onChange={(e) => setAcctSearch(e.target.value)}
              />
            </div>
            <Button type="submit" variant="outline">Search</Button>
          </form>
          {accounts.error && (
            <div role="alert" className="alert-clear-error mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
              <span>{(accounts.error as Error).message}</span>
              <Button size="sm" variant="outline" onClick={() => void accounts.refetch()}>Retry</Button>
            </div>
          )}
          <div className="mt-3 min-w-0 max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-border/70">
            <table className="w-full min-w-[740px] text-left text-sm">
              <thead className="bg-secondary/35 text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2.5">Account</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Roles &amp; links</th>
                  <th className="px-3 py-2.5">Last login</th>
                  <th className="px-3 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {accounts.isLoading && (
                  <tr><td colSpan={5} className="p-4 text-center text-muted-foreground">Loading accounts…</td></tr>
                )}
                {!accounts.isLoading && (accounts.data?.length ?? 0) === 0 && (
                  <tr><td colSpan={5} className="p-4 text-center text-muted-foreground">No matching user accounts.</td></tr>
                )}
                {accounts.data?.map((u) => (
                  <tr key={u.userId} className="hover:bg-muted/30">
                    <td className="px-3 py-2.5">
                      <p className="font-medium break-all">{u.email || u.userId}</p>
                      {u.fullName && <p className="text-xs text-muted-foreground">{u.fullName}</p>}
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge variant={u.confirmed ? "outline" : "secondary"} className="text-[11px]">
                        {u.confirmed ? "Confirmed" : "Unconfirmed"}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {u.isMaster && <Badge variant="destructive" className="text-[10px]">Master Admin</Badge>}
                        {u.platformRole && <Badge variant="secondary" className="text-[10px]">{u.platformRole}</Badge>}
                        {u.ownerBusinesses > 0 && <Badge variant="outline" className="text-[10px]">Owner ({u.ownerBusinesses})</Badge>}
                        {u.staffCount > 0 && <Badge variant="outline" className="text-[10px]">Staff ({u.staffCount})</Badge>}
                        {!u.isMaster && !u.platformRole && !u.ownerBusinesses && !u.staffCount && (
                          <span className="text-xs text-muted-foreground">No roles linked</span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-xs text-muted-foreground">
                      {u.lastSignInAt ? new Date(u.lastSignInAt).toLocaleString() : "Never"}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        disabled={u.isProtected}
                        title={u.isRoot ? "Primary root admin cannot be deleted" : u.isSelf ? "You cannot delete yourself" : "Delete login account"}
                        onClick={() => {
                          setConfirmEmail("");
                          setRemoveOwnerLinks(true);
                          setDeleteTarget({
                            userId: u.userId,
                            email: u.email,
                            fullName: u.fullName,
                            isMaster: u.isMaster,
                            platformRole: u.platformRole,
                            ownerBusinesses: u.ownerBusinesses,
                            staffCount: u.staffCount,
                          });
                        }}
                      >
                        <Trash2 className="size-3.5" /> Delete account
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <RoleMatrixPanel />

      {/* Edit Role Dialog */}
      {draft && (
        <Dialog open onOpenChange={(o) => !o && setDraft(null)}>
          <DialogContent className="sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>{draft.id ? "Edit role" : "New role"}</DialogTitle>
              <DialogDescription>
                Choose exactly what admins with this role may see and do — anything not ticked is denied. Changes apply straight away and are recorded in the audit history.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div>
                <Label htmlFor="role-name">Name</Label>
                <Input id="role-name" disabled={Boolean(draft.is_system && !isMaster)} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              </div>
              <div>
                <Label htmlFor="role-desc">Description</Label>
                <Input id="role-desc" disabled={Boolean(draft.is_system && !isMaster)} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
              </div>
              {draft.is_system && !isMaster && (
                <p className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-foreground">
                  Only a Master Admin can modify built-in roles. Use <strong>Duplicate</strong> to create a custom copy.
                </p>
              )}
              <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-secondary/25 p-2">
                {(() => {
                  const def = builtinRoleDefault(draft.key);
                  const locked = Boolean(draft.is_system && !isMaster);
                  return (
                    <>
                      {def && !locked && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              name: def.name,
                              description: def.description,
                              permissions: def.permissions,
                              active: true,
                            })
                          }
                        >
                          <RotateCcw /> Reset to default ({def.permissions.length})
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={locked}
                        onClick={() =>
                          setDraft({
                            ...draft,
                            permissions: cleanPermissions(PLATFORM_PERMISSIONS.filter((p) => p.read).map((p) => p.key)),
                          })
                        }
                      >
                        Read-only only
                      </Button>
                      {isMaster && !draft.read_only && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              permissions: cleanPermissions(PLATFORM_PERMISSIONS.map((p) => p.key)),
                            })
                          }
                        >
                          Full access ({PLATFORM_PERMISSIONS.length})
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={locked}
                        onClick={() => setDraft({ ...draft, permissions: [] })}
                      >
                        Clear all
                      </Button>
                      {draft.read_only && (
                        <span className="w-full text-[11px] text-muted-foreground">
                          Read-only role: only view permissions can be saved (use Duplicate to create a custom role with edit permissions).
                        </span>
                      )}
                    </>
                  );
                })()}
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={permQuery}
                  onChange={(e) => setPermQuery(e.target.value)}
                  placeholder="Filter permissions…"
                  className="h-9 pl-9 text-sm"
                  aria-label="Filter permissions"
                />
              </div>
              <div className="max-h-[45vh] space-y-2 overflow-y-auto pr-1">
                {(() => {
                  const locked = Boolean(draft.is_system && !isMaster);
                  return filteredPermGroups.map(({ group: g, perms }) => {
                    const all = perms.every((p) => draft.permissions.includes(p.key));
                    const reads = perms.filter((p) => p.read);
                    return (
                      <fieldset key={g} disabled={locked} className="rounded-md border border-border p-2 disabled:opacity-75">
                        <legend className="px-1 text-sm font-semibold">{g}</legend>
                        <div className="mb-1 flex flex-wrap gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={locked}
                            onClick={() =>
                              setDraft({
                                ...draft,
                                permissions: all
                                  ? draft.permissions.filter((x) => !perms.some((p) => p.key === x))
                                  : [...new Set([...draft.permissions, ...perms.map((p) => p.key)])],
                              })
                            }
                          >
                            {all ? "Clear group" : "Allow all in group"}
                          </Button>
                          {reads.length > 0 && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={locked}
                              onClick={() =>
                                setDraft({
                                  ...draft,
                                  permissions: [
                                    ...new Set([
                                      ...draft.permissions.filter((x) => !perms.some((p) => p.key === x)),
                                      ...reads.map((p) => p.key),
                                    ]),
                                  ],
                                })
                              }
                            >
                              Read-only
                            </Button>
                          )}
                        </div>
                        {perms.map((p) => (
                          <label key={p.key} className="flex items-start gap-2 py-0.5 text-sm">
                            <Checkbox
                              disabled={locked}
                              checked={draft.permissions.includes(p.key)}
                              onCheckedChange={(v) =>
                                setDraft({
                                  ...draft,
                                  permissions: v
                                    ? [...draft.permissions, p.key]
                                    : draft.permissions.filter((x) => x !== p.key),
                                })
                              }
                            />
                            <span>
                              <span className="font-medium">{p.label}</span>
                              {p.read && <span className="ml-1 text-xs text-muted-foreground">(read-only)</span>}
                              <span className="block text-xs text-muted-foreground">{p.hint}</span>
                            </span>
                          </label>
                        ))}
                      </fieldset>
                    );
                  });
                })()}
                {filteredPermGroups.length === 0 && (
                  <p className="py-4 text-center text-xs text-muted-foreground">No permissions match &ldquo;{permQuery}&rdquo;.</p>
                )}
              </div>
              <label className="flex items-center gap-2 text-sm">
                <Switch disabled={Boolean(draft.is_system && !isMaster)} checked={draft.active} onCheckedChange={(v) => setDraft({ ...draft, active: v })} />
                Role switched on
              </label>
            </div>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>
              <Button variant="hero" onClick={saveRole} disabled={run.isPending || Boolean(draft.is_system && !isMaster)}>
                {run.isPending && <Loader2 className="animate-spin" />} Save role
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Credentials / Invite Result Dialog */}
      {credModal && (
        <Dialog open onOpenChange={(o) => { if (!o) setCredModal(null); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{credModal.created ? `${credModal.roleLabel} login created` : `${credModal.roleLabel} access updated`}</DialogTitle>
              <DialogDescription>
                {credModal.password
                  ? "Copy and share these credentials securely now. This one-time password is never stored or shown again."
                  : "Their existing account now has access — they can sign in with their current password."}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 text-sm">
              <div className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${credModal.emailSent ? "alert-clear-success" : "alert-clear-warning"}`}>
                {credModal.emailSent ? (
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                ) : (
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
                )}
                <span>
                  {credModal.emailSent
                    ? `Invitation email sent to ${credModal.email}${credModal.emailProvider ? ` via ${credModal.emailProvider.toUpperCase()}` : ""}${credModal.fallbackUsed ? " (automatic fallback)" : ""}.`
                    : credModal.emailError || "Email was not sent. Share these details directly."}
                </span>
              </div>
              <div>
                <Label>Email</Label>
                <Input readOnly value={credModal.email} className="mt-1 font-mono" />
              </div>
              {credModal.password ? (
                <div>
                  <Label>One-time password</Label>
                  <div className="mt-1 flex gap-2">
                    <Input readOnly value={credModal.password} className="font-mono" />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        void navigator.clipboard.writeText(
                          `ReviewGeniePro ${credModal.roleLabel} Login\nURL: ${window.location.origin}/auth\nEmail: ${credModal.email}\nPassword: ${credModal.password}`,
                        ).then(
                          () => toast.success("Login details copied"),
                          () => toast.error("Could not copy login details"),
                        );
                      }}
                    >
                      <Copy /> Copy
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    void navigator.clipboard.writeText(
                      `You have been granted ${credModal.roleLabel} access on ReviewGeniePro.\nSign in at: ${window.location.origin}/auth\nEmail: ${credModal.email}\nUse your existing password (or Forgot password).`,
                    ).then(
                      () => toast.success("Access details copied"),
                      () => toast.error("Could not copy access details"),
                    );
                  }}
                >
                  <Copy /> Copy access message
                </Button>
              )}
            </div>
            <DialogFooter>
              <Button variant="hero" onClick={() => setCredModal(null)}>Done</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Confirm Delete Stuck User Account Dialog */}
      {deleteTarget && (
        <Dialog open onOpenChange={(o) => { if (!o) { setDeleteTarget(null); setConfirmEmail(""); } }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Delete user login permanently?</DialogTitle>
              <DialogDescription>
                Removes <strong>{deleteTarget.email}</strong> from authentication and clears their linked role/staff login pointers so they can register again from scratch. Businesses, reviews, feedback, and audit logs are kept.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 text-sm">
              <div className="flex flex-wrap gap-1">
                {deleteTarget.isMaster && <Badge variant="destructive">Master Admin</Badge>}
                {deleteTarget.platformRole && <Badge variant="secondary">{deleteTarget.platformRole}</Badge>}
                {deleteTarget.ownerBusinesses > 0 && <Badge variant="outline">Owner of {deleteTarget.ownerBusinesses} business(es)</Badge>}
                {deleteTarget.staffCount > 0 && <Badge variant="outline">Staff in {deleteTarget.staffCount} business(es)</Badge>}
              </div>
              {deleteTarget.ownerBusinesses > 0 && (
                <label className="flex items-start gap-2 rounded-lg border border-border bg-secondary/25 p-3 text-xs">
                  <Checkbox
                    checked={removeOwnerLinks}
                    onCheckedChange={(v) => setRemoveOwnerLinks(v === true)}
                  />
                  <span>Also detach owner email links from businesses (keeps businesses and reviews intact).</span>
                </label>
              )}
              <div className="grid gap-1.5">
                <Label htmlFor="del-acct-confirm">
                  Type <span className="font-mono font-semibold">{deleteTarget.email}</span> to confirm
                </Label>
                <Input
                  id="del-acct-confirm"
                  value={confirmEmail}
                  onChange={(e) => setConfirmEmail(e.target.value)}
                  placeholder={deleteTarget.email}
                  autoComplete="off"
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="ghost" onClick={() => { setDeleteTarget(null); setConfirmEmail(""); }}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                disabled={deleteAcctMut.isPending || confirmEmail.trim().toLowerCase() !== deleteTarget.email.toLowerCase()}
                onClick={() => deleteAcctMut.mutate()}
              >
                {deleteAcctMut.isPending && <Loader2 className="animate-spin" />}
                Delete account
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
