import { HIDE_BADGE_SCRIPT } from "./badge-script";
import { BRAND, ICON_QUERY } from "./brand";

export function renderErrorPage(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>This page didn't load — ${BRAND.name}</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="theme-color" content="#1C2AC8" />
    <link rel="shortcut icon" href="/favicon.ico${ICON_QUERY}" />
    <link rel="icon" href="/favicon.ico${ICON_QUERY}" sizes="16x16 32x32 48x48" />
    <link rel="icon" href="/favicon.svg${ICON_QUERY}" type="image/svg+xml" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png${ICON_QUERY}" sizes="180x180" />
    <link rel="apple-touch-icon-precomposed" href="/apple-touch-icon-precomposed.png${ICON_QUERY}" sizes="180x180" />
    <style>
      body { font: 15px/1.5 system-ui, -apple-system, sans-serif; background: #fbf8ff; color: #1a1b24; display: grid; place-items: center; min-height: 100vh; margin: 0; padding: 1.5rem; }
      .card { max-width: 28rem; width: 100%; text-align: center; padding: 2rem; background: #fff; border: 1px solid #c6c5d8; border-radius: 16px; }
      .logo { width: 52px; height: 52px; margin: 0 auto 1rem; display: block; border-radius: 12px; }
      h1 { font-size: 1.25rem; margin: 0 0 0.5rem; }
      p { color: #454655; margin: 0 0 1.5rem; }
      .actions { display: flex; gap: 0.5rem; justify-content: center; flex-wrap: wrap; }
      a, button { padding: 0.5rem 1rem; border-radius: 0.5rem; font: inherit; cursor: pointer; text-decoration: none; border: 1px solid transparent; }
      .primary { background: #1c2ac8; color: #fff; }
      .secondary { background: #fff; color: #1a1b24; border-color: #c6c5d8; }
      @media (prefers-color-scheme: dark) {
        body { background: #12131b; color: #e3e1ee; }
        .card { background: #1e1f28; border-color: #454655; }
        p { color: #c6c5d8; }
        .primary { background: #60a5fa; color: #0f172a; }
        .secondary { background: #1e1f28; color: #e3e1ee; border-color: #454655; }
      }
    </style>
  </head>
  <body>
    <div class="card">
      <img class="logo" src="/android-chrome-192x192.png${ICON_QUERY}" alt="${BRAND.name}" />
      <h1>This page didn't load</h1>
      <p>Something went wrong on our end. You can try refreshing or head back home.</p>
      <div class="actions">
        <button class="primary" onclick="location.reload()">Try again</button>
        <a class="secondary" href="/">Go home</a>
      </div>
    </div>
    <script>${HIDE_BADGE_SCRIPT}</script>
  </body>
</html>`;
}
