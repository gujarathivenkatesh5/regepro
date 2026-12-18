import { Facebook, Instagram, Linkedin, MapPin, MessageCircle, Phone, Twitter, Youtube } from "lucide-react";
import { Button } from "@/components/ui/button";
import { whatsappHref } from "@/lib/whatsapp";

type Contact = {
  phone: string;
  facebook: string;
  instagram: string;
  youtube: string;
  twitter: string;
  whatsapp: string;
  linkedin: string;
  maps_direction_link: string;
  default_social?: string | null;
};

export function BusinessContact({ b, hidePhone = false }: { b: Contact; hidePhone?: boolean }) {
  const links = [
    { href: b.phone && !hidePhone ? `tel:${b.phone.replace(/\s/g, "")}` : "", label: "Call", icon: Phone },
    { href: b.maps_direction_link, label: "Directions", icon: MapPin },
    { key: "whatsapp", href: whatsappHref(b.whatsapp), label: "WhatsApp", icon: MessageCircle },
    { key: "instagram", href: b.instagram, label: "Instagram", icon: Instagram },
    { key: "facebook", href: b.facebook, label: "Facebook", icon: Facebook },
    { key: "youtube", href: b.youtube, label: "YouTube", icon: Youtube },
    { key: "twitter", href: b.twitter, label: "X / Twitter", icon: Twitter },
    { key: "linkedin", href: b.linkedin, label: "LinkedIn", icon: Linkedin },
  ].filter((l) => l.href)
    // The owner's default social link leads the row; the rest keep their order.
    .sort((x, y) => Number("key" in y && y.key === b.default_social) - Number("key" in x && x.key === b.default_social));
  if (!links.length) return null;
  return (
    <div className="flex flex-wrap justify-center gap-2">
      {links.map((l) => (
        <Button key={l.label} asChild variant="glass" size="sm">
          <a href={l.href} target={l.href.startsWith("tel:") ? undefined : "_blank"} rel="noreferrer">
            <l.icon /> {l.label}
          </a>
        </Button>
      ))}
    </div>
  );
}
