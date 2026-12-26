import { createFileRoute } from "@tanstack/react-router";
import { AppHeader } from "@/components/AppHeader";
import { SmartConnectWorkspace } from "@/components/smart-connect/SmartConnectWorkspace";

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

function SmartConnectPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <div className="min-h-screen bg-background">
      <AppHeader />
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <SmartConnectWorkspace
          selectedTab={search.tab}
          onTabChange={(tab) => void navigate({ search: { tab }, replace: true, resetScroll: false })}
        />
      </main>
    </div>
  );
}
