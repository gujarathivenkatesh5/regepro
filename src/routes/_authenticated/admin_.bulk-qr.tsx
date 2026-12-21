import { createFileRoute } from "@tanstack/react-router";
import { AppHeader } from "@/components/AppHeader";
import { BulkQrAdmin } from "@/components/bulk-qr/AdminPanel";
import { usePlatformAccess, useSession } from "@/hooks/use-auth";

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
  component: BulkQrAdminPage,
});

function BulkQrAdminPage() {
  const { user } = useSession();
  const { data: access, isLoading } = usePlatformAccess(user?.id);
  const allowed = !!access && (access.master || access.permissions.includes("bulk.view"));

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background">
        <AppHeader />
      </div>
    );
  }
  if (!allowed) {
    return (
      <div className="min-h-screen bg-background">
        <AppHeader />
        <main className="mx-auto max-w-xl px-4 py-16 text-center">
          <h1 className="text-2xl font-bold">Admins only</h1>
          <p className="mt-2 text-muted-foreground">This page is for the ReviewGeniePro admin.</p>
        </main>
      </div>
    );
  }
  return (
    <div className="min-h-screen bg-background">
      <AppHeader />
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <BulkQrAdmin />
      </main>
    </div>
  );
}