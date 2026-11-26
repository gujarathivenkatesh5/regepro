import { useState } from "react";
import {
  BookOpen,
  Calendar,
  Camera,
  CreditCard,
  ExternalLink,
  Globe,
  Images,
  MessageCircle,
  Send,
  Share2,
  ShoppingBag,
  Smartphone,
  Utensils,
  Video,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { filterPublicCustomLinks, labelForLinkType, type CustomLinkRow } from "@/lib/custom-links";

export function CustomLinkIcon({ icon, className = "size-4" }: { icon: string; className?: string }) {
  switch (icon) {
    case "globe": return <Globe className={className} />;
    case "shopping-bag": return <ShoppingBag className={className} />;
    case "calendar": return <Calendar className={className} />;
    case "images": return <Images className={className} />;
    case "utensils": return <Utensils className={className} />;
    case "book-open": return <BookOpen className={className} />;
    case "message-circle": return <MessageCircle className={className} />;
    case "credit-card": return <CreditCard className={className} />;
    case "smartphone": return <Smartphone className={className} />;
    case "video": return <Video className={className} />;
    case "camera": return <Camera className={className} />;
    case "send": return <Send className={className} />;
    case "share-2": return <Share2 className={className} />;
    default: return <ExternalLink className={className} />;
  }
}

export function CustomLinksList({
  links,
  heading = "Quick Links",
  onClickLink,
}: {
  links: readonly CustomLinkRow[];
  heading?: string;
  onClickLink?: (link: CustomLinkRow) => void;
}) {
  const visible = filterPublicCustomLinks(links);
  const [expanded, setExpanded] = useState(false);
  if (visible.length === 0) return null;

  const shown = visible.length > 6 && !expanded ? visible.slice(0, 6) : visible;
  const gridClass = visible.length <= 3 ? "grid gap-2" : "grid gap-2 sm:grid-cols-2";

  return (
    <section className="space-y-2.5 text-left" aria-label={heading}>
      <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{heading}</h2>
      <div className={gridClass}>
        {shown.map((link, idx) => (
          <a
            key={link.id ?? `${link.url}-${idx}`}
            href={link.url}
            target={link.open_in_new_tab ? "_blank" : undefined}
            rel={link.open_in_new_tab ? "noopener noreferrer" : undefined}
            onClick={() => onClickLink?.(link)}
            className="flex items-center justify-between gap-3 rounded-xl border border-border bg-secondary/40 px-3.5 py-2.5 text-sm font-medium transition-colors hover:border-primary/50 hover:bg-secondary/70"
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                <CustomLinkIcon icon={link.icon} />
              </span>
              <span className="min-w-0">
                <span className="block truncate">{link.title}</span>
                <span className="block truncate text-xs font-normal text-muted-foreground">
                  {labelForLinkType(link.link_type, link.custom_type)}
                </span>
              </span>
            </span>
            <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" />
          </a>
        ))}
      </div>
      {visible.length > 6 && (
        <Button type="button" variant="ghost" size="sm" className="w-full" onClick={() => setExpanded((v) => !v)}>
          {expanded ? "Show fewer links" : `Show all ${visible.length} links`}
        </Button>
      )}
    </section>
  );
}