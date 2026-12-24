import { useReviewLinkTracking } from "@/hooks/use-review-link-tracking";
import { toast } from "sonner";
import { useEffect, useState } from "react";
import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { getPublicBusinessTheme } from "@/lib/public-review.functions";
import { routeBusinessKey } from "@/lib/route-business-key";
import { businessThemeHeadScripts } from "@/lib/theme";
import { PlatformSupportCta } from "@/components/brand/BrandContact";
import { NextVisitLoopCard } from "@/components/public/NextVisitLoopCard";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ExternalLink, HeartHandshake, Link2, Star } from "lucide-react";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/thanks/$businessId")({
  staticData: { sitemap: false },
  loader: async ({ params }) => {
    const resolvedId = await routeBusinessKey(params.businessId);
    const idForTheme = resolvedId ?? params.businessId;
    return {
      resolvedBusinessId: resolvedId,
      businessTheme: await getPublicBusinessTheme({ data: { id: idForTheme } }).catch(() => null),
    };
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: "Thank you for your feedback — ReviewGeniePro" },
      { name: "description", content: "Your feedback has been sent privately to the business owner." },
      { property: "og:title", content: "Thank you for your feedback" },
      { property: "og:description", content: "Your feedback has been sent privately to the business owner." },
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

function ThanksPage() {
  const { businessId } = Route.useParams();
  const { businessTheme, resolvedBusinessId } = Route.useLoaderData();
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
  return (
    <div className="grid min-h-screen place-items-center px-4">
      <div className="glass w-full max-w-md animate-rise rounded-3xl p-8 text-center">
        <HeartHandshake className="mx-auto size-12 text-primary" />
        <h1 className="mt-4 text-2xl font-bold">Thank you{info?.businessName ? ` for helping ${info.businessName}` : ""}</h1>
        <p className="mt-2 text-muted-foreground">
          {info?.thankYou?.trim() ||
            (rating === 3
              ? "We appreciate your honest feedback and will use it to do better."
              : "We're truly sorry about your experience. The owner will look into it personally.")}
        </p>
        {rating > 0 && (
          <div className="mt-4 flex justify-center gap-1">
            {[1, 2, 3, 4, 5].map((i) => (
              <Star key={i} className={i <= rating ? "size-5 fill-star text-star" : "size-5 text-muted-foreground/40"} />
            ))}
          </div>
        )}
        {info?.submittedAt && (
          <p className="mt-3 text-xs text-muted-foreground">
            Received {new Date(info.submittedAt).toLocaleString("en-IN")}
          </p>
        )}
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {info?.reviewUrl?.startsWith("https://") && (
            <Button asChild variant="glass">
              <a href={info.reviewUrl} target="_blank" rel="noopener noreferrer" onClick={() => { if (info.reviewDestinationId && info.businessId) void trackLink(info.businessId, info.reviewDestinationId, info.reviewLocationId ?? null).catch(() => toast.error("This platform click couldn't be recorded.")); }}>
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
            <Link to="/r/$businessId" params={{ businessId }}>Back to review page</Link>
          </Button>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">Posting publicly is always your choice.</p>
        {resolvedBusinessId && <NextVisitLoopCard businessId={resolvedBusinessId} hideReviewLink className="mt-6" />}
        <PlatformSupportCta />
      </div>
    </div>
  );
}
