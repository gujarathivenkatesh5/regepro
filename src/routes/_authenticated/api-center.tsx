import { BUSINESS_ID_RE } from "@/lib/business-id";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import {
  Activity,
  AppWindow,
  Bookmark,
  Hash,
  KeyRound,
  Link2,
  MapPin,
  Plug,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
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
import { errorMessage } from "@/lib/db";
import type { CenterBusiness, CenterOrg } from "@/components/api-center/shared";

const TABS = [
  "categories",
  "shortcuts",
  "places",
  "credentials",
  "health",
  "tools",
  "accounts",
  "oauth",
] as const;
type Tab = (typeof TABS)[number];

export const Route = createFileRoute("/_authenticated/api-center")({
  staticData: { sitemap: false },
  validateSearch: z.object({
    tab: z.enum(TABS).optional().catch(undefined),
    business: z.string().regex(BUSINESS_ID_RE).optional().catch(undefined),
    provider: z.string().max(40).optional().catch(undefined),
  }),
  head: () => ({
    meta: [
      { title: "API & Integrations Center — ReviewGeniePro" },
      {
        name: "description",
        content:
          "Developer shortcuts, Google Place IDs, API credentials and integration health in one place.",
      },
      { property: "og:title", content: "API & Integrations Center — ReviewGeniePro" },
      {
        property: "og:description",
        content:
          "Developer shortcuts, Google Place IDs, API credentials and integration health in one place.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ApiCenterPage,
});

function ApiCenterPage() {
  const { tab, business, provider } = Route.useSearch();
  const navigate = useNavigate({ from: "/api-center" });
  const qc = useQueryClient();
  const { user } = useSession();
  const { data: access } = usePlatformAccess(user?.id);
  const isAdmin = !!access?.master;
  const list = useServerFn(listCredentials);

  const { data: businesses = [], error: businessesError, refetch: refetchBusinesses } = useQuery({
    queryKey: ["api-center-businesses", user?.id],
    enabled: !!user,
    queryFn: async (): Promise<CenterBusiness[]> => {
      const { data, error } = await supabase
        .from("businesses")
        .select("id, name")
        .is("deleted_at", null)
        .is("archived_at", null)
        .neq("account_status", "archived")
        .order("name")
        .limit(500);
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: orgs = [], error: orgsError, refetch: refetchOrgs } = useQuery({
    queryKey: ["api-center-orgs", user?.id],
    enabled: !!user,
    queryFn: async (): Promise<CenterOrg[]> => {
      const { data, error } = await supabase.rpc("my_organizations");
      if (error) throw error;
      type Row = { id: string; public_id: string; name: string; kind: string; role: string | null };
      return ((data ?? []) as Row[])
        .filter((o) => o.kind === "agency" || o.kind === "enterprise")
        .map((o) => ({
          group_id: o.id,
          public_id: o.public_id,
          name: o.name,
          kind: o.kind,
          access_level: o.role,
        }));
    },
  });
  // Master Admin opens in separate Platform-wide scope by default (no auto-selection of one business).
  // A single business is scoped only when explicitly selected via `?business=<id>`.
  const PLATFORM_SCOPE = "__platform__";
  const businessId = business ?? (isAdmin ? null : (businesses[0]?.id ?? null));
  const credKey = ["credentials", isAdmin ? "platform" : "owner", businessId];
  const { data: credentials = [], error: credentialsError, refetch: refetchCredentials } = useQuery({
    queryKey: credKey,
    enabled: !!user,
    queryFn: () => list({ data: businessId ? { businessId } : {} }),
  });
  const loadError = businessesError || orgsError || credentialsError;
  const refresh = () => void qc.invalidateQueries({ queryKey: ["credentials"] });
  const rawActive: Tab = tab ?? (isAdmin && !businessId ? "oauth" : "categories");
  const active: Tab = isAdmin && rawActive === "accounts" ? "oauth" : rawActive;

  return (
    <div className="min-h-dvh bg-background">
      <AppHeader />
      <main className="mx-auto max-w-6xl space-y-4 pt-6 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(2.5rem+env(safe-area-inset-bottom,0px))]">
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink asChild>
                <Link to={isAdmin ? "/admin" : "/dashboard"}>
                  {isAdmin ? "Admin Control Tower" : "Dashboard"}
                </Link>
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>
                {isAdmin && !businessId ? "Platform API & Integrations" : "API & Integrations"}
              </BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              {isAdmin && !businessId
                ? "Master Admin — Platform API & Integrations"
                : "API & Integrations Center"}
            </h1>
            <p className="text-sm text-muted-foreground">
              {isAdmin && !businessId
                ? "Platform-wide OAuth applications, global API keys, developer shortcuts, and all-business integration health."
                : "Developer consoles, Google Place IDs, credentials and connection health."}
            </p>
          </div>
          {(isAdmin || businesses.length > 0) && (
            <Select
              value={businessId ?? PLATFORM_SCOPE}
              onValueChange={(v) =>
                navigate({
                  search: (s) => {
                    if (v === PLATFORM_SCOPE) {
                      const { business: _old, ...rest } = s;
                      return rest;
                    }
                    return { ...s, business: v };
                  },
                  replace: true,
                  resetScroll: false,
                })
              }
            >
              <SelectTrigger className="w-full sm:w-80" aria-label="Scope">
                <SelectValue
                  placeholder={isAdmin ? "Platform-wide (Master Admin)" : "Choose a business"}
                />
              </SelectTrigger>
              <SelectContent>
                {isAdmin && (
                  <SelectItem value={PLATFORM_SCOPE}>Platform-wide (Master Admin)</SelectItem>
                )}
                {businesses.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
        <Tabs
          value={active}
          onValueChange={(v) =>
            navigate({
              search: (s) => ({ ...s, tab: v as Tab }),
              replace: true,
              resetScroll: false,
            })
          }
          className="space-y-4"
        >
          {loadError && (
            <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
              <span>{errorMessage(loadError) || "Some API & Integrations data could not be loaded."}</span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  if (businessesError) void refetchBusinesses();
                  if (orgsError) void refetchOrgs();
                  if (credentialsError) void refetchCredentials();
                }}
              >
                Retry
              </Button>
            </div>
          )}
          <div className="overflow-x-auto pb-1">
            <TabsList className="min-w-full sm:min-w-0">
              <TabsTrigger value="categories">
                <Plug className="size-3.5" /> Integrations
              </TabsTrigger>
              {!isAdmin && (
                <TabsTrigger value="accounts">
                  <Link2 className="size-3.5" /> Connected accounts
                </TabsTrigger>
              )}
              {isAdmin && (
                <TabsTrigger value="oauth">
                  <AppWindow className="size-3.5" /> Developer applications
                </TabsTrigger>
              )}
              <TabsTrigger value="shortcuts">
                <Bookmark className="size-3.5" /> Developer shortcuts
              </TabsTrigger>
              <TabsTrigger value="places">
                <MapPin className="size-3.5" /> Place IDs
              </TabsTrigger>
              <TabsTrigger value="credentials">
                <KeyRound className="size-3.5" /> API credentials
              </TabsTrigger>
              <TabsTrigger value="health">
                <Activity className="size-3.5" /> Health
              </TabsTrigger>
              <TabsTrigger value="tools">
                <Hash className="size-3.5" /> ID lookup &amp; routes
              </TabsTrigger>
            </TabsList>
          </div>
          <TabsContent value="categories">
            <CategoriesPanel
              businessId={businessId}
              credentials={credentials}
              isAdmin={isAdmin}
              onChanged={refresh}
            />
          </TabsContent>
          {!isAdmin && (
            <TabsContent value="accounts">
              {businessId ? (
                <OwnerConnections key={businessId} businessId={businessId} />
              ) : (
                <p className="text-sm text-muted-foreground">
                  No business is available for this account.
                </p>
              )}
            </TabsContent>
          )}
          {isAdmin && (
            <TabsContent value="oauth">
              <OAuthApplications />
            </TabsContent>
          )}
          <TabsContent value="shortcuts">
            <ShortcutsPanel isAdmin={isAdmin} />
          </TabsContent>
          {business && businesses.length > 0 && !businesses.some((b) => b.id === business) && (
            <p className="mt-3 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
              This business is archived, deleted or not one you manage. Restore it from the Recovery
              Center to change its settings.
            </p>
          )}
          <TabsContent value="places">
            {businessId ? (
              <PlaceIdManager key={businessId} businessId={businessId} />
            ) : (
              <p className="rounded-md border border-border bg-muted/40 px-3 py-3 text-sm text-muted-foreground">
                {isAdmin
                  ? "Platform-wide mode is active. Select a specific business in the scope picker above only if you want to inspect that business's Place IDs."
                  : "Place IDs belong to a business. You don't manage any business yet."}
              </p>
            )}
          </TabsContent>
          <TabsContent value="credentials">
            <CredentialsPanel
              businessId={businessId}
              businesses={businesses}
              orgs={orgs}
              isAdmin={isAdmin}
              credentials={credentials}
              initialProvider={provider}
              onChanged={refresh}
            />
          </TabsContent>
          <TabsContent value="health">
            <HealthPanel
              credentials={credentials}
              businesses={businesses}
              orgs={orgs}
              businessId={businessId}
            />
          </TabsContent>
          <TabsContent value="tools">
            <IdToolsPanel isAdmin={isAdmin} />
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
