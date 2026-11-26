import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePlatformAccess, useSession } from "@/hooks/use-auth";
import { hasPerm } from "@/lib/platform-admin";
import { OverviewPanel } from "@/components/smart-connect/OverviewPanel";
import { BatchesPanel } from "@/components/smart-connect/BatchesPanel";
import { ActivationPanel } from "@/components/smart-connect/ActivationPanel";
import { NfcPanel } from "@/components/smart-connect/NfcPanel";
import { ProductsPanel } from "@/components/smart-connect/ProductsPanel";
import { OrdersPanel } from "@/components/smart-connect/OrdersPanel";
import { ConfigPanel } from "@/components/smart-connect/ConfigPanel";

// Master-Admin-only "Physical Products & Smart Connect" centre. Access is enforced by database rules (has_role admin);
// this screen only hides itself for everyone else.
export const Route = createFileRoute("/_authenticated/admin_/smart-connect")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Physical Products & Smart Connect — Business Growth OS Admin" },
      { name: "description", content: "Printed QR inventory, activation, NFC chip encoding, stock and orders." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Physical Products & Smart Connect — Business Growth OS Admin" },
      { property: "og:description", content: "Printed QR inventory, activation, NFC chip encoding, stock and orders." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SmartConnectPage,
});

const TABS = [
  { key: "overview", label: "Overview & analytics", el: <OverviewPanel /> },
  { key: "batches", label: "QR batches & print", el: <BatchesPanel /> },
  { key: "activation", label: "Activation centre", el: <ActivationPanel /> },
  { key: "nfc", label: "NFC cards & encoding", el: <NfcPanel /> },
  { key: "products", label: "Products & stock", el: <ProductsPanel /> },
  { key: "orders", label: "Orders & fulfilment", el: <OrdersPanel /> },
  { key: "config", label: "Configuration & audit", el: <ConfigPanel /> },
] as const;

function SmartConnectPage() {
  const { user } = useSession();
  const { data: access, isLoading } = usePlatformAccess(user?.id);
  const isAdmin = !!access && hasPerm(access, "smart_connect.manage");
  if (isLoading) return <div className="min-h-screen"><AppHeader /></div>;
  if (!isAdmin) {
    return (
      <div className="min-h-screen">
        <AppHeader />
        <main className="mx-auto max-w-xl px-4 py-16 text-center">
          <h1 className="text-2xl font-bold">Admins only</h1>
          <p className="mt-2 text-muted-foreground">This page is for the Business Growth OS admins with Smart Connect access.</p>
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
        <Tabs defaultValue="overview" className="mt-6">
          <div className="overflow-x-auto"><TabsList>{TABS.map((t) => <TabsTrigger key={t.key} value={t.key}>{t.label}</TabsTrigger>)}</TabsList></div>
          {TABS.map((t) => <TabsContent key={t.key} value={t.key} className="mt-4">{t.el}</TabsContent>)}
        </Tabs>
      </main>
    </div>
  );
}
