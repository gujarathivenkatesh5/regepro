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
      .logo { width: 44px; height: 44px; margin: 0 auto 1rem; display: block; }
      h1 { font-size: 1.25rem; margin: 0 0 0.5rem; }
      p { color: #454655; margin: 0 0 1.5rem; }
      .actions { display: flex; gap: 0.5rem; justify-content: center; flex-wrap: wrap; }
      a, button { padding: 0.5rem 1rem; border-radius: 0.5rem; font: inherit; cursor: pointer; text-decoration: none; border: 1px solid transparent; }
      .primary { background: #1c2ac8; color: #fff; }
      .secondary { background: #fff; color: #1a1b24; border-color: #c6c5d8; }
    </style>
  </head>
  <body>
    <div class="card">
      <svg class="logo" xmlns="http://www.w3.org/2000/svg" viewBox="18 25 250 250" aria-hidden="true">
        <rect x="18" y="25" width="250" height="250" rx="64" fill="#1C2AC8"/>
        <rect x="57" y="65" width="172" height="139" rx="35" fill="#FFFFFF"/>
        <path d="M91 180v49l58-49H91z" fill="#FFFFFF"/>
        <path d="M143 88l14 28 31 5-22 22 5 31-28-15-28 15 5-31-22-22 31-5z" fill="#1C2AC8"/>
        <path d="M111 181l34-32 24 21 44-51" fill="none" stroke="#FFFFFF" stroke-width="25" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M194 119l20-7-3 21" fill="none" stroke="#FFFFFF" stroke-width="25" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M111 181l34-32 24 21 44-51" fill="none" stroke="#1C2AC8" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M194 119l20-7-3 21" fill="none" stroke="#1C2AC8" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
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
