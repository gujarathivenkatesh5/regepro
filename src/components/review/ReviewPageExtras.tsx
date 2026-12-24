import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Check, Copy, MapPinned, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mapsListingUrl, primaryPhone } from "@/lib/public-review-links";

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

/** Primary number with copy + call, and the optional "Suggest an edit on Google Maps" link. */
export function PhoneAndMaps({ b, onPhone, onMaps }: { b: Biz; onPhone: () => void; onMaps: () => void }) {
  const phone = primaryPhone(b.phone, b.phone2, b.phone3);
  const listing = b.suggest_edit_enabled ? mapsListingUrl(b.maps_direction_link, b.google_place_id) : null;
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);
  useEffect(() => () => { if (timerRef.current !== null) window.clearTimeout(timerRef.current); }, []);
  if (!phone && !listing) return null;

  async function copyPhone() {
    if (!phone) return;
    if (await copyText(phone.tel)) {
      setCopied(true);
      toast.success("Phone number copied!");
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 2000);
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
