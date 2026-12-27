import { createFileRoute, notFound } from "@tanstack/react-router";
import { ExternalLink, Images } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getGallery } from "@/lib/operations-public.functions";
import { SHOOT_LABELS, type ShootStatus } from "@/lib/operations";
import { NotAvailable } from "@/components/operations/PublicShell";
import { PlatformSupportCta } from "@/components/brand/BrandContact";

// Private client gallery link shared by a studio. Only works while the studio keeps sharing switched on.
export const Route = createFileRoute("/gallery/$token")({
  staticData: { sitemap: false },
  loader: async ({ params }) => {
    if (!/^[a-f0-9]{20}$/.test(params.token)) throw notFound();
    return getGallery({ data: { token: params.token } });
  },
  head: () => ({
    meta: [
      { title: "Your photos — ReviewGeniePro" },
      { name: "description", content: "Your shoot gallery shared by your photographer." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Your photos" },
      { property: "og:description", content: "Your shoot gallery shared by your photographer." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: GalleryPage,
});

function GalleryPage() {
  const g = Route.useLoaderData();
  const safeUrl = (() => {
    if (!g?.gallery_url) return null;
    try {
      const u = new URL(g.gallery_url);
      return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
    } catch {
      return null;
    }
  })();
  if (!g) return <NotAvailable text="This gallery link isn't shared right now. Please ask your photographer." />;
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="glass max-w-md space-y-3 rounded-3xl p-8 text-center">
        <Images className="mx-auto size-10 text-primary" />
        <p className="text-sm text-muted-foreground">{g.business_name}</p>
        <h1 className="font-display text-2xl font-bold">{g.title}</h1>
        <p className="text-sm text-muted-foreground">{[g.shoot_date ? new Date(`${g.shoot_date}T00:00:00Z`).toLocaleDateString(undefined, { dateStyle: "long", timeZone: "UTC" }) : "", SHOOT_LABELS[g.status as ShootStatus] ?? g.status].filter(Boolean).join(" · ")}</p>
        {safeUrl ? (
          <Button asChild variant="hero"><a href={safeUrl} target="_blank" rel="noreferrer noopener"><ExternalLink /> Open your gallery</a></Button>
        ) : (
          <p className="text-xs text-muted-foreground">Gallery link is not available yet.</p>
        )}
        <PlatformSupportCta />
      </div>
    </main>
  );
}
