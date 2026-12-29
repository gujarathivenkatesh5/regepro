import { describe, expect, it } from "vitest";
import {
  detectBrowserEnv,
  formatStorageBytes,
  getPermissionLabel,
  getPermissionRecoveryGuide,
  normalizePermissionState,
  summarizePermissions,
} from "@/lib/browser-permissions";

describe("browser-permissions helpers", () => {
  it("detects iOS Home Screen push requirement accurately", () => {
    const safariIos = detectBrowserEnv({
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Version/17.4 Mobile/15E148 Safari/604.1",
      isSecureContext: true,
      isStandalone: false,
    });
    expect(safariIos.isIos).toBe(true);
    expect(safariIos.browser).toBe("safari");
    expect(safariIos.needsIosHomeScreenForPush).toBe(true);
    expect(getPermissionRecoveryGuide("notifications", safariIos)).toContain("Add to Home Screen");

    const installedIos = detectBrowserEnv({
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Version/17.4 Mobile/15E148 Safari/604.1",
      isSecureContext: true,
      isStandalone: true,
    });
    expect(installedIos.needsIosHomeScreenForPush).toBe(false);
  });

  it("detects Android Chrome & Edge properly", () => {
    const androidChrome = detectBrowserEnv({
      userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36",
      isSecureContext: true,
      isStandalone: false,
    });
    expect(androidChrome.isAndroid).toBe(true);
    expect(androidChrome.browser).toBe("chrome");
    expect(getPermissionRecoveryGuide("camera", androidChrome)).toContain("Permissions");

    const edge = detectBrowserEnv({
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0 Edg/126.0.0.0",
      isSecureContext: true,
      isStandalone: false,
    });
    expect(edge.browser).toBe("edge");
  });

  it("normalizes permission values and summarizes counts", () => {
    expect(normalizePermissionState("default")).toBe("prompt");
    expect(normalizePermissionState("granted")).toBe("granted");
    expect(normalizePermissionState("denied")).toBe("denied");
    expect(normalizePermissionState("weird")).toBe("unknown");

    const summary = summarizePermissions({
      notifications: "granted",
      geolocation: "prompt",
      camera: "denied",
      microphone: "granted",
      web_nfc: "unsupported",
    });
    expect(summary).toEqual({
      granted: 2,
      denied: 1,
      prompt: 1,
      unsupported: 1,
      requestableTotal: 4,
    });
  });

  it("formats storage bytes cleanly", () => {
    expect(formatStorageBytes(null)).toBe("—");
    expect(formatStorageBytes(512)).toBe("512 B");
    expect(formatStorageBytes(2048)).toBe("2.0 KB");
    expect(formatStorageBytes(5 * 1024 * 1024)).toBe("5.0 MB");
    expect(formatStorageBytes(2 * 1024 * 1024 * 1024)).toBe("2.00 GB");
  });

  it("provides labels for audio sounds, bluetooth, and usb serial printer capabilities", () => {
    expect(getPermissionLabel("audio_output")).toBe("Notification Sounds");
    expect(getPermissionLabel("bluetooth")).toBe("Bluetooth Thermal Printer");
    expect(getPermissionLabel("serial_usb")).toBe("USB / Serial Printer");
  });
});
