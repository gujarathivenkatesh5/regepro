import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Cake,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  MessageCircle,
  MessageSquare,
  RefreshCw,
  Search,
  ShieldCheck,
  Undo2,
  UserCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/manage/shared";
import {
  getReadyFollowUps,
  markFollowUpContacted,
  type FollowUpActionLinks,
  type FollowUpsPayload,
  type FollowUpSegmentItem,
} from "@/lib/followups.functions";
import {
  followUpChannelLabel,
  followUpRowKey,
  type FollowUpContactChannel,
} from "@/lib/followups-rules";
import { detectRecipientKind } from "@/lib/crm-prompts";
import { publicOrigin } from "@/lib/public-origin";
import { formatPhoneForWhatsApp } from "@/lib/world-locale";
import { useCrmRefs } from "./useCrmRefs";
import { cn } from "@/lib/utils";

type SegmentKey = "lapsed" | "birthdays" | "uncontactedLeads";
type StatusFilter = "pending" | "contacted" | "all";
const PAGE_STEP = 50;

function buildTargetUrl(
  links: FollowUpActionLinks,
  sourceTag: FollowUpSegmentItem["sourceTag"],
): string {
  const origin = publicOrigin();
  const basePath = links.offerPath ?? links.loyaltyPath ?? links.bookingPath;
  if (!basePath) return "";
  const sep = basePath.includes("?") ? "&" : "?";
  return `${origin}${basePath}${sep}src=${sourceTag}`;
}

function dialDigits(phone: string | null | undefined, country?: string | null): string {
  const raw = (phone ?? "").trim();
  if (!raw) return "";
  const rawDigits = raw.replace(/\D/g, "");
  if (!rawDigits) return "";
  if (raw.startsWith("+")) {
    return rawDigits.length >= 7 && rawDigits.length <= 15 ? rawDigits : "";
  }
  if (rawDigits.startsWith("00")) {
    const intl = rawDigits.slice(2);
    return intl.length >= 7 && intl.length <= 15 ? intl : "";
  }
  const stripped = rawDigits.replace(/^0+/, "");
  if (stripped.length < 7 || stripped.length > 15) return "";
  const formatted = formatPhoneForWhatsApp(stripped, country).replace(/\D/g, "");
  return formatted.length >= 7 && formatted.length <= 15 ? formatted : "";
}

function buildMessage(
  businessName: string,
  item: FollowUpSegmentItem,
  links: FollowUpActionLinks,
): string {
  const recipient = detectRecipientKind(
    item.name,
    item.company,
    item.entityType,
    item.contactPerson,
  );
  const first =
    recipient.kind === "business"
      ? `${item.name.trim()} team`
      : recipient.kind === "person_at_business" && item.contactPerson?.trim()
        ? item.contactPerson.trim().split(/\s+/)[0] || item.name.trim()
        : item.name.trim().split(/\s+/)[0] || "there";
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

function patchPayloadItem(
  prev: FollowUpsPayload,
  segment: SegmentKey,
  targetId: string,
  next: {
    contactedAt: string | null;
    contactedChannel: FollowUpContactChannel | null;
    contactedActivityId: string | null;
  },
): FollowUpsPayload {
  const updateList = (list: FollowUpSegmentItem[]) =>
    list.map((item) =>
      item.id === targetId
        ? {
            ...item,
            contactedAt: next.contactedAt,
            contactedChannel: next.contactedChannel,
            contactedActivityId: next.contactedActivityId,
            ...(item.sourceTag === "lead_followup"
              ? { leadStatus: next.contactedAt ? "contacted" : "new" }
              : {}),
          }
        : item,
    );

  const lapsed = segment === "lapsed" ? updateList(prev.lapsed) : prev.lapsed;
  const birthdays = segment === "birthdays" ? updateList(prev.birthdays) : prev.birthdays;
  const uncontactedLeads =
    segment === "uncontactedLeads" ? updateList(prev.uncontactedLeads) : prev.uncontactedLeads;

  return {
    ...prev,
    lapsed,
    birthdays,
    uncontactedLeads,
    totals: {
      ...prev.totals,
      lapsed: lapsed.filter((x) => !x.contactedAt).length,
      birthdays: birthdays.filter((x) => !x.contactedAt).length,
      uncontactedLeads: uncontactedLeads.filter((x) => !x.contactedAt).length,
      lapsedTotal: lapsed.length,
      birthdaysTotal: birthdays.length,
      uncontactedLeadsTotal: uncontactedLeads.length,
    },
  };
}

export function ReadyFollowUpsPanel({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const refs = useCrmRefs(businessId);
  const loadFn = useServerFn(getReadyFollowUps);
  const markFn = useServerFn(markFollowUpContacted);
  const [segment, setSegment] = useState<SegmentKey>("lapsed");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("pending");
  const [query, setQuery] = useState("");
  const [visibleLimit, setVisibleLimit] = useState(PAGE_STEP);
  // Track busy state strictly per (businessId:sourceTag:id) row so one click never locks or mutates other rows or businesses.
  const [busyKeys, setBusyKeys] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    setSegment("lapsed");
    setStatusFilter("pending");
    setQuery("");
    setVisibleLimit(PAGE_STEP);
  }, [businessId]);

  const queryKey = ["ready-followups", businessId] as const;
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey,
    queryFn: () => loadFn({ data: { businessId } }),
  });

  const segmentItems = useMemo(() => {
    if (!data) return [];
    if (segment === "lapsed") return data.lapsed;
    if (segment === "birthdays") return data.birthdays;
    return data.uncontactedLeads;
  }, [data, segment]);

  const pendingCount = useMemo(
    () => segmentItems.filter((x) => !x.contactedAt).length,
    [segmentItems],
  );
  const contactedCount = segmentItems.length - pendingCount;

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return segmentItems.filter((item) => {
      if (statusFilter === "pending" && item.contactedAt) return false;
      if (statusFilter === "contacted" && !item.contactedAt) return false;
      if (q && !`${item.name} ${item.phone} ${item.detail}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [segmentItems, statusFilter, query]);

  const displayedItems = filteredItems.slice(0, visibleLimit);

  const primaryLinkLabel = data?.links.offerCode
    ? `Offer ${data.links.offerCode}`
    : data?.links.loyaltyProgramName
      ? `Stamp Card (${data.links.loyaltyProgramName})`
      : data?.links.bookingEnabled
        ? "Booking Page"
        : "No active offer/card/booking link yet";

  function switchSegment(next: SegmentKey) {
    setSegment(next);
    setVisibleLimit(PAGE_STEP);
  }

  async function setContacted(
    item: FollowUpSegmentItem,
    contacted: boolean,
    channel: FollowUpContactChannel,
    targetBusinessId = businessId,
  ) {
    const busyKey = `${targetBusinessId}:${followUpRowKey(item.sourceTag, item.id)}`;
    if (busyKeys.has(busyKey)) return;
    const itemSegment: SegmentKey =
      item.sourceTag === "winback"
        ? "lapsed"
        : item.sourceTag === "birthday"
          ? "birthdays"
          : "uncontactedLeads";
    const targetQueryKey = ["ready-followups", targetBusinessId] as const;

    setBusyKeys((prev) => {
      const next = new Set(prev);
      next.add(busyKey);
      return next;
    });

    try {
      const res = await markFn({
        data: {
          businessId: targetBusinessId,
          sourceTag: item.sourceTag,
          targetId: item.id,
          channel,
          contacted,
        },
      });
      qc.setQueryData<FollowUpsPayload>(targetQueryKey, (prev) =>
        prev
          ? patchPayloadItem(prev, itemSegment, item.id, {
              contactedAt: res.contactedAt,
              contactedChannel: res.contactedChannel,
              contactedActivityId: res.contactedActivityId,
            })
          : prev,
      );
      void qc.invalidateQueries({ queryKey: ["leads", targetBusinessId] });
      void qc.invalidateQueries({ queryKey: ["crm-followups", targetBusinessId] });
      void qc.invalidateQueries({ queryKey: ["crm-activities", targetBusinessId] });
      void qc.invalidateQueries({ queryKey: ["role-calendar", targetBusinessId] });
      toast.success(
        contacted
          ? `${item.name} marked contacted (${followUpChannelLabel(channel)})`
          : `${item.name} moved back to pending`,
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update follow-up status.");
    } finally {
      setBusyKeys((prev) => {
        const next = new Set(prev);
        next.delete(busyKey);
        return next;
      });
    }
  }

  function promptMarkAfterSend(item: FollowUpSegmentItem, channel: FollowUpContactChannel) {
    if (item.contactedAt) return;
    const targetBusinessId = businessId;
    const label = followUpChannelLabel(channel);
    toast(`Opened ${label} for ${item.name}`, {
      action: {
        label: "Mark contacted",
        onClick: () => void setContacted(item, true, channel, targetBusinessId),
      },
    });
  }

  return (
    <div className="grid min-w-0 gap-4">
      <div className="flex flex-col justify-between gap-3 rounded-2xl border border-border bg-card p-4 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <ShieldCheck className="size-4 shrink-0 text-success" aria-hidden />
          <span>
            Opt-outs &amp; unconsented contacts are automatically excluded
            {data ? ` (${data.totals.suppressedOptOuts} suppressed)` : ""}.
          </span>
          {data && (
            <Badge variant="outline" className="max-w-full gap-1 truncate">
              <ExternalLink className="size-3 shrink-0" aria-hidden />
              <span className="truncate">Pre-filled link: {primaryLinkLabel}</span>
            </Badge>
          )}
        </div>
        <Button
          size="sm"
          variant="outline"
          disabled={isFetching}
          onClick={() => void refetch()}
          className="w-full shrink-0 sm:w-auto"
        >
          <RefreshCw className={cn("size-3.5", isFetching && "animate-spin")} /> Refresh
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            {
              key: "lapsed",
              label: "Lapsed 30+ days",
              pending: data?.totals.lapsed ?? 0,
              total: data?.totals.lapsedTotal ?? 0,
              icon: Clock,
            },
            {
              key: "birthdays",
              label: "Upcoming birthdays (7d)",
              pending: data?.totals.birthdays ?? 0,
              total: data?.totals.birthdaysTotal ?? 0,
              icon: Cake,
            },
            {
              key: "uncontactedLeads",
              label: "Uncontacted leads (>24h)",
              pending: data?.totals.uncontactedLeads ?? 0,
              total: data?.totals.uncontactedLeadsTotal ?? 0,
              icon: UserCheck,
            },
          ] as const
        ).map(({ key, label, pending, total, icon: Icon }) => (
          <Button
            key={key}
            size="sm"
            variant={segment === key ? "hero" : "outline"}
            onClick={() => switchSegment(key)}
            className="h-auto min-h-9 flex-wrap justify-start gap-1.5 py-1.5 text-left"
          >
            <Icon className="size-3.5 shrink-0" aria-hidden />
            <span>{label}</span>
            <Badge
              variant={segment === key ? "secondary" : "outline"}
              className="ml-0.5 tabular-nums"
              title={`${pending} pending of ${total} total`}
            >
              {isLoading ? "…" : pending}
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
        description="Contact each person individually via WhatsApp or SMS, then mark them contacted. Only that single record is updated."
      >
        <div className="mb-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative min-w-0 flex-1 sm:max-w-sm">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              aria-label="Search follow-ups"
              placeholder="Search name, phone or details"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setVisibleLimit(PAGE_STEP);
              }}
              className="h-9 pl-9"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { value: "pending", label: "Pending", count: pendingCount },
                { value: "contacted", label: "Contacted", count: contactedCount },
                { value: "all", label: "All", count: segmentItems.length },
              ] as const
            ).map((f) => (
              <Button
                key={f.value}
                type="button"
                size="sm"
                variant={statusFilter === f.value ? "secondary" : "ghost"}
                onClick={() => {
                  setStatusFilter(f.value);
                  setVisibleLimit(PAGE_STEP);
                }}
                className="min-h-8 text-xs"
              >
                {f.label}
                <Badge variant="outline" className="ml-1 tabular-nums">
                  {f.count}
                </Badge>
              </Button>
            ))}
          </div>
        </div>

        {error ? (
          <div
            role="alert"
            className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-sm"
          >
            <span>{error instanceof Error ? error.message : "Could not load follow-up queue."}</span>
            <Button size="sm" variant="outline" onClick={() => void refetch()}>
              Retry
            </Button>
          </div>
        ) : isLoading ? (
          <div className="h-32 animate-pulse rounded-xl bg-muted/40" />
        ) : filteredItems.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            {query.trim()
              ? `No contacts match "${query.trim()}".`
              : statusFilter === "contacted"
                ? "Nobody in this segment has been marked contacted yet."
                : statusFilter === "pending" && contactedCount > 0
                  ? `All ${contactedCount} follow-up(s) in this segment are marked contacted.`
                  : segment === "lapsed"
                    ? "No consented customers are 30+ days lapsed right now."
                    : segment === "birthdays"
                      ? "No consented customer birthdays in the next 7 days."
                      : "All consented leads have been contacted within 24 hours."}
          </p>
        ) : (
          <div className="space-y-3">
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
              {displayedItems.map((item) => {
                const rowKey = followUpRowKey(item.sourceTag, item.id);
                const isBusy = busyKeys.has(`${businessId}:${rowKey}`);
                const isContacted = Boolean(item.contactedAt);
                const msg = buildMessage(data!.businessName, item, data!.links);
                const dial = dialDigits(item.phone, refs.data?.country);
                const waHref = dial ? `https://wa.me/${dial}?text=${encodeURIComponent(msg)}` : "";
                const smsHref = dial ? `sms:+${dial}?body=${encodeURIComponent(msg)}` : "";

                return (
                  <li
                    key={rowKey}
                    className={cn(
                      "flex flex-col gap-3 px-4 py-3 text-sm transition-colors sm:flex-row sm:items-center sm:justify-between",
                      isContacted && "bg-surface-alt/50",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="min-w-0 break-words font-medium text-foreground">{item.name}</p>
                        {isContacted && (
                          <Badge
                            variant="outline"
                            className="gap-1 border-success/40 bg-success/10 text-success"
                          >
                            <CheckCircle2 className="size-3 shrink-0" aria-hidden />
                            Contacted
                            {item.contactedChannel
                              ? ` · ${followUpChannelLabel(item.contactedChannel)}`
                              : ""}
                          </Badge>
                        )}
                      </div>
                      <p className="mt-0.5 break-words text-xs text-muted-foreground tabular-nums">
                        {item.phone} · {item.detail}
                        {isContacted && item.contactedAt
                          ? ` · Updated ${new Date(item.contactedAt).toLocaleString()}`
                          : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
                      {item.channels.whatsapp && waHref && (
                        <Button
                          asChild
                          size="sm"
                          variant={isContacted ? "outline" : "hero"}
                          className="min-h-8 text-xs"
                        >
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => promptMarkAfterSend(item, "whatsapp")}
                          >
                            <MessageCircle className="size-3.5" /> WhatsApp
                          </a>
                        </Button>
                      )}
                      {item.channels.sms && smsHref && (
                        <Button asChild size="sm" variant="outline" className="min-h-8 text-xs">
                          <a
                            href={smsHref}
                            onClick={() => promptMarkAfterSend(item, "sms")}
                          >
                            <MessageSquare className="size-3.5" /> SMS
                          </a>
                        </Button>
                      )}
                      {isContacted ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={isBusy}
                          onClick={() => void setContacted(item, false, item.contactedChannel ?? "manual")}
                          className="min-h-8 text-xs text-muted-foreground hover:text-foreground"
                        >
                          {isBusy ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <Undo2 className="size-3.5" />
                          )}
                          Undo
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={isBusy}
                          onClick={() => void setContacted(item, true, "manual")}
                          className="min-h-8 text-xs"
                        >
                          {isBusy ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <Check className="size-3.5" />
                          )}
                          Mark contacted
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="flex flex-col items-center justify-between gap-2 text-xs text-muted-foreground sm:flex-row">
              <span className="tabular-nums">
                Showing {displayedItems.length} of {filteredItems.length}
                {filteredItems.length !== segmentItems.length ? ` (${segmentItems.length} total)` : ""}
              </span>
              {filteredItems.length > displayedItems.length && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="min-h-8 text-xs"
                    onClick={() => setVisibleLimit((n) => n + PAGE_STEP)}
                  >
                    Show {Math.min(PAGE_STEP, filteredItems.length - displayedItems.length)} more
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="min-h-8 text-xs"
                    onClick={() => setVisibleLimit(filteredItems.length)}
                  >
                    Show all ({filteredItems.length})
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
      </SectionCard>
    </div>
  );
}
