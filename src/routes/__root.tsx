import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
  useRouterState,
} from "@tanstack/react-router";
import { langFromPath } from "@/lib/site-i18n";
import { useEffect, useRef, type ReactNode } from "react";
import { captureReferral } from "@/lib/referral-capture";
import { capturePromoCode } from "@/lib/promo-capture";
import { trackAffiliateVisit } from "@/lib/affiliate-public.functions";
import { Toaster } from "@/components/ui/sonner";
import { BrandFloatingContact } from "@/components/brand/BrandContact";
import { AdPixelProvider } from "@/components/marketing/AdPixelProvider";
import { supabase } from "@/integrations/supabase/client";
import { ThemeProvider, useTheme } from "@/components/theme/ThemeProvider";
import { THEME_BOOT_SCRIPT } from "@/lib/theme";
import { HIDE_BADGE_SCRIPT } from "@/lib/badge-script";
import { ICON_QUERY } from "@/lib/brand";
import { HIDE_MAP_ATTRIBUTION_SCRIPT } from "@/lib/map-attribution-script";
import { useSession } from "@/hooks/use-auth";
import { CloudStatusBanner } from "@/components/system/CloudStatusBanner";
import { onCloudRecovered, suspectCloudFailure } from "@/lib/cloud-health-store";
import { registerAppOfflineSupport } from "@/lib/pwa-registration";

import appCss from "../styles.css?url";

function NotFoundComponent() {
  const { user } = useSession();
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Link
            to={user ? "/dashboard" : "/"}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {user ? "Go to dashboard" : "Go home"}
          </Link>
          <Link
            to="/contact"
            className="inline-flex items-center justify-center rounded-md border border-input px-4 py-2 text-sm font-medium text-foreground hover:bg-accent"
          >
            Contact Our Team
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  const { user } = useSession();
  useEffect(() => {
    // A page that failed to load may be an outage: check once so the notice can say so.
    suspectCloudFailure();
  }, [error]);
  useEffect(
    () =>
      onCloudRecovered(() => {
        void router
          .invalidate()
          .then(() => reset())
          .catch(() => reset());
      }),
    [router, reset],
  );

  return (
    <div className="min-h-dvh bg-background">
      <CloudStatusBanner />
      <div className="flex min-h-[80dvh] items-center justify-center pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]">
        <div className="max-w-md text-center">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            This page didn't load
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Something went wrong on our end. You can try refreshing or head back home.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                router.invalidate();
                reset();
              }}
              className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
            >
              Try again
            </button>
            <a
              href={user ? "/dashboard" : "/"}
              className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
            >
              {user ? "Go to dashboard" : "Go home"}
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  staticData: { sitemap: false },
  head: () => ({
    // Each content route, / included, must still set its own head(). Never add og:image or
    // twitter:image here: every page without its own would inherit the root's preview image.
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "color-scheme", content: "dark light" },
      { name: "theme-color", content: "#12131B" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "apple-mobile-web-app-title", content: "ReviewGeniePro" },
      { title: "ReviewGeniePro — AI-powered Google reviews for local businesses" },
      {
        name: "description",
        content:
          "ReviewGeniePro helps happy customers post genuine Google reviews in seconds and sends unhappy feedback privately to the owner.",
      },
      { property: "og:title", content: "ReviewGeniePro" },
      {
        property: "og:description",
        content:
          "AI-written Google reviews for local businesses, with private feedback for low ratings.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "shortcut icon", href: `/favicon.ico${ICON_QUERY}` },
      { rel: "icon", href: `/favicon.ico${ICON_QUERY}`, sizes: "16x16 32x32 48x48" },
      { rel: "icon", href: `/favicon.svg${ICON_QUERY}`, type: "image/svg+xml" },
      { rel: "icon", href: `/favicon-48x48.png${ICON_QUERY}`, type: "image/png", sizes: "48x48" },
      { rel: "icon", href: `/favicon-32x32.png${ICON_QUERY}`, type: "image/png", sizes: "32x32" },
      { rel: "icon", href: `/favicon-16x16.png${ICON_QUERY}`, type: "image/png", sizes: "16x16" },
      { rel: "apple-touch-icon", href: `/apple-touch-icon.png${ICON_QUERY}`, sizes: "180x180" },
      { rel: "apple-touch-icon-precomposed", href: `/apple-touch-icon-precomposed.png${ICON_QUERY}`, sizes: "180x180" },
      { rel: "manifest", href: `/site.webmanifest${ICON_QUERY}` },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Alata&family=Instrument+Sans:wght@400;500;600;700&family=Spline+Sans+Mono:wght@400;500;600&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  const lang = useRouterState({ select: (st) => langFromPath(st.location.pathname) });
  return (
    // The original dark look is the default; the head script swaps in a saved theme before the first paint.
    <html
      lang={lang || "en"}
      className="dark"
      style={{ colorScheme: "dark" }}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
        <script dangerouslySetInnerHTML={{ __html: HIDE_BADGE_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: HIDE_MAP_ATTRIBUTION_SCRIPT }} />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();

  useEffect(() => {
    const current = queryClient.getDefaultOptions();
    queryClient.setDefaultOptions({
      ...current,
      queries: {
        ...current.queries,
        refetchOnReconnect: current.queries?.refetchOnReconnect ?? true,
      },
    });
  }, [queryClient]);

  useEffect(() => {
    void registerAppOfflineSupport().catch(() => undefined);
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || typeof data !== "object") return;
      if (
        data.type === "RGP_BACKGROUND_SYNC" ||
        data.type === "RGP_PERIODIC_SYNC" ||
        data.type === "RGP_PUSH_RECEIVED"
      ) {
        void queryClient.invalidateQueries();
      }
    };
    navigator.serviceWorker.addEventListener("message", onSwMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onSwMessage);
  }, [queryClient]);

  const lastAuthUserIdRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      const nextUserId = session?.user.id ?? null;
      // Supabase re-emits SIGNED_IN when tabs refocus; skip full invalidation if the active user did not change.
      if (event === "SIGNED_IN" && lastAuthUserIdRef.current !== undefined && lastAuthUserIdRef.current === nextUserId) {
        return;
      }
      lastAuthUserIdRef.current = nextUserId;
      router.invalidate();
      if (event !== "SIGNED_OUT") queryClient.invalidateQueries();
    });
    return () => data.subscription.unsubscribe();
  }, [router, queryClient]);

  // When the service comes back, reload what is on screen instead of leaving stale or failed data.
  useEffect(
    () =>
      onCloudRecovered(() => {
        void router.invalidate();
        void queryClient.invalidateQueries();
      }),
    [router, queryClient],
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlRef = params.get("ref")?.trim() || null;
    let code: string | null = urlRef;
    try {
      const stored = captureReferral(window.location.search, window.localStorage);
      if (stored) code = stored;
      capturePromoCode(window.location.search, window.localStorage);
    } catch {
      /* storage blocked — still track click via server */
    }
    if (urlRef || code) {
      const sendCode = urlRef || code!;
      void trackAffiliateVisit({
        data: { code: sendCode, path: window.location.pathname.slice(0, 200) },
      }).catch(() => undefined);
    }
  }, [router.state.location.href]);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <CloudStatusBanner />
        {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
        <Outlet />
        <AdPixelProvider />
        <BrandFloatingContact />
        <ThemedToaster />
      </ThemeProvider>
    </QueryClientProvider>
  );
}

function ThemedToaster() {
  const { resolved } = useTheme();
  return (
    <Toaster
      position="bottom-right"
      closeButton
      theme={resolved}
      offset={{ bottom: "5.5rem", right: "1.5rem" }}
      mobileOffset={{
        bottom: "calc(5.25rem + env(safe-area-inset-bottom, 0px))",
        left: "max(0.75rem, env(safe-area-inset-left, 0px))",
        right: "max(0.75rem, env(safe-area-inset-right, 0px))",
      }}
    />
  );
}
