// Global consent-aware Advertising Pixel & First-Party Attribution provider.
// Strictly activates ONLY on authorized domains (https://reviewgeniepro.in); never loads on reviewgeniepro.app.
import { useEffect, useRef, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  captureBrowserAttribution,
  getAdConsent,
  installBrowserPixels,
  routeAdEventName,
  setAdConsent,
  setCachedAdConfig,
  trackAdEvent,
  type PublicAdConfig,
} from "@/lib/ad-tracking-client";
import { isMarketingPage } from "@/lib/brand-contact";
import { supabase } from "@/integrations/supabase/client";
import { linkMyAdAttribution } from "@/lib/ad-tracking-link.functions";

export function AdPixelProvider() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [cfg, setCfg] = useState<PublicAdConfig | null>(null);
  const [consent, setConsent] = useState<"granted" | "denied" | "unknown">("unknown");
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const lastTrackedPathRef = useRef<string>("");

  // Fetch non-secret domain config once on mount.
  useEffect(() => {
    let active = true;
    setConsent(getAdConsent());
    void fetch("/api/public/ad-config")
      .then((r) => (r.ok ? (r.json() as Promise<PublicAdConfig>) : null))
      .then((data) => {
        if (!active || !data) return;
        setCachedAdConfig(data);
        setCfg(data);
        if (data.enabled && data.domainAllowed) {
          captureBrowserAttribution(data.attributionWindowDays);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  // Load browser scripts ONLY when domain is authorized AND consent permits.
  useEffect(() => {
    if (!cfg || !cfg.enabled || !cfg.domainAllowed) return;
    const allowed =
      cfg.consentMode === "banner_opt_out"
        ? consent !== "denied"
        : cfg.consentMode === "banner_opt_in"
          ? consent === "granted"
          : false;
    if (allowed) installBrowserPixels(cfg);
  }, [cfg, consent]);

  // Track SPA pageviews & semantic funnel views (never admin/manage/dashboard internal screens).
  // Deduplicates per pathname once consent actually permits firing.
  useEffect(() => {
    if (!cfg || !cfg.enabled || !cfg.domainAllowed) return;
    if (pathname.startsWith("/admin") || pathname.startsWith("/manage")) return;
    const allowed =
      cfg.consentMode === "banner_opt_out"
        ? consent !== "denied"
        : cfg.consentMode === "banner_opt_in"
          ? consent === "granted"
          : false;
    if (!allowed) return;
    if (lastTrackedPathRef.current === pathname) return;
    lastTrackedPathRef.current = pathname;
    trackAdEvent("PageView", { path: pathname });
    const semantic = routeAdEventName(pathname);
    if (semantic) trackAdEvent(semantic, { path: pathname });
  }, [pathname, cfg, consent]);

  // Track WhatsApp & Phone contact clicks globally on marketing pages.
  useEffect(() => {
    if (!cfg || !cfg.enabled || !cfg.domainAllowed) return;
    const onClick = (ev: MouseEvent) => {
      const target = (ev.target as HTMLElement | null)?.closest?.("a");
      if (!target) return;
      const href = target.getAttribute("href") || "";
      if (/^https?:\/\/wa\.me\//i.test(href)) {
        trackAdEvent("WhatsAppContact", { path: window.location.pathname });
      } else if (/^tel:/i.test(href) && isMarketingPage(window.location.pathname)) {
        trackAdEvent("Contact", { channel: "phone", path: window.location.pathname });
      }
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [cfg]);

  // Link anonymous visitor_id attribution to signed-in user once authenticated.
  useEffect(() => {
    if (!cfg || !cfg.enabled || !cfg.domainAllowed) return;
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" && session?.user) {
        try {
          const visitorId = window.localStorage.getItem("rgp_ad_vid");
          if (visitorId && visitorId.length >= 8) {
            void linkMyAdAttribution({ data: { visitorId } }).catch(() => undefined);
          }
        } catch {
          /* ignore */
        }
      }
    });
    return () => data.subscription.unsubscribe();
  }, [cfg]);

  // Show privacy banner ONLY on authorized domain, marketing pages, when opt-in/opt-out mode requires choice.
  const showBanner =
    Boolean(cfg?.enabled && cfg?.domainAllowed) &&
    cfg?.consentMode !== "essential_only" &&
    consent === "unknown" &&
    !bannerDismissed &&
    isMarketingPage(pathname) &&
    (cfg?.pixels.length ?? 0) > 0;

  if (!showBanner) return null;

  return (
    <div
      role="dialog"
      aria-label="Advertising privacy preferences"
      className="fixed bottom-20 left-3 right-3 z-40 max-w-sm rounded-2xl border border-border bg-card/95 p-4 shadow-xl backdrop-blur md:bottom-4 md:left-4 md:right-auto"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-semibold text-foreground">Privacy &amp; measurement</p>
        <button
          type="button"
          aria-label="Dismiss privacy banner"
          className="text-muted-foreground hover:text-foreground"
          onClick={() => setBannerDismissed(true)}
        >
          <X className="size-3.5" />
        </button>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        We use cookies on <strong>reviewgeniepro.in</strong> to measure campaigns and improve your
        experience. We never sell passwords or payment details.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="hero"
          onClick={() => {
            setAdConsent("granted");
            setConsent("granted");
          }}
        >
          Accept
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setAdConsent("denied");
            setConsent("denied");
          }}
        >
          Decline
        </Button>
      </div>
    </div>
  );
}
