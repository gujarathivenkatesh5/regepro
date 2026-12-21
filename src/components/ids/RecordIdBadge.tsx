import { useQuery } from "@tanstack/react-query";
import { Check, Copy, ExternalLink, Link2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Tooltip as BaseTooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { ComponentProps } from "react";
import { invitationOrigin } from "@/lib/public-origin";

// Self-contained: the app has no global TooltipProvider.
function Tooltip(props: ComponentProps<typeof BaseTooltip>) {
  return <TooltipProvider delayDuration={200}><BaseTooltip {...props} /></TooltipProvider>;
}
import { entityTypeOf, formatPublicId, type EntityType } from "@/lib/public-ids";
import { absoluteUrl, recordPath } from "@/lib/route-builder";

export async function copyText(text: string, what = "Copied") {
  try { await navigator.clipboard.writeText(text); toast.success(what); }
  catch { toast.error("Couldn't copy — select and copy it manually"); }
}

/** Looks up the permanent public ID of a record the user can see. */
export function usePublicId(type: EntityType, key: string | null | undefined) {
  return useQuery({
    queryKey: ["public-id", type, key],
    enabled: !!key,
    staleTime: Infinity,
    queryFn: async () => {
      const { data } = await supabase.from("entity_ids").select("public_id").eq("entity_type", type).eq("entity_key", key!).maybeSingle();
      return data?.public_id ?? null;
    },
  });
}

/** Public ID with copy-ID, copy-link and open-in-new-tab actions. */
export function RecordIdBadge({ publicId, showOpen = true }: { publicId: string; showOpen?: boolean }) {
  const [copied, setCopied] = useState(false);
  const type = entityTypeOf(publicId);
  if (!type) return null;
  const url = typeof window !== "undefined" ? absoluteUrl(invitationOrigin(), recordPath(type, publicId)) : recordPath(type, publicId);
  return (
    <span className="inline-flex items-center gap-0.5 rounded-md border border-border bg-muted/50 py-0.5 pl-2 pr-0.5 font-mono text-xs">
      <span title="Permanent ID">{formatPublicId(publicId)}</span>
      <Tooltip><TooltipTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="h-6 w-6" aria-label="Copy ID" onClick={() => { void copyText(publicId, "ID copied"); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
        </Button>
      </TooltipTrigger><TooltipContent>Copy ID</TooltipContent></Tooltip>
      <Tooltip><TooltipTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="h-6 w-6" aria-label="Copy link" onClick={() => void copyText(url, "Link copied")}>
          <Link2 className="h-3.5 w-3.5" />
        </Button>
      </TooltipTrigger><TooltipContent>Copy direct link</TooltipContent></Tooltip>
      {showOpen && (
        <Tooltip><TooltipTrigger asChild>
          <Button asChild variant="ghost" size="icon" className="h-6 w-6">
            <a href={recordPath(type, publicId)} target="_blank" rel="noopener" aria-label="Open in new tab"><ExternalLink className="h-3.5 w-3.5" /></a>
          </Button>
        </TooltipTrigger><TooltipContent>Open in new tab</TooltipContent></Tooltip>
      )}
    </span>
  );
}

/** Official external link: new tab, descriptive title, tooltip, external-link icon and copy action. */
export function ExternalShortcut({ href, label, description }: { href: string; label: string; description?: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <Tooltip><TooltipTrigger asChild>
        <a href={href} target="_blank" rel="noopener noreferrer" title={`${label} (opens in a new tab)`} className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline">
          {label} <ExternalLink className="h-3.5 w-3.5" aria-hidden />
        </a>
      </TooltipTrigger><TooltipContent className="max-w-xs">{description ? `${description} — ` : ""}{href}</TooltipContent></Tooltip>
      <Button type="button" variant="ghost" size="icon" className="h-6 w-6" aria-label={`Copy ${label} link`} onClick={() => void copyText(href, "Link copied")}>
        <Copy className="h-3.5 w-3.5" />
      </Button>
    </span>
  );
}

/** Badge for a record known by its internal key; renders nothing until its public ID loads. */
export function EntityIdBadge({ type, entityKey }: { type: EntityType; entityKey: string }) {
  const { data } = usePublicId(type, entityKey);
  return data ? <RecordIdBadge publicId={data} /> : null;
}
