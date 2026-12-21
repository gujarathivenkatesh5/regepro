import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Cake,
  Clock,
  ExternalLink,
  MessageCircle,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SectionCard } from "@/components/manage/shared";
import {
  getReadyFollowUps,
  type FollowUpActionLinks,
  type FollowUpSegmentItem,
} from "@/lib/followups.functions";
import { publicOrigin } from "@/lib/public-origin";

type SegmentKey = "lapsed" | "birthdays" | "uncontactedLeads";

function normalizeWaPhone(raw: string): string {
  const d = raw.replace(/\D/g, "");
  return d.length === 10 ? `91${d}` : d;
}

function buildTargetUrl(links: FollowUpActionLinks, sourceTag: FollowUpSegmentItem["sourceTag"]): string {
  const origin = publicOrigin();
  const basePath = links.offerPath ?? links.loyaltyPath ?? links.bookingPath;
  if (!basePath) return "";
  const sep = basePath.includes("?") ? "&" : "?";
  return `${origin}${basePath}${sep}src=${sourceTag}`;
}

function buildMessage(
  businessName: string,
  item: FollowUpSegmentItem,
  links: FollowUpActionLinks,
): string {
  const first = item.name.trim().split(/\s+/)[0] || "there";
  const url = buildTargetUrl(links, item.sourceTag);
  const cta = url
    ? links.offerPath
      ? ` Here's an active offer for you: ${url}`
      : links.loyaltyPath
        ? ` Join our rewards card here: ${url}`
        : ` Book your next visit here: ${url}`
    : "";

  if (item.sourceTag === "birthday") {
    return `Happy Birthday ${first}! Warm wishes from all of us at ${businessName}.${cta}`;
  }
  if (item.sourceTag === "lead_followup") {
    return `Hi ${first}, thanks for reaching out to ${businessName}! Just following up to see how we can help.${cta}`;
  }
  return `Hi ${first}, we've missed seeing you at ${businessName}! We'd love to welcome you back soon.${cta}`;
}

export function ReadyFollowUpsPanel({ businessId }: { businessId: string }) {
  const loadFn = useServerFn(getReadyFollowUps);
  const [segment, setSegment] = useState<SegmentKey>("lapsed");

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ["ready-followups", businessId],
    queryFn: () => loadFn({ data: { businessId } }),
  });

  const activeItems =
    segment === "lapsed"
      ? (data?.lapsed ?? [])
      : segment === "birthdays"
        ? (data?.birthdays ?? [])
        : (data?.uncontactedLeads ?? []);

  const primaryLinkLabel = data?.links.offerCode
    ? `Offer ${data.links.offerCode}`
    : data?.links.loyaltyProgramName
      ? `Stamp Card (${data.links.loyaltyProgramName})`
      : data?.links.bookingEnabled
        ? "Booking Page"
        : "No active offer/card/booking link yet";

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <ShieldCheck className="size-4 text-success" />
          <span>
            Opt-outs &amp; unconsented contacts are automatically excluded
            {data ? ` (${data.totals.suppressedOptOuts} suppressed)` : ""}.
          </span>
          {data && (
            <Badge variant="outline" className="gap-1">
              <ExternalLink className="size-3" /> Pre-filled link: {primaryLinkLabel}
            </Badge>
          )}
        </div>
        <Button
          size="sm"
          variant="outline"
          disabled={isFetching}
          onClick={() => void refetch()}
        >
          <RefreshCw className={isFetching ? "size-3.5 animate-spin" : "size-3.5"} /> Refresh
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            {
              key: "lapsed",
              label: "Lapsed 30+ days",
              count: data?.totals.lapsed ?? 0,
              icon: Clock,
            },
            {
              key: "birthdays",
              label: "Upcoming birthdays (7d)",
              count: data?.totals.birthdays ?? 0,
              icon: Cake,
            },
            {
              key: "uncontactedLeads",
              label: "Uncontacted leads (>24h)",
              count: data?.totals.uncontactedLeads ?? 0,
              icon: UserCheck,
            },
          ] as const
        ).map(({ key, label, count, icon: Icon }) => (
          <Button
            key={key}
            size="sm"
            variant={segment === key ? "hero" : "outline"}
            onClick={() => setSegment(key)}
          >
            <Icon className="size-3.5" /> {label}
            <Badge
              variant={segment === key ? "secondary" : "outline"}
              className="ml-1 tabular-nums"
            >
              {isLoading ? "…" : count}
            </Badge>
          </Button>
        ))}
      </div>

      <SectionCard
        title={
          segment === "lapsed"
            ? "Lapsed customers (30+ days)"
            : segment === "birthdays"
              ? "Upcoming birthdays (next 7 days)"
              : "Uncontacted leads (older than 24 hours)"
        }
        description="One-click WhatsApp and SMS links pre-filled with your active offer, stamp card, or booking URL. Messages open in your device so you stay in control."
      >
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error instanceof Error ? error.message : "Could not load follow-up queue."}
          </p>
        ) : isLoading ? (
          <div className="h-32 animate-pulse rounded-xl bg-muted/40" />
        ) : activeItems.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            {segment === "lapsed"
              ? "No consented customers are 30+ days lapsed right now."
              : segment === "birthdays"
                ? "No consented customer birthdays in the next 7 days."
                : "All consented leads have been contacted within 24 hours."}
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {activeItems.map((item) => {
              const msg = buildMessage(data!.businessName, item, data!.links);
              const waPhone = normalizeWaPhone(item.phone);
              const smsPhone = item.phone.replace(/[^\d+]/g, "");
              const waHref = `https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`;
              const smsHref = `sms:${smsPhone}?body=${encodeURIComponent(msg)}`;
              return (
                <li
                  key={`${item.sourceTag}-${item.id}`}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">{item.name}</p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {item.phone} · {item.detail}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.channels.whatsapp && (
                      <Button asChild size="sm" variant="hero" className="h-8 text-xs">
                        <a href={waHref} target="_blank" rel="noopener noreferrer">
                          <MessageCircle className="size-3.5" /> WhatsApp
                        </a>
                      </Button>
                    )}
                    {item.channels.sms && (
                      <Button asChild size="sm" variant="outline" className="h-8 text-xs">
                        <a href={smsHref}>
                          <MessageSquare className="size-3.5" /> SMS
                        </a>
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}
