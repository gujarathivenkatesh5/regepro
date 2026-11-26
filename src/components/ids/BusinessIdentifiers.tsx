import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { copyText } from "@/components/ids/RecordIdBadge";
import { displayBusinessId } from "@/lib/business-identifiers";

/** Shows the one official Business ID (BIZ-XXXXXXXX). */
export function BusinessIdentifiers({ id, bid, compact = false }: { id: string; bid?: string | null; compact?: boolean }) {
  const value = displayBusinessId({ id, bid });
  return (
    <dl className={compact ? "flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" : "grid gap-1.5 text-sm"} data-testid="business-identifiers">
      <div className="flex items-center gap-1.5">
        <dt className="font-medium text-foreground">Business ID:</dt>
        <dd className="font-mono text-foreground">{value}</dd>
        <Button type="button" variant="ghost" size="icon" className="h-6 w-6" aria-label="Copy Business ID" onClick={() => void copyText(value, "Business ID copied")}>
          <Copy className="h-3.5 w-3.5" />
        </Button>
      </div>
    </dl>
  );
}
