import { useState } from "react";
import { Download, Package, Sparkles } from "lucide-react";
import { listingKind } from "@/lib/digital-shop";
import { ItemIcon } from "@/components/icons/ItemIcon";

/** External picture link with lazy loading; a broken or missing link shows the item's own SVG icon (or the listing type's). */
export function ShopImage({ src, alt, kind, name, className = "" }: { src: string | null | undefined; alt: string; kind?: string | null | undefined; name?: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    const label = name ?? alt;
    if (label) {
      return <div className={`grid place-items-center bg-secondary/50 text-muted-foreground ${className}`} role="img" aria-label={alt || label}><ItemIcon name={label} className="size-8" /></div>;
    }
    const k = listingKind(kind);
    const Icon = k === "service" ? Sparkles : k === "digital" ? Download : Package;
    return <div className={`grid place-items-center bg-secondary/50 text-muted-foreground ${className}`} role="img" aria-label={alt}><Icon className="size-8" aria-hidden /></div>;
  }
  return <img src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} className={`object-cover ${className}`} />;
}
