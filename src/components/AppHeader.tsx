import { useEffect, useRef } from "react";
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

  const headerRef = useRef<HTMLDivElement>(null);

  // Keep --app-header-h synced to the rendered header (including banners and wrapped rows).
  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof document === "undefined") return;
    const update = () => {
      document.documentElement.style.setProperty("--app-header-h", `${el.getBoundingClientRect().height}px`);
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      ro.disconnect();
      document.documentElement.style.removeProperty("--app-header-h");
    };
  }, []);

  // Owners with an admin-issued temporary password must set their own before using anything else.
  useEffect(() => {
    if (mustChange && pathname !== "/account") navigate({ to: "/account", replace: true });
  }, [mustChange, pathname, navigate]);

  return (
    <>
      {/* Full-bleed solid notch/status-bar backdrop so mobile PWA overscroll or virtual keyboard never reveals a gap */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-x-0 top-0 z-30 h-[env(safe-area-inset-top,0px)] bg-card"
      />
      <div ref={headerRef} className="sticky top-0 z-30 w-full bg-card pt-[env(safe-area-inset-top,0px)]">
        <ViewAsBanner />
        <AdminAccessBanner />
        <header className="border-b border-border bg-card pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)]">
          <div className="flex min-h-14 w-full flex-wrap items-center justify-between gap-x-2 gap-y-1.5 px-2.5 py-2 sm:min-h-16 sm:px-4 lg:h-16 lg:flex-nowrap lg:gap-2 lg:px-4 lg:py-0 xl:gap-3 xl:px-6">
            <div className="flex min-w-0 items-center gap-1.5 sm:gap-3 lg:gap-3 xl:gap-4">
              <Brand small home={home} />
              {user && (
                <div className="flex shrink-0 items-center">
                  <QuickNav isAdmin={showAdmin} />
                </div>
              )}
            </div>
            <nav
              aria-label="Workspace switcher"
              className="order-3 flex w-full min-w-0 flex-nowrap items-center justify-between gap-0.5 overflow-x-auto overscroll-x-contain rounded-pill border border-border bg-surface-alt p-1 sm:justify-center sm:gap-1 lg:order-none lg:w-auto lg:overflow-visible"
            >
            <Link
              to="/dashboard"
              aria-label="Businesses"
              title="Businesses"
              className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-pill border border-transparent px-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground sm:px-2.5 lg:px-2 xl:px-3"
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
                aria-label="My work"
                title="My work"
                className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-pill border border-transparent px-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground sm:px-2.5 lg:px-2 xl:px-3"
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
              aria-label="Wallet"
              title="Wallet"
              className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-pill border border-transparent px-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground sm:px-2.5 lg:px-2 xl:px-3"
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
              className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-pill border border-transparent px-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground sm:px-2.5 lg:px-2 xl:px-3"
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
                aria-label="Admin"
                title="Admin"
                className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-pill border border-transparent px-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground sm:px-2.5 lg:px-2 xl:px-3"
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
              aria-label="Account"
              title="Account"
              className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-pill border border-transparent px-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground sm:px-2.5 lg:px-2 xl:px-3"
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
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {user && <NotificationBell userId={user.id} />}
            <ThemeToggle showAppearanceLink size="icon" />
            <div className="hidden sm:flex">
              <InstallApp compact />
            </div>
            <span className="hidden items-center gap-2 rounded-pill border border-border bg-surface-alt py-1 pl-1.5 pr-3 text-xs text-muted-foreground 2xl:inline-flex">
              <span className="grid size-6 place-items-center rounded-full bg-primary text-[11px] font-semibold uppercase text-primary-foreground">
                {(user?.email ?? "U").slice(0, 1)}
              </span>
              <span className="max-w-36 truncate font-normal text-foreground">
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
              aria-label="Sign out"
              title="Sign out"
              className="h-9 min-h-9 w-9 rounded-lg px-0 text-xs font-medium sm:w-auto sm:px-3"
              onClick={signOut}
            >
              <LogOut className="size-4" />
              <span className="hidden sm:inline">Sign out</span>
            </Button>
          </div>
        </div>
      </header>
      </div>
    </>
  );
}
