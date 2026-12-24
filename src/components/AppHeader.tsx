import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dashboardHome } from "@/lib/dashboard-home";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { Briefcase, Cable, LogOut, Shield, Store, UserCog } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Brand } from "@/components/Brand";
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
      <header className="border-b border-border bg-card/95 backdrop-blur-xl">
        <div className="mx-auto flex min-h-16 max-w-[1440px] flex-wrap items-center justify-between gap-2 px-3 py-2 sm:h-16 sm:flex-nowrap sm:gap-4 sm:px-6 sm:py-0">
          <div className="flex items-center gap-3">
            <Brand small home={home} />
            <span className="hidden h-5 w-px bg-border sm:inline-block" aria-hidden />
            {user && (
              <div className="flex items-center">
                <QuickNav isAdmin={showAdmin} />
              </div>
            )}
          </div>
          <nav aria-label="Workspace switcher" className="flex items-center gap-1 rounded-full border border-border bg-surface-alt p-1">
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="h-8 rounded-full px-3 text-xs sm:text-sm"
            >
              <Link
                to="/dashboard"
                activeProps={{
                  className:
                    "bg-card text-primary font-semibold border border-border shadow-xs",
                }}
              >
                <Store className="size-4" /> <span className="hidden sm:inline">Businesses</span>
              </Link>
            </Button>
            {workplaces.length > 0 && (
              <Button
                asChild
                variant="ghost"
                size="sm"
                className="h-8 rounded-full px-3 text-xs sm:text-sm"
              >
                <Link
                  to="/work"
                  activeProps={{
                    className:
                      "bg-card text-primary font-semibold border border-border shadow-xs",
                  }}
                >
                  <Briefcase className="size-4" /> <span className="hidden sm:inline">My work</span>
                </Link>
              </Button>
            )}
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="h-8 rounded-full px-3 text-xs sm:text-sm"
            >
              <Link
                to="/api-center"
                aria-label="API & Integrations"
                activeProps={{
                  className:
                    "bg-card text-primary font-semibold border border-border shadow-xs",
                }}
                title="API & Integrations"
              >
                <Cable className="size-4" /> <span className="hidden sm:inline">API</span>
              </Link>
            </Button>
            {showAdmin && (
              <Button
                asChild
                variant="ghost"
                size="sm"
                className="h-8 rounded-full px-3 text-xs sm:text-sm"
              >
                <Link
                  to="/admin"
                  activeProps={{
                    className:
                      "bg-card text-primary font-semibold border border-border shadow-xs",
                  }}
                >
                  <Shield className="size-4" /> <span className="hidden sm:inline">Admin</span>
                </Link>
              </Button>
            )}
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="h-8 rounded-full px-3 text-xs sm:text-sm"
            >
              <Link
                to="/account"
                activeProps={{
                  className:
                    "bg-card text-primary font-semibold border border-border shadow-xs",
                }}
              >
                <UserCog className="size-4" /> <span className="hidden sm:inline">Account</span>
              </Link>
            </Button>
          </nav>
          <div className="flex items-center gap-1.5">
            {user && <NotificationBell userId={user.id} />}
            <ThemeToggle showAppearanceLink />
            <InstallApp compact />
            <span className="hidden items-center gap-2 rounded-full border border-border bg-surface-alt py-1 pl-1 pr-3 text-xs text-muted-foreground lg:inline-flex">
              <span className="grid size-6 place-items-center rounded-full bg-primary text-[11px] font-bold uppercase text-primary-foreground">
                {(user?.email ?? "U").slice(0, 1)}
              </span>
              <span className="max-w-36 truncate font-medium text-foreground">
                {account?.mobile && account.login_email.endsWith(".invalid")
                  ? `+${account.mobile}`
                  : isMobileLoginEmail(user?.email ?? "")
                    ? `+${(user?.email ?? "").replace(/^m/, "").split("@")[0]}`
                    : user?.email}
              </span>
            </span>
            <Button variant="outline" size="sm" className="h-8 rounded-lg px-2.5" onClick={signOut}>
              <LogOut className="size-4" /> <span className="hidden sm:inline">Sign out</span>
            </Button>
          </div>
        </div>
      </header>
    </div>
  );
}
