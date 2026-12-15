import { createFileRoute, notFound } from "@tanstack/react-router";
import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PlatformSupportCta } from "@/components/brand/BrandContact";
import { getPublicReviewDestinations, getPublicReviewQrDestination, resolveBid } from "@/lib/public.functions";
import { getPublicReviewBusiness, getPublicQrAvailable } from "@/lib/public-review.functions";
import { cleanSource } from "@/lib/growth-rules";
import { reviewDestination, businessAvailability, type AccountStatus, type SubscriptionStatus } from "@/lib/review-rules";
import { trackEvent } from "@/lib/growth-public.functions";
import { isTrustedReviewHost, reviewDestinationClickSource } from "@/lib/review-platforms";

type Destination = {
  destination_id: string;
  platform_key: string;
  display_name: string;
  branch_name: string;
  destination_url: string;
  sort_order: number;
  is_default: boolean;
};

export const Route = createFileRoute("/review-destinations/$bid")({
  staticData: { sitemap: false },
  validateSearch: z.object({ src: z.string().max(60).optional(), destinationId: z.string().uuid().optional() }),
  loaderDeps: ({ search }) => ({ src: search.src, destinationId: search.destinationId }),
  loader: async ({ params, deps }) => {
    const bid = params.bid.trim().toUpperCase();
    const resolved = await resolveBid({ data: { bid } });
    if (!resolved.id) throw notFound();
    if (!(await getPublicQrAvailable({ data: { businessId: resolved.id, source: cleanSource(deps.src) } }))) throw notFound();
    const publicData = await getPublicReviewBusiness({ data: { id: resolved.id } });
    const business = publicData.business;
    if (!business) throw notFound();
    const availability = businessAvailability(
      business.subscription_status as SubscriptionStatus,
      business.demo_end_date,
      new Date(),
      business.account_status as AccountStatus,
    );
    if (!availability.available) {
      return { business, available: false, destinations: [] as Destination[], selectedDestinationId: null as string | null, source: cleanSource(deps.src) };
    }
    const source = cleanSource(deps.src);
    const [destinations, qr] = await Promise.all([
      getPublicReviewDestinations({ data: { businessId: resolved.id } }),
      source ? getPublicReviewQrDestination({ data: { businessId: resolved.id, code: source } }) : Promise.resolve(null),
    ]);
    if (source) {
      await trackEvent({ data: { businessId: resolved.id, event: qr?.valid ? "qr_scan" : "review_page_view", source } });
    } else {
      await trackEvent({ data: { businessId: resolved.id, event: "review_page_view", source: "" } });
    }
    const fallbackGoogle = reviewDestination(
      business.google_place_id ?? "",
      business.manual_review_url ?? "",
      business.name ?? "",
      business.location ?? "",
    );
    const links = destinations as Destination[];
    const withGoogle = links.some((destination) => destination.platform_key === "google")
      ? links
      : [...links, {
        destination_id: "google-fallback",
        platform_key: "google",
        display_name: "Google Reviews",
        branch_name: "",
        destination_url: fallbackGoogle.url,
        sort_order: -1,
        is_default: true,
      }];
    const selected = deps.destinationId ?? qr?.destinationId ?? null;
    return {
      business,
      available: true,
      destinations: withGoogle,
      selectedDestinationId: withGoogle.some((destination) => destination.destination_id === selected) ? selected : null,
      source,
    };
  },
  head: ({ loaderData }) => {
    const name = loaderData?.business?.name?.trim() || "Business";
    const title = `Review ${name} — choose a platform`;
    const description = `Choose where to share your honest experience with ${name}. All ratings are welcome.`;
    const imageUrl = loaderData?.business?.logo_url;
    const absoluteImage = imageUrl && /^https:\/\//i.test(imageUrl) ? imageUrl : null;
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary" },
        ...(absoluteImage ? [{ property: "og:image", content: absoluteImage }, { name: "twitter:image", content: absoluteImage }] : []),
      ],
    };
  },
  component: ReviewDestinationsPage,
});

function ReviewDestinationsPage() {
  useBusinessPageTheme(Route.useParams().bid);
  const data = Route.useLoaderData();
  const openClick = useServerFn(trackEvent);
  const business = data.business;
  const logoUrl = business.logo_url && (/^https:\/\//i.test(business.logo_url) || /^data:image\//i.test(business.logo_url)) ? business.logo_url : "";

  async function openDestination(destination: Destination) {
    // Links to a site outside the known review platforms ask the visitor first, showing where they're going.
    let host = "";
    try { host = new URL(destination.destination_url).hostname.toLowerCase(); } catch { return; }
    if (!isTrustedReviewHost(host, business.website ?? "") && !window.confirm(`This button opens ${host}. Continue?`)) return;
    const source = reviewDestinationClickSource(destination.destination_id, data.source);
    try {
      await openClick({ data: { businessId: business.id, event: "review_destination_click", source } });
    } finally {
      window.location.assign(destination.destination_url);
    }
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <main className="mx-auto grid min-h-[calc(100vh-5rem)] w-full max-w-3xl content-start gap-8 px-4 py-10 sm:py-16">
        {logoUrl && <img src={logoUrl} alt={`${business.name} logo`} className="size-20 rounded-md border border-border object-contain" />}
        <header className="grid gap-3">
          <p className="text-sm text-muted-foreground">Share your honest experience</p>
          <h1 className="text-3xl font-semibold">{business.name}</h1>
          {business.location && <p className="text-muted-foreground">{business.location}</p>}
          <p className="max-w-2xl text-sm text-muted-foreground">Choose any review platform. Every rating and honest opinion is welcome.</p>
        </header>

        {!data.available ? (
          <section className="border-t border-border pt-6">
            <h2 className="text-lg font-medium">This review page is not active right now.</h2>
          </section>
        ) : (
          <section className="grid gap-3 border-t border-border pt-6" aria-label="Review destinations">
            <h2 className="text-lg font-medium">Choose a place to leave a review</h2>
            {(data.destinations as Destination[]).map((destination) => {
              const selected = destination.destination_id === data.selectedDestinationId;
              return <div key={destination.destination_id} className={`flex flex-wrap items-center justify-between gap-3 border-b border-border py-4 ${selected ? "border-l-2 border-l-primary pl-3" : ""}`}>
                <div className="min-w-0">
                  <h3 className="font-medium">{destination.display_name}</h3>
                  {destination.branch_name && <p className="text-sm text-muted-foreground">{destination.branch_name}</p>}
                </div>
                <Button variant={selected ? "hero" : "glass"} onClick={() => void openDestination(destination)}><ExternalLink /> Open {destination.display_name}</Button>
              </div>;
            })}
          </section>
        )}
      </main>
      <PlatformSupportCta />
    </div>
  );
}