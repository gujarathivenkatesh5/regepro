import { useEffect, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, CreditCard, ExternalLink, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { reviewLink } from "@/lib/bid";
import type { TeamMember } from "@/lib/print-card/sources";
import { PrintCardsTab } from "@/components/print-cards/PrintCardsTab";
import { publicOrigin } from "@/lib/public-origin";

export function QrTab({
  business,
  team = [],
  canUseStudio = true,
  studioLockedNotice,
}: {
  business: Tables<"businesses">;
  team?: TeamMember[];
  canUseStudio?: boolean;
  studioLockedNotice?: ReactNode;
}) {
  const qc = useQueryClient();
  const [origin, setOrigin] = useState("");
  const [message, setMessage] = useState(business.qr_message);
  const [savingMsg, setSavingMsg] = useState(false);

  useEffect(() => setOrigin(publicOrigin()), []);
  useEffect(() => setMessage(business.qr_message), [business.id, business.qr_message]);

  const link = origin ? reviewLink(origin, business.bid) : "";

  async function saveMessage() {
    setSavingMsg(true);
    try {
      const { error } = await supabase
        .from("businesses")
        .update({ qr_message: message.slice(0, 50) })
        .eq("id", business.id);
      if (error) {
        toast.error(error.message);
        return;
      }
      qc.invalidateQueries({ queryKey: ["manage", business.id] });
      toast.success("QR caption saved");
    } finally {
      setSavingMsg(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-[28px] font-normal leading-9 tracking-tight text-foreground">
          QR &amp; Design Studio
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Share your review link or NFC card, and create posters, QR stands, business cards, banners, and bulk prints in one place.
        </p>
      </div>

      <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
        <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end">
          <div className="min-w-0 space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Your review link
            </p>
            <div className="flex flex-wrap gap-2 sm:flex-nowrap">
              <Input
                readOnly
                aria-label="Your review link"
                className="min-w-0 bg-surface-alt font-mono text-xs sm:text-sm"
                value={link}
              />
              <Button
                variant="outline"
                onClick={() =>
                  navigator.clipboard
                    ?.writeText(link)
                    .then(() => toast.success("Link copied"))
                    .catch(() => toast.error("Could not copy link"))
                }
              >
                <Copy /> Copy
              </Button>
              <Button asChild variant="outline">
                <a href={link} target="_blank" rel="noreferrer" aria-label="Open review link">
                  <ExternalLink />
                </a>
              </Button>
            </div>
          </div>

          <div className="min-w-0 space-y-1.5">
            <label
              htmlFor="qr-poster-msg"
              className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground"
            >
              Default QR caption (max 50)
            </label>
            <div className="flex gap-2">
              <Input
                id="qr-poster-msg"
                className="min-w-0"
                maxLength={50}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
              <Button variant="outline" disabled={savingMsg} onClick={() => void saveMessage()}>
                <Save /> Save
              </Button>
            </div>
          </div>

          <Button asChild variant="outline" className="shrink-0">
            <Link to="/card/$businessId" params={{ businessId: business.id }} target="_blank">
              <CreditCard /> Digital card (NFC)
            </Link>
          </Button>
        </div>
      </section>

      {canUseStudio ? (
        <PrintCardsTab business={business} team={team} embedded />
      ) : (
        studioLockedNotice ?? (
          <div className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">
            Design Studio is not enabled on this business&apos;s current plan.
          </div>
        )
      )}
    </div>
  );
}
