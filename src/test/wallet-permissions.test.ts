import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  WALLET_MINIMAL_CAPABILITIES,
  getCapabilitiesForProfile,
  measureLocalWalletUsageBytes,
} from "@/lib/browser-permissions";
import { BrowserPermissionsCard } from "@/components/shared/BrowserPermissionsCard";

function makeStorage(entries: Array<[string, string]>) {
  return {
    get length() {
      return entries.length;
    },
    key(index: number) {
      return entries[index]?.[0] ?? null;
    },
    getItem(key: string) {
      const found = entries.find(([k]) => k === key);
      return found ? found[1] : null;
    },
  };
}

describe("wallet-permissions profile & storage guardrails", () => {
  const origLocalStorageDesc = Object.getOwnPropertyDescriptor(window, "localStorage");
  const origStorageDesc = Object.getOwnPropertyDescriptor(navigator, "storage");

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    if (origLocalStorageDesc) {
      Object.defineProperty(window, "localStorage", origLocalStorageDesc);
    }
    if (origStorageDesc) {
      Object.defineProperty(navigator, "storage", origStorageDesc);
    }
  });

  it("excludes persistent_storage and heavy merchant hardware from wallet profile", () => {
    const walletCaps = getCapabilitiesForProfile("wallet");
    expect(walletCaps).toEqual([...WALLET_MINIMAL_CAPABILITIES]);
    expect(walletCaps).toEqual([
      "notifications",
      "audio_output",
      "background_sync",
      "clipboard_write",
      "clipboard_read",
      "app_badge",
    ]);

    for (const forbidden of [
      "persistent_storage",
      "bluetooth",
      "serial_usb",
      "wake_lock",
      "microphone",
      "camera",
      "geolocation",
      "device_motion",
      "periodic_sync",
      "web_nfc",
    ] as const) {
      expect(walletCaps).not.toContain(forbidden);
    }

    const fullCaps = getCapabilitiesForProfile("full");
    expect(fullCaps).toContain("persistent_storage");
    expect(fullCaps).toContain("bluetooth");
    expect(fullCaps).toContain("geolocation");

    const staffCaps = getCapabilitiesForProfile("staff");
    expect(staffCaps).toContain("geolocation");
    expect(staffCaps).toContain("camera");
    expect(staffCaps).not.toContain("persistent_storage");
  });

  it("measureLocalWalletUsageBytes measures only rgp.wallet.* keys safely", () => {
    expect(measureLocalWalletUsageBytes(null)).toBe(0);

    const store = makeStorage([
      ["sb-auth-token", "huge-unrelated-session-string-that-should-be-ignored"],
      ["rgp-theme", "dark"],
      ["rgp.wallet.accounts.v1", '[{"id":"mobile:919876543210"}]'],
      ["rgp.wallet.passes.v1.user-1", '[{"kind":"pack","code":"PACK1234"}]'],
    ]);
    const expectedBytes =
      new TextEncoder().encode("rgp.wallet.accounts.v1" + '[{"id":"mobile:919876543210"}]').length +
      new TextEncoder().encode("rgp.wallet.passes.v1.user-1" + '[{"kind":"pack","code":"PACK1234"}]').length;

    expect(measureLocalWalletUsageBytes(store)).toBe(expectedBytes);

    const throwingStore = {
      get length(): number {
        throw new Error("SecurityError");
      },
      key: () => null,
      getItem: () => null,
    };
    expect(measureLocalWalletUsageBytes(throwingStore)).toBe(0);
  });

  it("BrowserPermissionsCard in wallet profile never probes 10GB storage quota or renders hardware capabilities", async () => {
    const persistedMock = vi.fn().mockResolvedValue(false);
    const estimateMock = vi.fn().mockResolvedValue({ usage: 1024, quota: 10 * 1024 * 1024 * 1024 });
    const persistMock = vi.fn().mockResolvedValue(true);

    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: {
        persisted: persistedMock,
        estimate: estimateMock,
        persist: persistMock,
      },
    });

    const store = new Map<string, string>([
      ["rgp.wallet.accounts.v1", '[{"id":"email:a@b.com"}]'],
      ["unrelated.key", "x".repeat(5000)],
    ]);
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      writable: true,
      value: {
        get length() {
          return store.size;
        },
        key: (index: number) => Array.from(store.keys())[index] ?? null,
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
      },
    });

    render(createElement(BrowserPermissionsCard, { compact: true, profile: "wallet" }));

    expect(screen.getByText("Wallet Alerts & Essential Permissions")).toBeDefined();
    expect(
      screen.getByText(
        "Minimal permissions for reward notifications, alert chimes, offline pass sync & code copy — lightweight cache only.",
      ),
    ).toBeDefined();
    expect(screen.getByText(/Minimal wallet cache \(.* local · No 10 GB persistent quota\)/)).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: /Manage/i }));

    await waitFor(() => {
      expect(screen.getByText("Notifications")).toBeDefined();
    });

    expect(screen.queryByText("Persistent Storage")).toBeNull();
    expect(screen.queryByText(/10\.00 GB/)).toBeNull();
    expect(screen.queryByText("Bluetooth Thermal Printer")).toBeNull();
    expect(screen.queryByText("USB / Serial Printer")).toBeNull();
    expect(screen.queryByText("Location (GPS)")).toBeNull();
    expect(screen.queryByText("Camera")).toBeNull();
    expect(screen.queryByText("Microphone")).toBeNull();
    expect(screen.queryByText("Screen Wake Lock")).toBeNull();
    expect(screen.queryByText("Periodic Sync")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Refresh/i }));
    fireEvent.click(screen.getByRole("button", { name: /Enable all supported/i }));

    await waitFor(() => {
      expect(persistedMock).not.toHaveBeenCalled();
      expect(estimateMock).not.toHaveBeenCalled();
      expect(persistMock).not.toHaveBeenCalled();
    });
  });
});
