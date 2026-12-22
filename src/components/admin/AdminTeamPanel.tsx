import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { Copy, KeyRound, Pencil, Plus, Trash2, UserPlus } from "lucide-react";
import { setPlatformAdminPassword } from "@/lib/admin.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { cleanPermissions, PERMISSION_GROUPS, PLATFORM_PERMISSIONS } from "@/lib/platform-admin";
import { RoleMatrixPanel } from "./RoleMatrixPanel";

type Role = { id: string; name: string; description: string; permissions: string[]; is_system: boolean; read_only: boolean; active: boolean };
type RoleDraft = { id: string | null; name: string; description: string; permissions: string[]; active: boolean };

const permLabel = (k: string) => PLATFORM_PERMISSIONS.find((p) => p.key === k)?.label ?? k;

/** Super Admins: add people to the admin team and decide what each admin role may open. Only the main admin grants Super Admin. */
export function AdminTeamPanel() {
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [roleId, setRoleId] = useState("");
  const [note, setNote] = useState("");
  const [draft, setDraft] = useState<RoleDraft | null>(null);
  const [credModal, setCredModal] = useState<{ email: string; password: string; created: boolean } | null>(null);
  const setAdminPassword = useServerFn(setPlatformAdminPassword);
  const resetPw = useMutation({
    mutationFn: (targetEmail: string) => setAdminPassword({ data: { email: targetEmail, password: "" } }),
    onSuccess: (res) => {
      setCredModal(res);
      toast.success(res.created ? `Login created for ${res.email}` : `Password reset for ${res.email}`);
    },
    onError: (e) => toast.error(e.message),
  });

  const roles = useQuery({
    queryKey: ["platform-roles"],
    queryFn: async (): Promise<Role[]> => {
      const { data, error } = await supabase.from("platform_admin_roles").select("id, name, description, permissions, is_system, read_only, active").order("is_system", { ascending: false }).order("created_at");
      if (error) throw error;
      return data;
    },
  });
  const admins = useQuery({
    queryKey: ["platform-admins"],
    queryFn: async () => {
      const { data, error } = await supabase.from("platform_admins").select("id, email, role_id, active, note, created_at").order("created_at");
      if (error) throw error;
      return data;
    },
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["platform-roles"] });
    void qc.invalidateQueries({ queryKey: ["platform-admins"] });
  };
  const run = useMutation({
    mutationFn: async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
      const { error } = await fn();
      if (error) throw new Error(error.message);
    },
    onSuccess: refresh,
    onError: (e) => toast.error(e.message),
  });

  const roleName = (id: string) => roles.data?.find((r) => r.id === id)?.name ?? "—";

  function addAdmin() {
    if (!email.trim() || !roleId) { toast.error("Enter their email and pick a role"); return; }
    run.mutate(() => supabase.rpc("platform_admin_add", { _email: email.trim(), _role_id: roleId, _note: note.trim() }), {
      onSuccess: () => { toast.success("Admin added"); setEmail(""); setNote(""); },
    });
  }

  function saveRole() {
    if (!draft) return;
    if (!draft.name.trim()) { toast.error("Give the role a name"); return; }
    const before = roles.data?.find((r) => r.id === draft.id)?.permissions ?? [];
    const added = draft.permissions.filter((p) => !before.includes(p)).length, removed = before.filter((p) => !draft.permissions.includes(p)).length;
    if (draft.id && (added || removed) && !window.confirm(`Save "${draft.name.trim()}"? ${added} permission(s) added and ${removed} removed for every admin with this role, straight away.`)) return;
    run.mutate(() => supabase.rpc("platform_role_save", { _id: draft.id as string, _name: draft.name.trim(), _description: draft.description, _permissions: cleanPermissions(draft.permissions), _active: draft.active }), {
      onSuccess: () => { toast.success("Role saved"); setDraft(null); },
    });
  }

  return (
    <div className="space-y-6">
      <section className="glass rounded-2xl p-4">
        <h2 className="font-display text-lg font-semibold">Add an admin</h2>
        <p className="text-sm text-muted-foreground">Add any admin role (Super Admin, Finance Admin, Auditor, or custom). Use the key button on any row to create their login or generate a one-time password to share — no external OAuth sign-up needed.</p>
        <div className="mt-3 grid gap-3 md:grid-cols-[1fr_16rem_1fr_auto]">
          <Input type="email" placeholder="Their email" aria-label="Admin email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Select value={roleId} onValueChange={setRoleId}>
            <SelectTrigger aria-label="Admin role"><SelectValue placeholder="Pick a role" /></SelectTrigger>
            <SelectContent>{(roles.data ?? []).filter((r) => r.active).map((r) => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}</SelectContent>
          </Select>
          <Input placeholder="Note (optional)" aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} />
          <Button variant="hero" onClick={addAdmin} disabled={run.isPending}><UserPlus /> Add</Button>
        </div>
      </section>

      <section className="glass overflow-x-auto rounded-2xl">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="border-b border-border text-left text-xs text-muted-foreground">
            <tr><th className="p-3">Admin</th><th className="p-3">Role</th><th className="p-3">Can open</th><th className="p-3">Access on</th><th className="p-3" /></tr>
          </thead>
          <tbody>
            {admins.data?.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-muted-foreground">No other admins yet.</td></tr>}
            {admins.data?.map((a) => {
              const role = roles.data?.find((r) => r.id === a.role_id);
              return (
                <tr key={a.id} className="border-b border-border/60 last:border-0">
                  <td className="p-3"><p className="font-medium">{a.email}</p>{a.note && <p className="text-xs text-muted-foreground">{a.note}</p>}</td>
                  <td className="p-3">
                    <Select value={a.role_id} onValueChange={(v) => run.mutate(() => supabase.rpc("platform_admin_update", { _id: a.id, _role_id: v, _active: a.active }))}>
                      <SelectTrigger className="w-60" aria-label={`Role for ${a.email}`}><SelectValue>{roleName(a.role_id)}</SelectValue></SelectTrigger>
                      <SelectContent>{(roles.data ?? []).map((r) => <SelectItem key={r.id} value={r.id}>{r.name}{r.active ? "" : " (off)"}</SelectItem>)}</SelectContent>
                    </Select>
                  </td>
                  <td className="p-3 text-xs text-muted-foreground">{role && !role.active ? "Role switched off — no access" : role?.permissions.map(permLabel).join(", ") || "Nothing"}</td>
                  <td className="p-3"><Switch checked={a.active} aria-label={`Access for ${a.email}`} onCheckedChange={(v) => run.mutate(() => supabase.rpc("platform_admin_update", { _id: a.id, _role_id: a.role_id, _active: v }))} /></td>
                  <td className="p-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button variant="ghost" size="icon" aria-label={`Create or reset password for ${a.email}`} title="Create / reset password" disabled={resetPw.isPending} onClick={() => { if (window.confirm(`Generate a new one-time password for ${a.email}? This will replace their existing password.`)) resetPw.mutate(a.email); }}><KeyRound /></Button>
                      <Button variant="ghost" size="icon" aria-label={`Remove ${a.email}`} onClick={() => { if (window.confirm(`Remove ${a.email} from the admin team?`)) run.mutate(() => supabase.rpc("platform_admin_update", { _id: a.id, _role_id: a.role_id, _active: false, _remove: true })); }}><Trash2 /></Button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-semibold">Admin roles</h2>
          <Button variant="glass" onClick={() => setDraft({ id: null, name: "", description: "", permissions: [], active: true })}><Plus /> New role</Button>
        </div>
        <div className="mt-3 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {roles.data?.map((r) => (
            <div key={r.id} className="glass rounded-2xl p-4">
              <div className="flex items-start justify-between gap-2">
                <div><p className="font-medium">{r.name}</p><p className="text-xs text-muted-foreground">{r.description}</p></div>
                <div className="flex gap-1">{!r.active && <Badge variant="outline">Off</Badge>}{r.read_only && <Badge variant="outline">Read-only</Badge>}{r.is_system ? <Badge variant="secondary">Built-in</Badge> : <Badge>Custom</Badge>}</div>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">{r.permissions.map(permLabel).join(" · ") || "No access"}</p>
              <div className="mt-2 flex gap-1">
                <Button size="sm" variant="ghost" onClick={() => setDraft({ id: r.id, name: r.name, description: r.description, permissions: r.permissions, active: r.active })}><Pencil /> Edit</Button>
                <Button size="sm" variant="ghost" onClick={() => setDraft({ id: null, name: `${r.name} (copy)`, description: r.description, permissions: r.permissions, active: true })}><Copy /> Duplicate</Button>
                {!r.is_system && <Button size="sm" variant="ghost" aria-label={`Delete ${r.name}`} onClick={() => { if (window.confirm(`Delete the role ${r.name}?`)) run.mutate(() => supabase.rpc("platform_role_delete", { _id: r.id })); }}><Trash2 /></Button>}
              </div>
            </div>
          ))}
        </div>
      </section>

      <RoleMatrixPanel />

      {draft && (
        <Dialog open onOpenChange={(o) => !o && setDraft(null)}>
          <DialogContent className="sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>{draft.id ? "Edit role" : "New role"}</DialogTitle>
              <DialogDescription>Choose exactly what admins with this role may see and do — anything not ticked is denied. Changes apply straight away and are recorded in the audit history.</DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div><Label htmlFor="role-name">Name</Label><Input id="role-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></div>
              <div><Label htmlFor="role-desc">Description</Label><Input id="role-desc" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></div>
              <div className="max-h-[50vh] space-y-2 overflow-y-auto pr-1">
                {PERMISSION_GROUPS.map((g) => {
                  const perms = PLATFORM_PERMISSIONS.filter((p) => p.group === g);
                  if (!perms.length) return null;
                  const all = perms.every((p) => draft.permissions.includes(p.key));
                  const reads = perms.filter((p) => p.read);
                  return (
                    <fieldset key={g} className="rounded-md border border-border p-2">
                      <legend className="px-1 text-sm font-semibold">{g}</legend>
                      <div className="mb-1 flex flex-wrap gap-1">
                        <Button type="button" size="sm" variant="ghost" onClick={() => setDraft({ ...draft, permissions: all ? draft.permissions.filter((x) => !perms.some((p) => p.key === x)) : [...new Set([...draft.permissions, ...perms.map((p) => p.key)])] })}>{all ? "Clear group" : "Allow all in group"}</Button>
                        {reads.length > 0 && <Button type="button" size="sm" variant="ghost" onClick={() => setDraft({ ...draft, permissions: [...new Set([...draft.permissions.filter((x) => !perms.some((p) => p.key === x)), ...reads.map((p) => p.key)])] })}>Read-only</Button>}
                      </div>
                      {perms.map((p) => (
                        <label key={p.key} className="flex items-start gap-2 py-0.5 text-sm">
                          <Checkbox checked={draft.permissions.includes(p.key)} onCheckedChange={(v) => setDraft({ ...draft, permissions: v ? [...draft.permissions, p.key] : draft.permissions.filter((x) => x !== p.key) })} />
                          <span><span className="font-medium">{p.label}</span>{p.read && <span className="ml-1 text-xs text-muted-foreground">(read-only)</span>}<span className="block text-xs text-muted-foreground">{p.hint}</span></span>
                        </label>
                      ))}
                    </fieldset>
                  );
                })}
              </div>
              <label className="flex items-center gap-2 text-sm"><Switch checked={draft.active} onCheckedChange={(v) => setDraft({ ...draft, active: v })} /> Role switched on</label>
            </div>
            <DialogFooter><Button variant="ghost" onClick={() => setDraft(null)}>Cancel</Button><Button variant="hero" onClick={saveRole} disabled={run.isPending}>Save role</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {credModal && (
        <Dialog open onOpenChange={(o) => { if (!o) setCredModal(null); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{credModal.created ? "Admin login created" : "Admin password reset"}</DialogTitle>
              <DialogDescription>
                Copy and share these credentials securely now. This one-time password is never stored or shown again.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 text-sm">
              <div>
                <Label>Email</Label>
                <Input readOnly value={credModal.email} className="mt-1 font-mono" />
              </div>
              <div>
                <Label>One-time password</Label>
                <div className="mt-1 flex gap-2">
                  <Input readOnly value={credModal.password} className="font-mono" />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      void navigator.clipboard.writeText(
                        `ReviewGeniePro Admin Login\nURL: ${window.location.origin}/auth\nEmail: ${credModal.email}\nPassword: ${credModal.password}`,
                      );
                      toast.success("Login details copied");
                    }}
                  >
                    <Copy /> Copy
                  </Button>
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button variant="hero" onClick={() => setCredModal(null)}>Done</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
