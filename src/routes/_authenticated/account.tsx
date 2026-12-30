import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link, useLocation } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowLeft,
  Briefcase,
  Building2,
  Cable,
  CheckCircle2,
  ChevronDown,
  Circle,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogOut,
  Mail,
  Megaphone,
  Network,
  Palette,
  Phone,
  QrCode,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Store,
  UserCheck,
  Wallet,
} from "lucide-react";
import { PortalSwitchMenu } from "@/components/PortalSwitchMenu";
import { hasAnyAdminAccess } from "@/lib/platform-admin";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AppHeader } from "@/components/AppHeader";
import { AppearanceSettings } from "@/components/theme/AppearanceSettings";
import { BrowserPermissionsCard } from "@/components/shared/BrowserPermissionsCard";
import { InstallApp } from "@/components/system/InstallApp";
import { supabase } from "@/integrations/supabase/client";
import { useOwnerAccount, usePlatformAccess, useSession } from "@/hooks/use-auth";
import { useWorkplaces } from "@/hooks/use-workplaces";
import { changeMyPassword, getMyLoginIdentifiers, linkMobileToMyAccount } from "@/lib/account.functions";
import { isMobileLoginEmail, passwordStrongEnough } from "@/lib/account-rules";
import { ALL_COUNTRY_OPTIONS } from "@/lib/world-locale";

export const Route = createFileRoute("/_authenticated/account")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Account, security & appearance — ReviewGeniePro" },
      {
        name: "description",
        content: "Your login details, password, sessions and how the app looks.",
      },
      { property: "og:title", content: "Account, security & appearance — ReviewGeniePro" },
      {
        property: "og:description",
        content: "Your login details, password, sessions and how the app looks.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AccountPage,
});

function initialsFor(name: string, email: string): string {
  const source = (name || email || "U").trim();
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

function AccountPage() {
  const { user } = useSession();
  const { data: account } = useOwnerAccount(user?.id);
  const { data: access } = usePlatformAccess(user?.id);
  const qc = useQueryClient();
  const changePw = useServerFn(changeMyPassword);
  const loadIds = useServerFn(getMyLoginIdentifiers);
  const linkMobileFn = useServerFn(linkMobileToMyAccount);
  const { data: workplaces = [] } = useWorkplaces();
  const { data: loginIds } = useQuery({
    queryKey: ["my-login-identifiers", user?.id],
    enabled: !!user?.id,
    queryFn: () => loadIds(),
  });
  const { data: primaryBiz } = useQuery({
    queryKey: ["account-primary-business", account?.business_id],
    enabled: !!account?.business_id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("businesses")
        .select("id, bid, name")
        .eq("id", account!.business_id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const { hash, searchStr } = useLocation();
  const initialTabFromLocation = () => {
    if (hash === "appearance" || /[?&]tab=appearance\b/.test(searchStr)) return "appearance";
    if (hash === "permissions" || /[?&]tab=permissions\b/.test(searchStr)) return "permissions";
    if (hash === "sessions" || /[?&]tab=sessions\b/.test(searchStr)) return "sessions";
    return "security";
  };
  const [tab, setTab] = useState(initialTabFromLocation);
  useEffect(() => {
    if (hash === "appearance" || /[?&]tab=appearance\b/.test(searchStr)) setTab("appearance");
    else if (hash === "permissions" || /[?&]tab=permissions\b/.test(searchStr)) setTab("permissions");
    else if (hash === "sessions" || /[?&]tab=sessions\b/.test(searchStr)) setTab("sessions");
  }, [hash, searchStr]);
  const [linkCountryIso, setLinkCountryIso] = useState("IN");
  const [linkMobile, setLinkMobile] = useState("");
  const [linkPassword, setLinkPassword] = useState("");
  const [linkingMobile, setLinkingMobile] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [next2, setNext2] = useState("");
  const [showCur, setShowCur] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [busy, setBusy] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const forced = !!account?.must_change_password || workplaces.some((w) => w.must_change_password);
  const loginEmail = loginIds?.loginEmail || account?.login_email || user?.email || "";
  const visibleEmail = !isMobileLoginEmail(loginEmail) ? loginEmail : "";
  const syncedMobile = loginIds?.mobile || account?.mobile || "";
  const displayName =
    account?.full_name ||
    (visibleEmail ? visibleEmail.split("@")[0] : syncedMobile ? `+${syncedMobile}` : "Account");
  const isAdmin = !!access?.master;
  const activeTab = forced ? "security" : tab;
  const linkDialCode = ALL_COUNTRY_OPTIONS.find((c) => c.iso === linkCountryIso)?.dialCode ?? "91";

  async function submitLinkMobile(e: FormEvent) {
    e.preventDefault();
    if (!linkMobile.trim()) {
      toast.error("Enter a mobile number to link.");
      return;
    }
    setLinkingMobile(true);
    try {
      const res = await linkMobileFn({
        data: {
          mobile: linkMobile.trim(),
          dialCode: linkDialCode,
          currentPassword: linkPassword,
        },
      });
      toast.success(`Mobile number +${res.mobile} linked and synced with your account.`);
      setLinkMobile("");
      setLinkPassword("");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["my-login-identifiers"] }),
        qc.invalidateQueries({ queryKey: ["owner-account"] }),
        qc.invalidateQueries({ queryKey: ["workplaces"] }),
      ]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not link mobile number.");
    } finally {
      setLinkingMobile(false);
    }
  }

  const hasLen = next.length >= 8;
  const hasLetter = /[A-Za-z]/.test(next);
  const hasNumber = /\d/.test(next);
  const matches = next.length > 0 && next === next2;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!passwordStrongEnough(next)) {
      toast.error("Use at least 8 characters with a letter and a number.");
      return;
    }
    if (next !== next2) {
      toast.error("The two new passwords don't match.");
      return;
    }
    setBusy(true);
    try {
      await changePw({ data: { currentPassword: current, newPassword: next } });
      // Changing the password ends existing sessions; sign straight back in with the new one.
      if (user?.email) {
        const { error: refreshErr } = await supabase.auth.signInWithPassword({
          email: user.email,
          password: next,
        });
        if (refreshErr) {
          toast.error(
            "Your password was changed, but refreshing your session failed. Please sign in again.",
          );
          return;
        }
      }
      toast.success("Password updated successfully");
      setCurrent("");
      setNext("");
      setNext2("");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["owner-account"] }),
        qc.invalidateQueries({ queryKey: ["workplaces"] }),
      ]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't change the password");
    } finally {
      setBusy(false);
    }
  }

  async function signOutEverywhere() {
    setSigningOut(true);
    try {
      await qc.cancelQueries();
      qc.clear();
      await supabase.auth.signOut({ scope: "global" });
      window.location.replace("/auth");
    } catch {
      setSigningOut(false);
      toast.error("Could not sign out right now. Please try again.");
    }
  }

  function copyValue(value: string, label: string) {
    void navigator.clipboard
      .writeText(value)
      .then(() => toast.success(`${label} copied`))
      .catch(() => toast.error(`Could not copy ${label.toLowerCase()}`));
  }

  return (
    <div className="min-h-dvh bg-background">
      <AppHeader />
      <main className="mx-auto max-w-5xl space-y-6 pt-6 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(2.5rem+env(safe-area-inset-bottom,0px))] sm:px-6">
        {/* Hero Profile Header */}
        <div className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              to={isAdmin ? "/admin" : "/dashboard"}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeft className="size-3.5" />{" "}
              {isAdmin ? "Admin Control Tower" : "Back to dashboard"}
            </Link>
            <div className="flex flex-wrap items-center gap-2">
              {isAdmin && (
                <Badge variant="default" className="gap-1">
                  <ShieldCheck className="size-3" /> Master Admin
                </Badge>
              )}
              {account?.business_id && (
                <Badge variant="secondary" className="gap-1">
                  <Store className="size-3" /> Business Owner
                </Badge>
              )}
              {!isAdmin && !account?.business_id && workplaces.length > 0 && (
                <Badge variant="secondary" className="gap-1">
                  <UserCheck className="size-3" /> Team Member
                </Badge>
              )}
            </div>
          </div>

          <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl border border-primary/25 bg-primary/10 font-display text-xl font-bold text-primary">
                {initialsFor(account?.full_name ?? "", visibleEmail || account?.mobile || "")}
              </div>
              <div className="min-w-0">
                <h1 className="truncate font-display text-2xl font-bold tracking-tight sm:text-3xl">
                  {displayName}
                </h1>
                <p className="mt-0.5 truncate text-sm text-muted-foreground">
                  {visibleEmail || (account?.mobile ? `+${account.mobile}` : "Manage your account, security & theme")}
                </p>
              </div>
            </div>
            {!forced && (
              <div className="flex flex-wrap items-center gap-2">
                <Button asChild variant="outline" size="sm">
                  <Link to="/wallet">
                    <Wallet className="size-4 text-primary" /> Loyalty Wallet
                  </Link>
                </Button>
                {account?.business_id && (
                  <Button asChild variant="outline" size="sm">
                    <Link to="/manage/$businessId" params={{ businessId: account.business_id }}>
                      <Building2 className="size-4" /> Open my business
                    </Link>
                  </Button>
                )}
                <PortalSwitchMenu compact />
              </div>
            )}
          </div>
        </div>

        {/* Forced Password Change Banner */}
        {forced && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-2xl border border-warning/40 bg-warning/10 p-4 text-sm text-foreground"
          >
            <ShieldAlert className="mt-0.5 size-5 shrink-0 text-warning" />
            <div>
              <p className="font-semibold">Temporary password detected</p>
              <p className="mt-0.5 text-muted-foreground">
                Please set a new personal password below before continuing to your workspace.
              </p>
            </div>
          </div>
        )}

        {/* Tabbed Settings Workspace */}
        <Tabs value={activeTab} onValueChange={setTab} className="space-y-4">
          {!forced && (
            <TabsList className="flex h-auto w-full max-w-full justify-start gap-1 overflow-x-auto rounded-xl border border-border bg-card p-1.5 sm:inline-flex sm:w-auto">
              <TabsTrigger
                value="security"
                className="gap-1.5 rounded-lg px-3 py-2 text-xs font-medium data-[state=active]:bg-primary data-[state=active]:text-primary-foreground sm:px-3.5 sm:text-sm"
              >
                <KeyRound className="size-3.5 shrink-0" /> Profile &amp; Security
              </TabsTrigger>
              <TabsTrigger
                value="appearance"
                className="gap-1.5 rounded-lg px-3 py-2 text-xs font-medium data-[state=active]:bg-primary data-[state=active]:text-primary-foreground sm:px-3.5 sm:text-sm"
              >
                <Palette className="size-3.5 shrink-0" /> Appearance
              </TabsTrigger>
              <TabsTrigger
                value="permissions"
                className="gap-1.5 rounded-lg px-3 py-2 text-xs font-medium data-[state=active]:bg-primary data-[state=active]:text-primary-foreground sm:px-3.5 sm:text-sm"
              >
                <Shield className="size-3.5 shrink-0" /> Device &amp; Alerts
              </TabsTrigger>
              <TabsTrigger
                value="sessions"
                className="gap-1.5 rounded-lg px-3 py-2 text-xs font-medium data-[state=active]:bg-primary data-[state=active]:text-primary-foreground sm:px-3.5 sm:text-sm"
              >
                <ShieldCheck className="size-3.5 shrink-0" /> <span className="sm:hidden">Wallets &amp; Sessions</span><span className="hidden sm:inline">Wallets, Workspaces &amp; Sessions</span>
              </TabsTrigger>
            </TabsList>
          )}

          {/* TAB 1: PROFILE & SECURITY */}
          <TabsContent value="security" className="mt-0 grid gap-5 lg:grid-cols-5">
            <Card className="border-border shadow-sm lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-base">Login details</CardTitle>
                <CardDescription>
                  Verified sign-in identifiers attached to your account.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                {account?.full_name && (
                  <DetailRow label="Full name" value={account.full_name} />
                )}
                {visibleEmail && (
                  <DetailRow
                    label="Login email"
                    value={visibleEmail}
                    icon={<Mail className="size-3.5 text-muted-foreground" />}
                    onCopy={() => copyValue(visibleEmail, "Email")}
                  />
                )}
                {syncedMobile && (
                  <DetailRow
                    label="Login mobile (synced)"
                    value={`+${syncedMobile}`}
                    icon={<Phone className="size-3.5 text-muted-foreground" />}
                    onCopy={() => copyValue(`+${syncedMobile}`, "Mobile number")}
                  />
                )}
                {loginIds && !loginIds.isMobileOnlyEmail && (
                  <form
                    onSubmit={(e) => void submitLinkMobile(e)}
                    className="space-y-2.5 rounded-xl border border-border/80 bg-muted/30 p-3"
                  >
                    <p className="text-xs font-semibold text-foreground">
                      {syncedMobile ? "Update linked mobile number" : "Link a mobile number"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Sign in with either your email or mobile number using the same account and password.
                    </p>
                    <div className="grid grid-cols-[minmax(0,7.25rem)_minmax(0,1fr)] items-center gap-2">
                      <div className="relative">
                        <select
                          aria-label="Country dial code"
                          className="h-9 w-full appearance-none rounded-lg border border-input bg-background py-0 pl-2.5 pr-7 text-base leading-normal text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 md:text-xs"
                          value={linkCountryIso}
                          onChange={(e) => setLinkCountryIso(e.target.value)}
                        >
                          {ALL_COUNTRY_OPTIONS.map((c) => (
                            <option key={c.iso} value={c.iso}>
                              {c.iso} (+{c.dialCode})
                            </option>
                          ))}
                        </select>
                        <ChevronDown
                          className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                          aria-hidden
                        />
                      </div>
                      <Input
                        type="tel"
                        inputMode="tel"
                        placeholder={linkCountryIso === "IN" ? "98765 43210" : "Phone number"}
                        value={linkMobile}
                        onChange={(e) => setLinkMobile(e.target.value)}
                        className="h-9 py-0 leading-normal"
                      />
                    </div>
                    {loginIds.requiresPasswordConfirm && (
                      <Input
                        type="password"
                        autoComplete="current-password"
                        placeholder="Current password to confirm"
                        value={linkPassword}
                        onChange={(e) => setLinkPassword(e.target.value)}
                        className="h-9"
                      />
                    )}
                    <Button
                      type="submit"
                      size="sm"
                      variant="outline"
                      disabled={linkingMobile || !linkMobile.trim()}
                      className="w-full"
                    >
                      {linkingMobile ? <Loader2 className="size-3.5 animate-spin" /> : <Phone className="size-3.5" />}
                      {syncedMobile ? "Update & sync mobile" : "Link & sync mobile"}
                    </Button>
                  </form>
                )}
                {loginIds?.isMobileOnlyEmail && (
                  <p className="rounded-xl border border-border/70 bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
                    This account signs in using your mobile number. Contact your ReviewGeniePro admin to attach a real email or change the number.
                  </p>
                )}
              </CardContent>
            </Card>

            <Card className="border-border shadow-sm lg:col-span-3">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <KeyRound className="size-4 text-primary" /> Change password
                </CardTitle>
                <CardDescription>
                  Updating your password automatically signs out older sessions on other devices.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={submit} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="cur">
                      {forced ? "Temporary password" : "Current password"}
                    </Label>
                    <div className="relative">
                      <Input
                        id="cur"
                        type={showCur ? "text" : "password"}
                        autoComplete="current-password"
                        className="pr-10"
                        value={current}
                        onChange={(e) => setCurrent(e.target.value)}
                      />
                      <button
                        type="button"
                        aria-label={showCur ? "Hide current password" : "Show current password"}
                        onClick={() => setShowCur((v) => !v)}
                        className="absolute right-1.5 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        {showCur ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="new">New password</Label>
                      <div className="relative">
                        <Input
                          id="new"
                          type={showNew ? "text" : "password"}
                          autoComplete="new-password"
                          className="pr-10"
                          value={next}
                          onChange={(e) => setNext(e.target.value)}
                        />
                        <button
                          type="button"
                          aria-label={showNew ? "Hide new password" : "Show new password"}
                          onClick={() => setShowNew((v) => !v)}
                          className="absolute right-1.5 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          {showNew ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                        </button>
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="new2">Repeat new password</Label>
                      <Input
                        id="new2"
                        type={showNew ? "text" : "password"}
                        autoComplete="new-password"
                        value={next2}
                        onChange={(e) => setNext2(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2 rounded-xl border border-border/70 bg-muted/30 p-3 text-xs sm:grid-cols-2">
                    <RuleItem ok={hasLen} label="At least 8 characters" />
                    <RuleItem ok={hasLetter} label="Contains a letter" />
                    <RuleItem ok={hasNumber} label="Contains a number" />
                    <RuleItem ok={matches} label="Passwords match" />
                  </div>

                  <Button
                    type="submit"
                    variant="hero"
                    disabled={busy || !current || !hasLen || !hasLetter || !hasNumber || !matches}
                  >
                    {busy && <Loader2 className="size-4 animate-spin" />}
                    {busy ? "Saving…" : "Save new password"}
                  </Button>
                </form>
              </CardContent>
            </Card>
          </TabsContent>

          {/* TAB 2: APPEARANCE */}
          {!forced && (
            <TabsContent value="appearance" className="mt-0">
              <AppearanceSettings />
            </TabsContent>
          )}

          {/* TAB 2B: DEVICE & ALERTS */}
          {!forced && (
            <TabsContent value="permissions" className="mt-0 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
                <div className="space-y-0.5">
                  <p className="text-sm font-semibold">Install ReviewGeniePro App</p>
                  <p className="text-xs text-muted-foreground">
                    Installing unlocks Periodic Background Sync, Icon Badging, and iOS Home Screen Web Push notifications.
                  </p>
                </div>
                <InstallApp />
              </div>
              <BrowserPermissionsCard />
            </TabsContent>
          )}

          {/* TAB 3: WALLETS, WORKSPACES & SESSIONS */}
          {!forced && (
            <TabsContent value="sessions" className="mt-0 grid gap-5 lg:grid-cols-2">
              <Card className="border-border lg:col-span-2">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Wallet className="size-4 text-primary" /> Complete Switch — Wallets &amp; All Portals
                  </CardTitle>
                  <CardDescription>
                    Jump to your customer loyalty wallet, wallet administration, or any workspace portal connected to your login.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  <Link to="/wallet" className="flex items-center gap-2.5 rounded-lg border border-border bg-surface-alt p-3 text-sm font-medium transition-colors hover:border-primary">
                    <Wallet className="size-4 text-primary" /> Customer Loyalty Wallet
                  </Link>
                  <Link to="/dashboard" className="flex items-center gap-2.5 rounded-lg border border-border bg-surface-alt p-3 text-sm font-medium transition-colors hover:border-primary">
                    <Store className="size-4 text-primary" /> My Businesses
                  </Link>
                  <Link to="/my-qr" className="flex items-center gap-2.5 rounded-lg border border-border bg-surface-alt p-3 text-sm font-medium transition-colors hover:border-primary">
                    <QrCode className="size-4 text-primary" /> My Activated QR
                  </Link>
                  <Link to="/work" className="flex items-center gap-2.5 rounded-lg border border-border bg-surface-alt p-3 text-sm font-medium transition-colors hover:border-primary">
                    <Briefcase className="size-4 text-primary" /> Staff Workplaces
                  </Link>
                  <Link to="/organizations" className="flex items-center gap-2.5 rounded-lg border border-border bg-surface-alt p-3 text-sm font-medium transition-colors hover:border-primary">
                    <Network className="size-4 text-primary" /> Agencies &amp; Enterprises
                  </Link>
                  <Link to="/affiliate" className="flex items-center gap-2.5 rounded-lg border border-border bg-surface-alt p-3 text-sm font-medium transition-colors hover:border-primary">
                    <Megaphone className="size-4 text-primary" /> Affiliate Programme
                  </Link>
                  <Link to="/api-center" className="flex items-center gap-2.5 rounded-lg border border-border bg-surface-alt p-3 text-sm font-medium transition-colors hover:border-primary">
                    <Cable className="size-4 text-primary" /> API &amp; Integrations
                  </Link>
                  {(isAdmin || (!!access && hasAnyAdminAccess(access))) && (
                    <Link to="/admin" search={{ tab: "wallets" }} className="flex items-center gap-2.5 rounded-lg border border-primary/35 bg-accent p-3 text-sm font-medium text-accent-foreground transition-colors hover:border-primary">
                      <Shield className="size-4 text-primary" /> Wallet Management (Admin)
                    </Link>
                  )}
                </CardContent>
              </Card>

              <Card className="border-border">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Building2 className="size-4 text-primary" /> Linked workplaces
                  </CardTitle>
                  <CardDescription>
                    Businesses and team workspaces you can access with this login.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  {account?.business_id && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 p-3">
                      <div className="min-w-0">
                        <p className="truncate font-medium">{primaryBiz?.name || "Primary business"}</p>
                        {primaryBiz?.bid && (
                          <p className="font-mono text-xs text-muted-foreground">
                            {primaryBiz.bid}
                          </p>
                        )}
                      </div>
                      <Button asChild size="sm" variant="outline">
                        <Link
                          to="/manage/$businessId"
                          params={{ businessId: account.business_id }}
                        >
                          Open
                        </Link>
                      </Button>
                    </div>
                  )}
                  {workplaces.length > 0 &&
                    workplaces.map((w) => (
                      <div
                        key={w.staff_id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-border p-3"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium">{w.business_name}</p>
                          <p className="text-xs text-muted-foreground">
                            {w.role_name || "Team member"}
                          </p>
                        </div>
                        <Button asChild size="sm" variant="outline">
                          <Link to="/work/$staffId" params={{ staffId: w.staff_id }}>
                            Open
                          </Link>
                        </Button>
                      </div>
                    ))}
                  {!account?.business_id && workplaces.length === 0 && (
                    <p className="py-4 text-center text-sm text-muted-foreground">
                      {isAdmin
                        ? "You have Master Admin access across all businesses."
                        : "No linked businesses found yet."}
                    </p>
                  )}
                </CardContent>
              </Card>

              <Card className="border-destructive/30 shadow-sm">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base text-destructive">
                    <LogOut className="size-4" /> Active sessions
                  </CardTitle>
                  <CardDescription>
                    Signed in on a shared or lost device? Revoke every active login session across
                    all browsers and phones.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="destructive" disabled={signingOut}>
                        <LogOut className="size-4" /> Sign out everywhere
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Sign out of all devices?</AlertDialogTitle>
                        <AlertDialogDescription>
                          This ends every active session (including this browser). You will need to
                          sign in again to continue.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={() => void signOutEverywhere()}>
                          {signingOut ? "Signing out…" : "Yes, sign out everywhere"}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </CardContent>
              </Card>
            </TabsContent>
          )}
        </Tabs>
      </main>
    </div>
  );
}

function DetailRow({
  label,
  value,
  icon,
  onCopy,
}: {
  label: string;
  value: string;
  icon?: React.ReactNode;
  onCopy?: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/30 px-3 py-2.5">
      <div className="min-w-0">
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          {label}
        </p>
        <p className="mt-0.5 flex items-center gap-1.5 truncate font-medium">
          {icon}
          <span className="truncate">{value}</span>
        </p>
      </div>
      {onCopy && (
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="size-8 shrink-0"
          aria-label={`Copy ${label}`}
          onClick={onCopy}
        >
          <Copy className="size-3.5" />
        </Button>
      )}
    </div>
  );
}

function RuleItem({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className={`flex items-center gap-1.5 ${ok ? "text-success" : "text-muted-foreground"}`}>
      {ok ? <CheckCircle2 className="size-3.5 shrink-0" /> : <Circle className="size-3.5 shrink-0" />}
      {label}
    </span>
  );
}
