import { EntityIdBadge } from "@/components/ids/RecordIdBadge";
import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowLeft,
  Building2,
  Copy,
  Handshake,
  Loader2,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SectionCard, Stat } from "@/components/manage/shared";
import { StatusBadge } from "@/components/ops/common";
import { ResellerPortalPanel } from "@/components/reseller/ResellerPortalPanel";
import { supabase } from "@/integrations/supabase/client";
import { usePlatformAccess, useSession } from "@/hooks/use-auth";
import { errorMessage } from "@/lib/db";
import { canInviteRole, type OrgRole } from "@/lib/access-control";
import { invitationOrigin } from "@/lib/public-origin";

export const Route = createFileRoute("/_authenticated/organizations_/$orgId")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Organization dashboard — ReviewGeniePro" },
      {
        name: "description",
        content:
          "Client businesses, team members, departments and policies for your agency or enterprise.",
      },
      { property: "og:title", content: "Organization dashboard — ReviewGeniePro" },
      {
        property: "og:description",
        content:
          "Client businesses, team members, departments and policies for your agency or enterprise.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: OrgPage,
});

const sel = "h-9 rounded-md border border-input bg-background px-2 text-sm";

function OrgPage() {
  const { orgId } = Route.useParams();
  const qc = useQueryClient();
  const { user } = useSession();
  const { data: platformAccess } = usePlatformAccess(user?.id);
  const canManageResellerPlatform = !!(platformAccess?.master || platformAccess?.permissions.includes("businesses.manage"));
  const q = useQuery({
    queryKey: ["org", orgId],
    queryFn: async () => {
      const [org, role, portfolio, members, depts, policies, catalogue] = await Promise.all([
        supabase
          .from("business_groups")
          .select("id, public_id, name, kind, status")
          .eq("id", orgId)
          .maybeSingle(),
        supabase.rpc("org_role", { _group_id: orgId }),
        supabase.rpc("org_portfolio", { _group_id: orgId }),
        supabase
          .from("organization_members")
          .select("id, email, role, status, department_id, business_ids")
          .eq("group_id", orgId)
          .neq("status", "removed")
          .order("created_at"),
        supabase
          .from("organization_departments")
          .select("id, name, region")
          .eq("group_id", orgId)
          .is("deleted_at", null)
          .order("name"),
        supabase
          .from("organization_permissions")
          .select("id, key, mode, set_by_org")
          .eq("group_id", orgId),
        supabase
          .from("access_permissions")
          .select("key, label, category")
          .order("category")
          .order("position"),
      ]);
      if (org.error) throw org.error;
      if (role.error) throw role.error;
      if (portfolio.error) throw portfolio.error;
      if (members.error) throw members.error;
      if (depts.error) throw depts.error;
      if (policies.error) throw policies.error;
      if (catalogue.error) throw catalogue.error;
      return {
        org: org.data,
        role: (role.data ?? null) as OrgRole | null,
        portfolio: portfolio.data ?? [],
        members: members.data ?? [],
        depts: depts.data ?? [],
        policies: policies.data ?? [],
        catalogue: catalogue.data ?? [],
      };
    },
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["org", orgId] });
  const [bid, setBid] = useState("");
  const [access, setAccess] = useState("manage");
  const [dept, setDept] = useState("");
  const [inv, setInv] = useState({ email: "", role: "staff", dept: "" });
  const [newDept, setNewDept] = useState({ name: "", region: "" });
  const [policyKey, setPolicyKey] = useState("");
  const [code, setCode] = useState<string | null>(null);
  if (q.isLoading)
    return (
      <div className="min-h-screen">
        <AppHeader />
        <Loader2 className="m-8 animate-spin" />
      </div>
    );
  if (q.error || !q.data?.org)
    return (
      <div className="min-h-screen">
        <AppHeader />
        <div className="m-8 space-y-2">
          <p className="text-sm text-destructive">
            {q.error ? errorMessage(q.error) : "Organization not found or you don't have access."}
          </p>
          {q.error && (
            <Button size="sm" variant="outline" onClick={() => void q.refetch()}>
              Retry
            </Button>
          )}
        </div>
      </div>
    );
  const { org, role, portfolio, members, depts, policies, catalogue } = q.data;
  const admin = role === "owner" || role === "admin";
  const resellerAdmin = admin || canManageResellerPlatform;
  const run = async (
    p: PromiseLike<{ error: { message: string } | null }>,
    ok: string,
  ): Promise<boolean> => {
    try {
      const { error } = await p;
      if (error) {
        toast.error(error.message);
        return false;
      }
      toast.success(ok);
      await refresh();
      return true;
    } catch (e) {
      toast.error(errorMessage(e));
      return false;
    }
  };
  const active = portfolio.filter((b) => b.link_status === "active");
  return (
    <div className="min-h-screen">
      <AppHeader />
      <main className="mx-auto grid max-w-6xl gap-4 px-4 py-8">
        <Link
          to="/organizations"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" /> Agencies & enterprises
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-3xl font-bold">{org.name}</h1>
            <div className="my-1">
              <EntityIdBadge
                type={
                  org.kind === "enterprise"
                    ? "enterprise"
                    : org.kind === "agency"
                      ? "agency"
                      : "group"
                }
                entityKey={org.id}
              />
            </div>
            <p className="font-mono text-sm text-muted-foreground">
              {org.public_id} · <span className="capitalize">{org.kind}</span> · your role:{" "}
              <span className="capitalize">{role ?? "viewer"}</span>
            </p>
          </div>
          {org.status !== "active" && (
            <Badge variant="destructive">{org.status} by the platform</Badge>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat
            label="Client businesses"
            value={active.length}
            hint={`${portfolio.filter((b) => b.link_status === "pending").length} waiting for owner approval`}
          />
          <Stat
            label="Feedback (30 days)"
            value={active.reduce((s, b) => s + (b.feedback_30d ?? 0), 0)}
          />
          <Stat
            label="AI review drafts (30 days)"
            value={active.reduce((s, b) => s + (b.drafts_30d ?? 0), 0)}
          />
          <Stat label="People" value={members.length} />
        </div>

        <Tabs defaultValue="businesses" className="grid gap-4">
          <div className="overflow-x-auto pb-1">
            <TabsList className="min-w-full sm:min-w-0">
              <TabsTrigger value="businesses">
                <Building2 className="size-3.5" /> Businesses ({portfolio.length})
              </TabsTrigger>
              <TabsTrigger value="team">
                <Users className="size-3.5" /> People &amp;{" "}
                {org.kind === "enterprise" ? "Departments" : "Teams"} ({members.length})
              </TabsTrigger>
              <TabsTrigger value="ai">
                <Sparkles className="size-3.5" /> AI providers
              </TabsTrigger>
              <TabsTrigger value="reseller">
                <Handshake className="size-3.5" /> Reseller &amp; White-Label
              </TabsTrigger>
              {admin && (
                <TabsTrigger value="policies">
                  <ShieldCheck className="size-3.5" /> Policies &amp; Referral
                </TabsTrigger>
              )}
            </TabsList>
          </div>
          <TabsContent value="reseller">
            <ResellerPortalPanel groupId={orgId} isAdmin={resellerAdmin} />
          </TabsContent>
          <TabsContent value="ai">
            <SectionCard title="AI providers">
              <div className="divide-y divide-border">
                {active
                  .filter((business) => business.access_level === "manage")
                  .map((business) => (
                    <div
                      key={business.business_id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3"
                    >
                      <span className="min-w-0 truncate font-medium">{business.name}</span>
                      <Button variant="outline" size="sm" asChild>
                        <Link
                          to="/manage/$businessId"
                          params={{ businessId: business.business_id }}
                          search={{ tab: "aiconfig" }}
                        >
                          AI keys & models
                        </Link>
                      </Button>
                    </div>
                  ))}
              </div>
              {!active.some((business) => business.access_level === "manage") && (
                <p className="text-sm text-muted-foreground">
                  No businesses with AI management access.
                </p>
              )}
            </SectionCard>
          </TabsContent>
          <TabsContent value="businesses">
            <SectionCard
              title="Businesses"
              description={
                org.kind === "agency"
                  ? "Add a client by their QR / link code (BIZ-…), shown on their Public links tab. The business owner must approve before you can see or manage anything."
                  : "Add each location by its QR / link code (BIZ-…). Locations you own directly are added at once."
              }
            >
              {admin && (
                <div className="mb-3 flex flex-wrap gap-2">
                  <Input
                    aria-label="QR / link code"
                    placeholder="BIZ-XXXXXXXX"
                    className="w-44"
                    value={bid}
                    onChange={(e) => setBid(e.target.value.toUpperCase())}
                  />
                  <select
                    aria-label="Access"
                    className={sel}
                    value={access}
                    onChange={(e) => setAccess(e.target.value)}
                  >
                    <option value="manage">Can manage</option>
                    <option value="view">View reports only</option>
                  </select>
                  {depts.length > 0 && (
                    <select
                      aria-label="Department"
                      className={sel}
                      value={dept}
                      onChange={(e) => setDept(e.target.value)}
                    >
                      <option value="">No department</option>
                      {depts.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <Button
                    variant="hero"
                    disabled={!/^BIZ-[A-Z0-9]{8}$/.test(bid)}
                    onClick={() =>
                      void Promise.resolve(
                        supabase.rpc("org_request_client", {
                          _group_id: orgId,
                          _bid: bid,
                          _access: access,
                          ...(dept ? { _department_id: dept } : {}),
                        }),
                      )
                        .then(({ data, error }) => {
                          if (error) toast.error(error.message);
                          else {
                            toast.success(
                              data === "active" ? "Added" : "Request sent to the business owner",
                            );
                            setBid("");
                            void refresh();
                          }
                        })
                        .catch((e) => toast.error(errorMessage(e)))
                    }
                  >
                    <Plus /> Add
                  </Button>
                </div>
              )}
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] tabular-nums text-sm">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="py-1">Business</th>
                      <th>Status</th>
                      <th>Access</th>
                      <th>Plan</th>
                      <th>Feedback 30d</th>
                      <th>Avg rating</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {portfolio.map((b) => (
                      <tr key={b.business_id} className="border-t border-border">
                        <td className="py-1.5">
                          {b.link_status === "active" && b.access_level === "manage" ? (
                            <Link
                              to="/manage/$businessId"
                              params={{ businessId: b.business_id }}
                              className="font-medium text-primary"
                            >
                              {b.name}
                            </Link>
                          ) : (
                            <span className="font-medium">{b.name}</span>
                          )}{" "}
                          <span className="font-mono text-xs text-muted-foreground">{b.bid}</span>
                        </td>
                        <td>
                          <StatusBadge
                            value={
                              b.link_status === "active"
                                ? "active"
                                : b.link_status === "pending"
                                  ? "pending"
                                  : "inactive"
                            }
                            label={b.link_status}
                          />
                        </td>
                        <td>{b.access_level}</td>
                        <td>{b.plan_id}</td>
                        <td>{b.feedback_30d ?? "—"}</td>
                        <td>{b.avg_rating ?? "—"}</td>
                        <td className="text-right">
                          {admin && b.link_status !== "revoked" && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                if (confirm("Remove this business from the organization?"))
                                  void run(
                                    supabase.rpc("org_revoke_client", {
                                      _group_id: orgId,
                                      _business_id: b.business_id,
                                    }),
                                    "Removed",
                                  );
                              }}
                            >
                              Remove
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          </TabsContent>
          <TabsContent value="team">
            <div className="grid gap-4 lg:grid-cols-2">
              <SectionCard
                title="People"
                description="Owner and admins manage everything; managers see their department or assigned businesses; staff see reports."
              >
                {admin && (
                  <div className="mb-3 flex flex-wrap gap-2">
                    <Input
                      aria-label="Email"
                      type="email"
                      placeholder="email@company.com"
                      className="w-52"
                      value={inv.email}
                      onChange={(e) => setInv({ ...inv, email: e.target.value })}
                    />
                    <select
                      aria-label="Role"
                      className={sel}
                      value={inv.role}
                      onChange={(e) => setInv({ ...inv, role: e.target.value })}
                    >
                      {(["admin", "manager", "staff"] as OrgRole[])
                        .filter((r) => canInviteRole(role, r))
                        .map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                    </select>
                    {depts.length > 0 && (
                      <select
                        aria-label="Department"
                        className={sel}
                        value={inv.dept}
                        onChange={(e) => setInv({ ...inv, dept: e.target.value })}
                      >
                        <option value="">All departments</option>
                        {depts.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                    )}
                    <Button
                      variant="glass"
                      disabled={!inv.email.includes("@")}
                      onClick={() =>
                        void run(
                          supabase.rpc("org_invite_member", {
                            _group_id: orgId,
                            _email: inv.email,
                            _role: inv.role,
                            ...(inv.dept ? { _department_id: inv.dept } : {}),
                          }),
                          "Saved — they get access after signing in with this email",
                        ).then((ok) => {
                          if (ok) setInv({ email: "", role: "staff", dept: "" });
                        })
                      }
                    >
                      Invite
                    </Button>
                  </div>
                )}
                <ul className="grid gap-1 text-sm">
                  {members.map((m) => (
                    <li
                      key={m.id}
                      className="flex items-center justify-between gap-2 border-t border-border py-1"
                    >
                      <span className="min-w-0 truncate">
                        {m.email}{" "}
                        {m.status === "invited" && (
                          <span className="text-xs text-muted-foreground">(invited)</span>
                        )}
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        <span className="text-xs capitalize text-muted-foreground">
                          {m.role}
                          {m.department_id
                            ? ` · ${depts.find((d) => d.id === m.department_id)?.name ?? ""}`
                            : ""}
                        </span>
                        {admin &&
                          m.role !== "owner" &&
                          (role === "owner" || m.role !== "admin") && (
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label={`Remove ${m.email}`}
                              onClick={() =>
                                void run(
                                  supabase.rpc("org_remove_member", { _member_id: m.id }),
                                  "Removed",
                                )
                              }
                            >
                              <Trash2 />
                            </Button>
                          )}
                      </span>
                    </li>
                  ))}
                </ul>
              </SectionCard>

              <SectionCard title={org.kind === "enterprise" ? "Departments & regions" : "Teams"}>
                {admin && (
                  <div className="mb-3 flex flex-wrap gap-2">
                    <Input
                      aria-label="Department name"
                      placeholder="Name"
                      className="w-40"
                      value={newDept.name}
                      onChange={(e) => setNewDept({ ...newDept, name: e.target.value })}
                    />
                    <Input
                      aria-label="Region"
                      placeholder="Region (optional)"
                      className="w-36"
                      value={newDept.region}
                      onChange={(e) => setNewDept({ ...newDept, region: e.target.value })}
                    />
                    <Button
                      variant="glass"
                      disabled={!newDept.name.trim()}
                      onClick={() =>
                        void run(
                          supabase.from("organization_departments").insert({
                            group_id: orgId,
                            name: newDept.name.trim(),
                            region: newDept.region.trim(),
                          }),
                          "Added",
                        ).then((ok) => {
                          if (ok) setNewDept({ name: "", region: "" });
                        })
                      }
                    >
                      Add
                    </Button>
                  </div>
                )}
                <ul className="grid gap-1 text-sm">
                  {depts.map((d) => (
                    <li key={d.id} className="flex justify-between border-t border-border py-1">
                      <span>{d.name}</span>
                      <span className="text-xs text-muted-foreground">{d.region}</span>
                    </li>
                  ))}
                  {!depts.length && <li className="text-muted-foreground">None yet.</li>}
                </ul>
              </SectionCard>
            </div>
          </TabsContent>
          {admin && (
            <TabsContent value="policies">
              {admin && (
                <SectionCard
                  title="Organization policy"
                  description="Switch tools off for every business in this organization. You can only turn things off here; the platform admin decides what's available."
                >
                  <div className="mb-3 flex flex-wrap gap-2">
                    <select
                      aria-label="Tool"
                      className={sel}
                      value={policyKey}
                      onChange={(e) => setPolicyKey(e.target.value)}
                    >
                      <option value="">Choose a tool…</option>
                      {catalogue
                        .filter((c) => !policies.some((p) => p.set_by_org && p.key === c.key))
                        .map((c) => (
                          <option key={c.key} value={c.key}>
                            {c.label}
                          </option>
                        ))}
                    </select>
                    <Button
                      variant="glass"
                      disabled={!policyKey}
                      onClick={() =>
                        void run(
                          supabase.from("organization_permissions").insert({
                            group_id: orgId,
                            key: policyKey,
                            mode: "disable",
                            set_by_org: true,
                          }),
                          "Switched off for all businesses",
                        ).then((ok) => {
                          if (ok) setPolicyKey("");
                        })
                      }
                    >
                      Switch off
                    </Button>
                  </div>
                  <ul className="grid gap-1 text-sm">
                    {policies.map((p) => (
                      <li
                        key={p.id}
                        className="flex items-center justify-between border-t border-border py-1"
                      >
                        <span className="min-w-0">
                          {catalogue.find((c) => c.key === p.key)?.label ?? p.key} —{" "}
                          {p.mode === "restrict"
                            ? "locked by platform"
                            : p.mode === "enable"
                              ? "on (platform)"
                              : "off"}
                        </span>
                        {p.set_by_org && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              void run(
                                supabase.from("organization_permissions").delete().eq("id", p.id),
                                "Switched back on",
                              )
                            }
                          >
                            Undo
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        void supabase
                          .rpc("my_org_referral_code", { _group_id: orgId })
                          .then(({ data, error }) => {
                            if (error) toast.error(error.message);
                            else setCode(String(data));
                          })
                      }
                    >
                      Show our referral link
                    </Button>
                    {code && (
                      <>
                        <Input
                          readOnly
                          aria-label="Referral link"
                          className="w-full min-w-0 flex-1 text-xs sm:max-w-80"
                          value={`${invitationOrigin()}/?ref=${code}`}
                        />
                        <Button
                          size="icon"
                          variant="glass"
                          aria-label="Copy"
                          onClick={() =>
                            void navigator.clipboard
                              .writeText(`${invitationOrigin()}/?ref=${code}`)
                              .then(
                                () => toast.success("Copied"),
                                () => toast.error("Couldn't copy"),
                              )
                          }
                        >
                          <Copy />
                        </Button>
                      </>
                    )}
                  </div>
                </SectionCard>
              )}
            </TabsContent>
          )}
        </Tabs>
      </main>
    </div>
  );
}
