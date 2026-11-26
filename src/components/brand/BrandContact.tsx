import { Link, useLocation } from "@tanstack/react-router";
import { Mail, Megaphone, Menu, MessageCircle, Phone, Sparkles, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Brand } from "@/components/Brand";
import { trackBrand, useBrand } from "@/hooks/use-brand";
import { useSession } from "@/hooks/use-auth";
import { COMPANY } from "@/lib/company";
import { BRAND_CTAS, displayPhone, isMarketingPage, showPlatformPromo, telHref, waHref } from "@/lib/brand-contact";
import { ThemeToggle } from "@/components/theme/ThemeToggle";

export function CallLink({ className, children, label }: { className?: string; children?: ReactNode; label?: string }) {
  const { numbers } = useBrand();
  if (!numbers.call) return null;
  return (
    <a href={telHref(numbers.call)} onClick={() => trackBrand("call_click")} className={className} aria-label={label ?? `Call our team on ${displayPhone(numbers.call)}`}>
      {children ?? displayPhone(numbers.call)}
    </a>
  );
}
export function WhatsAppLink({ className, children, label }: { className?: string; children?: ReactNode; label?: string }) {
  const { settings, numbers } = useBrand();
  if (!numbers.whatsapp) return null;
  return (
    <a href={waHref(numbers.whatsapp, settings.whatsapp_message)} target="_blank" rel="noopener noreferrer" onClick={() => trackBrand("whatsapp_click")} className={className} aria-label={label ?? "Chat With Our Team on WhatsApp"}>
      {children ?? "WhatsApp"}
    </a>
  );
}

export function BrandAnnouncement() {
  const { settings, numbers } = useBrand();
  if (!settings.announcement_enabled || !settings.announcement.trim()) return null;
  return (
    <div className="bg-brand text-primary-foreground">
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
  const { numbers } = useBrand();
  const [mobileOpen, setMobileOpen] = useState(false);
  const mobileLinks = [
    { to: "/products", label: "Products" }, { to: "/features", label: "Features" },
    { to: "/industries", label: "Industries" }, { to: "/pricing", label: "Pricing" },
    { to: "/blog", label: "Blog" }, { to: "/about", label: "About" }, { to: "/contact", label: "Contact" },
  ] as const;
  return (
    <>
      <BrandAnnouncement />
      <header className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
        <Brand />
        <nav className="flex items-center gap-1">
          <Button asChild variant="ghost" size="sm" className="hidden lg:inline-flex"><Link to="/products" activeProps={{ className: "bg-accent" }}>Products</Link></Button>
          <Button asChild variant="ghost" size="sm" className="hidden xl:inline-flex"><Link to="/features" activeProps={{ className: "bg-accent" }}>Features</Link></Button>
          <Button asChild variant="ghost" size="sm" className="hidden lg:inline-flex"><Link to="/industries" activeProps={{ className: "bg-accent" }}>Industries</Link></Button>
          <Button asChild variant="ghost" size="sm" className="hidden md:inline-flex"><Link to="/pricing" activeProps={{ className: "bg-accent" }}>Pricing</Link></Button>
          <Button asChild variant="ghost" size="sm" className="hidden lg:inline-flex"><Link to="/blog" activeProps={{ className: "bg-accent" }}>Blog</Link></Button>
          <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex"><Link to="/about" activeProps={{ className: "bg-accent" }}>About</Link></Button>
          <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex"><Link to="/contact" activeProps={{ className: "bg-accent" }}>Contact</Link></Button>
          {numbers.call && (
            <Button asChild variant="ghost" size="sm" className="hidden md:inline-flex">
              <CallLink><Phone /> {displayPhone(numbers.call)}</CallLink>
            </Button>
          )}
          <ThemeToggle />
          <Button type="button" variant="ghost" size="icon" className="xl:hidden" aria-label={mobileOpen ? "Close menu" : "Open menu"} aria-expanded={mobileOpen} aria-controls="site-mobile-navigation" onClick={() => setMobileOpen(!mobileOpen)}>
            {mobileOpen ? <X /> : <Menu />}
          </Button>
          <Button asChild variant="glass" size="sm">
            <Link to={user ? "/dashboard" : "/auth"} onClick={() => setMobileOpen(false)}>{user ? "Open dashboard" : "Sign in"}</Link>
          </Button>
        </nav>
      </header>
      {mobileOpen && <nav id="site-mobile-navigation" aria-label="Main navigation" className="mx-auto grid max-w-6xl gap-1 px-4 pb-3 xl:hidden">
        {mobileLinks.map(({ to, label }) => (
          <Button key={to} asChild variant="ghost" className="justify-start" onClick={() => setMobileOpen(false)}><Link to={to}>{label}</Link></Button>
        ))}
      </nav>}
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
            <a key={n} href={telHref(n)} onClick={() => trackBrand("call_click")} className="flex items-center gap-2 text-muted-foreground hover:text-foreground"><Phone className="size-4" /> {displayPhone(n)}</a>
          ))}
          {numbers.whatsapp && (
            <a href={waHref(numbers.whatsapp, settings.whatsapp_message)} target="_blank" rel="noopener noreferrer" onClick={() => trackBrand("whatsapp_click")} className="flex items-center gap-2 text-muted-foreground hover:text-foreground"><MessageCircle className="size-4" /> WhatsApp {displayPhone(numbers.whatsapp)}</a>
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
          <Link to="/faq" className="block text-muted-foreground hover:text-foreground">FAQ</Link>
          <Link to="/about" className="block text-muted-foreground hover:text-foreground">About us</Link>
          <Link to="/contact" className="block text-muted-foreground hover:text-foreground">Request a Free Consultation</Link>
          <Link to="/auth" className="block text-muted-foreground hover:text-foreground">Get Started Today</Link>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t border-border py-4 text-center text-xs text-muted-foreground">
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
      <div className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-2 gap-2 border-t border-border bg-background/95 p-3 backdrop-blur md:hidden">
        {numbers.call && (
          <a href={telHref(numbers.call)} onClick={() => trackBrand("call_click")} className="flex items-center justify-center gap-2 rounded-xl bg-brand px-3 py-3 text-sm font-semibold text-primary-foreground">
            <Phone className="size-4" /> Call {displayPhone(numbers.call)}
          </a>
        )}
        {numbers.whatsapp && (
          <a href={waHref(numbers.whatsapp, settings.whatsapp_message)} target="_blank" rel="noopener noreferrer" onClick={() => trackBrand("whatsapp_click")} className={`flex items-center justify-center gap-2 rounded-xl bg-success px-3 py-3 text-sm font-semibold text-success-foreground ${numbers.call ? "" : "col-span-2"}`}>
            <MessageCircle className="size-4" /> WhatsApp us
          </a>
        )}
      </div>
    </>
  );
}

/** Company marketing section on every business QR landing page (review, thanks, card, landing pages).
 *  Added below the business's own content — never replaces the business's contacts. Admin can switch it off. */
export function PlatformPromoFooter({ className = "" }: { className?: string }) {
  const { settings, numbers } = useBrand();
  if (!showPlatformPromo(settings)) return null;
  const site = settings.website_url || "/about";
  return (
    <aside aria-label={`Powered by ${settings.brand_name}`} className={`mx-auto mt-10 w-full max-w-xl rounded-2xl border border-border bg-card/60 p-4 text-left ${className}`}>
      <div className="flex items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand text-primary-foreground"><Sparkles className="size-4" /></span>
        <div className="min-w-0">
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Powered by {settings.brand_name}</p>
          <p className="text-sm font-semibold">{settings.footer_headline}</p>
        </div>
      </div>
      {settings.footer_text && <p className="mt-2 text-xs text-muted-foreground">{settings.footer_text}</p>}
      <div className="mt-3 flex flex-wrap gap-2 text-xs">
        {numbers.call && (
          <a href={telHref(numbers.call)} onClick={() => trackBrand("call_click", "qr-footer")} className="inline-flex items-center gap-1.5 rounded-full bg-brand px-3 py-1.5 font-semibold text-primary-foreground">
            <Phone className="size-3.5" /> Contact Our Team: {displayPhone(numbers.call)}
          </a>
        )}
        {numbers.whatsapp && (
          <a href={waHref(numbers.whatsapp, settings.whatsapp_message)} target="_blank" rel="noopener noreferrer" onClick={() => trackBrand("whatsapp_click", "qr-footer")} className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 font-medium">
            <MessageCircle className="size-3.5" /> WhatsApp Our Team
          </a>
        )}
        <a href={site} target={site.startsWith("https://") ? "_blank" : undefined} rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 font-medium">
          Explore Our Services
        </a>
      </div>
    </aside>
  );
}

/** @deprecated kept for compatibility — the full marketing section replaced the one-line note. */
export function PlatformSupportNote() { return null; }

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
