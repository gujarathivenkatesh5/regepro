import { createFileRoute, notFound, redirect } from "@tanstack/react-router";
import { PlatformPromoFooter } from "@/components/brand/BrandContact";
import { z } from "zod";
import { resolveBid } from "@/lib/public.functions";
import { isValidBid, normaliseBid } from "@/lib/bid";
import { cleanSource } from "@/lib/growth-rules";
import { cleanStaffCode } from "@/lib/staff-review-link";

// Short review link printed on QR codes: /review/BIZ-XXXXXXXX → the business's review page.
export const Route = createFileRoute("/review/$bid")({
  staticData: { sitemap: false },
  validateSearch: z.object({ src: z.string().max(60).optional(), staff: z.string().max(40).optional() }),
  beforeLoad: async ({ params, search }) => {
    const bid = normaliseBid(params.bid);
    if (!isValidBid(bid)) throw notFound();
    const { id } = await resolveBid({ data: { bid } });
    if (!id) throw notFound();
    const src = cleanSource(search.src);
    // Keep a staff QR's code (even a bad one, so the review page can say it isn't active instead of silently dropping it).
    const staff = search.staff ? (cleanStaffCode(search.staff) ?? "invalid") : "";
    throw redirect({ to: "/r/$businessId", params: { businessId: id }, search: { ...(src ? { src } : {}), ...(staff ? { staff } : {}) } });
  },
  head: () => ({
    meta: [
      { title: "Leave a review" },
      { name: "description", content: "Share your experience with this business in a few seconds." },
      { property: "og:title", content: "Leave a review" },
      { property: "og:description", content: "Share your experience with this business in a few seconds." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  notFoundComponent: () => (
    <div className="grid min-h-screen place-items-center px-4 text-center">
      <div>
        <h1 className="text-2xl font-bold">Review page not found</h1>
        <p className="mt-2 text-muted-foreground">Please check the QR code or link and try again.</p>
        <PlatformPromoFooter />
      </div>
    </div>
  ),
});
