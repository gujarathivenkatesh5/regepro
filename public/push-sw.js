// Web Push & notification click handlers imported by Workbox sw.js.
self.addEventListener("push", (event) => {
  let payload = {
    title: "ReviewGeniePro",
    body: "You have a new update.",
    url: "/",
    icon: "/android-chrome-192x192.png",
    badge: "/favicon-48x48.png",
    tag: "reviewgeniepro-push",
  };
  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === "object") {
        if (typeof parsed.title === "string" && parsed.title.trim()) payload.title = parsed.title.trim();
        if (typeof parsed.body === "string" && parsed.body.trim()) payload.body = parsed.body.trim();
        if (typeof parsed.url === "string" && parsed.url.trim()) payload.url = parsed.url.trim();
        if (typeof parsed.icon === "string" && parsed.icon.trim()) payload.icon = parsed.icon.trim();
        if (typeof parsed.badge === "string" && parsed.badge.trim()) payload.badge = parsed.badge.trim();
        if (typeof parsed.tag === "string" && parsed.tag.trim()) payload.tag = parsed.tag.trim();
      }
    } catch {
      const text = event.data.text();
      if (text && text.trim()) payload.body = text.trim();
    }
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: payload.icon,
      badge: payload.badge,
      tag: payload.tag,
      renotify: true,
      data: { url: payload.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const rawUrl = event.notification && event.notification.data && typeof event.notification.data.url === "string"
    ? event.notification.data.url
    : "/";
  let targetUrl = "/";
  try {
    const resolved = new URL(rawUrl, self.location.origin);
    if (resolved.origin === self.location.origin) {
      targetUrl = resolved.pathname + resolved.search + resolved.hash;
    }
  } catch {
    targetUrl = "/";
  }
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
