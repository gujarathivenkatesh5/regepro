import { useEffect, useRef } from "react";
import { useReviewLinkTracking } from "@/hooks/use-review-link-tracking";
import { toast } from "sonner";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { getPublicBusinessTheme } from "@/lib/public-review.functions";
import { businessThemeHeadScripts } from "@/lib/theme";
import { z } from "zod";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PlatformSupportCta } from "@/components/brand/BrandContact";
import { getDefaultReviewPlatform, getPublicReviewDestinations, getPublicReviewQrDestination, resolveBid } from "@/lib/public.functions";
import { getPublicReviewBusiness, getPublicQrAvailable } from "@/lib/public-review.functions";
import { cleanSource } from "@/lib/growth-rules";
import { reviewDestination, businessAvailability, type AccountStatus, type SubscriptionStatus } from "@/lib/review-rules";
import { trackEvent } from "@/lib/growth-public.functions";
import { BUILT_IN_DEFAULT_PLATFORM, isTrustedReviewHost, resolveSharePlatforms, type PublicPlatformRow, type SharePlatform } from "@/lib/review-platforms";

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
      const businessTheme = await getPublicBusinessTheme({ data: { id: resolved.id } }).catch(() => null);
      return { business, available: false, destinations: [] as SharePlatform[], selectedDestinationId: null as string | null, source: cleanSource(deps.src), isValidQr: false, businessTheme };
    }
    const source = cleanSource(deps.src);
    const [destinations, qr, defaultPlatform, businessTheme] = await Promise.all([
      getPublicReviewDestinations({ data: { businessId: resolved.id } }),
      source ? getPublicReviewQrDestination({ data: { businessId: resolved.id, code: source } }) : Promise.resolve(null),
      getDefaultReviewPlatform().catch(() => BUILT_IN_DEFAULT_PLATFORM),
      getPublicBusinessTheme({ data: { id: resolved.id } }).catch(() => null),
    ]);
    // Same list as the review page: the owner's own links, else the platform default, else none.
    const withGoogle = resolveSharePlatforms(
      reviewDestination(business.google_place_id ?? "", business.manual_review_url ?? "", business.name ?? "", business.location ?? ""),
      destinations as PublicPlatformRow[],
      defaultPlatform,
    );
    const selected = deps.destinationId ?? qr?.destinationId ?? null;
    return {
      business,
      available: true,
      destinations: withGoogle,
      selectedDestinationId: withGoogle.some((destination) => destination.id === selected) ? selected : null,
      source,
      isValidQr: qr?.valid === true,
      businessTheme,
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
      scripts: businessThemeHeadScripts(loaderData?.businessTheme),
    };
  },
  component: ReviewDestinationsPage,
});

function ReviewDestinationsPage() {
  const data = Route.useLoaderData();
  useBusinessPageTheme(Route.useParams().bid, data.businessTheme);
  const openClick = useReviewLinkTracking();
  const business = data.business;
  const trackedRef = useRef("");
  useEffect(() => {
    if (!data.available) return;
    const key = `${business.id}:${data.source}:${data.isValidQr ? 1 : 0}`;
    if (trackedRef.current === key) return;
    trackedRef.current = key;
    void trackEvent({
      data: {
        businessId: business.id,
        event: data.source && data.isValidQr ? "qr_scan" : "review_page_view",
        source: data.source,
      },
    }).catch(() => undefined);
  }, [business.id, data.available, data.source, data.isValidQr]);
  const logoUrl = business.logo_url && (/^https:\/\//i.test(business.logo_url) || /^data:image\//i.test(business.logo_url)) ? business.logo_url : "";

  async function openDestination(destination: SharePlatform) {
    // Links to a site outside the known review platforms ask the visitor first, showing where they're going.
    if (!isTrustedReviewHost(destination.host, business.website ?? "") && !window.confirm(`This button opens ${destination.host}. Continue?`)) return;
    try {
      await openClick(business.id, destination.id);
    } catch {
      toast.error("This click couldn't be recorded. Continuing to your chosen platform.");
    }
    window.location.assign(destination.url);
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
            {!data.destinations.length && <p className="text-sm text-muted-foreground">This business hasn't added a public review link yet. Please ask the business for its review link.</p>}
            {data.destinations.map((destination) => {
              const selected = destination.id === data.selectedDestinationId;
              return <div key={destination.id} className={`flex flex-wrap items-center justify-between gap-3 border-b border-border py-4 ${selected ? "border-l-2 border-l-primary pl-3" : ""}`}>
                <div className="min-w-0">
                  <h3 className="font-medium">{destination.name}</h3>
                  {(destination.branch || destination.note) && <p className="text-sm text-muted-foreground">{destination.branch || destination.note}</p>}
                </div>
                <Button variant={selected ? "hero" : "glass"} className="min-h-11" onClick={() => void openDestination(destination)}><ExternalLink /> Open {destination.name}</Button>
              </div>;
            })}
          </section>
        )}
      </main>
      <PlatformSupportCta />
    </div>
  );
}