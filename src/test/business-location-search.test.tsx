import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BusinessLocationSearch } from "@/components/shared/BusinessLocationSearch";
import type { BusinessLocation, LocationSearchResult } from "@/lib/business-location";

const location = (label: string, latitude: number): BusinessLocation => ({ label, latitude, longitude: 78, country: "India", state: "Andhra Pradesh", district: "Kurnool", city: label, locality: "", postalCode: "", address: "", countryCode: "", stateCode: "", timezone: "" });
const advance = async () => { await act(async () => { vi.advanceTimersByTime(400); await Promise.resolve(); }); };
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("business location search interactions", () => {
  it("waits 400ms and requires three characters before requesting suggestions", async () => {
    vi.useFakeTimers();
    const search = vi.fn(async (): Promise<LocationSearchResult> => ({ locations: [], status: "ok" }));
    render(<BusinessLocationSearch search={search} onSelect={vi.fn()} />);
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "Ku" } });
    await advance();
    expect(search).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "Kurnool" } });
    act(() => vi.advanceTimersByTime(399));
    expect(search).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(1); await Promise.resolve(); });
    expect(search).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledWith("Kurnool", expect.any(AbortSignal));
  });

  it("cancels an outdated request and never selects its late result", async () => {
    vi.useFakeTimers();
    let finishFirst: ((value: LocationSearchResult) => void) | undefined;
    const search = vi.fn((_query: string, _signal: AbortSignal): Promise<LocationSearchResult> => Promise.resolve({ locations: [location("Kurnool", 15)], status: "ok" }));
    search.mockImplementationOnce(() => new Promise((resolve) => { finishFirst = resolve; }));
    const onSelect = vi.fn();
    render(<BusinessLocationSearch search={search} onSelect={onSelect} />);
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "London" } });
    await advance();
    fireEvent.change(input, { target: { value: "Kurnool" } });
    expect(search.mock.calls[0]?.[1].aborted).toBe(true);
    await advance();
    await act(async () => { finishFirst?.({ locations: [location("London", 51)], status: "ok" }); await Promise.resolve(); });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledOnce();
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ city: "Kurnool", latitude: 15 }));
  });

  it("lets the user clear a selected location without another request", async () => {
    vi.useFakeTimers();
    const search = vi.fn(async (): Promise<LocationSearchResult> => ({ locations: [location("Kurnool", 15)], status: "ok" }));
    const onClear = vi.fn();
    render(<BusinessLocationSearch search={search} onSelect={vi.fn()} onClear={onClear} />);
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "Kurnool" } });
    await advance();
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "Clear location search" }));
    await advance();
    expect(onClear).toHaveBeenCalledOnce();
    expect(search).toHaveBeenCalledTimes(1);
  });
});