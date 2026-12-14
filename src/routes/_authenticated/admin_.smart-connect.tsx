import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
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
  validateSearch: (s: Record<string, unknown>): { tab?: string } => typeof s["tab"] === "string" ? { tab: s["tab"] } : {},
  head: () => ({
    meta: [
      { title: "Physical Products & Smart Connect — ReviewGeniePro Admin" },
      { name: "description", content: "Printed QR inventory, activation, NFC chip encoding, stock and orders." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Physical Products & Smart Connect — ReviewGeniePro Admin" },
      { property: "og:description", content: "Printed QR inventory, activation, NFC chip encoding, stock and orders." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SmartConnectPage,
});

/** Each tab needs its own permission; the database enforces the same rules on every read and change. */
const TABS = [
  { key: "overview", label: "Overview & analytics", el: <OverviewPanel />, can: (a: PlatformAccess) => smartCan(a, "smart.view") },
  { key: "batches", label: "QR batches & print", el: <BatchesPanel />, can: (a: PlatformAccess) => smartCan(a, "smart.view") },
  { key: "activation", label: "Activation centre", el: <ActivationPanel />, can: (a: PlatformAccess) => smartCan(a, "smart.view") },
  { key: "nfc", label: "NFC cards & encoding", el: <NfcPanel />, can: (a: PlatformAccess) => hasPerm(a, "smart_connect.manage") },
  { key: "products", label: "Products & stock", el: <ProductsPanel />, can: (a: PlatformAccess) => hasPerm(a, "smart_connect.manage") },
  { key: "orders", label: "Orders & fulfilment", el: <OrdersPanel />, can: (a: PlatformAccess) => hasPerm(a, "smart_connect.manage") },
  { key: "revoked", label: "Revoked & Retired Records", el: <RevokedRecords scope="smart" />, can: (a: PlatformAccess) => hasPerm(a, "revoked.view") },
  { key: "config", label: "Configuration & audit", el: <ConfigPanel />, can: (a: PlatformAccess) => hasPerm(a, "smart_connect.manage") },
] as const;

function SmartConnectPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { user } = useSession();
  const { data: access, isLoading } = usePlatformAccess(user?.id);
  const tabs = access ? TABS.filter((t) => t.can(access)) : [];
  const isAdmin = tabs.length > 0;
  if (isLoading) return <div className="min-h-screen"><AppHeader /></div>;
  if (!isAdmin) {
    return (
      <div className="min-h-screen">
        <AppHeader />
        <main className="mx-auto max-w-xl px-4 py-16 text-center">
          <h1 className="text-2xl font-bold">Admins only</h1>
          <p className="mt-2 text-muted-foreground">This page is for the ReviewGeniePro admins with Smart Connect access.</p>
        </main>
      </div>
    );
  }
  return (
    <div className="min-h-screen">
      <AppHeader />
      <main className="mx-auto max-w-6xl px-4 py-8">
        <Link to="/admin" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Admin dashboard</Link>
        <h1 className="mt-2 text-3xl font-bold">Physical Products &amp; Smart Connect</h1>
        <p className="text-muted-foreground">Printed QR codes, NFC cards and tags, stock and orders — run by the platform, not by businesses.</p>
        <Tabs value={tabs.find((t) => t.key === search.tab)?.key ?? tabs[0]?.key ?? "overview"} onValueChange={(tab) => void navigate({ search: { tab } })} className="mt-6">
          <div className="overflow-x-auto"><TabsList>{tabs.map((t) => <TabsTrigger key={t.key} value={t.key}>{t.label}</TabsTrigger>)}</TabsList></div>
          {tabs.map((t) => <TabsContent key={t.key} value={t.key} className="mt-4">{t.el}</TabsContent>)}
        </Tabs>
      </main>
    </div>
  );
}
