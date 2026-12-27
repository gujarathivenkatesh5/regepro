import { describe, expect, it } from "vitest";
import {
  channelToActivityKind,
  followUpActivityPrefix,
  followUpRowKey,
  resolveFollowUpContactState,
  type FollowUpActivityLike,
} from "@/lib/followups-rules";

const NOW = Date.parse("2026-12-27T12:00:00Z");

function makeAct(overrides: Partial<FollowUpActivityLike>): FollowUpActivityLike {
  return {
    id: overrides.id ?? "act-1",
    customer_id: overrides.customer_id ?? null,
    lead_id: overrides.lead_id ?? null,
    kind: overrides.kind ?? "whatsapp",
    summary: overrides.summary ?? `${followUpActivityPrefix("winback")} Marked contacted via WhatsApp`,
    outcome: overrides.outcome ?? "contacted",
    done_at: overrides.done_at ?? "2026-12-26T12:00:00Z",
    created_at: overrides.created_at ?? "2026-12-26T12:00:00Z",
  };
}

describe("followups-rules", () => {
  it("keeps contacted state strictly isolated per individual customer and lead", () => {
    const acts = [
      makeAct({ id: "a1", customer_id: "cust-A", kind: "whatsapp" }),
      makeAct({
        id: "a2",
        lead_id: "lead-1",
        kind: "sms",
        summary: `${followUpActivityPrefix("lead_followup")} Marked contacted via SMS`,
      }),
    ];

    expect(resolveFollowUpContactState("winback", "cust-A", acts, NOW)?.contactedChannel).toBe("whatsapp");
    expect(resolveFollowUpContactState("winback", "cust-B", acts, NOW)).toBeNull();
    expect(resolveFollowUpContactState("birthday", "cust-A", acts, NOW)).toBeNull();
    expect(resolveFollowUpContactState("lead_followup", "lead-1", acts, NOW)?.contactedChannel).toBe("sms");
    expect(resolveFollowUpContactState("lead_followup", "lead-2", acts, NOW, "new")).toBeNull();
  });

  it("ignores unrelated manual CRM notes and activities outside the segment cooldown", () => {
    const acts = [
      makeAct({
        id: "note-1",
        customer_id: "cust-A",
        kind: "note",
        summary: "Customer prefers evening calls",
        outcome: "noted",
      }),
      makeAct({
        id: "old-wb",
        customer_id: "cust-A",
        kind: "call",
        summary: `${followUpActivityPrefix("winback")} Marked contacted via Call`,
        done_at: "2026-11-10T12:00:00Z", // >30d ago
        created_at: "2026-11-10T12:00:00Z",
      }),
      makeAct({
        id: "old-bd",
        customer_id: "cust-A",
        kind: "sms",
        summary: `${followUpActivityPrefix("birthday")} Marked contacted via SMS`,
        done_at: "2026-12-15T12:00:00Z", // >7d ago
        created_at: "2026-12-15T12:00:00Z",
      }),
    ];

    expect(resolveFollowUpContactState("winback", "cust-A", acts, NOW)).toBeNull();
    expect(resolveFollowUpContactState("birthday", "cust-A", acts, NOW)).toBeNull();
  });

  it("picks the latest marker activity when multiple exist for the same target", () => {
    const acts = [
      makeAct({
        id: "older",
        customer_id: "cust-A",
        kind: "sms",
        done_at: "2026-12-20T09:00:00Z",
      }),
      makeAct({
        id: "newer",
        customer_id: "cust-A",
        kind: "call",
        done_at: "2026-12-26T15:00:00Z",
      }),
    ];
    const state = resolveFollowUpContactState("winback", "cust-A", acts, NOW);
    expect(state?.contactedActivityId).toBe("newer");
    expect(state?.contactedChannel).toBe("call");
  });

  it("treats a lead moved to contacted in Pipeline as contacted even without a marker", () => {
    const state = resolveFollowUpContactState("lead_followup", "lead-9", [], NOW, "contacted");
    expect(state).not.toBeNull();
    expect(state?.contactedActivityId).toBeNull();
    expect(state?.contactedChannel).toBe("manual");
  });

  it("maps manual channel to note and creates unique cross-segment row keys", () => {
    expect(channelToActivityKind("manual")).toBe("note");
    expect(channelToActivityKind("whatsapp")).toBe("whatsapp");
    expect(followUpRowKey("winback", "1")).not.toBe(followUpRowKey("birthday", "1"));
  });
});
