import { useState } from "react";
import { Link } from "@tanstack/react-router";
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
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePlatformAccess, useSession } from "@/hooks/use-auth";
import { hasPerm, smartCan, type PlatformAccess } from "@/lib/platform-admin";
import { RevokedRecords } from "@/components/revoked/RevokedRecords";
import { OverviewPanel } from "./OverviewPanel";
import { BatchesPanel } from "./BatchesPanel";
import { ActivationPanel } from "./ActivationPanel";
import { NfcPanel } from "./NfcPanel";
import { ProductsPanel } from "./ProductsPanel";
import { OrdersPanel } from "./OrdersPanel";
import { ConfigPanel } from "./ConfigPanel";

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

export function SmartConnectWorkspace({
  embedded = false,
  selectedTab,
  onTabChange,
}: {
  embedded?: boolean;
  selectedTab?: string | undefined;
  onTabChange?: ((tab: string) => void) | undefined;
} = {}) {
  const { user } = useSession();
  const { data: access, isLoading } = usePlatformAccess(user?.id);
  const [localTab, setLocalTab] = useState("overview");
  const tabs = access ? TABS.filter((t) => t.can(access)) : [];
  const isAdmin = tabs.length > 0;
  const requestedTab = selectedTab ?? localTab;
  const activeTab = tabs.find((t) => t.key === requestedTab)?.key ?? tabs[0]?.key ?? "overview";

  const handleTabChange = (next: string) => {
    setLocalTab(next);
    onTabChange?.(next);
  };

  if (isLoading) {
    return <div className="h-32 animate-pulse rounded-2xl border border-border bg-muted/40" />;
  }

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-xl py-12 text-center">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
          <Ban className="size-6" />
        </div>
        <h2 className="text-2xl font-bold">Admins only</h2>
        <p className="mt-2 text-muted-foreground">
          This workspace is for ReviewGeniePro admins with Smart Connect access.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {!embedded ? (
            <Link
              to="/admin"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeft className="size-3.5" /> Admin Control Tower
            </Link>
          ) : (
            <span className="text-xs font-medium text-muted-foreground">
              Physical Hardware &amp; Routing
            </span>
          )}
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
            <h2 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
              Smart Connect (QR &amp; NFC)
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Print-ready QR batches, instant activation, NFC chip encoding, stock levels, and order
              fulfilment — centrally controlled by the platform.
            </p>
          </div>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-4">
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
    </div>
  );
}
