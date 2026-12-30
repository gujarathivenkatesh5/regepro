import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Check, Link2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { copyText } from "@/components/review/copy-text";
import { invitationOrigin } from "@/lib/public-origin";
import { getOrderReviewLink } from "@/lib/ops-suite.functions";
import { cn } from "@/lib/utils";

type CopyOrderReviewLinkButtonProps = {
  businessId: string;
  orderId: string;
  source?:
    | "customer_orders"
    | "shop_orders"
    | "invoices"
    | "quotations"
    | "projects"
    | "studio_shoots";
  orderLabel?: string | number;
  className?: string;
  compact?: boolean;
};

/**
 * Copies a signed post-order review link (/r/:businessId?order=...&t=...)
 * for KOT, BOT, table, POS, online store, or billed invoice orders.
 */
export function CopyOrderReviewLinkButton({
  businessId,
  orderId,
  source = "customer_orders",
  orderLabel,
  className,
  compact = false,
}: CopyOrderReviewLinkButtonProps) {
  const getLink = useServerFn(getOrderReviewLink);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  async function onCopy() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await getLink({ data: { businessId, orderId, source } });
      const url = `${invitationOrigin()}${res.path}`;
      const ok = await copyText(url);
      if (ok) {
        setCopied(true);
        toast.success("Order review link copied — share it with your customer");
        setTimeout(() => setCopied(false), 2000);
      } else {
        toast.error("Couldn't copy link");
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't create review link");
    } finally {
      setBusy(false);
    }
  }

  const label = orderLabel ? `Copy review link for order #${orderLabel}` : "Copy review link";
  return (
    <Button
      type="button"
      size="sm"
      variant={compact ? "outline" : "outline"}
      className={cn(compact ? "min-h-9 px-2.5 text-xs" : "min-h-7 px-2 text-xs", className)}
      disabled={busy}
      aria-label={label}
      title="Copy review link with ordered items pre-selected"
      onClick={() => void onCopy()}
    >
      {busy ? (
        <Loader2 className="size-3.5 animate-spin" />
      ) : copied ? (
        <Check className="size-3.5 text-success" />
      ) : (
        <Link2 className="size-3.5" />
      )}
      <span>{copied ? "Copied" : "Review link"}</span>
    </Button>
  );
}
