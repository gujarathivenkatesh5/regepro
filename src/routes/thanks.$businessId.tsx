import { useReviewLinkTracking } from "@/hooks/use-review-link-tracking";
import { toast } from "sonner";
import { useEffect, useState } from "react";
import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { getPublicBusinessTheme } from "@/lib/public-review.functions";
import { getStayPage } from "@/lib/operations-public.functions";
import { routeBusinessKey } from "@/lib/route-business-key";
import { businessThemeHeadScripts } from "@/lib/theme";
import { PlatformSupportCta } from "@/components/brand/BrandContact";
import { NextVisitLoopCard } from "@/components/public/NextVisitLoopCard";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ExternalLink, HeartHandshake, Link2, Lock, MessageSquare, Star } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/thanks/$businessId")({
  staticData: { sitemap: false },
  loader: async ({ params }) => {
    const resolvedId = await routeBusinessKey(params.businessId);
    const idForTheme = resolvedId ?? params.businessId;
    const [businessTheme, stayCard] = await Promise.all([
      getPublicBusinessTheme({ data: { id: idForTheme } }).catch(() => null),
      resolvedId
        ? getStayPage({ data: { businessId: resolvedId } }).catch(() => null)
        : Promise.resolve(null),
    ]);
    return {
      resolvedBusinessId: resolvedId,
      businessTheme,
      business: stayCard?.business ?? null,
    };
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title: loaderData?.business?.name
          ? `Thank you — ${loaderData.business.name}`
          : "Thank you for your feedback — ReviewGeniePro",
      },
      { name: "description", content: "Your feedback has been sent privately to the business owner." },
      { property: "og:title", content: "Thank you for your feedback" },
      {
        property: "og:description",
        content: "Your feedback has been sent privately to the business owner.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
    scripts: businessThemeHeadScripts(loaderData?.businessTheme),
  }),
  component: ThanksPage,
});

type Stored = {
  rating: number;
  submittedAt: string;
  businessName: string;
  reviewUrl?: string;
  reviewDestinationId?: string;
  reviewLocationId?: string | null;
  businessId?: string;
  googleLabel?: string;
  thankYou?: string;
  extraLink?: { label: string; url: string } | null;
};

function defaultThankYouCopy(rating: number): string {
  if (rating === 0) {
    return "Thank you for taking a moment to share your feedback. Your thoughts help us keep improving every visit.";
  }
  if (rating >= 4) {
    return "Thank you for your kind feedback! We're glad you had a great experience.";
  }
  if (rating === 3) {
    return "We appreciate your honest feedback and will use it to do better.";
  }
  return "We're truly sorry about your experience. The owner will look into it personally.";
}

function ThanksPage() {
  const { businessId } = Route.useParams();
  const { businessTheme, resolvedBusinessId, business } = Route.useLoaderData();
  const resolvedId = resolvedBusinessId ?? businessId;
  useBusinessPageTheme(resolvedId, businessTheme);
  const [info, setInfo] = useState<Stored | null>(null);
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("rgp_feedback");
      if (raw) setInfo(JSON.parse(raw) as Stored);
    } catch {
      /* ignore */
    }
  }, []);
  const trackLink = useReviewLinkTracking();
  const rating = info?.rating ?? 0;
  const displayName = info?.businessName || business?.name || "";
  const logoUrl = business?.logo_url?.trim() ?? "";
  const isPrivateLowRating = rating >= 1 && rating <= 3;

  return (
    <div className="grid min-h-screen place-items-center px-4 py-8">
      <div className="glass w-full max-w-md animate-rise rounded-3xl p-8 text-center">
        {logoUrl ? (
          <img
            src={logoUrl}
            alt={displayName}
            className="mx-auto mb-3 size-14 rounded-2xl border border-border bg-card object-contain p-1 shadow-xs"
          />
        ) : (
          <HeartHandshake className="mx-auto size-12 text-primary" />
        )}
        <h1 className="mt-2 text-2xl font-bold">
          Thank you{displayName ? ` for helping ${displayName}` : ""}
        </h1>
        {business?.location && (
          <p className="mt-0.5 text-xs text-muted-foreground">{business.location}</p>
        )}

        {isPrivateLowRating && (
          <div className="mt-3 flex justify-center">
            <Badge variant="secondary" className="gap-1.5 px-3 py-1 text-xs">
              <Lock className="size-3 shrink-0 text-primary" aria-hidden />
              Private to business owner · Not posted publicly
            </Badge>
          </div>
        )}

        <p className="mt-3 text-muted-foreground">
          {info?.thankYou?.trim() || defaultThankYouCopy(rating)}
        </p>

        {rating > 0 && (
          <div className="mt-4 flex justify-center gap-1" aria-label={`Rated ${rating} out of 5 stars`}>
            {[1, 2, 3, 4, 5].map((i) => (
              <Star
                key={i}
                className={i <= rating ? "size-5 fill-star text-star" : "size-5 text-muted-foreground/40"}
              />
            ))}
          </div>
        )}

        {info?.submittedAt && (
          <p className="mt-3 text-xs text-muted-foreground">
            Received {new Date(info.submittedAt).toLocaleString("en-IN")}
          </p>
        )}

        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {isPrivateLowRating && resolvedId && (
            <Button asChild variant="outline">
              <Link to="/support/$businessId" params={{ businessId: resolvedId }}>
                <MessageSquare className="size-4" aria-hidden /> Open support / direct message
              </Link>
            </Button>
          )}
          {info?.reviewUrl?.startsWith("https://") && (
            <Button asChild variant="glass">
              <a
                href={info.reviewUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  if (info.reviewDestinationId && info.businessId) {
                    void trackLink(
                      info.businessId,
                      info.reviewDestinationId,
                      info.reviewLocationId ?? null,
                    ).catch(() => toast.error("This platform click couldn't be recorded."));
                  }
                }}
              >
                <ExternalLink /> {info.googleLabel?.trim() || "Post a public review"}
              </a>
            </Button>
          )}
          {info?.extraLink?.url?.startsWith("https://") && (
            <Button asChild variant="glass">
              <a href={info.extraLink.url} target="_blank" rel="noopener noreferrer">
                <Link2 /> {info.extraLink.label}
              </a>
            </Button>
          )}
          <Button asChild variant="ghost">
            <Link to="/r/$businessId" params={{ businessId }}>
              Back to review page
            </Link>
          </Button>
        </div>

        <p className="mt-3 text-xs text-muted-foreground">Posting publicly is always your choice.</p>
        {resolvedBusinessId && (
          <NextVisitLoopCard businessId={resolvedBusinessId} hideReviewLink className="mt-6" />
        )}
        <PlatformSupportCta />
      </div>
    </div>
  );
}
