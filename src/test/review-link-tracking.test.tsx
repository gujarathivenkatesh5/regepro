import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ open: vi.fn(), returned: vi.fn() }));
vi.mock("@/lib/review-tracking.functions", () => ({ recordReviewLinkOpen: mocks.open, recordReviewLinkReturn: mocks.returned }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
import { useReviewLinkTracking } from "@/hooks/use-review-link-tracking";

beforeEach(() => {
  sessionStorage.clear(); mocks.open.mockReset().mockResolvedValue({ ok: true }); mocks.returned.mockReset().mockResolvedValue({ ok: true });
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("direct review link returns", () => {
  it("restores a pending return on reload without another open", async () => {
    const identity = { businessId: "TESTBIZ123", destinationId: "google", sessionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" };
    sessionStorage.setItem("review-link-returns", JSON.stringify([{ ...identity, path: window.location.pathname, away: false }]));
    renderHook(() => useReviewLinkTracking());
    await waitFor(() => expect(mocks.returned).toHaveBeenCalledWith({ data: identity }));
    await waitFor(() => expect(JSON.parse(sessionStorage.getItem("review-link-returns") ?? "[]")).toEqual([]));
    expect(mocks.open).not.toHaveBeenCalled();
  });
  it("records returns only after leaving, and uses the original destination", async () => {
    const { result } = renderHook(() => useReviewLinkTracking());
    await act(async () => { await result.current("TESTBIZ123", "facebook-destination"); });
    act(() => { window.dispatchEvent(new Event("focus")); });
    expect(mocks.returned).not.toHaveBeenCalled();
    act(() => { window.dispatchEvent(new Event("blur")); window.dispatchEvent(new Event("focus")); });
    await waitFor(() => expect(mocks.returned).toHaveBeenCalledTimes(1));
    // The open carries the customer's location (none here); the return reuses the same business, destination and session.
    const returned = mocks.returned.mock.calls[0]?.[0] as { data: Record<string, unknown> };
    expect(mocks.open.mock.calls[0]?.[0]).toEqual({ data: { ...returned.data, locationId: null } });
  });
  it("does not replay another page's pending return", () => {
    sessionStorage.setItem("review-link-returns", JSON.stringify([{ businessId: "TESTBIZ123", destinationId: "google", sessionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", path: "/different-page", away: true }]));
    renderHook(() => useReviewLinkTracking());
    expect(mocks.returned).not.toHaveBeenCalled();
    expect(mocks.open).not.toHaveBeenCalled();
  });
});