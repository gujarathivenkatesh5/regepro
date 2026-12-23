import { BusinessPageTheme } from "@/components/theme/BusinessTheme";
import { getPublicBusinessTheme } from "@/lib/public-review.functions";
import { businessThemeHeadScripts } from "@/lib/theme";
import { createFileRoute,notFound,redirect,Link } from "@tanstack/react-router";
import { whatsappHref } from "@/lib/whatsapp";
import { Phone,MessageCircle,MapPin,ExternalLink,Star } from "lucide-react";
import { getBulkProfile } from "@/lib/bulk-qr/functions";
import { BulkIdentity } from "@/components/bulk-qr/Branding";
import { PlatformSupportCta } from "@/components/brand/BrandContact";
import { Button } from "@/components/ui/button";
export const Route=createFileRoute("/qr-business/$qrId")({staticData:{sitemap:false},loader:async({params})=>{const p=await getBulkProfile({data:{qrId:params.qrId}});if(!p)throw notFound();if(p.destination==="google")throw redirect({href:p.googleUrl});const businessTheme=p.business.bid?await getPublicBusinessTheme({data:{id:p.business.bid}}).catch(()=>null):null;return {...p,businessTheme};},head:({loaderData:p})=>{const title=`${p?.business.name??"Business webpage"} — ReviewGeniePro`;const description=p?.business.description||"Business contact details, location and customer engagement.";return {meta:[{title},{name:"description",content:description},{property:"og:title",content:title},{property:"og:description",content:description},{property:"og:type",content:"website"},{name:"twitter:card",content:"summary"},...(p?.business.logo.startsWith("https://")?[{property:"og:image",content:p.business.logo},{name:"twitter:image",content:p.business.logo}]:[])],scripts:businessThemeHeadScripts(p?.businessTheme)};},component:Page});
function telHref(raw: string): string | null {
  const cleaned = raw.trim().replace(/[^\d+]/g, "");
  if (!cleaned || cleaned.replace(/\D/g, "").length < 6) return null;
  if (cleaned.startsWith("+")) return `tel:${cleaned}`;
  const digits = cleaned.replace(/\D/g, "");
  if (digits.length === 10) return `tel:+91${digits}`;
  return `tel:+${digits}`;
}
function Page(){const p=Route.useLoaderData(),b=p.business,tel=telHref(b.phone);return <main className="contents"><BusinessPageTheme businessKey={b.bid ?? null} initialTheme={p.businessTheme}/><div className="mx-auto max-w-3xl px-5 py-8"><BulkIdentity brand={p.brand}/><section className="py-10">{b.logo&&<img alt={`${b.name} logo`} src={b.logo} className="mb-5 size-24 object-contain"/>}<h1 className="text-3xl font-semibold">{b.name}</h1><p className="mt-2 text-sm text-muted-foreground">{b.city}, {b.state}</p>{b.description&&<p className="mt-6 leading-relaxed">{b.description}</p>}<div className="mt-7 flex flex-wrap gap-3">{tel&&<Button asChild><a href={tel}><Phone/>Call business</a></Button>}{whatsappHref(b.whatsapp)&&<Button variant="outline" asChild><a href={whatsappHref(b.whatsapp)}><MessageCircle/>Business WhatsApp</a></Button>}{b.maps&&<Button variant="outline" asChild><a href={b.maps} target="_blank" rel="noopener noreferrer"><MapPin/>Google Maps</a></Button>}{b.website&&<Button variant="outline" asChild><a href={b.website} target="_blank" rel="noopener noreferrer"><ExternalLink/>Website</a></Button>}{b.review&&<Button variant="outline" asChild><a href={b.review} target="_blank" rel="noopener noreferrer"><Star/>Google Review</a></Button>}{p.product==="smart"&&<Button asChild><Link to="/r/$businessId" params={{businessId:b.bid}}><Star/>Write a genuine review</Link></Button>}</div><p className="mt-6 text-sm">{b.address}</p></section><PlatformSupportCta/></div></main>;}