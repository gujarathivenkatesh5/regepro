import type { SharePlatform } from "./review-platforms";

export const REVIEW_TRACKING_EVENTS = ["review_selected", "review_copied", "review_platform_open", "review_returned", "review_instructions", "review_submission_confirmed", "review_copy_failed", "review_open_failed"] as const;
export type ReviewTrackingEvent = typeof REVIEW_TRACKING_EVENTS[number];
export function captureReviewProgress(callback: (event: ReviewTrackingEvent, platform?: SharePlatform, text?: string) => Promise<void>, event: ReviewTrackingEvent, platform?: SharePlatform, text?: string) {
  return () => callback(event, platform, text);
}
export const REVIEW_EVENT_LABELS: Record<string, string> = {
  review_started: "Started", review_generated: "Generated", review_selected: "Platform selected",
  review_copied: "Copied", review_platform_open: "Platform open attempted", review_returned: "Returned",
  review_instructions: "Submission instructions shown", review_submission_confirmed: "Submission Confirmed (Customer Reported)",
  review_generation_failed: "Generation failed", review_copy_failed: "Copy failed", review_open_failed: "Platform open blocked",
  review_legacy_open: "Legacy Google open flag", review_legacy_accepted: "Legacy text accepted (not submitted)",
};
export function reviewEventLabel(event: string, platform = ""): string {
  return event === "review_platform_open" && platform ? `Opened ${platform} (attempt)` : REVIEW_EVENT_LABELS[event] ?? event;
}
export function trackingConversion(opens: number, confirmed: number): number | null {
  return opens > 0 ? Math.round(confirmed / opens * 1000) / 10 : null;
}
export type TrackingCounts = { sessions: number; generated: number; copied: number; opens: number; confirmed: number; failed: number; legacy_opens: number; legacy_accepted: number };
export type PlatformTracking = { platform_key: string; platform_name: string; generated: number; copied: number; opens: number; returned: number; confirmed: number; failed: number };
export type TrackingHistory = { id: number; business_id: string; event: string; session_id: string; draft_id: string | null; platform_key: string; destination_id: string; platform_name: string; created_at: string };
export type TrackingReport = { totals: TrackingCounts; platforms: PlatformTracking[]; businesses: { business_id: string; business_name: string; sessions: number; generated: number; copied: number; opens: number; confirmed: number }[]; history: TrackingHistory[]; eventCount: number };