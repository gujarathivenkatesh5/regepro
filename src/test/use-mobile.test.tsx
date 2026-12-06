import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useIsMobile } from "@/hooks/use-mobile";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function mockViewport(width: number) {
  vi.spyOn(window, "innerWidth", "get").mockReturnValue(width);
  let listener: (() => void) | undefined;
  const removeEventListener = vi.fn();
  const matchMedia = vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
    matches: width < 768,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn((_event, callback) => {
      if (typeof callback === "function") listener = () => callback(new Event("change") as MediaQueryListEvent);
    }),
    removeEventListener,
    dispatchEvent: vi.fn(() => true),
  }));
  return { matchMedia, removeEventListener, resize: (nextWidth: number) => {
    vi.spyOn(window, "innerWidth", "get").mockReturnValue(nextWidth);
    act(() => listener?.());
  } };
}

describe("mobile viewport hook", () => {
  it("detects a viewport below the existing mobile breakpoint", () => {
    const viewport = mockViewport(767);
    const { result } = renderHook(() => useIsMobile());
    expect(result.current).toBe(true);
    expect(viewport.matchMedia).toHaveBeenCalledWith("(max-width: 767px)");
  });

  it("treats the breakpoint itself as desktop", () => {
    mockViewport(768);
    const { result } = renderHook(() => useIsMobile());
    expect(result.current).toBe(false);
  });

  it("updates when the viewport crosses the breakpoint and removes its listener on unmount", () => {
    const viewport = mockViewport(1280);
    const { result, unmount } = renderHook(() => useIsMobile());
    expect(result.current).toBe(false);
    viewport.resize(390);
    expect(result.current).toBe(true);
    viewport.resize(1024);
    expect(result.current).toBe(false);
    unmount();
    expect(viewport.removeEventListener).toHaveBeenCalledWith("change", expect.any(Function));
  });
});