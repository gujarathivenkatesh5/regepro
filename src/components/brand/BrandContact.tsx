import { Link, useLocation } from "@tanstack/react-router";
import { Mail, Megaphone, Menu, MessageCircle, Phone, X } from "lucide-react";
import { forwardRef, useEffect, useState, type AnchorHTMLAttributes } from "react";
import { Button, buttonVariants, type ButtonProps } from "@/components/ui/button";
import { Brand } from "@/components/Brand";
import { trackBrand, useBrand } from "@/hooks/use-brand";
import { useSession } from "@/hooks/use-auth";
import { COMPANY } from "@/lib/company";
import { BRAND_CTAS, displayPhone, isMarketingPage, supportCta, telHref, waHref } from "@/lib/brand-contact";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { InstallApp } from "@/components/system/InstallApp";
import { cn } from "@/lib/utils";

type BrandLinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  label?: string;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
};

export const CallLink = forwardRef<HTMLAnchorElement, BrandLinkProps>(
  ({ className, children, label, variant, size, onClick, ...props }, ref) => {
    const { numbers } = useBrand();
    if (!numbers.call) return null;
    const formatted = displayPhone(numbers.call);
    const hasButtonStyle = variant !== undefined || size !== undefined;
    return (
      <a
        ref={ref}
        href={telHref(numbers.call)}
        onClick={(e) => {
          trackBrand("call_click");
          onClick?.(e);
        }}
        className={hasButtonStyle ? cn(buttonVariants({ variant, size }), className) : className}
        aria-label={label ?? `Call our team on ${formatted}`}
        {...props}
      >
        {children ??
          (hasButtonStyle ? (
            <>
              <Phone aria-hidden />
              <span className="tabular-nums">{formatted}</span>
            </>
          ) : (
            <span className="tabular-nums">{formatted}</span>
          ))}
      </a>
    );
  },
);
CallLink.displayName = "CallLink";

export const WhatsAppLink = forwardRef<HTMLAnchorElement, BrandLinkProps>(
  ({ className, children, label, variant, size, onClick, ...props }, ref) => {
    const { settings, numbers } = useBrand();
    if (!numbers.whatsapp) return null;
    const hasButtonStyle = variant !== undefined || size !== undefined;
    return (
      <a
        ref={ref}
        href={waHref(numbers.whatsapp, settings.whatsapp_message)}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => {
          trackBrand("whatsapp_click");
          onClick?.(e);
        }}
        className={hasButtonStyle ? cn(buttonVariants({ variant, size }), className) : className}
        aria-label={label ?? "Chat With Our Team on WhatsApp"}
        {...props}
      >
        {children ??
          (hasButtonStyle ? (
            <>
              <MessageCircle aria-hidden />
              <span>WhatsApp</span>
            </>
          ) : (
            "WhatsApp"
          ))}
      </a>
    );
  },
);
WhatsAppLink.displayName = "WhatsAppLink";

export function BrandAnnouncement() {
  const { settings, numbers } = useBrand();
  if (!settings.announcement_enabled || !settings.announcement.trim()) return null;
  return (
    <div className="bg-brand pt-[env(safe-area-inset-top,0px)] text-primary-foreground">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-2 text-center text-sm font-medium">
        <Megaphone className="size-4" />
        <span>{settings.announcement}</span>
        {numbers.call && <CallLink className="font-bold underline underline-offset-2" />}
      </div>
    </div>
  );
}

export function SiteHeader() {
  const { user } = useSession();
  const { settings, numbers } = useBrand();
  const [mobileOpen, setMobileOpen] = useState(false);
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen]);
  const mobileLinks = [
    { to: "/products", label: "Products" }, { to: "/features", label: "Features" },
    { to: "/industries", label: "Industries" }, { to: "/pricing", label: "Pricing" },
    { to: "/audit", label: "Free Audit" }, { to: "/partners", label: "Partners" },
    { to: "/marketing-guide", label: "Marketing Guide" },
    { to: "/blog", label: "Blog" }, { to: "/faq", label: "FAQ" },
    { to: "/about", label: "About" }, { to: "/contact", label: "Contact" },
    { to: "/register", label: "Start Free" },
  ] as const;
  return (
    <>
      <BrandAnnouncement />
      <header className={cn("mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-2 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] sm:gap-3 sm:px-4", (!settings.announcement_enabled || !settings.announcement.trim()) && "pt-[env(safe-area-inset-top,0px)]")}>
        <Brand small />
        <nav aria-label="Site navigation" className="flex min-w-0 shrink-0 items-center gap-1">
          <div className="hidden items-center gap-0.5 xl:flex">
            <Button asChild variant="ghost" size="sm" className="whitespace-nowrap px-2 text-xs"><Link to="/products" activeProps={{ className: "bg-accent" }}>Products</Link></Button>
            <Button asChild variant="ghost" size="sm" className="whitespace-nowrap px-2 text-xs"><Link to="/features" activeProps={{ className: "bg-accent" }}>Features</Link></Button>
            <Button asChild variant="ghost" size="sm" className="whitespace-nowrap px-2 text-xs"><Link to="/industries" activeProps={{ className: "bg-accent" }}>Industries</Link></Button>
            <Button asChild variant="ghost" size="sm" className="whitespace-nowrap px-2 text-xs"><Link to="/pricing" activeProps={{ className: "bg-accent" }}>Pricing</Link></Button>
            <Button asChild variant="ghost" size="sm" className="whitespace-nowrap px-2 text-xs"><Link to="/audit" activeProps={{ className: "bg-accent" }}>Free Audit</Link></Button>
            <Button asChild variant="ghost" size="sm" className="whitespace-nowrap px-2 text-xs"><Link to="/partners" activeProps={{ className: "bg-accent" }}>Partners</Link></Button>
            <Button asChild variant="ghost" size="sm" className="whitespace-nowrap px-2 text-xs"><Link to="/marketing-guide" activeProps={{ className: "bg-accent" }}>Guide</Link></Button>
            <Button asChild variant="ghost" size="sm" className="whitespace-nowrap px-2 text-xs"><Link to="/blog" activeProps={{ className: "bg-accent" }}>Blog</Link></Button>
            <Button asChild variant="ghost" size="sm" className="whitespace-nowrap px-2 text-xs"><Link to="/about" activeProps={{ className: "bg-accent" }}>About</Link></Button>
            <Button asChild variant="ghost" size="sm" className="whitespace-nowrap px-2 text-xs"><Link to="/contact" activeProps={{ className: "bg-accent" }}>Contact</Link></Button>
            {numbers.call && (
              <Button asChild variant="ghost" size="sm" className="hidden whitespace-nowrap px-2 text-xs 2xl:inline-flex">
                <CallLink><Phone /> <span className="tabular-nums">{displayPhone(numbers.call)}</span></CallLink>
              </Button>
            )}
          </div>
          <ThemeToggle size="icon" />
          <div className="hidden sm:flex">
            <InstallApp compact />
          </div>
          <Button type="button" variant="ghost" size="icon" className="xl:hidden" aria-label={mobileOpen ? "Close menu" : "Open menu"} aria-expanded={mobileOpen} aria-controls="site-mobile-navigation" onClick={() => setMobileOpen(!mobileOpen)}>
            {mobileOpen ? <X /> : <Menu />}
          </Button>
          {!user && (
            <Button asChild variant="hero" size="sm" className="hidden whitespace-nowrap sm:inline-flex">
              <Link to="/register" onClick={() => setMobileOpen(false)}>Start Free</Link>
            </Button>
          )}
          <Button asChild variant="outline" size="sm" className="whitespace-nowrap px-2.5 sm:px-3">
            <Link to={user ? "/dashboard" : "/auth"} onClick={() => setMobileOpen(false)}>{user ? <><span className="sm:hidden">Dashboard</span><span className="hidden sm:inline">Open dashboard</span></> : "Sign in"}</Link>
          </Button>
        </nav>
      </header>
      {mobileOpen && (
        <nav id="site-mobile-navigation" aria-label="Main navigation" className="max-h-[calc(100dvh-4rem)] overflow-y-auto border-t border-border bg-card shadow-lg xl:hidden">
          <div className="mx-auto grid max-w-7xl gap-1 px-4 py-3 sm:grid-cols-2 md:grid-cols-3">
            {mobileLinks.map(({ to, label }) => (
              <Button key={to} asChild variant={to === "/register" && !user ? "hero" : "ghost"} className="justify-start" onClick={() => setMobileOpen(false)}><Link to={to}>{label}</Link></Button>
            ))}
            {numbers.call && (
              <Button asChild variant="outline" className="justify-start sm:col-span-2 md:col-span-3" onClick={() => setMobileOpen(false)}>
                <CallLink><Phone /> <span className="tabular-nums">{displayPhone(numbers.call)}</span></CallLink>
              </Button>
            )}
            <div className="border-t border-border pt-2 sm:hidden">
              <InstallApp />
            </div>
          </div>
        </nav>
      )}
    </>
  );
}

export function SiteFooter() {
  const { settings, numbers } = useBrand();
  return (
    <footer className="border-t border-border pb-24 md:pb-0">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-3">
        <div>
          <Brand />
          <p className="mt-3 text-sm text-muted-foreground">{settings.tagline}</p>
        </div>
        <div className="space-y-2 text-sm">
          <p className="font-semibold">Contact Our Team</p>
          {numbers.all.map((n) => (
            <a key={n} href={telHref(n)} onClick={() => trackBrand("call_click")} className="flex items-center gap-2 text-muted-foreground hover:text-foreground tabular-nums"><Phone className="size-4 shrink-0" /> {displayPhone(n)}</a>
          ))}
          {numbers.whatsapp && (
            <a href={waHref(numbers.whatsapp, settings.whatsapp_message)} target="_blank" rel="noopener noreferrer" onClick={() => trackBrand("whatsapp_click")} className="flex items-center gap-2 text-muted-foreground hover:text-foreground tabular-nums"><MessageCircle className="size-4 shrink-0" /> WhatsApp {displayPhone(numbers.whatsapp)}</a>
          )}
          {(settings.brand_email || COMPANY.email) && <a href={`mailto:${settings.brand_email || COMPANY.email}`} className="flex items-center gap-2 text-muted-foreground hover:text-foreground"><Mail className="size-4" /> {settings.brand_email || COMPANY.email}</a>}
        </div>
        <div className="space-y-2 text-sm">
          <p className="font-semibold">Explore</p>
          <Link to="/products" className="block text-muted-foreground hover:text-foreground">Products & services</Link>
          <Link to="/features" className="block text-muted-foreground hover:text-foreground">Features</Link>
          <Link to="/india" className="block text-muted-foreground hover:text-foreground">Across India</Link>
          <Link to="/blog" className="block text-muted-foreground hover:text-foreground">Blog & guides</Link>
          <Link to="/industries" className="block text-muted-foreground hover:text-foreground">Industries</Link>
          <Link to="/pricing" className="block text-muted-foreground hover:text-foreground">Pricing</Link>
          <Link to="/audit" className="block text-muted-foreground hover:text-foreground">Free Review &amp; Presence Audit</Link>
          <Link to="/partners" className="block text-muted-foreground hover:text-foreground">Agency &amp; White-Label Partners</Link>
          <Link to="/affiliate-program" className="block text-muted-foreground hover:text-foreground">Affiliate Programme</Link>
          <Link to="/marketing-guide" className="block text-muted-foreground hover:text-foreground">Email, SMS &amp; WhatsApp Guide</Link>
          <Link to="/faq" className="block text-muted-foreground hover:text-foreground">FAQ</Link>
          <Link to="/about" className="block text-muted-foreground hover:text-foreground">About us</Link>
          <Link to="/contact" className="block text-muted-foreground hover:text-foreground">Request a Free Consultation</Link>
          <Link to="/register" className="block text-muted-foreground hover:text-foreground">Start Free</Link>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t border-border px-4 py-4 text-center text-xs text-muted-foreground">
        <span>© {new Date().getFullYear()} {settings.brand_name} · {COMPANY.proprietor}, {COMPANY.city}, {COMPANY.country}</span>
        <Link to="/privacy" className="hover:text-foreground">Privacy Policy</Link>
        <Link to="/terms" className="hover:text-foreground">Terms</Link>
        <Link to="/refund-policy" className="hover:text-foreground">Refund Policy</Link>
      </div>
    </footer>
  );
}

/** Floating call/WhatsApp buttons (desktop) and sticky contact bar (mobile) — only on our own marketing pages. */
export function BrandFloatingContact() {
  const { pathname } = useLocation();
  const { settings, numbers } = useBrand();
  if (!isMarketingPage(pathname) || (!numbers.call && !numbers.whatsapp)) return null;
  return (
    <>
      <div className="fixed bottom-6 right-6 z-40 hidden flex-col gap-3 md:flex">
        {numbers.whatsapp && (
          <a href={waHref(numbers.whatsapp, settings.whatsapp_message)} target="_blank" rel="noopener noreferrer" onClick={() => trackBrand("whatsapp_click")} aria-label={BRAND_CTAS[1]} title={BRAND_CTAS[1]}
            className="grid size-14 place-items-center rounded-full bg-success text-success-foreground shadow-glow transition-transform hover:scale-105">
            <MessageCircle className="size-6" />
          </a>
        )}
        {numbers.call && (
          <a href={telHref(numbers.call)} onClick={() => trackBrand("call_click")} aria-label={BRAND_CTAS[2]} title={`${BRAND_CTAS[2]} · ${displayPhone(numbers.call)}`}
            className="grid size-14 place-items-center rounded-full bg-brand text-primary-foreground shadow-glow transition-transform hover:scale-105">
            <Phone className="size-6" />
          </a>
        )}
      </div>
      <div className="fixed inset-x-0 bottom-0 z-40 transform-gpu grid grid-cols-2 gap-2 border-t border-border bg-card pt-3 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_12px_0_0_var(--color-card)] md:hidden">
        {numbers.call && (
          <a href={telHref(numbers.call)} onClick={() => trackBrand("call_click")} aria-label={`Call ${displayPhone(numbers.call)}`} className={`flex min-w-0 items-center justify-center gap-1.5 rounded-xl bg-brand px-2.5 py-3 text-[13px] font-semibold text-primary-foreground tabular-nums ${numbers.whatsapp ? "" : "col-span-2"}`}>
            <Phone className="size-4 shrink-0" /> <span className="truncate"><span className="hidden min-[430px]:inline">Call {displayPhone(numbers.call)}</span><span className="min-[430px]:hidden">Call us</span></span>
          </a>
        )}
        {numbers.whatsapp && (
          <a href={waHref(numbers.whatsapp, settings.whatsapp_message)} target="_blank" rel="noopener noreferrer" onClick={() => trackBrand("whatsapp_click")} className={`flex min-w-0 items-center justify-center gap-1.5 rounded-xl bg-success px-2.5 py-3 text-[13px] font-semibold text-success-foreground ${numbers.call ? "" : "col-span-2"}`}>
            <MessageCircle className="size-4 shrink-0" /> <span className="truncate">WhatsApp us</span>
          </a>
        )}
      </div>
    </>
  );
}

/** The single platform support CTA for customer-facing pages (review, QR, card, landing, booking, offer pages…).
 *  Driven only by the central brand_settings row; sits below the business's own content and never replaces its contacts. */
export function PlatformSupportCta({ className = "" }: { className?: string }) {
  const { settings } = useBrand();
  const cta = supportCta(settings);
  if (!cta) return null;
  const visibility = cta.mobile && cta.desktop ? "" : cta.mobile ? "md:hidden" : "max-md:hidden";
  const spacing = cta.placement === "footer" ? "mt-8 border-t border-border/60 pt-5" : "mt-4";
  const escapedPhone = cta.phone.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rawHeadline = cta.text
    .replace(new RegExp(`\\s*(?:call|dial|reach)?\\s*(?:\\+?91[\\s-]*)?${escapedPhone}\\s*$`, "i"), "")
    .replace(/[?—·:\s]+$/, (m) => (m.includes("?") ? "?" : ""))
    .trim();
  const headline =
    !rawHeadline || /^need business growth support\??$/i.test(rawHeadline)
      ? "Want smart reviews for your business?"
      : rawHeadline;
  const formattedPhone = displayPhone(cta.phone);

  return (
    <aside
      aria-label={cta.attribution}
      data-platform-cta={settings.cta_version}
      className={`mx-auto w-full max-w-xl min-w-0 ${spacing} ${visibility} ${className}`}
    >
      <div
        className={
          cta.style === "card"
            ? "flex flex-col items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3.5 text-center sm:flex-row sm:px-5 sm:text-left"
            : "flex flex-col items-center justify-between gap-2.5 rounded-xl border border-border bg-surface-alt px-4 py-3 text-center sm:flex-row sm:px-5 sm:text-left"
        }
      >
        <div className="min-w-0 space-y-0.5">
          <p className="text-[11px] font-medium tracking-wide text-muted-foreground">{cta.attribution}</p>
          <p className="text-xs font-medium text-foreground sm:text-sm">{headline}</p>
        </div>
        <a
          href={cta.href}
          onClick={() => trackBrand("call_click", "support-cta")}
          aria-label={`${headline} Call ${formattedPhone}`}
          className="inline-flex min-h-10 max-w-full shrink-0 items-center justify-center gap-1.5 rounded-pill border border-primary/30 bg-primary/10 px-4 py-2 text-xs font-semibold whitespace-nowrap text-primary transition-colors hover:border-primary/55 hover:bg-primary/18 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
        >
          <Phone className="size-3.5 shrink-0" aria-hidden />
          <span className="tabular-nums">{formattedPhone}</span>
        </a>
      </div>
    </aside>
  );
}

export function NeedHelpLine({ className = "" }: { className?: string }) {
  const { numbers } = useBrand();
  if (!numbers.call && !numbers.whatsapp) return null;
  return (
    <p className={`text-xs text-muted-foreground ${className}`}>
      Need help? {numbers.call && <>Call our team on <CallLink className="font-medium text-primary hover:underline" /></>}
      {numbers.call && numbers.whatsapp && " or "}
      {numbers.whatsapp && <WhatsAppLink className="font-medium text-primary hover:underline">chat on WhatsApp</WhatsAppLink>}
    </p>
  );
}
