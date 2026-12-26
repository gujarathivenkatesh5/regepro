import { createFileRoute, notFound, redirect } from "@tanstack/react-router";
import { PlatformSupportCta } from "@/components/brand/BrandContact";
import { isValidBid, normaliseBid } from "@/lib/bid";
import { cleanSource } from "@/lib/growth-rules";

// Canonical business link: /business/BIZ-XXXXXXXX → the business's digital card (forwards ?src= attribution).
export const Route = createFileRoute("/business/$bid")({
  staticData: { sitemap: false },
  validateSearch: (s: Record<string, unknown>): { src?: string } => {
    const src = cleanSource(s["src"]);
    return src ? { src } : {};
  },
  beforeLoad: async ({ params, search }) => {
    const bid = normaliseBid(params.bid);
    if (!isValidBid(bid)) throw notFound();
    throw redirect({ to: "/card/$businessId", params: { businessId: bid }, ...(search.src ? { search: { src: search.src } } : {}) });
  },
  head: () => ({
    meta: [
      { title: "Business profile" },
      { name: "description", content: "Contact details, directions and reviews for this business." },
      { property: "og:title", content: "Business profile" },
      { property: "og:description", content: "Contact details, directions and reviews for this business." },
      { property: "og:type", content: "profile" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  notFoundComponent: () => (
    <div className="grid min-h-screen place-items-center px-4 text-center">
      <div>
        <h1 className="text-2xl font-bold">Business not found</h1>
        <p className="mt-2 text-muted-foreground">Please check the link and try again.</p>
        <PlatformSupportCta />
      </div>
    </div>
  ),
});
