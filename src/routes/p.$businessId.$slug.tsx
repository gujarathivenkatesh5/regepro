import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { getPublicBusinessTheme } from "@/lib/public-review.functions";
import { routeBusinessKey } from "@/lib/route-business-key";
import { businessThemeHeadScripts } from "@/lib/theme";
import { useEffect } from "react";
import { PlatformSupportCta } from "@/components/brand/BrandContact";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { LandingView } from "@/components/landing/LandingView";
import { getLandingPage, submitLead, trackEvent } from "@/lib/growth-public.functions";
import { cleanSource } from "@/lib/growth-rules";
import { canonical } from "@/lib/seo";

export const Route = createFileRoute("/p/$businessId/$slug")({
  staticData: { sitemap: true },
  validateSearch: z.object({ src: z.string().max(60).optional() }),
  loader: async ({ params }) => {
    if (
      params.slug.length > 60 ||
      !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(params.slug)
    ) throw notFound();
    const resolvedId = await routeBusinessKey(params.businessId);
    if (!resolvedId) throw notFound();
    const [data, businessTheme] = await Promise.all([
      getLandingPage({ data: { businessId: resolvedId, slug: params.slug } }),
      getPublicBusinessTheme({ data: { id: resolvedId } }).catch(() => null),
    ]);
    if (!data) throw notFound();
    return { ...data, businessTheme };
  },
  head: ({ loaderData, params }) => {
    if (!loaderData) return { meta: [{ title: "Page not found" }] };
    const { page, business: b } = loaderData;
    const title = page.seo_title || `${page.title} — ${b.name}`;
    const desc = page.seo_description || b.description || `${page.title} by ${b.name}${b.location ? ` in ${b.location}` : ""}.`;
    const meta: Array<Record<string, string>> = [
      { title },
      { name: "description", content: desc },
      { property: "og:title", content: title },
      { property: "og:description", content: desc },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: page.og_image ? "summary_large_image" : "summary" },
    ];
    if (page.noindex) meta.push({ name: "robots", content: "noindex, nofollow" });
    if (page.og_image.startsWith("https://")) meta.push({ property: "og:image", content: page.og_image }, { name: "twitter:image", content: page.og_image });
    const address = [b.address, b.city, b.state, b.postal_code].filter(Boolean).join(", ") || b.location;
    const ld = {
      "@context": "https://schema.org",
      "@type": "LocalBusiness",
      name: b.name,
      description: b.description || undefined,
      telephone: b.phone || undefined,
      email: b.business_email || undefined,
      url: b.website || undefined,
      image: b.logo_url?.startsWith("https://") ? b.logo_url : undefined,
      address: address ? { "@type": "PostalAddress", streetAddress: b.address || undefined, addressLocality: b.city || b.location || undefined, addressRegion: b.state || undefined, postalCode: b.postal_code || undefined } : undefined,
    };
    return {
      meta,
      links: [canonical(`/p/${params.businessId}/${params.slug}`)],
      scripts: [
        ...businessThemeHeadScripts(loaderData?.businessTheme),
        { type: "application/ld+json", children: JSON.stringify(ld).replace(/</g, "\\u003c") },
      ],
    };
  },
  notFoundComponent: () => (
    <div className="grid min-h-screen place-items-center px-4 text-center">
      <div>
        <h1 className="text-2xl font-bold">Page not found</h1>
        <p className="mt-2 text-muted-foreground">This page may have been unpublished. Please check the link.</p>
        <PlatformSupportCta />
      </div>
    </div>
  ),
  component: LandingRoute,
});

function LandingRoute() {
  const { page, business, customLinks, businessTheme } = Route.useLoaderData();
  useBusinessPageTheme(Route.useParams().businessId, businessTheme);
  const { src } = Route.useSearch();
  const track = useServerFn(trackEvent);
  const lead = useServerFn(submitLead);
  const source = cleanSource(src);

  useEffect(() => {
    void track({ data: { businessId: business.id, event: "landing_view", source, pageId: page.id } }).catch(() => undefined);
  }, [business.id, page.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <LandingView
      business={business}
      page={page}
      customLinks={customLinks}
      onTrack={(event) => void track({ data: { businessId: business.id, event, source, pageId: page.id } }).catch(() => undefined)}
      onLead={async (v) => {
        await lead({ data: { businessId: business.id, pageId: page.id, source: "landing_page", campaign: source, ...v } });
      }}
    />
  );
}
