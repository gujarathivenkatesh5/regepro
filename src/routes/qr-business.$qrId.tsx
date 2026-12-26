import { BusinessPageTheme } from "@/components/theme/BusinessTheme";
import { getPublicBusinessTheme } from "@/lib/public-review.functions";
import { businessThemeHeadScripts } from "@/lib/theme";
import { useEffect } from "react";
import { createFileRoute,notFound,redirect,Link } from "@tanstack/react-router";
import { whatsappHref } from "@/lib/whatsapp";
import { Phone,MessageCircle,MapPin,ExternalLink,Star } from "lucide-react";
import { getBulkProfile, recordBulkProfileEvent } from "@/lib/bulk-qr/functions";
import { BulkIdentity } from "@/components/bulk-qr/Branding";
import { PlatformSupportCta } from "@/components/brand/BrandContact";
import { Button } from "@/components/ui/button";
export const Route=createFileRoute("/qr-business/$qrId")({staticData:{sitemap:false},loader:async({params})=>{if(!/^BGOS-[A-F0-9]{16}$/.test(params.qrId))throw notFound();const p=await getBulkProfile({data:{qrId:params.qrId}});if(!p)throw notFound();if(p.destination==="google")throw redirect({href:p.googleUrl});const businessTheme=p.business.bid?await getPublicBusinessTheme({data:{id:p.business.bid}}).catch(()=>null):null;return {...p,businessTheme};},head:({loaderData:p})=>{const title=`${p?.business.name??"Business webpage"} — ReviewGeniePro`;const description=p?.business.description||"Business contact details, location and customer engagement.";return {meta:[{title},{name:"description",content:description},{property:"og:title",content:title},{property:"og:description",content:description},{property:"og:type",content:"website"},{name:"twitter:card",content:"summary"},...(p?.business.logo.startsWith("https://")?[{property:"og:image",content:p.business.logo},{name:"twitter:image",content:p.business.logo}]:[])],scripts:businessThemeHeadScripts(p?.businessTheme)};},component:Page});
function telHref(raw: string): string | null {
  const cleaned = raw.trim().replace(/[^\d+]/g, "");
  if (!cleaned || cleaned.replace(/\D/g, "").length < 6) return null;
  if (cleaned.startsWith("+")) return `tel:${cleaned}`;
  const digits = cleaned.replace(/\D/g, "");
  if (digits.length === 10) return `tel:+91${digits}`;
  return `tel:+${digits}`;
}
function safeHttpHref(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim();
  if (!v) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function Page() {
  const { qrId } = Route.useParams();
  const p = Route.useLoaderData();
  const b = p.business;
  useEffect(() => {
    void recordBulkProfileEvent({ data: { qrId, event: "profile_view" } }).catch(() => undefined);
  }, [qrId]);
  const trackClick = (channel: string) => {
    void recordBulkProfileEvent({ data: { qrId, event: "profile_click", channel } }).catch(() => undefined);
  };
  const tel = telHref(b.phone);
  const locationLine = [b.city, b.state].filter(Boolean).join(", ");
  const waUrl = safeHttpHref(whatsappHref(b.whatsapp));
  const mapsUrl = safeHttpHref(b.maps);
  const websiteUrl = safeHttpHref(b.website);
  const reviewUrl = safeHttpHref(b.review);

  return (
    <main className="contents">
      <BusinessPageTheme businessKey={b.bid ?? null} initialTheme={p.businessTheme} />
      <div className="mx-auto max-w-3xl px-5 py-8">
        <BulkIdentity brand={p.brand} />
        <section className="py-10">
          {b.logo && <img alt={`${b.name} logo`} src={b.logo} className="mb-5 size-24 object-contain" />}
          <h1 className="text-3xl font-semibold">{b.name}</h1>
          {locationLine && <p className="mt-2 text-sm text-muted-foreground">{locationLine}</p>}
          {b.description && <p className="mt-6 leading-relaxed">{b.description}</p>}
          <div className="mt-7 flex flex-wrap gap-3">
            {tel && (
              <Button asChild>
                <a href={tel} onClick={() => trackClick("call")}><Phone />Call business</a>
              </Button>
            )}
            {waUrl && (
              <Button variant="outline" asChild>
                <a href={waUrl} target="_blank" rel="noopener noreferrer" onClick={() => trackClick("whatsapp")}><MessageCircle />Business WhatsApp</a>
              </Button>
            )}
            {mapsUrl && (
              <Button variant="outline" asChild>
                <a href={mapsUrl} target="_blank" rel="noopener noreferrer" onClick={() => trackClick("maps")}><MapPin />Google Maps</a>
              </Button>
            )}
            {websiteUrl && (
              <Button variant="outline" asChild>
                <a href={websiteUrl} target="_blank" rel="noopener noreferrer" onClick={() => trackClick("website")}><ExternalLink />Website</a>
              </Button>
            )}
            {reviewUrl && (
              <Button variant="outline" asChild>
                <a href={reviewUrl} target="_blank" rel="noopener noreferrer" onClick={() => trackClick("google_review")}><Star />Google Review</a>
              </Button>
            )}
            {p.product === "smart" && (
              <Button asChild>
                <Link to="/r/$businessId" params={{ businessId: b.bid }} search={{ src: `bq-${qrId.toLowerCase()}` }} onClick={() => trackClick("smart_review")}><Star />Write a genuine review</Link>
              </Button>
            )}
          </div>
          {b.address && <p className="mt-6 text-sm">{b.address}</p>}
        </section>
        <PlatformSupportCta />
      </div>
    </main>
  );
}