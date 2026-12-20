import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Activity,
  ArrowLeft,
  Ban,
  Cpu,
  LayoutGrid,
  Package,
  Printer,
  QrCode,
  Settings2,
  ShoppingBag,
  Sparkles,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePlatformAccess, useSession } from "@/hooks/use-auth";
import { hasPerm, smartCan, type PlatformAccess } from "@/lib/platform-admin";
import { RevokedRecords } from "@/components/revoked/RevokedRecords";
import { OverviewPanel } from "@/components/smart-connect/OverviewPanel";
import { BatchesPanel } from "@/components/smart-connect/BatchesPanel";
import { ActivationPanel } from "@/components/smart-connect/ActivationPanel";
import { NfcPanel } from "@/components/smart-connect/NfcPanel";
import { ProductsPanel } from "@/components/smart-connect/ProductsPanel";
import { OrdersPanel } from "@/components/smart-connect/OrdersPanel";
import { ConfigPanel } from "@/components/smart-connect/ConfigPanel";

// "Physical Products & Smart Connect" centre. Access is enforced by database rules (granular admin permissions);
// this screen only shows the tabs the admin's role allows.
export const Route = createFileRoute("/_authenticated/admin_/smart-connect")({
  staticData: { sitemap: false },
  validateSearch: (s: Record<string, unknown>): { tab?: string } =>
    typeof s["tab"] === "string" ? { tab: s["tab"] } : {},
  head: () => ({
    meta: [
      { title: "Physical Products & Smart Connect — ReviewGeniePro Admin" },
      {
        name: "description",
        content: "Printed QR inventory, activation, NFC chip encoding, stock and orders.",
      },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Physical Products & Smart Connect — ReviewGeniePro Admin" },
      {
        property: "og:description",
        content: "Printed QR inventory, activation, NFC chip encoding, stock and orders.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SmartConnectPage,
});

/** Each tab needs its own permission; the database enforces the same rules on every read and change. */
const TABS = [
  {
    key: "overview",
    label: "Overview",
    icon: LayoutGrid,
    el: <OverviewPanel />,
    can: (a: PlatformAccess) => smartCan(a, "smart.view"),
  },
  {
    key: "batches",
    label: "QR batches & print",
    icon: Printer,
    el: <BatchesPanel />,
    can: (a: PlatformAccess) => smartCan(a, "smart.view"),
  },
  {
    key: "activation",
    label: "Activation centre",
    icon: QrCode,
    el: <ActivationPanel />,
    can: (a: PlatformAccess) => smartCan(a, "smart.view"),
  },
  {
    key: "nfc",
    label: "NFC encoding",
    icon: Cpu,
    el: <NfcPanel />,
    can: (a: PlatformAccess) => hasPerm(a, "smart_connect.manage"),
  },
  {
    key: "products",
    label: "Products & stock",
    icon: Package,
    el: <ProductsPanel />,
    can: (a: PlatformAccess) => hasPerm(a, "smart_connect.manage"),
  },
  {
    key: "orders",
    label: "Orders & fulfilment",
    icon: ShoppingBag,
    el: <OrdersPanel />,
    can: (a: PlatformAccess) => hasPerm(a, "smart_connect.manage"),
  },
  {
    key: "revoked",
    label: "Revoked & retired",
    icon: Ban,
    el: <RevokedRecords scope="smart" />,
    can: (a: PlatformAccess) => hasPerm(a, "revoked.view"),
  },
  {
    key: "config",
    label: "Config & audit",
    icon: Settings2,
    el: <ConfigPanel />,
    can: (a: PlatformAccess) => hasPerm(a, "smart_connect.manage"),
  },
] as const;

function SmartConnectPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { user } = useSession();
  const { data: access, isLoading } = usePlatformAccess(user?.id);
  const tabs = access ? TABS.filter((t) => t.can(access)) : [];
  const isAdmin = tabs.length > 0;
  if (isLoading)
    return (
      <div className="min-h-screen bg-background">
        <AppHeader />
        <main className="mx-auto max-w-7xl px-4 py-12">
          <div className="h-32 animate-pulse rounded-2xl border border-border bg-muted/40" />
        </main>
      </div>
    );
  if (!isAdmin) {
    return (
      <div className="min-h-screen bg-background">
        <AppHeader />
        <main className="mx-auto max-w-xl px-4 py-16 text-center">
          <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
            <Ban className="size-6" />
          </div>
          <h1 className="text-2xl font-bold">Admins only</h1>
          <p className="mt-2 text-muted-foreground">
            This page is for the ReviewGeniePro admins with Smart Connect access.
          </p>
        </main>
      </div>
    );
  }
  return (
    <div className="min-h-screen bg-background">
      <AppHeader />
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        <div className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              to="/admin"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeft className="size-3.5" /> Admin Control Tower
            </Link>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="gap-1">
                <Activity className="size-3 text-primary" /> Live Platform Inventory
              </Badge>
              <Badge variant="secondary" className="gap-1">
                <Sparkles className="size-3" /> QR &amp; NFC Studio
              </Badge>
            </div>
          </div>
          <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl border border-primary/25 bg-primary/10 text-primary">
              <QrCode className="size-6" />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
                Smart Connect (QR &amp; NFC)
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">
                Print-ready QR batches, instant activation, NFC chip encoding, stock levels, and
                order fulfilment — centrally controlled by the platform.
              </p>
            </div>
          </div>
        </div>

        <Tabs
          value={tabs.find((t) => t.key === search.tab)?.key ?? tabs[0]?.key ?? "overview"}
          onValueChange={(tab) => void navigate({ search: { tab } })}
          className="space-y-4"
        >
          <div className="overflow-x-auto pb-1">
            <TabsList className="inline-flex h-auto min-w-full justify-start gap-1 rounded-xl border border-border bg-card p-1.5 sm:min-w-0">
              {tabs.map((t) => {
                const Icon = t.icon;
                return (
                  <TabsTrigger
                    key={t.key}
                    value={t.key}
                    className="gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium data-[state=active]:bg-primary data-[state=active]:text-primary-foreground sm:text-sm"
                  >
                    <Icon className="size-3.5" />
                    {t.label}
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </div>
          {tabs.map((t) => (
            <TabsContent key={t.key} value={t.key} className="mt-0">
              {t.el}
            </TabsContent>
          ))}
        </Tabs>
      </main>
    </div>
  );
}
