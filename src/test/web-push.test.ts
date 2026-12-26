import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateVAPIDKeys } from "web-push";

const sendNotificationMock = vi.fn();

vi.mock("web-push", async () => {
  const actual = await vi.importActual<typeof import("web-push")>("web-push");
  return {
    ...actual,
    sendNotification: (...args: unknown[]) => sendNotificationMock(...args),
  };
});

import {
  getVapidPublicKeyValue,
  sendWebPushNotification,
  webPushConfigured,
} from "@/lib/web-push.server";

describe("web-push server & service worker", () => {
  const origPub = process.env["VAPID_PUBLIC_KEY"];
  const origPriv = process.env["VAPID_PRIVATE_KEY"];
  const origSubj = process.env["VAPID_SUBJECT"];

  beforeEach(() => {
    sendNotificationMock.mockReset();
    delete process.env["VAPID_PUBLIC_KEY"];
    delete process.env["VAPID_PRIVATE_KEY"];
    delete process.env["VAPID_SUBJECT"];
  });

  afterEach(() => {
    if (origPub !== undefined) process.env["VAPID_PUBLIC_KEY"] = origPub;
    else delete process.env["VAPID_PUBLIC_KEY"];
    if (origPriv !== undefined) process.env["VAPID_PRIVATE_KEY"] = origPriv;
    else delete process.env["VAPID_PRIVATE_KEY"];
    if (origSubj !== undefined) process.env["VAPID_SUBJECT"] = origSubj;
    else delete process.env["VAPID_SUBJECT"];
  });

  it("reports unconfigured gracefully when VAPID keys are absent", async () => {
    expect(webPushConfigured()).toBe(false);
    expect(getVapidPublicKeyValue()).toBeNull();
    const res = await sendWebPushNotification(
      { endpoint: "https://push.example/sub1", p256dh: "p256dh-key", auth: "auth-secret" },
      { title: "Hello", body: "World" },
    );
    expect(res.ok).toBe(false);
    expect(res.configured).toBe(false);
    expect(sendNotificationMock).not.toHaveBeenCalled();
  });

  it("sends structured payload with default icon/badge when VAPID keys are set", async () => {
    const keys = generateVAPIDKeys();
    process.env["VAPID_PUBLIC_KEY"] = keys.publicKey;
    process.env["VAPID_PRIVATE_KEY"] = keys.privateKey;
    sendNotificationMock.mockResolvedValue({ statusCode: 201 });

    expect(webPushConfigured()).toBe(true);
    expect(getVapidPublicKeyValue()).toBe(keys.publicKey);
    const res = await sendWebPushNotification(
      { endpoint: "https://push.example/sub2", p256dh: "p256dh-key", auth: "auth-secret" },
      { title: "Loyalty Update", body: "You earned a stamp!", url: "/manage/V42?tab=loyalty", tag: "stamp" },
    );
    expect(res).toEqual({ ok: true, configured: true, statusCode: 201 });
    expect(sendNotificationMock).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(String(sendNotificationMock.mock.calls[0]?.[1]));
    expect(payload).toEqual({
      title: "Loyalty Update",
      body: "You earned a stamp!",
      icon: "/android-chrome-192x192.png",
      badge: "/favicon-48x48.png",
      tag: "stamp",
      url: "/manage/V42?tab=loyalty",
    });
  });

  it("marks 410 expired subscriptions as gone", async () => {
    const keys = generateVAPIDKeys();
    process.env["VAPID_PUBLIC_KEY"] = keys.publicKey;
    process.env["VAPID_PRIVATE_KEY"] = keys.privateKey;
    sendNotificationMock.mockRejectedValue(Object.assign(new Error("Gone"), { statusCode: 410 }));

    const res = await sendWebPushNotification(
      { endpoint: "https://push.example/old", p256dh: "p256dh-key", auth: "auth-secret" },
      { title: "Hi", body: "Test" },
    );
    expect(res.ok).toBe(false);
    expect(res.gone).toBe(true);
    expect(res.statusCode).toBe(410);
  });

  it("handles push and safe same-origin notificationclick events in public/push-sw.js", async () => {
    const code = fs.readFileSync(path.resolve(process.cwd(), "public/push-sw.js"), "utf8");
    const listeners = new Map<string, (ev: Record<string, unknown>) => void>();
    const showNotification = vi.fn().mockResolvedValue(undefined);
    const openWindow = vi.fn().mockResolvedValue(undefined);
    const matchAll = vi.fn().mockResolvedValue([]);

    const sandbox = {
      URL,
      self: {
        location: { origin: "https://reviewgeniepro.in" },
        addEventListener: (name: string, fn: (ev: Record<string, unknown>) => void) => {
          listeners.set(name, fn);
        },
        registration: { showNotification },
        clients: { matchAll, openWindow },
      },
    };
    vm.runInNewContext(code, sandbox);

    let pending: Promise<unknown> | undefined;
    listeners.get("push")?.({
      data: {
        json: () => ({ title: "Offer!", body: "2x stamps today", url: "/manage/V42?tab=loyalty" }),
        text: () => "",
      },
      waitUntil: (p: Promise<unknown>) => {
        pending = p;
      },
    });
    await pending;
    expect(showNotification).toHaveBeenCalledWith("Offer!", {
      body: "2x stamps today",
      icon: "/android-chrome-192x192.png",
      badge: "/favicon-48x48.png",
      tag: "reviewgeniepro-push",
      renotify: true,
      data: { url: "/manage/V42?tab=loyalty" },
    });

    // External URLs must be rewritten to "/" to prevent open redirects.
    const close = vi.fn();
    listeners.get("notificationclick")?.({
      notification: { close, data: { url: "https://evil.example/phish" } },
      waitUntil: (p: Promise<unknown>) => {
        pending = p;
      },
    });
    await pending;
    expect(close).toHaveBeenCalledTimes(1);
    expect(openWindow).toHaveBeenCalledWith("/");
  });
});
