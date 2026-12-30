import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight, CalendarCheck, Gift, Star, Ticket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatDiscountLabel } from "@/lib/promotion-engine";
import { getPublicNextVisitLoop } from "@/lib/retention-public.functions";

export function NextVisitLoopCard({
  businessId,
  hideReviewLink = false,
  hideBookLink = false,
  reviewSearch,
  className = "",
}: {
  businessId: string;
  hideReviewLink?: boolean;
  hideBookLink?: boolean;
  reviewSearch?: { order: string; t: string };
  className?: string;
}) {
  const { data, isError, error, refetch } = useQuery({
    queryKey: ["public-next-visit-loop", businessId],
    queryFn: () => getPublicNextVisitLoop({ data: { businessId } }),
    staleTime: 60_000,
    retry: false,
  });

  if (isError) {
    return (
      <section
        role="alert"
        aria-label="Come back & save"
        className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card p-4 text-left text-xs ${className}`}
      >
        <span className="text-muted-foreground">
          {error instanceof Error ? error.message : "Could not load offers & next-visit links."}
        </span>
        <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
          Retry
        </Button>
      </section>
    );
  }

  if (!data) return null;

  const showBook = !hideBookLink && data.bookingEnabled;
  const showReview = !hideReviewLink;
  const hasAny =
    data.offers.length > 0 || data.loyaltyPrograms.length > 0 || showBook || showReview;
  if (!hasAny) return null;

  return (
    <section
      aria-label="Come back & save"
      className={`grid gap-3 rounded-2xl border border-border bg-card p-4 text-left ${className}`}
    >
      <div>
        <h2 className="text-sm font-semibold">For your next visit</h2>
        <p className="text-xs text-muted-foreground">
          Offers and rewards from {data.businessName} — available to every customer.
        </p>
      </div>

      {data.offers.length > 0 && (
        <div className="grid gap-2">
          {data.offers.map((offer) => (
            <Link
              key={offer.id}
              to="/offer/$code"
              params={{ code: offer.code }}
              className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-alt px-3 py-2.5 text-sm transition-colors hover:border-primary/50"
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <Ticket className="size-4 shrink-0 text-primary" aria-hidden />
                <span className="min-w-0">
                  <span className="block truncate font-medium">{offer.title}</span>
                  <span className="block truncate text-xs text-muted-foreground tabular-nums">
                    {formatDiscountLabel(offer.discount_type, offer.discount_value)} · Code{" "}
                    <span className="font-mono">{offer.code}</span>
                  </span>
                </span>
              </span>
              <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          ))}
        </div>
      )}

      {data.loyaltyPrograms.length > 0 && (
        <div className="grid gap-2">
          {data.loyaltyPrograms.map((prog) => (
            <Link
              key={prog.id}
              to="/join/$programId"
              params={{ programId: prog.id }}
              className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-alt px-3 py-2.5 text-sm transition-colors hover:border-primary/50"
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <Gift className="size-4 shrink-0 text-primary" aria-hidden />
                <span className="min-w-0">
                  <span className="block truncate font-medium">{prog.name}</span>
                  <span className="block truncate text-xs text-muted-foreground tabular-nums">
                    {prog.stamps_required} stamps → {prog.reward}
                  </span>
                </span>
              </span>
              <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          ))}
        </div>
      )}

      {(showBook || showReview) && (
        <div className="flex flex-wrap gap-2 pt-0.5">
          {showBook && (
            <Button asChild variant="outline" size="sm">
              <Link to="/book/$businessId" params={{ businessId }}>
                <CalendarCheck className="size-4" aria-hidden /> Book again
              </Link>
            </Button>
          )}
          {showReview && (
            <Button asChild variant="outline" size="sm">
              <Link
                to="/r/$businessId"
                params={{ businessId }}
                {...(reviewSearch ? { search: reviewSearch } : {})}
              >
                <Star className="size-4" aria-hidden /> Leave a review
              </Link>
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
