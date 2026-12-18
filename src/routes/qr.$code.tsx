import { createFileRoute, redirect } from "@tanstack/react-router";
import { QrCode } from "lucide-react";
import { Brand } from "@/components/Brand";
import { PlatformSupportCta } from "@/components/brand/BrandContact";
import { resolveReviewQr } from "@/lib/public.functions";
import { QR_MESSAGES, type QrResolveState } from "@/lib/review-qr";

// Permanent link printed inside every review QR: /qr/<code>. The code never changes; what it opens is read from the
// saved QR each time, so owners can edit locations and review links without reprinting. No sign-in is needed.
export const Route = createFileRoute("/qr/$code")({
  staticData: { sitemap: false },
  loader: async ({ params }) => {
    const res = await resolveReviewQr({ data: { code: params.code.slice(0, 40) } });
    if (res.state === "ok") {
      if (res.kind === "review_destination") throw redirect({ to: "/review-destinations/$bid", params: { bid: res.business }, search: { src: res.src } });
      throw redirect({ to: "/r/$businessId", params: { businessId: res.business }, search: { src: res.src } });
    }
    return { state: res.state as Exclude<QrResolveState, "ok"> };
  },
  head: () => ({
    meta: [
      { title: "Opening review page… — ReviewGeniePro" },
      { name: "description", content: "Opening the review page linked to this QR code." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Opening review page… — ReviewGeniePro" },
      { property: "og:description", content: "Opening the review page linked to this QR code." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  errorComponent: () => <Unavailable state="error" />,
  notFoundComponent: () => <Unavailable state="not_found" />,
  component: QrLinkPage,
});

function QrLinkPage() {
  const { state } = Route.useLoaderData();
  return <Unavailable state={state} />;
}

// A QR that can't be used stops here with a clear reason; it is never sent on to a different location or business.
function Unavailable({ state }: { state: Exclude<QrResolveState, "ok"> }) {
  const msg = QR_MESSAGES[state];
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="max-w-md rounded-2xl border border-border bg-card p-8 text-center">
        <div className="mb-4 flex justify-center"><Brand /></div>
        <QrCode className="mx-auto size-10 text-primary" aria-hidden />
        <h1 className="mt-3 font-display text-2xl font-bold">{msg.title}</h1>
        <p className="mt-2 text-muted-foreground">{msg.text}</p>
        <PlatformSupportCta />
      </div>
    </main>
  );
}
