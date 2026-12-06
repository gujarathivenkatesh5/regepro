import { BUSINESS_ID_RE } from "@/lib/business-id";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { AppHeader } from "@/components/AppHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { usePlatformAccess, useSession } from "@/hooks/use-auth";
import { listCredentials } from "@/lib/credentials.functions";
import { CategoriesPanel } from "@/components/api-center/CategoriesPanel";
import { ShortcutsPanel } from "@/components/api-center/ShortcutsPanel";
import { PlaceIdManager } from "@/components/api-center/PlaceIdManager";
import { CredentialsPanel } from "@/components/api-center/CredentialsPanel";
import { HealthPanel } from "@/components/api-center/HealthPanel";
import { OAuthApplications } from "@/components/social/OAuthApplications";
import { OwnerConnections } from "@/components/social/OwnerConnections";
import { IdToolsPanel } from "@/components/api-center/IdToolsPanel";
import type { CenterBusiness, CenterOrg } from "@/components/api-center/shared";

const TABS = ["categories", "shortcuts", "places", "credentials", "health", "tools", "accounts", "oauth"] as const;
type Tab = (typeof TABS)[number];

export const Route = createFileRoute("/_authenticated/api-center")({
  staticData: { sitemap: false },
  validateSearch: z.object({
    tab: z.enum(TABS).optional().catch(undefined),
    business: z.string().regex(BUSINESS_ID_RE).optional().catch(undefined),
  }),
  head: () => ({
    meta: [
      { title: "API & Integrations Center — ReviewGeniePro" },
      { name: "description", content: "Developer shortcuts, Google Place IDs, API credentials and integration health in one place." },
      { property: "og:title", content: "API & Integrations Center — ReviewGeniePro" },
      { property: "og:description", content: "Developer shortcuts, Google Place IDs, API credentials and integration health in one place." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ApiCenterPage,
});

function ApiCenterPage() {
  const { tab, business } = Route.useSearch();
  const navigate = useNavigate({ from: "/api-center" });
  const qc = useQueryClient();
  const { user } = useSession();
  const { data: access } = usePlatformAccess(user?.id);
  const isAdmin = !!access?.master;
  const list = useServerFn(listCredentials);

  const { data: businesses = [] } = useQuery({
    queryKey: ["api-center-businesses", user?.id],
    enabled: !!user,
    queryFn: async (): Promise<CenterBusiness[]> => (await supabase.from("businesses").select("id, name").is("deleted_at", null).is("archived_at", null).neq("account_status", "archived").order("name").limit(500)).data ?? [],
  });
  const { data: orgs = [] } = useQuery({
    queryKey: ["api-center-orgs", user?.id],
    enabled: !!user,
    queryFn: async (): Promise<CenterOrg[]> => {
      const { data } = await supabase.rpc("my_organizations");
      type Row = { id: string; public_id: string; name: string; kind: string; role: string | null };
      return ((data ?? []) as Row[]).filter((o) => o.kind === "agency" || o.kind === "enterprise")
        .map((o) => ({ group_id: o.id, public_id: o.public_id, name: o.name, kind: o.kind, access_level: o.role }));
    },
  });
  const businessId = business ?? businesses[0]?.id ?? null;
  const credKey = ["credentials", businessId];
  const { data: credentials = [] } = useQuery({ queryKey: credKey, enabled: !!user, queryFn: () => list({ data: businessId ? { businessId } : {} }) });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["credentials"] });
  const active: Tab = tab ?? "categories";

  return (
    <div className="min-h-screen bg-background">
      <AppHeader />
      <main className="mx-auto max-w-6xl space-y-4 px-4 py-6">
        <Breadcrumb><BreadcrumbList>
          <BreadcrumbItem><BreadcrumbLink asChild><Link to="/dashboard">Dashboard</Link></BreadcrumbLink></BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem><BreadcrumbPage>API & Integrations</BreadcrumbPage></BreadcrumbItem>
        </BreadcrumbList></Breadcrumb>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">API & Integrations Center</h1>
            <p className="text-sm text-muted-foreground">Developer consoles, Google Place IDs, credentials and connection health.</p>
          </div>
          {businesses.length > 0 && (
            <Select {...(businessId ? { value: businessId } : {})} onValueChange={(v) => navigate({ search: (s) => ({ ...s, business: v }) })}>
              <SelectTrigger className="w-full sm:w-72" aria-label="Business"><SelectValue placeholder="Choose a business" /></SelectTrigger>
              <SelectContent>{businesses.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}</SelectContent>
            </Select>
          )}
        </div>
        <Tabs value={active} onValueChange={(v) => navigate({ search: (s) => ({ ...s, tab: v as Tab }) })}>
          <TabsList className="flex h-auto flex-wrap justify-start">
            <TabsTrigger value="categories">Integrations</TabsTrigger>
            {!isAdmin && <TabsTrigger value="accounts">Connected accounts</TabsTrigger>}
            {isAdmin && <TabsTrigger value="oauth">Developer applications</TabsTrigger>}
            <TabsTrigger value="shortcuts">Developer shortcuts</TabsTrigger>
            <TabsTrigger value="places">Place IDs</TabsTrigger>
            <TabsTrigger value="credentials">API credentials</TabsTrigger>
            <TabsTrigger value="health">Health</TabsTrigger>
            <TabsTrigger value="tools">ID lookup & routes</TabsTrigger>
          </TabsList>
          <TabsContent value="categories"><CategoriesPanel businessId={businessId} credentials={credentials} onChanged={refresh} /></TabsContent>
          {!isAdmin && <TabsContent value="accounts">{businessId ? <OwnerConnections key={businessId} businessId={businessId} /> : <p className="text-sm text-muted-foreground">No business is available for this account.</p>}</TabsContent>}
          {isAdmin && <TabsContent value="oauth"><OAuthApplications /></TabsContent>}
          <TabsContent value="shortcuts"><ShortcutsPanel isAdmin={isAdmin} /></TabsContent>
          {business && businesses.length > 0 && !businesses.some((b) => b.id === business) && (
            <p className="mt-3 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">This business is archived, deleted or not one you manage. Restore it from the Recovery Center to change its settings.</p>
          )}
          <TabsContent value="places">{businessId ? <PlaceIdManager key={businessId} businessId={businessId} /> : <p className="text-sm text-muted-foreground">Place IDs belong to a business. You don't manage any business yet.</p>}</TabsContent>
          <TabsContent value="credentials"><CredentialsPanel businessId={businessId} businesses={businesses} orgs={orgs} isAdmin={isAdmin} credentials={credentials} onChanged={refresh} /></TabsContent>
          <TabsContent value="health"><HealthPanel credentials={credentials} businesses={businesses} orgs={orgs} businessId={businessId} /></TabsContent>
          <TabsContent value="tools"><IdToolsPanel isAdmin={isAdmin} /></TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
