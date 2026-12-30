import { routeBusinessKey } from "@/lib/route-business-key";
import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { getPublicBusinessTheme } from "@/lib/public-review.functions";
import { businessThemeHeadScripts } from "@/lib/theme";
import { whatsappHref } from "@/lib/whatsapp";
import { useEffect, useState, type FormEvent } from "react";
import { PlatformSupportCta } from "@/components/brand/BrandContact";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { getBusinessEnquiryForm, submitLead, trackEvent } from "@/lib/growth-public.functions";
import { DynamicEnquiryForm } from "@/components/landing/DynamicEnquiryForm";
import { cleanSource, leadPreferredContact } from "@/lib/growth-rules";
import {
  BedDouble,
  Calendar,
  Contact,
  Globe,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquare,
  Phone,
  Send,
  Share2,
  Stamp,
  Star,
  Store,
  Tag,
  Ticket,
} from "lucide-react";
import { usesFoodDietaryCategory } from "@/lib/feature-registry";
import { catalogueWord } from "@/lib/operations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { BusinessContact } from "@/components/review/BusinessContact";
import { CustomLinksList } from "@/components/shared/CustomLinksList";
import { getPublicCardBusiness } from "@/lib/public-review.functions";
import { getBusinessType } from "@/lib/business-types";
import { classificationLabel } from "@/lib/industry-directory";
import { CategoryIcon, ServiceIcon } from "@/components/icons/CategoryIcon";

export const Route = createFileRoute("/card/$businessId")({
  staticData: { sitemap: false },
  validateSearch: (s: Record<string, unknown>): { src?: string } => {
    const src = cleanSource(s["src"]);
    return src ? { src } : {};
  },
  loader: async ({ params }) => {
    const key = await routeBusinessKey(params.businessId);
    if (!key) throw notFound();
    const [data, customForm, businessTheme] = await Promise.all([
      getPublicCardBusiness({ data: { id: key } }),
      getBusinessEnquiryForm({ data: { businessId: key } }),
      getPublicBusinessTheme({ data: { id: key } }).catch(() => null),
    ]);
    if (!data.business) throw notFound();
    return { ...data, customForm, businessTheme };
  },
  head: ({ loaderData }) => {
    const b = loaderData?.business;
    const title = b?.name ? `${b.name} — Business card` : "Business card";
    const desc = b?.name ? `Contact ${b.name}${b.location ? ` in ${b.location}` : ""}: call, directions and social links.` : "Digital business card";
    return {
      meta: [
        { title },
        { name: "description", content: desc },
        { property: "og:title", content: title },
        { property: "og:description", content: desc },
        { property: "og:type", content: "profile" },
        { name: "twitter:card", content: "summary" },
        ...(b?.logo_url?.startsWith("https://") ? [{ property: "og:image", content: b.logo_url }, { name: "twitter:image", content: b.logo_url }] : []),
      ],
      scripts: businessThemeHeadScripts(loaderData?.businessTheme),
    };
  },
  notFoundComponent: () => (
    <div className="grid min-h-screen place-items-center px-4 text-center">
      <div><p>Card not found</p><PlatformSupportCta /></div>
    </div>
  ),
  component: CardPage,
});

function vcardEscape(v: string) {
  return v.replace(/[\\,;]/g, (m) => `\\${m}`).replace(/\n/g, "\\n");
}

function CardPage() {
  const {
    business,
    services,
    customLinks,
    bookingEnabled,
    shopEnabled,
    orderEnabled,
    queueEnabled,
    stayEnabled,
    activeOffer,
    activeLoyalty,
    publicReviews,
    customForm,
    businessTheme,
  } = Route.useLoaderData();
  const { businessId: pageAddress } = Route.useParams();
  const { src } = Route.useSearch();
  const source = cleanSource(src);
  useBusinessPageTheme(pageAddress, businessTheme);
  if (!business) throw new Error("Business not found");
  const b = business;
  const t = getBusinessType(b.business_type);
  const categoryDisplay = classificationLabel(b) || b.custom_business_type_name || t.label;
  const phones = [b.phone, b.phone2, b.phone3].filter(Boolean);
  const waLink = whatsappHref(b.whatsapp);
  const track = useServerFn(trackEvent);
  const sendLead = useServerFn(submitLead);
  const [inquiryOpen, setInquiryOpen] = useState(false);
  const [leadSent, setLeadSent] = useState(false);
  const [leadBusy, setLeadBusy] = useState(false);
  const [leadForm, setLeadForm] = useState({ name: "", phone: "", email: "", interest: "", message: "", consent: false });

  useEffect(() => {
    void track({ data: { businessId: b.id, event: "card_view", source, pageId: null } }).catch(() => undefined);
  }, [b.id, source]); // eslint-disable-line react-hooks/exhaustive-deps

  const hasB2cActions =
    orderEnabled || shopEnabled || queueEnabled || stayEnabled || Boolean(activeOffer) || Boolean(activeLoyalty);

  function saveContact() {
    const lines = [
      "BEGIN:VCARD",
      "VERSION:3.0",
      `FN:${vcardEscape(b.name)}`,
      `ORG:${vcardEscape(b.name)}`,
      ...phones.map((p) => `TEL;TYPE=WORK,VOICE:${p}`),
      b.location ? `ADR;TYPE=WORK:;;${vcardEscape(b.location)};;;;` : "",
      b.maps_direction_link ? `URL:${b.maps_direction_link}` : "",
      ...[b.instagram, b.facebook, b.youtube, b.twitter, b.linkedin, whatsappHref(b.whatsapp)].filter(Boolean).map((u) => `URL:${u}`),
      b.logo_url.startsWith("https://") ? `PHOTO;VALUE=URI:${b.logo_url}` : "",
      "END:VCARD",
    ].filter(Boolean);
    const blob = new Blob([lines.join("\r\n")], { type: "text/vcard" });
    const a = document.createElement("a");
    const url = URL.createObjectURL(blob);
    a.href = url;
    a.download = `${b.name.replace(/[^\w]+/g, "_") || "contact"}.vcf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  async function shareProfile() {
    const url = window.location.href;
    if (navigator.share) {
      try {
        await navigator.share({ title: b.name, text: `${b.name}${b.location ? ` — ${b.location}` : ""}`, url });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        // fall through to copy
      }
    }
    try {
      if (!navigator.clipboard?.writeText) {
        toast.error("Could not copy profile link");
        return;
      }
      await navigator.clipboard.writeText(url);
      toast.success("Profile link copied");
    } catch {
      toast.error("Could not copy profile link");
    }
  }

  async function onSubmitInquiry(e: FormEvent) {
    e.preventDefault();
    if (!leadForm.name.trim()) { toast.error("Please enter your name"); return; }
    if (!leadForm.phone.trim() && !leadForm.email.trim()) { toast.error("Enter a phone number or email"); return; }
    if (!leadForm.consent) { toast.error("Please confirm we may contact you"); return; }
    setLeadBusy(true);
    try {
      await sendLead({
        data: {
          businessId: b.id,
          pageId: null,
          source: "business_profile",
          campaign: "",
          name: leadForm.name.trim(),
          phone: leadForm.phone.trim(),
          email: leadForm.email.trim(),
          interest: leadForm.interest.trim(),
          preferredContact: leadPreferredContact(!!leadForm.phone.trim()),
          preferredTime: "",
          message: leadForm.message.trim(),
          consent: true,
        },
      });
      setLeadSent(true);
      toast.success("Inquiry sent!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send inquiry. Please try again.");
    } finally {
      setLeadBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen place-items-center px-4 py-8">
      <div className="glass w-full max-w-lg animate-rise space-y-6 rounded-3xl p-6 text-center sm:p-8">
        <div>
        {b.logo_url ? (
          <img src={b.logo_url} alt={`${b.name} logo`} loading="eager" fetchPriority="high" className="mx-auto size-24 rounded-3xl border border-border bg-card object-contain p-1 shadow-glow" />
        ) : (
          <div className="mx-auto grid size-24 place-items-center rounded-3xl bg-brand text-5xl shadow-glow"><CategoryIcon id={t.id} className="size-12 text-primary-foreground" /></div>
        )}
        <h1 className="mt-4 text-2xl font-extrabold">{b.name}</h1>
        <p className="text-sm text-muted-foreground">{categoryDisplay}</p>
        {b.description && <p className="mt-2 text-sm text-foreground/90">{b.description}</p>}
        {b.location && (
          <a
            href={b.maps_direction_link || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${b.name} ${b.location}`)}`}
            target="_blank"
            rel="noreferrer"
            onClick={() => void track({ data: { businessId: b.id, event: "directions_click", source, pageId: null } }).catch(() => undefined)}
            className="mt-2 inline-flex items-center gap-1 text-sm text-primary hover:underline"
          >
            <MapPin className="size-4" /> {b.location}
          </a>
        )}
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          {phones.map((p) => (
            <Button key={p} asChild variant="glass">
              <a
                href={`tel:${p.replace(/\s/g, "")}`}
                onClick={() =>
                  void track({ data: { businessId: b.id, event: "phone_click", source, pageId: null } }).catch(() => undefined)
                }
              >
                <Phone /> {p}
              </a>
            </Button>
          ))}
          {waLink && (
            <Button asChild variant="glass">
              <a
                href={waLink}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() =>
                  void track({ data: { businessId: b.id, event: "whatsapp_click", source, pageId: null } }).catch(() => undefined)
                }
              >
                <MessageCircle /> WhatsApp
              </a>
            </Button>
          )}
          {b.website && /^https?:\/\//i.test(b.website) && (
            <Button asChild variant="glass"><a href={b.website} target="_blank" rel="noopener noreferrer" onClick={() => void track({ data: { businessId: b.id, event: "cta_click", source: source || "website", pageId: null } }).catch(() => undefined)}><Globe /> Website</a></Button>
          )}
          {b.business_email && (
            <Button asChild variant="glass"><a href={`mailto:${b.business_email}`} onClick={() => void track({ data: { businessId: b.id, event: "cta_click", source: source || "email", pageId: null } }).catch(() => undefined)}><Mail /> Email</a></Button>
          )}
          {bookingEnabled && (
            <Button asChild variant="hero" className="sm:col-span-2">
              <Link to="/book/$businessId" params={{ businessId: b.id }}><Calendar /> Book an appointment</Link>
            </Button>
          )}
          <Button variant={bookingEnabled ? "glass" : "hero"} onClick={() => setInquiryOpen((v) => !v)}>
            <MessageSquare /> {inquiryOpen ? "Hide inquiry form" : "Send an inquiry"}
          </Button>
          <Button variant="hero" onClick={saveContact}><Contact /> Save contact</Button>
          <Button asChild variant="glass">
            <Link to="/r/$businessId" params={{ businessId: pageAddress }}><Star /> Leave us a review</Link>
          </Button>
          <Button variant="glass" onClick={() => void shareProfile()}><Share2 /> Share profile</Button>
        </div>

        {hasB2cActions && (
          <section className="space-y-2.5 text-left">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Quick actions</h2>
            <div className="grid gap-2 sm:grid-cols-2">
              {orderEnabled && (
                <Button asChild variant="glass" className="justify-start">
                  <Link to="/order/$businessId" params={{ businessId: b.id }}>
                    <CategoryIcon
                      id={b.industry_category || b.business_type}
                      className="size-4 text-primary"
                    />{" "}
                    {usesFoodDietaryCategory({
                      businessType: b.business_type,
                      industryCategory: b.industry_category,
                    })
                      ? "Order Online"
                      : `Browse ${catalogueWord(b.business_type).title} & Order`}
                  </Link>
                </Button>
              )}
              {shopEnabled && (
                <Button asChild variant="glass" className="justify-start">
                  <Link to="/shop/$businessId" params={{ businessId: b.id }}>
                    <Store className="size-4 text-primary" /> Browse Shop
                  </Link>
                </Button>
              )}
              {queueEnabled && (
                <Button asChild variant="glass" className="justify-start">
                  <Link to="/queue/$businessId" params={{ businessId: b.id }}>
                    <Ticket className="size-4 text-primary" /> Live Queue
                  </Link>
                </Button>
              )}
              {stayEnabled && (
                <Button asChild variant="glass" className="justify-start">
                  <Link to="/stay/$businessId" params={{ businessId: b.id }}>
                    <BedDouble className="size-4 text-primary" /> Check Rooms
                  </Link>
                </Button>
              )}
              {activeOffer && (
                <Button asChild variant="glass" className="min-w-0 justify-start">
                  <Link to="/offer/$code" params={{ code: activeOffer.code }}>
                    <Tag className="size-4 shrink-0 text-primary" />
                    <span className="truncate">{activeOffer.title || `Offer ${activeOffer.code}`}</span>
                  </Link>
                </Button>
              )}
              {activeLoyalty && (
                <Button asChild variant="glass" className="min-w-0 justify-start">
                  <Link to="/join/$programId" params={{ programId: activeLoyalty.id }}>
                    <Stamp className="size-4 shrink-0 text-primary" />
                    <span className="truncate">Join {activeLoyalty.name}</span>
                  </Link>
                </Button>
              )}
            </div>
          </section>
        )}

        {publicReviews.length > 0 && (
          <section className="space-y-2.5 text-left">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Customer reviews
            </h2>
            <div className="grid gap-2">
              {publicReviews.map((rv, idx) => (
                <article key={`${rv.reviewerName}-${idx}`} className="rounded-xl border border-border bg-secondary/25 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-0.5 text-star" aria-label={`${rv.rating} out of 5 stars`}>
                      {Array.from({ length: rv.rating }).map((_, s) => (
                        <Star key={s} className="size-3.5 fill-current" />
                      ))}
                    </div>
                    {rv.date && <span className="text-[11px] text-muted-foreground tabular-nums">{rv.date}</span>}
                  </div>
                  <p className="mt-1.5 line-clamp-3 text-xs text-foreground/90">{rv.text}</p>
                  <p className="mt-1 text-[11px] font-medium text-muted-foreground">— {rv.reviewerName}</p>
                </article>
              ))}
            </div>
          </section>
        )}

        {inquiryOpen && (
          <section className="rounded-2xl border border-border bg-secondary/25 p-4 text-left">
            <h2 className="text-base font-semibold">
              {customForm?.section.title || "Send an inquiry"}
            </h2>
            {customForm ? (
              <DynamicEnquiryForm
                section={customForm.section}
                whatsapp={b.whatsapp || b.phone}
                businessName={b.name}
                compact
                onLead={async (payload) => {
                  await sendLead({
                    data: {
                      businessId: b.id,
                      pageId: customForm.pageId,
                      source: "business_profile",
                      campaign: "",
                      ...payload,
                    },
                  });
                  toast.success("Inquiry sent!");
                }}
              />
            ) : leadSent ? (
              <p className="mt-2 text-sm text-primary">Thank you for contacting {b.name}. We have received your inquiry and will contact you shortly.</p>
            ) : (
              <form onSubmit={onSubmitInquiry} className="mt-3 grid gap-3">
                <div className="grid gap-1"><Label htmlFor="cp-name" className="text-xs">Full name *</Label><Input id="cp-name" required maxLength={100} value={leadForm.name} onChange={(e) => setLeadForm({ ...leadForm, name: e.target.value })} /></div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="grid gap-1"><Label htmlFor="cp-phone" className="text-xs">Phone</Label><Input id="cp-phone" type="tel" maxLength={25} value={leadForm.phone} onChange={(e) => setLeadForm({ ...leadForm, phone: e.target.value })} /></div>
                  <div className="grid gap-1"><Label htmlFor="cp-email" className="text-xs">Email</Label><Input id="cp-email" type="email" maxLength={120} value={leadForm.email} onChange={(e) => setLeadForm({ ...leadForm, email: e.target.value })} /></div>
                </div>
                {services.length > 0 && (
                  <div className="grid gap-1">
                    <Label htmlFor="cp-svc" className="text-xs">Service interested in</Label>
                    <select id="cp-svc" className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={leadForm.interest} onChange={(e) => setLeadForm({ ...leadForm, interest: e.target.value })}>
                      <option value="">Choose a service (optional)</option>
                      {services.map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}
                    </select>
                  </div>
                )}
                <div className="grid gap-1"><Label htmlFor="cp-msg" className="text-xs">Message</Label><Textarea id="cp-msg" rows={3} maxLength={1000} value={leadForm.message} onChange={(e) => setLeadForm({ ...leadForm, message: e.target.value })} /></div>
                <label className="flex items-start gap-2 text-xs text-muted-foreground">
                  <Checkbox className="mt-0.5 shrink-0" checked={leadForm.consent} onCheckedChange={(v) => setLeadForm({ ...leadForm, consent: v === true })} />
                  <span>I agree that {b.name} may contact me about this inquiry.</span>
                </label>
                <Button type="submit" variant="hero" disabled={leadBusy}><Send /> {leadBusy ? "Sending…" : "Submit inquiry"}</Button>
              </form>
            )}
          </section>
        )}

        <CustomLinksList links={customLinks} />

        {services.length > 0 && (
          <section className="space-y-2.5 text-left">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Services</h2>
            <div className="grid gap-2 sm:grid-cols-2">
              {services.slice(0, 8).map((s) => (
                <div key={s.id} className="min-w-0 rounded-xl border border-border bg-secondary/30 p-3">
                  <p className="flex items-center gap-1.5 text-sm font-medium"><ServiceIcon name={s.name} className="size-4 shrink-0 text-primary" /> <span className="min-w-0 break-words">{s.name}</span></p>
                  {s.description && <p className="mt-0.5 line-clamp-2 break-words text-xs text-muted-foreground">{s.description}</p>}
                </div>
              ))}
            </div>
          </section>
        )}

        <div>
          <BusinessContact b={{ ...b, phone: "" }} />
        </div>
        <PlatformSupportCta className="mt-8" />
      </div>
    </div>
  );
}
