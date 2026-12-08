import { useState } from "react";
import { Download, Package, Sparkles } from "lucide-react";
import { listingKind } from "@/lib/digital-shop";

/** External picture link with lazy loading; a broken or missing link shows an SVG placeholder for the listing type. */
export function ShopImage({ src, alt, kind, className = "" }: { src: string | null | undefined; alt: string; kind?: string | null | undefined; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    const k = listingKind(kind);
    const Icon = k === "service" ? Sparkles : k === "digital" ? Download : Package;
    return <div className={`grid place-items-center bg-secondary/50 text-muted-foreground ${className}`} role="img" aria-label={alt}><Icon className="size-8" aria-hidden /></div>;
  }
  return <img src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} className={`object-cover ${className}`} />;
}
