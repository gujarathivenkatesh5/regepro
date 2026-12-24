import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ExternalLink, MapPinned } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { friendlyDbError } from "@/lib/db-errors";
import { invalidateBusinessConfig } from "@/lib/config-sync";
import { mapsListingUrl, primaryPhone } from "@/lib/public-review-links";

/**
 * "Suggest an edit on Google Maps" switch for the public review page. The listing comes from the
 * Google Maps listing link (or the Google Place ID) saved in Business Setup — no second copy here.
 */
export function PublicReviewPageSettings({
  businessId,
  enabled: initial,
  listingLink,
  placeId,
  phones,
}: {
  businessId: string;
  enabled: boolean;
  listingLink: string;
  placeId: string;
  phones: string[];
}) {
  const qc = useQueryClient();
  const [enabled, setEnabled] = useState(initial);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setEnabled(initial);
  }, [initial]);
  const listing = mapsListingUrl(listingLink, placeId);
  const phone = primaryPhone(...phones);

  async function toggle(next: boolean) {
    if (next && !listing) {
      toast.error("Add your Google Maps listing link or Google Place ID first, then press Save.");
      return;
    }
    setSaving(true);
    const { error } = await supabase.from("businesses").update({ suggest_edit_enabled: next }).eq("id", businessId);
    setSaving(false);
    if (error) { toast.error(friendlyDbError(error, "Couldn't save this setting.")); return; }
    setEnabled(next);
    void invalidateBusinessConfig(qc, businessId, ["setup"]);
    toast.success(next ? "Suggest an edit is now on your review page" : "Suggest an edit is hidden");
  }

  return (
    <div className="grid gap-3">
      <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border p-3 text-sm">
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 font-medium"><MapPinned className="size-4 shrink-0 text-primary" /> Suggest an edit on Google Maps</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">
            Customers tap it on your review page: your primary phone number is copied and your Google Maps listing opens, where they can use Google's "Suggest an edit". Google checks every change.
          </span>
        </span>
        <Switch checked={enabled} disabled={saving} className="shrink-0" onCheckedChange={(v) => void toggle(v)} aria-label="Suggest an edit on Google Maps" />
      </label>
      <div className="grid gap-1 rounded-xl bg-muted/40 p-3 text-xs">
        <p><span className="text-muted-foreground">Listing that opens: </span>{listing ? <span className="break-all">{listing}</span> : <span className="text-warning">None yet — add a Google Maps listing link or Google Place ID above and press Save.</span>}</p>
        <p><span className="text-muted-foreground">Number that is copied: </span>{phone ? phone.display : <span className="text-warning">None — add a primary business phone.</span>}</p>
        {listing && (
          <Button variant="ghost" size="sm" className="justify-self-start" asChild>
            <a href={listing} target="_blank" rel="noopener noreferrer"><ExternalLink /> Preview listing</a>
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">Links to Facebook, Justdial, Zomato and other review sites are managed on the Review Platforms page and appear on your review page automatically.</p>
    </div>
  );
}
