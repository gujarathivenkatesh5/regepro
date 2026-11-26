import { createFileRoute, notFound, redirect } from "@tanstack/react-router";
import { PlatformPromoFooter } from "@/components/brand/BrandContact";
import { resolveBid } from "@/lib/public.functions";
import { isValidBid, normaliseBid } from "@/lib/bid";

// Canonical business link: /business/BIZ-XXXXXXXX → the business's digital card.
export const Route = createFileRoute("/business/$bid")({
  staticData: { sitemap: false },
  beforeLoad: async ({ params }) => {
    const bid = normaliseBid(params.bid);
    if (!isValidBid(bid)) throw notFound();
    const { id } = await resolveBid({ data: { bid } });
    if (!id) throw notFound();
    throw redirect({ to: "/card/$businessId", params: { businessId: id } });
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
        <PlatformPromoFooter />
      </div>
    </div>
  ),
});
