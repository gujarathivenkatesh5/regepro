import { useState } from "react";
import { toast } from "sonner";
import { Check, Copy, ExternalLink, MapPinned, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mapsListingUrl, primaryPhone } from "@/lib/public-review-links";

export type PublicDestination = {
  destination_id: string;
  platform_key: string;
  display_name: string;
  branch_name: string;
  destination_url: string;
};

type Biz = {
  phone: string | null;
  phone2: string | null;
  phone3: string | null;
  maps_direction_link: string | null;
  google_place_id: string | null;
  suggest_edit_enabled: boolean | null;
};

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Platforms the owner set up on the Review Platforms page (Google has its own button above). */
export function OtherPlatforms({ destinations, onOpen }: { destinations: PublicDestination[]; onOpen: (d: PublicDestination) => void }) {
  const list = destinations.filter((d) => d.platform_key !== "google" && /^https:\/\//i.test(d.destination_url));
  if (!list.length) return null;
  return (
    <section className="glass mt-4 rounded-2xl p-5" aria-labelledby="other-platforms">
      <h2 id="other-platforms" className="text-center text-lg font-semibold">Share your experience on our platforms</h2>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {list.map((d) => (
          <Button key={d.destination_id} variant="glass" className="h-auto justify-between whitespace-normal py-3 text-left" asChild>
            <a href={d.destination_url} target="_blank" rel="noopener noreferrer" onClick={() => onOpen(d)}>
              <span className="min-w-0">
                <span className="block font-medium">{d.display_name}</span>
                {d.branch_name && <span className="block text-xs text-muted-foreground">{d.branch_name}</span>}
              </span>
              <ExternalLink className="shrink-0" />
            </a>
          </Button>
        ))}
      </div>
    </section>
  );
}

/** Primary number with copy + call, and the optional "Suggest an edit on Google Maps" link. */
export function PhoneAndMaps({ b, onPhone, onMaps }: { b: Biz; onPhone: () => void; onMaps: () => void }) {
  const phone = primaryPhone(b.phone, b.phone2, b.phone3);
  const listing = b.suggest_edit_enabled ? mapsListingUrl(b.maps_direction_link, b.google_place_id) : null;
  const [copied, setCopied] = useState(false);
  if (!phone && !listing) return null;

  async function copyPhone() {
    if (!phone) return;
    if (await copyText(phone.tel)) {
      setCopied(true);
      toast.success("Phone number copied!");
      setTimeout(() => setCopied(false), 2000);
    } else toast.error("Couldn't copy. Please note the number down.");
  }

  return (
    <section className="glass mt-4 grid gap-4 rounded-2xl p-5" aria-label="Contact and Google Maps">
      {phone && (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:flex sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">Business phone</p>
            <p className="truncate text-lg font-semibold tabular-nums">{phone.display}</p>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button variant="glass" size="sm" onClick={() => void copyPhone()} aria-label="Copy phone number">
              {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}
            </Button>
            <Button variant="glass" size="sm" asChild>
              <a href={`tel:${phone.tel}`} onClick={onPhone}><Phone /> Call</a>
            </Button>
          </div>
        </div>
      )}
      {listing && (
        <div className="grid gap-2 border-t border-border pt-4 text-center first:border-t-0 first:pt-0">
          <Button variant="glass" asChild>
            <a
              href={listing}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                // Copy happens in the same click, so the browser still allows opening Maps.
                if (phone) void copyText(phone.tel).then((ok) => ok && toast.success("Phone number copied!"));
                onMaps();
              }}
            >
              <MapPinned /> Suggest an edit on Google Maps
            </a>
          </Button>
          <p className="text-xs text-muted-foreground">
            Opens our Google Maps listing{phone ? " and copies our phone number" : ""}. Tap "Suggest an edit" there — Google reviews every change.
          </p>
        </div>
      )}
    </section>
  );
}
