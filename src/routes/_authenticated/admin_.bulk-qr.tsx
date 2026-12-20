import { createFileRoute } from "@tanstack/react-router";
import { AppHeader } from "@/components/AppHeader";
import { BulkQrAdmin } from "@/components/bulk-qr/AdminPanel";

export const Route = createFileRoute("/_authenticated/admin_/bulk-qr")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Bulk QR Distribution — ReviewGeniePro" },
      {
        name: "description",
        content: "Master Admin QR generation, distribution, secure activation and branding controls.",
      },
      { property: "og:title", content: "Bulk QR Distribution — ReviewGeniePro" },
      {
        property: "og:description",
        content: "Manage independent business QR acquisition campaigns.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => (
    <div className="min-h-screen bg-background">
      <AppHeader />
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <BulkQrAdmin />
      </main>
    </div>
  ),
});