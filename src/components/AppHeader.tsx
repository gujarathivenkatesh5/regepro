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
  const mustChange = !!account?.must_change_password || workplaces.some((w) => w.must_change_password);
  const { data: orgs = [] } = useQuery({
    queryKey: ["my-orgs"],
    enabled: !!user,
    queryFn: async () => { const { data, error } = await supabase.rpc("my_organizations"); if (error) throw error; return data ?? []; },
  });
  const home = dashboardHome({ master: !!access?.master, orgs });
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
    <header className="border-b border-border bg-background/80 backdrop-blur">
      <div className="mx-auto flex min-h-16 max-w-6xl flex-wrap items-center justify-between gap-1 px-3 py-2 sm:h-16 sm:flex-nowrap sm:gap-3 sm:px-4 sm:py-0">
        <Brand small home={home} />
        <nav className="flex items-center gap-0 [&>a]:px-2 [&>button]:px-2 sm:gap-1 sm:[&>a]:px-3 sm:[&>button]:px-3">
          {user && <QuickNav isAdmin={!!access?.master} />}
          <Button asChild variant="ghost" size="sm">
            <Link to="/dashboard" activeProps={{ className: "bg-accent" }}>
              <Store /> <span className="hidden sm:inline">My businesses</span>
            </Link>
          </Button>
          {workplaces.length > 0 && (
            <Button asChild variant="ghost" size="sm">
              <Link to="/work" activeProps={{ className: "bg-accent" }}>
                <Briefcase /> <span className="hidden sm:inline">My work</span>
              </Link>
            </Button>
          )}
          <Button asChild variant="ghost" size="sm">
            <Link to="/api-center" activeProps={{ className: "bg-accent" }} title="API & Integrations">
              <Cable /> <span className="hidden xl:inline">API Center</span>
            </Link>
          </Button>
          {showAdmin && (
            <Button asChild variant="ghost" size="sm">
              <Link to="/admin" activeProps={{ className: "bg-accent" }}>
                <Shield /> <span className="hidden sm:inline">Admin</span>
              </Link>
            </Button>
          )}
          <Button asChild variant="ghost" size="sm">
            <Link to="/account" activeProps={{ className: "bg-accent" }}>
              <UserCog /> <span className="hidden sm:inline">Account</span>
            </Link>
          </Button>
          {user && <NotificationBell userId={user.id} />}
          <ThemeToggle showAppearanceLink />
          <InstallApp compact />
          <span className="mx-2 hidden max-w-48 truncate text-xs text-muted-foreground md:inline">
            {account?.mobile && account.login_email.endsWith(".invalid") ? `+${account.mobile}` : isMobileLoginEmail(user?.email ?? "") ? `+${(user?.email ?? "").replace(/^m/, "").split("@")[0]}` : user?.email}
          </span>
          <Button variant="outline" size="sm" onClick={signOut}>
            <LogOut /> <span className="hidden sm:inline">Sign out</span>
          </Button>
        </nav>
      </div>
    </header>
    </div>
  );
}
