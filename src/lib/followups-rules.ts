// Pure rules for per-item follow-up "contacted" tracking across segments.
// Each (sourceTag, targetId) pair tracks its own contacted status via crm_activities markers
// (and leads.status for uncontacted leads) so updating one record never affects another.

export type FollowUpSourceTag = "winback" | "birthday" | "lead_followup";
export type FollowUpContactChannel = "whatsapp" | "sms" | "call" | "manual";

export type FollowUpActivityLike = {
  id: string;
  customer_id: string | null;
  lead_id: string | null;
  kind: string;
  summary: string;
  outcome: string;
  done_at: string | null;
  created_at: string;
};

export type FollowUpContactState = {
  contactedAt: string;
  contactedChannel: FollowUpContactChannel;
  contactedActivityId: string | null;
};

/** Cooldown windows in days: re-surfaces a customer only after the window elapses. */
export const FOLLOW_UP_WINDOW_DAYS: Record<FollowUpSourceTag, number> = {
  winback: 30,
  birthday: 7,
  lead_followup: 365,
};

export function followUpRowKey(sourceTag: FollowUpSourceTag, targetId: string): string {
  return `${sourceTag}:${targetId}`;
}

export function followUpActivityPrefix(sourceTag: FollowUpSourceTag): string {
  return `[follow-up:${sourceTag}]`;
}

export function channelToActivityKind(channel: FollowUpContactChannel): string {
  if (channel === "manual") return "note";
  return channel;
}

export function activityKindToChannel(kind: string): FollowUpContactChannel {
  if (kind === "whatsapp" || kind === "sms" || kind === "call") return kind;
  return "manual";
}

export function followUpChannelLabel(channel: FollowUpContactChannel | string | null | undefined): string {
  if (channel === "whatsapp") return "WhatsApp";
  if (channel === "sms") return "SMS";
  if (channel === "call") return "Call";
  return "Marked";
}

export function isFollowUpMarkerActivity(
  row: Pick<FollowUpActivityLike, "summary" | "outcome">,
  sourceTag: FollowUpSourceTag,
): boolean {
  const prefix = followUpActivityPrefix(sourceTag);
  return row.outcome === "contacted" && row.summary.startsWith(prefix);
}

/**
 * Finds the most recent valid contacted state for ONE specific (sourceTag, targetId).
 * Unrelated CRM notes or markers for other segments/records are ignored.
 */
export function resolveFollowUpContactState(
  sourceTag: FollowUpSourceTag,
  targetId: string,
  activities: readonly FollowUpActivityLike[],
  nowMs: number,
  leadStatus?: string,
  leadStageChangedAt?: string | null,
): FollowUpContactState | null {
  const cutoffMs = nowMs - FOLLOW_UP_WINDOW_DAYS[sourceTag] * 86_400_000;
  let best: { ms: number; state: FollowUpContactState } | null = null;

  for (const row of activities) {
    if (!isFollowUpMarkerActivity(row, sourceTag)) continue;
    const matchesTarget =
      sourceTag === "lead_followup" ? row.lead_id === targetId : row.customer_id === targetId;
    if (!matchesTarget) continue;

    const atIso = row.done_at ?? row.created_at;
    const ms = Date.parse(atIso);
    if (!Number.isFinite(ms)) continue;
    if (sourceTag !== "lead_followup" && ms < cutoffMs) continue;

    if (!best || ms > best.ms) {
      best = {
        ms,
        state: {
          contactedAt: atIso,
          contactedChannel: activityKindToChannel(row.kind),
          contactedActivityId: row.id,
        },
      };
    }
  }

  if (best) return best.state;

  // If a lead was moved to "contacted" from Pipeline & Leads directly (without a queue marker),
  // use its real stage_changed_at timestamp instead of fabricating `nowMs`.
  if (sourceTag === "lead_followup" && leadStatus && leadStatus !== "new") {
    const validStageAt =
      leadStageChangedAt && Number.isFinite(Date.parse(leadStageChangedAt))
        ? leadStageChangedAt
        : null;
    if (validStageAt) {
      return {
        contactedAt: validStageAt,
        contactedChannel: "manual",
        contactedActivityId: null,
      };
    }
    if (leadStageChangedAt === undefined) {
      return {
        contactedAt: "",
        contactedChannel: "manual",
        contactedActivityId: null,
      };
    }
    return null;
  }

  return null;
}
