// Standalone Node.js production Vite config for Hostinger KVM 4 VPS deployment.
// Zero @lovable.dev/vite-tanstack-config or Cloudflare Worker dependency.
// Produces a self-contained Node.js server at .output/server/index.mjs (Nitro node-server preset).
import { defineConfig, loadEnv } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsConfigPaths from "vite-tsconfig-paths";
import { nitro } from "nitro/vite";
import { VitePWA } from "vite-plugin-pwa";
import path from "node:path";

Object.assign(process.env, loadEnv(process.env["NODE_ENV"] ?? "production", process.cwd(), ""));

export default defineConfig({
  plugins: [
    tsConfigPaths(),
    tailwindcss(),
    tanstackStart({
      server: { entry: "server" },
    }),
    nitro({
      preset: "node-server",
    }),
    viteReact(),
    VitePWA({
      strategies: "generateSW",
      outDir: ".output/public",
      filename: "sw.js",
      injectRegister: null,
      registerType: "autoUpdate",
      manifest: false,
      devOptions: { enabled: false },
      workbox: {
        importScripts: ["/push-sw.js"],
        navigateFallback: null,
        ignoreURLParametersMatching: [/^v$/],
        globPatterns: [
          "assets/**/*.{css,woff2}",
          "offline.html",
          "favicon.svg",
          "favicon-48x48.png",
          "reviewgeniepro-logo.svg",
          "android-chrome-*.png",
          "apple-touch-icon.png",
          "apple-touch-icon-precomposed.png",
          "site.webmanifest",
        ],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: ({ url }) =>
              url.origin === self.location.origin &&
              /^\/assets\/[^/]+-[a-zA-Z0-9_-]+\.(js|css|woff2)$/.test(url.pathname),
            handler: "CacheFirst",
            options: {
              cacheName: "reviewgeniepro-static-assets",
              expiration: { maxEntries: 150, maxAgeSeconds: 30 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: ({ request, url }) =>
              request.mode === "navigate" &&
              url.origin === self.location.origin &&
              url.pathname === "/" &&
              url.search === "",
            handler: "NetworkFirst",
            options: {
              cacheableResponse: { statuses: [] },
              precacheFallback: { fallbackURL: "/offline.html" },
            },
          },
          {
            urlPattern: ({ request, url }) =>
              request.mode === "navigate" &&
              url.origin === self.location.origin &&
              !url.pathname.startsWith("/api/") &&
              !url.pathname.startsWith("/_serverFn/") &&
              !url.pathname.startsWith("/storage/v1/"),
            handler: "NetworkOnly",
            options: { precacheFallback: { fallbackURL: "/offline.html" } },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: [
      { find: "entities/lib/decode.js", replacement: path.resolve("node_modules/entities/lib/decode.js") },
      { find: "entities/lib/encode.js", replacement: path.resolve("node_modules/entities/lib/encode.js") },
      { find: /^entities$/, replacement: path.resolve("node_modules/entities") },
    ],
  },
});
