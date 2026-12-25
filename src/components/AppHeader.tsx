import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dashboardHome } from "@/lib/dashboard-home";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { Briefcase, Cable, LogOut, Shield, Store, UserCog, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Brand } from "@/components/Brand";
import { PortalSwitchMenu } from "@/components/PortalSwitchMenu";
import { useOwnerAccount, usePlatformAccess, useSession, useSignOut } from "@/hooks/use-auth";
import { hasAnyAdminAccess } from "@/lib/platform-admin";
import { ViewAsBanner } from "@/components/view-as/ViewAsBanner";
import { AdminAccessBanner } from "@/components/admin-access/AdminAccessBanner";
import { useWorkplaces } from "@/hooks/use-workplaces";
import { isMobileLoginEmail } from "@/lib/account-rules";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { QuickNav } from "@/components/quick-nav/QuickNav";
import { InstallApp } from "@/components/system/InstallApp";

export function AppHeader() {
  const { user } = useSession();
  const { data: access } = usePlatformAccess(user?.id);
  const showAdmin = !!access && hasAnyAdminAccess(access);
  const { data: account } = useOwnerAccount(user?.id);
  const { data: workplaces = [] } = useWorkplaces();
  const mustChange =
    !!account?.must_change_password || (!showAdmin && workplaces.some((w) => w.must_change_password));
  const { data: orgs = [] } = useQuery({
    queryKey: ["my-orgs"],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_organizations");
      if (error) throw error;
      return data ?? [];
    },
  });
  const home = dashboardHome({ master: !!access?.master, hasAdminAccess: showAdmin, orgs });
  const signOut = useSignOut();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  // Owners with an admin-issued temporary password must set their own before using anything else.
  useEffect(() => {
    if (mustChange && pathname !== "/account") navigate({ to: "/account", replace: true });
  }, [mustChange, pathname, navigate]);

  return (
    <div className="sticky top-0 z-30">
      <ViewAsBanner />
      <AdminAccessBanner />
      <header className="border-b border-border bg-card">
        <div className="flex min-h-16 w-full flex-wrap items-center justify-between gap-2 px-4 py-2 lg:h-16 lg:flex-nowrap lg:gap-3 lg:px-5 lg:py-0 xl:gap-4 xl:px-6">
          <div className="flex min-w-0 items-center gap-3 sm:gap-4 lg:gap-5">
            <Brand small home={home} />
            {user && (
              <div className="flex shrink-0 items-center">
                <QuickNav isAdmin={showAdmin} />
              </div>
            )}
          </div>
          <nav
            aria-label="Workspace switcher"
            className="order-3 flex w-full flex-wrap items-center justify-center gap-1 rounded-pill border border-border bg-surface-alt p-1 lg:order-none lg:w-auto lg:flex-nowrap"
          >
            <Link
              to="/dashboard"
              className="inline-flex h-7 items-center gap-1.5 rounded-pill border border-transparent px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground sm:h-8 sm:px-3 xl:px-3.5"
              activeProps={{
                className:
                  "border-border bg-card text-primary hover:text-primary",
              }}
            >
              <Store className="size-4 shrink-0" />
              <span className="hidden sm:inline">Businesses</span>
            </Link>
            {workplaces.length > 0 && (
              <Link
                to="/work"
                className="inline-flex h-7 items-center gap-1.5 rounded-pill border border-transparent px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground sm:h-8 sm:px-3 xl:px-3.5"
                activeProps={{
                  className:
                    "border-border bg-card text-primary hover:text-primary",
                }}
              >
                <Briefcase className="size-4 shrink-0" />
                <span className="hidden sm:inline">My work</span>
              </Link>
            )}
            <Link
              to="/wallet"
              className="inline-flex h-7 items-center gap-1.5 rounded-pill border border-transparent px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground sm:h-8 sm:px-3 xl:px-3.5"
              activeProps={{
                className:
                  "border-border bg-card text-primary hover:text-primary",
              }}
            >
              <Wallet className="size-4 shrink-0" />
              <span className="hidden sm:inline">Wallet</span>
            </Link>
            <Link
              to="/api-center"
              aria-label="API & Integrations"
              title="API & Integrations"
              className="inline-flex h-7 items-center gap-1.5 rounded-pill border border-transparent px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground sm:h-8 sm:px-3 xl:px-3.5"
              activeProps={{
                className:
                  "border-border bg-card text-primary hover:text-primary",
              }}
            >
              <Cable className="size-4 shrink-0" />
              <span className="hidden sm:inline">API</span>
            </Link>
            {showAdmin && (
              <Link
                to="/admin"
                className="inline-flex h-7 items-center gap-1.5 rounded-pill border border-transparent px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground sm:h-8 sm:px-3 xl:px-3.5"
                activeProps={{
                  className:
                    "border-border bg-card text-primary hover:text-primary",
                }}
              >
                <Shield className="size-4 shrink-0" />
                <span className="hidden sm:inline">Admin</span>
              </Link>
            )}
            <Link
              to="/account"
              className="inline-flex h-7 items-center gap-1.5 rounded-pill border border-transparent px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground sm:h-8 sm:px-3 xl:px-3.5"
              activeProps={{
                className:
                  "border-border bg-card text-primary hover:text-primary",
              }}
            >
              <UserCog className="size-4 shrink-0" />
              <span className="hidden sm:inline">Account</span>
            </Link>
            {user && <PortalSwitchMenu />}
          </nav>
          <div className="flex items-center gap-2">
            {user && <NotificationBell userId={user.id} />}
            <ThemeToggle showAppearanceLink />
            <InstallApp compact />
            <span className="hidden items-center gap-2 rounded-pill border border-border bg-surface-alt py-1 pl-1.5 pr-3 text-xs text-muted-foreground xl:inline-flex">
              <span className="grid size-6 place-items-center rounded-full bg-primary text-[11px] font-semibold uppercase text-primary-foreground">
                {(user?.email ?? "U").slice(0, 1)}
              </span>
              <span className="max-w-40 truncate font-normal text-foreground">
                {account?.mobile && account.login_email.endsWith(".invalid")
                  ? `+${account.mobile}`
                  : isMobileLoginEmail(user?.email ?? "")
                    ? `+${(user?.email ?? "").replace(/^m/, "").split("@")[0]}`
                    : user?.email}
              </span>
            </span>
            <Button
              variant="outline"
              size="sm"
              className="h-9 rounded-lg px-3 text-xs font-medium"
              onClick={signOut}
            >
              <LogOut className="size-4" />
              <span className="hidden sm:inline">Sign out</span>
            </Button>
          </div>
        </div>
      </header>
    </div>
  );
}
