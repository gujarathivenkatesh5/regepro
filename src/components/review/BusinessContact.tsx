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
};

export function BusinessContact({ b, hidePhone = false }: { b: Contact; hidePhone?: boolean }) {
  const links = [
    { href: b.phone && !hidePhone ? `tel:${b.phone.replace(/\s/g, "")}` : "", label: "Call", icon: Phone },
    { href: b.maps_direction_link, label: "Directions", icon: MapPin },
    { href: whatsappHref(b.whatsapp), label: "WhatsApp", icon: MessageCircle },
    { href: b.instagram, label: "Instagram", icon: Instagram },
    { href: b.facebook, label: "Facebook", icon: Facebook },
    { href: b.youtube, label: "YouTube", icon: Youtube },
    { href: b.twitter, label: "X / Twitter", icon: Twitter },
    { href: b.linkedin, label: "LinkedIn", icon: Linkedin },
  ].filter((l) => l.href);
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
