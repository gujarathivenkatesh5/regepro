import { describe, expect, it } from "vitest";
import { NOTIFICATION_KINDS, notificationHref, unreadCount } from "@/lib/notification-rules";

describe("notifications", () => {
  it("offers separate preferences for access decisions and AI alerts", () => {
    expect(NOTIFICATION_KINDS.some((item) => item.kind === "access_request")).toBe(true);
    expect(NOTIFICATION_KINDS.some((item) => item.kind === "ai_alert")).toBe(true);
  });
  it("counts only unread", () => {
    expect(unreadCount([{ read_at: null }, { read_at: "2026-01-01" }, { read_at: null }])).toBe(2);
  });
  it("follows only same-site links", () => {
    expect(notificationHref("/manage/123456?tab=approvals")).toBe("/manage/123456?tab=approvals");
    expect(notificationHref("https://evil.example")).toBeNull();
    expect(notificationHref("//evil.example")).toBeNull();
    expect(notificationHref("")).toBeNull();
  });
});
