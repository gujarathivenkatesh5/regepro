// Web Push, Background Sync, Periodic Sync, Badging & notification handlers imported by Workbox sw.js.
// Never caches private HTML or business API responses — only coordinates live alerts and safe refresh signals.

const DEFAULT_ICON = "/android-chrome-192x192.png";
const DEFAULT_BADGE = "/favicon-48x48.png";

function toSafeSameOriginPath(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return "/";
  try {
    const resolved = new URL(rawUrl.trim(), self.location.origin);
    if (resolved.origin === self.location.origin) {
      return resolved.pathname + resolved.search + resolved.hash;
    }
  } catch {
    return "/";
  }
  return "/";
}

function sanitizeActions(rawActions) {
  if (!Array.isArray(rawActions)) return { actions: [], actionUrls: {} };
  const actions = [];
  const actionUrls = {};
  for (const item of rawActions.slice(0, 2)) {
    if (!item || typeof item !== "object") continue;
    const action = typeof item.action === "string" ? item.action.trim().slice(0, 32) : "";
    const title = typeof item.title === "string" ? item.title.trim().slice(0, 40) : "";
    if (!action || !title) continue;
    const entry = { action, title };
    if (typeof item.icon === "string" && item.icon.trim().startsWith("/")) {
      entry.icon = item.icon.trim();
    }
    actions.push(entry);
    if (typeof item.url === "string" && item.url.trim()) {
      actionUrls[action] = toSafeSameOriginPath(item.url);
    }
  }
  return { actions, actionUrls };
}

function updateBadge(count) {
  try {
    if (!self.navigator) return;
    if (typeof count === "number" && Number.isFinite(count) && count > 0) {
      if (typeof self.navigator.setAppBadge === "function") {
        void self.navigator.setAppBadge(Math.min(999, Math.floor(count))).catch(() => undefined);
      }
    } else if (count === 0 && typeof self.navigator.clearAppBadge === "function") {
      void self.navigator.clearAppBadge().catch(() => undefined);
    }
  } catch {
    // Badging API unavailable or restricted in this context.
  }
}

function broadcastToClients(message) {
  return self.clients
    .matchAll({ type: "window", includeUncontrolled: true })
    .then((clients) => {
      for (const client of clients) {
        if (typeof client.url === "string" && client.url.startsWith(self.location.origin)) {
          try {
            client.postMessage(message);
          } catch {
            // Ignore detached window errors.
          }
        }
      }
    });
}

function buildNotificationOptions(parsed) {
  const safeUrl = toSafeSameOriginPath(parsed.url);
  const { actions, actionUrls } = sanitizeActions(parsed.actions);
  const options = {
    body: typeof parsed.body === "string" && parsed.body.trim() ? parsed.body.trim() : "You have a new update.",
    icon: typeof parsed.icon === "string" && parsed.icon.trim() ? parsed.icon.trim() : DEFAULT_ICON,
    badge: typeof parsed.badge === "string" && parsed.badge.trim() ? parsed.badge.trim() : DEFAULT_BADGE,
    tag: typeof parsed.tag === "string" && parsed.tag.trim() ? parsed.tag.trim() : "reviewgeniepro-push",
    renotify: true,
    data: {
      url: safeUrl,
      ...(Object.keys(actionUrls).length > 0 ? { actionUrls } : {}),
    },
  };
  if (typeof parsed.image === "string" && parsed.image.trim()) {
    options.image = parsed.image.trim();
  }
  if (typeof parsed.requireInteraction === "boolean") {
    options.requireInteraction = parsed.requireInteraction;
  }
  options.silent = typeof parsed.silent === "boolean" ? parsed.silent : false;
  if (Array.isArray(parsed.vibrate) && parsed.vibrate.length > 0) {
    options.vibrate = parsed.vibrate.slice(0, 8).map((n) => Math.max(0, Math.min(2000, Number(n) || 0)));
  } else if (!options.silent) {
    options.vibrate = [140, 60, 140];
  }
  if (typeof parsed.timestamp === "number" && Number.isFinite(parsed.timestamp)) {
    options.timestamp = parsed.timestamp;
  }
  if (actions.length > 0) {
    options.actions = actions;
  }
  return options;
}

self.addEventListener("push", (event) => {
  let payload = {
    title: "ReviewGeniePro",
    body: "You have a new update.",
    url: "/",
    icon: DEFAULT_ICON,
    badge: DEFAULT_BADGE,
    tag: "reviewgeniepro-push",
  };
  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === "object") {
        payload = { ...payload, ...parsed };
        if (typeof parsed.title === "string" && parsed.title.trim()) {
          payload.title = parsed.title.trim();
        }
      }
    } catch {
      const text = event.data.text();
      if (text && text.trim()) payload.body = text.trim();
    }
  }
  if (typeof payload.badgeCount === "number") {
    updateBadge(payload.badgeCount);
  }
  const title = typeof payload.title === "string" && payload.title.trim() ? payload.title.trim() : "ReviewGeniePro";
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(title, buildNotificationOptions(payload)),
      broadcastToClients({
        type: "RGP_PUSH_RECEIVED",
        title,
        tag: payload.tag || "reviewgeniepro-push",
        at: Date.now(),
      }),
    ]),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  if (event.action === "dismiss") {
    return;
  }
  const data = event.notification && event.notification.data && typeof event.notification.data === "object"
    ? event.notification.data
    : {};
  const actionUrl =
    event.action && data.actionUrls && typeof data.actionUrls[event.action] === "string"
      ? data.actionUrls[event.action]
      : null;
  const targetUrl = toSafeSameOriginPath(actionUrl || data.url || "/");
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client && typeof client.url === "string" && client.url.startsWith(self.location.origin)) {
          if ("navigate" in client && typeof client.navigate === "function") {
            return client.navigate(targetUrl).then((nav) => (nav && "focus" in nav ? nav.focus() : client.focus()));
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
      return undefined;
    }),
  );
});

self.addEventListener("pushsubscriptionchange", (event) => {
  const oldKey =
    event.oldSubscription &&
    event.oldSubscription.options &&
    event.oldSubscription.options.applicationServerKey
      ? event.oldSubscription.options.applicationServerKey
      : null;
  if (!oldKey || !self.registration.pushManager) {
    event.waitUntil(broadcastToClients({ type: "RGP_PUSH_SUBSCRIPTION_CHANGED", subscription: null }));
    return;
  }
  event.waitUntil(
    self.registration.pushManager
      .subscribe({ userVisibleOnly: true, applicationServerKey: oldKey })
      .then((newSub) =>
        broadcastToClients({
          type: "RGP_PUSH_SUBSCRIPTION_CHANGED",
          subscription: typeof newSub.toJSON === "function" ? newSub.toJSON() : null,
        }),
      )
      .catch(() => broadcastToClients({ type: "RGP_PUSH_SUBSCRIPTION_CHANGED", subscription: null })),
  );
});

self.addEventListener("sync", (event) => {
  const tag = typeof event.tag === "string" ? event.tag : "reviewgeniepro-sync";
  event.waitUntil(
    broadcastToClients({
      type: "RGP_BACKGROUND_SYNC",
      tag,
      at: Date.now(),
    }),
  );
});

self.addEventListener("periodicsync", (event) => {
  const tag = typeof event.tag === "string" ? event.tag : "reviewgeniepro-refresh";
  event.waitUntil(
    broadcastToClients({
      type: "RGP_PERIODIC_SYNC",
      tag,
      at: Date.now(),
    }),
  );
});

self.addEventListener("message", (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "SKIP_WAITING" && typeof self.skipWaiting === "function") {
    void self.skipWaiting();
    return;
  }
  if (msg.type === "SET_APP_BADGE") {
    updateBadge(typeof msg.count === "number" ? msg.count : 0);
    return;
  }
  if (msg.type === "SHOW_LOCAL_NOTIFICATION" && self.registration && typeof self.registration.showNotification === "function") {
    const title = typeof msg.title === "string" && msg.title.trim() ? msg.title.trim() : "ReviewGeniePro";
    event.waitUntil(self.registration.showNotification(title, buildNotificationOptions(msg)));
    return;
  }
  if (msg.type === "RGP_LIVE_SYNC_PING") {
    event.waitUntil(broadcastToClients({ type: "RGP_LIVE_SYNC_PING", payload: msg.payload || null }));
  }
});
