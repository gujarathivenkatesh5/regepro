import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Copy, KeyRound, Loader2, Mail, Pencil, Plus, Search, Trash2, UserPlus, UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { SectionCard, SimpleSelect, downloadCsv } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { createStaffLogin, resetStaffPassword } from "@/lib/staff.functions";
import { can, canAssignRole, STAFF_STATUS_LABEL, type PermissionSet } from "@/lib/people-rules";
import { isMobileLoginEmail } from "@/lib/account-rules";
import { limitState } from "@/lib/plan-limits";
import { errorText, nameOf, usePeopleRefs } from "./usePeopleRefs";
import { Switch } from "@/components/ui/switch";
import { DESIGNATIONS } from "@/lib/appreciation-rules";
import { invitationOrigin } from "@/lib/public-origin";
import { MediaUploader } from "@/components/media/MediaUploader";

type Staff = Tables<"staff_members">;
const NONE = "__none__";
const empty = {
  full_name: "",
  email: "",
  phone: "",
  job_title: "",
  employee_code: "",
  branch_id: NONE,
  department_id: NONE,
  role_id: NONE,
  shift_id: NONE,
  joined_on: "",
  designation: "",
  display_name: "",
  team_name: "",
  reports_to: NONE,
  photo_url: "",
  show_photo: false,
};

export function StaffTab({
  businessId,
  perms,
  myBranchId = null,
}: {
  businessId: string;
  perms: PermissionSet;
  myBranchId?: string | null;
}) {
  const qc = useQueryClient();
  const refs = usePeopleRefs(businessId);
  const key = ["staff", businessId];
  const { data: staff = [], isLoading, error: staffError, refetch: refetchStaff } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("staff_members")
        .select("*")
        .eq("business_id", businessId)
        .is("deleted_at", null)
        .is("archived_at", null)
        .order("full_name");
      if (error) throw error;
      return data;
    },
  });
  const { data: usage, isError: usageError } = useQuery({
    queryKey: ["usage", businessId],
    enabled: perms.all,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("business_usage", { _business_id: businessId });
      if (error) throw error;
      return data?.[0] ?? null;
    },
  });
  void usageError;
  const manage = can(perms, "staff.manage");
  const [form, setForm] = useState<typeof empty | null>(null);
  const [editing, setEditing] = useState<Staff | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "invited" | "inactive" | "revoked">("all");
  const [deleteTarget, setDeleteTarget] = useState<Staff | null>(null);
  const [loginFor, setLoginFor] = useState<Staff | null>(null);
  const [secret, setSecret] = useState<{
    name: string;
    login: string;
    password: string;
    emailSent?: boolean | undefined;
    emailError?: string | null | undefined;
    emailProvider?: string | null | undefined;
    fallbackUsed?: boolean | undefined;
  } | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ["staff-options", businessId] });
    void qc.invalidateQueries({ queryKey: ["people-refs", businessId] });
    void qc.invalidateQueries({ queryKey: ["crm-refs", businessId] });
    void qc.invalidateQueries({ queryKey: ["attendance", businessId] });
    void qc.invalidateQueries({ queryKey: ["pay-profiles", businessId] });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
  };
  const r = refs.data;

  function open(s: Staff | null) {
    setEditing(s);
    setForm(
      s
        ? {
            full_name: s.full_name,
            email: s.email,
            phone: s.phone,
            job_title: s.job_title,
            employee_code: s.employee_code,
            branch_id: s.branch_id ?? NONE,
            department_id: s.department_id ?? NONE,
            role_id: s.role_id ?? NONE,
            shift_id: s.shift_id ?? NONE,
            joined_on: s.joined_on ?? "",
            designation: s.designation,
            display_name: s.display_name,
            team_name: s.team_name,
            reports_to: s.reports_to ?? NONE,
            photo_url: s.photo_url,
            show_photo: s.show_photo,
          }
        : { ...empty, branch_id: myBranchId ?? NONE },
    );
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    if (!form.full_name.trim()) {
      toast.error("Enter the name");
      return;
    }
    if (form.email && !/^\S+@\S+\.\S+$/.test(form.email.trim())) {
      toast.error("Enter a valid email or leave it empty");
      return;
    }
    const role = r?.roles.find((x) => x.id === form.role_id);
    if (role && !canAssignRole(perms, role.permissions)) {
      toast.error("You can only give roles with permissions you have yourself");
      return;
    }
    const v = (x: string) => (x === NONE ? null : x);
    const values = {
      full_name: form.full_name.trim(),
      email: form.email.trim().toLowerCase(),
      phone: form.phone.trim(),
      job_title: form.job_title.trim(),
      employee_code: form.employee_code.trim(),
      branch_id: v(form.branch_id),
      department_id: v(form.department_id),
      role_id: v(form.role_id),
      shift_id: v(form.shift_id),
      joined_on: form.joined_on || null,
      designation: form.designation.trim(),
      display_name: form.display_name.trim(),
      team_name: form.team_name.trim(),
      reports_to: editing && form.reports_to === editing.id ? null : v(form.reports_to),
      photo_url: form.photo_url,
      show_photo: form.show_photo && !!form.photo_url,
    };
    setBusy(true);
    const res = editing
      ? await supabase.from("staff_members").update(values).eq("id", editing.id).select("id, status").single()
      : await supabase.from("staff_members").insert({ ...values, business_id: businessId }).select("id, status").single();
    setBusy(false);
    if (res.error) {
      toast.error(res.error.message);
      return;
    }
    toast.success(
      editing
        ? "Saved"
        : res.data?.status === "active"
          ? "Staff added and linked to their existing account."
          : values.email
            ? "Staff added. They get access when they sign in with that email (or use Create login)."
            : "Staff added",
    );
    setForm(null);
    refresh();
  }

  async function setStatus(s: Staff, status: "active" | "inactive" | "revoked" | "invited") {
    if (
      status === "revoked" &&
      !confirm(`Remove ${s.full_name}'s access? Their attendance history is kept.`)
    )
      return;
    setBusyId(s.id);
    const { error } = await supabase.from("staff_members").update({ status }).eq("id", s.id);
    setBusyId(null);
    if (error) toast.error(error.message);
    else {
      toast.success(status === "revoked" ? `${s.full_name}'s access was removed` : "Updated");
      refresh();
    }
  }

  async function deleteStaff(s: Staff) {
    setBusyId(s.id);
    const { error } = await supabase.from("staff_members").delete().eq("id", s.id);
    setBusyId(null);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(`${s.full_name} deleted from your staff list`);
    setDeleteTarget(null);
    refresh();
  }

  const resetPw = useServerFn(resetStaffPassword);
  async function reset(s: Staff) {
    if (!confirm(`Give ${s.full_name} a new temporary password? Their old password stops working.`))
      return;
    try {
      const res = await resetPw({ data: { staffId: s.id, sendEmail: true } });
      setSecret({
        name: s.full_name,
        login: s.login_mobile ? `+${s.login_mobile}` : s.login_email,
        password: res.password,
        emailSent: res.emailSent,
        emailError: res.emailError,
        emailProvider: res.emailProvider,
        fallbackUsed: res.fallbackUsed,
      });
      if (res.emailSent)
        toast.success(`New temporary password emailed${res.fallbackUsed ? " via fallback" : ""}`);
      refresh();
    } catch (err) {
      toast.error(errorText(err));
    }
  }

  if (staffError) {
    return (
      <div role="alert" className="glass rounded-2xl p-6 text-center">
        <p className="text-sm text-destructive">{staffError.message || "Could not load staff."}</p>
        <Button size="sm" variant="outline" className="mt-3" onClick={() => void refetchStaff()}>Retry</Button>
      </div>
    );
  }
  if (isLoading || !r) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const visible = staff.filter((s) => {
    if (statusFilter !== "all" && s.status !== statusFilter) return false;
    return `${s.full_name} ${s.job_title} ${s.email} ${s.employee_code}`
      .toLowerCase()
      .includes(q.toLowerCase());
  });
  const counted = staff.filter((s) => s.status !== "revoked").length;
  const lim = usage ? limitState(counted, usage.max_staff) : null;
  const opts = (list: { id: string; name: string }[], none: string) => [
    { value: NONE, label: none },
    ...list.map((x) => ({ value: x.id, label: x.name })),
  ];

  return (
    <div className="space-y-6">
      <SectionCard
        title="Staff"
        description="Each person gets their own login and only sees what their role allows."
        actions={
          <>
            <Button
              variant="glass"
              size="sm"
              onClick={() =>
                downloadCsv(
                  `staff-${businessId}.csv`,
                  [
                    "Name",
                    "Job title",
                    "Code",
                    "Email",
                    "Phone",
                    "Branch",
                    "Department",
                    "Role",
                    "Status",
                    "Joined",
                  ],
                  staff.map((s) => [
                    s.full_name,
                    s.job_title,
                    s.employee_code,
                    s.email,
                    s.phone,
                    nameOf(r.branches, s.branch_id, ""),
                    nameOf(r.departments, s.department_id, ""),
                    nameOf(r.roles, s.role_id, ""),
                    STAFF_STATUS_LABEL[s.status],
                    s.joined_on ?? "",
                  ]),
                )
              }
            >
              Export CSV
            </Button>
            {manage && (
              <Button variant="hero" size="sm" onClick={() => open(null)}>
                <Plus /> Add staff
              </Button>
            )}
          </>
        }
      >
        {lim && (
          <div className="mb-4 max-w-sm">
            <div className="flex justify-between text-sm">
              <span>Staff on your plan</span>
              <span
                className={lim.reached ? "font-medium text-destructive" : "text-muted-foreground"}
              >
                {lim.label}
              </span>
            </div>
            <Progress value={lim.percent} className="mt-1.5 h-2" />
          </div>
        )}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="relative w-full max-w-sm">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-8"
              placeholder="Search staff"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Search staff"
            />
          </div>
          <div className="flex flex-wrap gap-1">
            {(
              [
                ["all", "All"],
                ["active", "Active"],
                ["invited", "Invited"],
                ["inactive", "Inactive"],
                ["revoked", "Removed"],
              ] as const
            ).map(([id, lbl]) => {
              const cnt = id === "all" ? staff.length : staff.filter((s) => s.status === id).length;
              return (
                <Button
                  key={id}
                  type="button"
                  size="sm"
                  variant={statusFilter === id ? "secondary" : "ghost"}
                  className="min-h-8 rounded-full px-3 text-xs"
                  onClick={() => setStatusFilter(id)}
                >
                  {lbl} ({cnt})
                </Button>
              );
            })}
          </div>
        </div>
        {visible.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {staff.length ? "No one matches." : "No staff yet. Add your first team member."}
          </p>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {visible.map((s) => (
              <li key={s.id} className="rounded-xl border border-border p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{s.full_name}</p>
                    <p className="truncate text-sm text-muted-foreground">
                      {[s.designation || s.job_title, nameOf(r.roles, s.role_id, "No role")]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {[
                        nameOf(r.branches, s.branch_id, "Whole business"),
                        nameOf(r.departments, s.department_id, ""),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <Badge
                    variant={
                      s.status === "active"
                        ? "default"
                        : s.status === "revoked"
                          ? "destructive"
                          : "secondary"
                    }
                  >
                    {STAFF_STATUS_LABEL[s.status]}
                  </Badge>
                </div>
                <p className="mt-2 break-all text-xs text-muted-foreground">
                  Login:{" "}
                  {s.user_id
                    ? s.login_mobile
                      ? `+${s.login_mobile}`
                      : s.login_email && !isMobileLoginEmail(s.login_email)
                        ? s.login_email
                        : s.email || "linked"
                    : s.email
                      ? `waiting for ${s.email} to sign in`
                      : "none"}
                  {s.must_change_password && " · temporary password"}
                </p>
                {manage && (
                  <div className="mt-3 flex flex-wrap gap-1">
                    <Button size="sm" variant="ghost" onClick={() => open(s)}>
                      <Pencil /> Edit
                    </Button>
                    {!s.user_id && s.status !== "revoked" && (
                      <Button size="sm" variant="ghost" onClick={() => setLoginFor(s)}>
                        <UserPlus /> Create login
                      </Button>
                    )}
                    {s.user_id && s.login_created_here && (
                      <Button size="sm" variant="ghost" onClick={() => reset(s)}>
                        <KeyRound /> Reset password
                      </Button>
                    )}
                    {s.status === "active" && (
                      <Button size="sm" variant="ghost" onClick={() => setStatus(s, "inactive")}>
                        Mark inactive
                      </Button>
                    )}
                    {(s.status === "inactive" || s.status === "revoked") && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setStatus(s, s.user_id ? "active" : "invited")}
                      >
                        Restore
                      </Button>
                    )}
                    {s.status !== "revoked" && (
                      <Button size="sm" variant="ghost" disabled={busyId === s.id} onClick={() => setStatus(s, "revoked")}>
                        <UserX /> Remove access
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      disabled={busyId === s.id}
                      onClick={() => setDeleteTarget(s)}
                    >
                      <Trash2 /> Delete
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing ? `Edit ${editing.full_name}` : "Add staff"}</DialogTitle>
            <DialogDescription>
              If you add their email, they get access as soon as they sign in with it (Google or
              email).
            </DialogDescription>
          </DialogHeader>
          {form && (
            <form id="staff-form" onSubmit={save} className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  ["full_name", "Full name *", 120],
                  ["job_title", "Job title", 80],
                  ["email", "Email (for their login)", 255],
                  ["phone", "Phone", 20],
                  ["employee_code", "Employee code", 30],
                ] as const
              ).map(([k, label, max]) => (
                <div key={k} className="grid gap-1.5">
                  <Label htmlFor={`st-${k}`}>{label}</Label>
                  <Input
                    id={`st-${k}`}
                    maxLength={max}
                    value={form[k]}
                    onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                  />
                </div>
              ))}
              <div className="grid gap-1.5">
                <Label htmlFor="st-joined">Joined on</Label>
                <Input
                  id="st-joined"
                  type="date"
                  value={form.joined_on}
                  onChange={(e) => setForm({ ...form, joined_on: e.target.value })}
                />
              </div>
              <SimpleSelect
                id="st-branch"
                label="Branch"
                value={form.branch_id}
                onChange={(v) => setForm({ ...form, branch_id: v })}
                options={
                  myBranchId && !perms.all
                    ? opts(
                        r.branches.filter((b) => b.id === myBranchId),
                        "Whole business",
                      )
                    : opts(r.branches, "Whole business")
                }
              />
              <SimpleSelect
                id="st-dept"
                label="Department"
                value={form.department_id}
                onChange={(v) => setForm({ ...form, department_id: v })}
                options={opts(
                  r.departments.filter(
                    (d) =>
                      form.branch_id === NONE || !d.branch_id || d.branch_id === form.branch_id,
                  ),
                  "None",
                )}
              />
              <SimpleSelect
                id="st-role"
                label="Role"
                value={form.role_id}
                onChange={(v) => setForm({ ...form, role_id: v })}
                options={opts(
                  r.roles.filter((x) => canAssignRole(perms, x.permissions)),
                  "No role (self-service only)",
                )}
              />
              <SimpleSelect
                id="st-shift"
                label="Shift"
                value={form.shift_id}
                onChange={(v) => setForm({ ...form, shift_id: v })}
                options={opts(
                  r.shifts.filter((x) => x.is_active),
                  "No shift",
                )}
              />
              <div className="grid gap-1.5">
                <Label htmlFor="st-designation">Designation (shown to customers)</Label>
                <Input
                  id="st-designation"
                  list="designation-list"
                  maxLength={80}
                  value={form.designation}
                  placeholder="e.g. Branch Manager"
                  onChange={(e) => setForm({ ...form, designation: e.target.value })}
                />
                <datalist id="designation-list">
                  {[
                    ...new Set([
                      ...DESIGNATIONS,
                      ...staff.map((x) => x.designation).filter(Boolean),
                    ]),
                  ].map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="st-display">Name shown to customers</Label>
                <Input
                  id="st-display"
                  maxLength={80}
                  value={form.display_name}
                  placeholder={form.full_name || "Same as full name"}
                  onChange={(e) => setForm({ ...form, display_name: e.target.value })}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="st-team">Team</Label>
                <Input
                  id="st-team"
                  maxLength={80}
                  value={form.team_name}
                  onChange={(e) => setForm({ ...form, team_name: e.target.value })}
                />
              </div>
              <SimpleSelect
                id="st-manager"
                label="Reports to"
                value={form.reports_to}
                onChange={(v) => setForm({ ...form, reports_to: v })}
                options={opts(
                  staff
                    .filter((x) => x.id !== editing?.id && x.status !== "revoked")
                    .map((x) => ({ id: x.id, name: x.full_name })),
                  "No one",
                )}
              />
              <div className="grid gap-2 sm:col-span-2 rounded-xl border border-border p-3">
                <MediaUploader
                  businessId={businessId}
                  category="profile"
                  label="Staff photo (optional)"
                  value={form.photo_url || ""}
                  onUploaded={(a) =>
                    setForm((current) => (current ? { ...current, photo_url: a.url } : current))
                  }
                  onClear={() => setForm({ ...form, photo_url: "", show_photo: false })}
                />
                <label className="flex items-center justify-between gap-3 text-sm">
                  Show photo on their customer appreciation page (only with their agreement)
                  <Switch
                    checked={form.show_photo}
                    disabled={!form.photo_url}
                    onCheckedChange={(c) => setForm({ ...form, show_photo: c })}
                    aria-label="Show photo to customers"
                  />
                </label>
              </div>
            </form>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setForm(null)}>
              Cancel
            </Button>
            <Button type="submit" form="staff-form" variant="hero" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />} Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {loginFor && (
        <CreateLoginDialog
          staff={loginFor}
          onClose={() => setLoginFor(null)}
          onCreated={(res) => {
            setLoginFor(null);
            refresh();
            if (res) setSecret(res);
          }}
        />
      )}

      <Dialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {deleteTarget?.full_name} permanently?</DialogTitle>
            <DialogDescription>
              This removes the staff profile from your list and frees their email, employee code, and plan seat. Their personal login account and customer reviews are kept. Use &ldquo;Remove access&rdquo; instead if you want to keep attendance or payroll history.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button
              variant="destructive"
              disabled={!deleteTarget || busyId === deleteTarget.id}
              onClick={() => deleteTarget && void deleteStaff(deleteTarget)}
            >
              {busyId === deleteTarget?.id && <Loader2 className="animate-spin" />} Delete staff
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!secret} onOpenChange={(o) => !o && setSecret(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Login for {secret?.name}</DialogTitle>
            <DialogDescription>
              Share this privately. It is shown only once — the app does not keep the password. They
              must choose their own at first sign-in (valid 7 days).
            </DialogDescription>
          </DialogHeader>
          {secret && (
            <div className="space-y-3">
              {secret.emailSent ? (
                <p className="rounded-lg bg-success/10 px-3 py-2 text-xs text-foreground">
                  Login details emailed to {secret.login}
                  {secret.emailProvider ? ` via ${secret.emailProvider.toUpperCase()}` : ""}
                  {secret.fallbackUsed ? " (automatic fallback)" : ""}.
                </p>
              ) : secret.emailError ? (
                <p className="rounded-lg bg-warning/15 px-3 py-2 text-xs text-foreground">
                  {secret.emailError}
                </p>
              ) : null}
              <div className="grid min-w-0 gap-2 rounded-xl border border-border p-4 font-mono text-sm break-all">
                <p>Login: {secret.login}</p>
                <p>Temporary password: {secret.password}</p>
                <Button
                  variant="glass"
                  size="sm"
                  className="justify-self-start font-sans"
                  onClick={() => {
                    if (!navigator.clipboard?.writeText) { toast.error("Could not copy"); return; }
                    void navigator.clipboard.writeText(
                      `Login: ${secret.login}\nTemporary password: ${secret.password}\nSign in at ${invitationOrigin()}/auth`,
                    ).then(
                      () => toast.success("Copied"),
                      () => toast.error("Could not copy"),
                    );
                  }}
                >
                  <Copy /> Copy
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CreateLoginDialog({
  staff,
  onClose,
  onCreated,
}: {
  staff: Staff;
  onClose: () => void;
  onCreated: (
    s: {
      name: string;
      login: string;
      password: string;
      emailSent?: boolean | undefined;
      emailError?: string | null | undefined;
      emailProvider?: string | null | undefined;
      fallbackUsed?: boolean | undefined;
    } | null,
  ) => void;
}) {
  const create = useServerFn(createStaffLogin);
  const [email, setEmail] = useState(staff.email);
  const [mobile, setMobile] = useState(staff.phone);
  const [useMobile, setUseMobile] = useState(!staff.email);
  const [sendMail, setSendMail] = useState(true);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await create({
        data: {
          staffId: staff.id,
          email: useMobile ? "" : email,
          mobile: useMobile ? mobile : "",
          password: "",
          sendEmail: !useMobile && sendMail,
        },
      });
      if (res.password)
        onCreated({
          name: staff.full_name,
          login: res.mobile ? `+${res.mobile}` : res.loginEmail,
          password: res.password,
          emailSent: res.emailSent,
          emailError: res.emailError,
          emailProvider: res.emailProvider,
          fallbackUsed: res.fallbackUsed,
        });
      else {
        toast.success("Linked to their existing account — they keep their own password.");
        onCreated(null);
      }
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create login for {staff.full_name}</DialogTitle>
          <DialogDescription>
            A temporary password is generated and shown to you once.
          </DialogDescription>
        </DialogHeader>
        <form id="login-form" onSubmit={submit} className="grid gap-3">
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant={useMobile ? "ghost" : "secondary"}
              onClick={() => setUseMobile(false)}
            >
              Email
            </Button>
            <Button
              type="button"
              size="sm"
              variant={useMobile ? "secondary" : "ghost"}
              onClick={() => setUseMobile(true)}
            >
              Mobile number
            </Button>
          </div>
          {useMobile ? (
            <div className="grid gap-1.5">
              <Label htmlFor="lg-mobile">Mobile number</Label>
              <Input
                id="lg-mobile"
                inputMode="tel"
                maxLength={20}
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
              />
            </div>
          ) : (
            <div className="grid gap-2">
              <div className="grid gap-1.5">
                <Label htmlFor="lg-email">Email</Label>
                <Input
                  id="lg-email"
                  type="email"
                  maxLength={255}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={sendMail}
                  onChange={(e) => setSendMail(e.target.checked)}
                />
                <Mail className="size-3.5 text-primary" />
                <span>Email login details &amp; temporary password</span>
              </label>
            </div>
          )}
        </form>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="login-form" variant="hero" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />} Create login
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
