import { useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  ArrowUpRight,
  Award,
  Briefcase,
  Building2,
  Cable,
  ChevronDown,
  CreditCard,
  Megaphone,
  Moon,
  Network,
  QrCode,
  Search,
  Shield,
  Sparkles,
  Store,
  Sun,
  UserCog,
  Wallet,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useTheme } from "@/components/theme/ThemeProvider";
import { usePlatformAccess, useSession } from "@/hooks/use-auth";
import { usePortfolio } from "@/hooks/use-portfolio";
import { useWorkplaces } from "@/hooks/use-workplaces";
import { supabase } from "@/integrations/supabase/client";
import { hasAnyAdminAccess, hasPerm } from "@/lib/platform-admin";
import { cn } from "@/lib/utils";

type SwitchOrgRow = { id: string; name: string; kind: string; public_id: string; status?: string | null };

export function PortalSwitchMenu({ compact = false }: { compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const { user } = useSession();
  const { data: access } = usePlatformAccess(user?.id);
  const { data: portfolio = [] } = usePortfolio();
  const { data: workplaces = [] } = useWorkplaces();
  const { data: orgs = [] } = useQuery({
    queryKey: ["my-orgs"],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_organizations");
      if (error) throw error;
      return (data ?? []) as SwitchOrgRow[];
    },
  });
  const { appearance, resolved, save } = useTheme();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  const showAdmin = !!access && hasAnyAdminAccess(access);
  const canWalletAdmin = !!access?.master || (!!access && hasPerm(access, "wallets.view"));
  const q = query.trim().toLowerCase();

  const goTo = (href: string) => {
    if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setOpen(false);
    setQuery("");
    void navigate({ href });
  };

  const walletLinks = useMemo(
    () =>
      [
        {
          id: "customer-wallet",
          label: "Customer Loyalty Wallet",
          desc: "Stamp cards, visit packs, vouchers & multi-wallet account switch",
          href: "/wallet",
          icon: Wallet,
          badge: "Customer view",
        },
        ...(canWalletAdmin
          ? [
              {
                id: "admin-wallets",
                label: "Customer Wallet Management",
                desc: "Add, hold, activate, unlink & inspect all customer wallets",
                href: "/admin?tab=wallets",
                icon: CreditCard,
                badge: "Admin",
              },
              {
                id: "digital-wallets",
                label: "Apple & Google Digital Wallets",
                desc: "Mobile wallet pass templates, issuers & provisioning",
                href: "/admin?tab=digital_wallets",
                icon: Award,
                badge: "Passes",
              },
            ]
          : []),
        {
          id: "my-qr",
          label: "My Activated Business QR",
          desc: "Activated standee QRs, business mini-webpage & NFC requests",
          href: "/my-qr",
          icon: QrCode,
          badge: "QR Hub",
        },
      ].filter((item) => !q || `${item.label} ${item.desc} ${item.badge}`.toLowerCase().includes(q)),
    [canWalletAdmin, q],
  );

  const portalLinks = useMemo(
    () =>
      [
        { id: "businesses", label: "My Businesses", desc: "All businesses you own or manage", href: "/dashboard", icon: Store },
        { id: "work", label: "Staff Workplaces", desc: "Shifts, attendance, check-ins & ops counters", href: "/work", icon: Briefcase },
        { id: "organizations", label: "Agencies & Enterprises", desc: "Client groups, regional teams & org controls", href: "/organizations", icon: Network },
        { id: "affiliate", label: "Affiliate Programme", desc: "Referral links, commissions & payouts", href: "/affiliate", icon: Megaphone },
        { id: "api-center", label: "API & Integrations Center", desc: "Place IDs, OAuth apps, API credentials & route tools", href: "/api-center", icon: Cable },
        { id: "account", label: "Account, Security & Theme", desc: "Password, linked mobile login & interface appearance", href: "/account", icon: UserCog },
        ...(showAdmin
          ? [
              { id: "admin-home", label: "Admin Control Tower", desc: "Platform overview, approvals & revenue metrics", href: "/admin", icon: Shield },
              { id: "bulk-qr", label: "Bulk QR Distribution", desc: "Master batch campaigns, activation & leads", href: "/admin/bulk-qr", icon: QrCode },
              { id: "smart-connect", label: "Smart Connect (QR & NFC)", desc: "Physical tags, cards & dynamic routing hub", href: "/admin/smart-connect", icon: Sparkles },
              { id: "growth", label: "Growth, Vouchers & Coupons", desc: "Promo codes, referral payouts & gift credits", href: "/admin?tab=growth", icon: Award },
            ]
          : []),
      ].filter((item) => !q || `${item.label} ${item.desc}`.toLowerCase().includes(q)),
    [showAdmin, q],
  );

  const filteredBusinesses = useMemo(
    () =>
      portfolio
        .filter((b) => !q || `${b.name} ${b.bid} ${b.location}`.toLowerCase().includes(q))
        .slice(0, 12),
    [portfolio, q],
  );

  const filteredWorkplaces = useMemo(
    () =>
      workplaces.filter(
        (w) => !q || `${w.business_name} ${w.job_title ?? ""} ${w.role_name ?? ""}`.toLowerCase().includes(q),
      ),
    [workplaces, q],
  );

  const filteredOrgs = useMemo(
    () => orgs.filter((o) => !q || `${o.name} ${o.public_id} ${o.kind}`.toLowerCase().includes(q)),
    [orgs, q],
  );

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => setOpen(true)}
        aria-label="Switch wallet or workspace"
        title="Switch wallet, business or any portal"
        className={cn(
          "min-h-7 gap-1 rounded-pill border border-transparent px-2.5 text-xs font-medium text-muted-foreground hover:bg-card hover:text-foreground sm:h-8 sm:px-3",
          compact && "border-border bg-card",
        )}
      >
        <ArrowLeftRight className="size-3.5 shrink-0 text-primary" />
        <span>Switch</span>
        <ChevronDown className="size-3 opacity-70" />
      </Button>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setQuery("");
        }}
      >
        <DialogContent
          className="flex max-h-[88dvh] max-w-3xl flex-col gap-0 overflow-hidden p-0"
          onOpenAutoFocus={(e) => {
            if (typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches) {
              e.preventDefault();
            }
          }}
        >
          <DialogHeader className="border-b border-border bg-surface-alt px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pr-8">
              <div>
                <DialogTitle className="font-display text-lg font-normal">
                  Switch wallet, business or portal
                </DialogTitle>
                <DialogDescription className="text-xs">
                  Jump directly between Customer Wallet, Wallet Management, any Business, Staff Portal, API Center, or Admin.
                </DialogDescription>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-8 gap-1.5 text-xs"
                onClick={() => save({ ...appearance, mode: resolved === "dark" ? "light" : "dark" })}
              >
                {resolved === "dark" ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
                {resolved === "dark" ? "Light mode" : "Dark mode"}
              </Button>
            </div>
            <div className="relative mt-3">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label="Filter switch destinations"
                placeholder="Filter wallets, businesses, portals..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="h-9 bg-card pl-9 text-base md:text-sm"
              />
            </div>
          </DialogHeader>

          <div className="min-h-0 flex-1 min-w-0 space-y-5 overflow-y-auto p-5">
            {walletLinks.length > 0 && (
              <section className="space-y-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Wallets &amp; Customer Passes
                </h3>
                <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                  {walletLinks.map((item) => {
                    const Icon = item.icon;
                    const active = pathname === item.href.split("?")[0];
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => goTo(item.href)}
                        className={cn(
                          "group flex min-w-0 cursor-pointer items-start gap-3 rounded-xl border p-3 text-left transition-colors hover:border-primary",
                          active
                            ? "border-primary/40 bg-accent text-accent-foreground"
                            : "border-border bg-card hover:bg-surface-alt",
                        )}
                      >
                        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface-alt text-primary">
                          <Icon className="size-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="text-sm font-medium leading-snug text-foreground">{item.label}</span>
                            <Badge variant="outline" className="shrink-0 text-[10px]">{item.badge}</Badge>
                          </div>
                          <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{item.desc}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {filteredBusinesses.length > 0 && (
              <section className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Switch Business Workspace ({filteredBusinesses.length})
                  </h3>
                  <Link
                    to="/dashboard"
                    onClick={() => setOpen(false)}
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    View all
                  </Link>
                </div>
                <div className="grid min-w-0 gap-2">
                  {filteredBusinesses.map((b) => (
                    <div
                      key={b.id}
                      className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-border bg-card px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <button
                        type="button"
                        onClick={() => goTo(`/manage/${b.id}`)}
                        className="min-w-0 flex-1 cursor-pointer text-left hover:text-primary"
                      >
                        <p className="truncate text-sm font-medium text-foreground">
                          {b.name || "Unnamed business"}
                        </p>
                        <p className="truncate font-mono text-[11px] text-muted-foreground">
                          {b.bid}{b.location ? ` · ${b.location}` : ""}
                        </p>
                      </button>
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 px-2.5 text-xs"
                          onClick={() => goTo(`/manage/${b.id}?tab=loyalty`)}
                        >
                          <Wallet className="size-3" /> Loyalty
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 px-2.5 text-xs"
                          onClick={() => goTo(`/manage/${b.id}?tab=qr`)}
                        >
                          <QrCode className="size-3" /> QR
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          className="h-7 px-2.5 text-xs"
                          onClick={() => goTo(`/manage/${b.id}`)}
                        >
                          Open <ArrowUpRight className="size-3" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {filteredWorkplaces.length > 0 && (
              <section className="space-y-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Staff Workplaces ({filteredWorkplaces.length})
                </h3>
                <div className="grid gap-2 sm:grid-cols-2">
                  {filteredWorkplaces.map((w) => (
                    <button
                      key={w.staff_id}
                      type="button"
                      onClick={() => goTo(`/work/${w.staff_id}`)}
                      className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-border bg-card p-3 text-left transition-colors hover:border-primary hover:bg-surface-alt"
                    >
                      <Briefcase className="size-4 shrink-0 text-primary" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-foreground">{w.business_name}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {[w.job_title, w.role_name].filter(Boolean).join(" · ") || "Staff desk"}
                        </p>
                      </div>
                      <ArrowUpRight className="size-3.5 text-muted-foreground" />
                    </button>
                  ))}
                </div>
              </section>
            )}

            {filteredOrgs.length > 0 && (
              <section className="space-y-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Agencies &amp; Enterprises ({filteredOrgs.length})
                </h3>
                <div className="grid gap-2 sm:grid-cols-2">
                  {filteredOrgs.map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => goTo(`/organizations/${o.id}`)}
                      className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-border bg-card p-3 text-left transition-colors hover:border-primary hover:bg-surface-alt"
                    >
                      <Building2 className="size-4 shrink-0 text-primary" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-foreground">{o.name}</p>
                        <p className="truncate font-mono text-[11px] text-muted-foreground capitalize">
                          {o.kind} · {o.public_id}
                        </p>
                      </div>
                      <ArrowUpRight className="size-3.5 text-muted-foreground" />
                    </button>
                  ))}
                </div>
              </section>
            )}

            {portalLinks.length > 0 && (
              <section className="space-y-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  All Portals &amp; Consoles
                </h3>
                <div className="grid gap-2 sm:grid-cols-2">
                  {portalLinks.map((item) => {
                    const Icon = item.icon;
                    const active = pathname === item.href.split("?")[0];
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => goTo(item.href)}
                        className={cn(
                          "flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-left transition-colors hover:border-primary",
                          active
                            ? "border-primary/40 bg-accent text-accent-foreground"
                            : "border-border bg-card hover:bg-surface-alt",
                        )}
                      >
                        <Icon className="mt-0.5 size-4 shrink-0 text-primary" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground">{item.label}</p>
                          <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{item.desc}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {walletLinks.length === 0 &&
              filteredBusinesses.length === 0 &&
              filteredWorkplaces.length === 0 &&
              filteredOrgs.length === 0 &&
              portalLinks.length === 0 && (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  No portals or businesses match &ldquo;{query.trim()}&rdquo;.
                </p>
              )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
