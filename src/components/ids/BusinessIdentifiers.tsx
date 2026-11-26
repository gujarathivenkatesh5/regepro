import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { copyText, usePublicId } from "@/components/ids/RecordIdBadge";
import { businessIdentifierRows } from "@/lib/business-identifiers";

/** Shows the one Business ID plus its clearly labelled aliases. */
export function BusinessIdentifiers({ id, bid, compact = false }: { id: string; bid?: string | null; compact?: boolean }) {
  const { data: recordRef } = usePublicId("business", id);
  const rows = businessIdentifierRows({ id, bid: bid ?? null, recordRef: recordRef ?? null });
  return (
    <dl className={compact ? "flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" : "grid gap-1.5 text-sm"} data-testid="business-identifiers">
      {rows.map((r) => (
        <div key={r.kind} className="flex items-center gap-1.5" title={r.hint}>
          <dt className={r.primary ? "font-medium text-foreground" : "text-muted-foreground"}>{r.label}:</dt>
          <dd className={`font-mono ${r.primary ? "text-foreground" : "text-muted-foreground"}`}>{r.value}</dd>
          <Button type="button" variant="ghost" size="icon" className="h-6 w-6" aria-label={`Copy ${r.label}`} onClick={() => void copyText(r.value, `${r.label} copied`)}>
            <Copy className="h-3.5 w-3.5" />
          </Button>
        </div>
      ))}
    </dl>
  );
}
