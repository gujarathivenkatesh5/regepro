// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// Never set ssr.external or resolve.external: the Worker has no runtime module resolution, so
// the build fails. Never add compression (compressPublicAssets, vite-plugin-compression):
// hosting already compresses at the edge.
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { loadEnv } from "vite";
import path from "node:path";
import { VitePWA } from "vite-plugin-pwa";

// Server-only environment; never inject these values into client defines.
Object.assign(process.env, loadEnv(process.env["NODE_ENV"] ?? "development", process.cwd(), ""));

export default defineConfig({
  vite: {
    plugins: [VitePWA({
      strategies: "generateSW",
      outDir: "dist/client",
      filename: "sw.js",
      injectRegister: null,
      registerType: "autoUpdate",
      manifest: false,
      devOptions: { enabled: false },
      workbox: {
        importScripts: ["/push-sw.js"],
        navigateFallback: null,
        clientsClaim: true,
        skipWaiting: true,
        ignoreURLParametersMatching: [/^v$/],
        globPatterns: ["assets/**/*.{css,woff2}", "offline.html", "favicon.svg", "favicon-48x48.png", "reviewgeniepro-logo.svg", "android-chrome-*.png", "apple-touch-icon.png", "apple-touch-icon-precomposed.png", "site.webmanifest"],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        runtimeCaching: [
          {
            // Never cache live sync, API, RPC, auth, or REST calls in mobile PWA Service Workers.
            urlPattern: ({ url }) =>
              url.origin === self.location.origin &&
              (url.pathname.startsWith("/_serverFn/") ||
                url.pathname.startsWith("/api/") ||
                url.pathname.startsWith("/rest/v1/") ||
                url.pathname.startsWith("/auth/v1/")),
            handler: "NetworkOnly",
          },
          {
            // Cache code only when used; don't pre-download every business module.
            urlPattern: ({ url }) => url.origin === self.location.origin && /^\/assets\/[^/]+-[a-zA-Z0-9_-]+\.(js|css|woff2)$/.test(url.pathname),
            handler: "CacheFirst",
            options: { cacheName: "reviewgeniepro-static-assets", expiration: { maxEntries: 150, maxAgeSeconds: 30 * 24 * 60 * 60 }, cacheableResponse: { statuses: [200] } },
          },
          {
            // Home HTML can vary by sign-in. NetworkFirst, but never persist its response.
            urlPattern: ({ request, url }) => request.mode === "navigate" && url.origin === self.location.origin && url.pathname === "/" && url.search === "",
            handler: "NetworkFirst",
            options: { cacheableResponse: { statuses: [] }, precacheFallback: { fallbackURL: "/offline.html" } },
          },
          {
            urlPattern: ({ request, url }) => request.mode === "navigate" && url.origin === self.location.origin && !url.pathname.startsWith("/~oauth") && !url.pathname.startsWith("/api/") && !url.pathname.startsWith("/_serverFn/"),
            handler: "NetworkOnly",
            options: { precacheFallback: { fallbackURL: "/offline.html" } },
          },
        ],
      },
    })],
    resolve: {
      alias: [
        { find: "entities/lib/decode.js", replacement: path.resolve("node_modules/entities/lib/decode.js") },
        { find: "entities/lib/encode.js", replacement: path.resolve("node_modules/entities/lib/encode.js") },
        { find: /^entities$/, replacement: path.resolve("node_modules/entities") },
      ],
    },
    server: {
      proxy: {
        "/auth/v1": {
          target: "http://127.0.0.1:9999",
          changeOrigin: true,
          rewrite: (p: string) => p.replace(/^\/auth\/v1/, ""),
        },
        "/rest/v1": {
          target: "http://127.0.0.1:3001",
          changeOrigin: true,
          rewrite: (p: string) => p.replace(/^\/rest\/v1/, ""),
        },
      },
    },
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
