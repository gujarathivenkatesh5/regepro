import { ExternalLink, HelpCircle } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { supabase } from "@/integrations/supabase/client";
import { resolveHelpLink, type ShortcutOverride } from "@/lib/help-links";

interface SmartConfigHelperProps {
  /** Provider slug or shortcut key (e.g. "google_places", "openai", "gemini", "razorpay", "whatsapp"). */
  provider: string;
  /** Optional custom action label override. */
  actionLabel?: string | undefined;
  /** Optional fallback docs URL (e.g. from ai_providers.docs_url) when provider is custom. */
  fallbackUrl?: string | null | undefined;
  /** Optional custom help text override. */
  helpText?: string | undefined;
}

export function SmartConfigHelper({ provider, actionLabel, fallbackUrl, helpText }: SmartConfigHelperProps) {
  const { data: overrides, isError, refetch } = useQuery({
    queryKey: ["developer-shortcuts-active"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("developer_shortcuts")
        .select("key, provider_slug, label, url, setup_docs_url, help_text, format_hint, active")
        .eq("active", true);
      if (error) throw error;
      return (data ?? []) as ShortcutOverride[];
    },
    staleTime: 5 * 60_000,
  });

  const resolved = resolveHelpLink(provider, overrides);
  const primaryUrl = resolved?.url || (fallbackUrl?.startsWith("https://") ? fallbackUrl : null);
  if (!primaryUrl) {
    if (!isError) return null;
    return (
      <span role="alert" className="inline-flex items-center gap-1.5 text-xs text-destructive">
        <span>Help link unavailable.</span>
        <button
          type="button"
          onClick={() => void refetch()}
          className="font-medium underline underline-offset-2 hover:opacity-80"
        >
          Retry
        </button>
      </span>
    );
  }

  const linkText = actionLabel || resolved?.actionLabel || "Get API Key";
  const guideText = helpText || resolved?.helpText || "Open the official developer console to create or copy this credential.";

  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-xs">
      <a
        href={primaryUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
      >
        {linkText}
        <ExternalLink className="size-3" />
      </a>
      {resolved?.docsUrl && resolved.docsUrl !== primaryUrl && (
        <a
          href={resolved.docsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground hover:underline"
        >
          Setup Guide
          <ExternalLink className="size-3" />
        </a>
      )}
      {isError && (
        <button
          type="button"
          onClick={() => void refetch()}
          className="text-muted-foreground underline underline-offset-2 hover:text-foreground"
        >
          Retry shortcuts
        </button>
      )}
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={`How to get ${resolved?.label || provider}`}
            className="inline-flex items-center text-muted-foreground hover:text-foreground"
          >
            <HelpCircle className="size-3.5" />
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-72 space-y-2 text-xs" align="start">
          <p className="font-medium text-foreground">{resolved?.label || provider}</p>
          <p className="text-muted-foreground leading-relaxed">{guideText}</p>
          {resolved?.formatHint && (
            <p className="rounded bg-muted px-2 py-1 font-mono text-[11px] text-foreground">
              Format: {resolved.formatHint}
            </p>
          )}
          <div className="flex flex-wrap gap-3 pt-1">
            <a href={primaryUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
              {linkText} <ExternalLink className="size-3" />
            </a>
            {resolved?.docsUrl && resolved.docsUrl !== primaryUrl && (
              <a href={resolved.docsUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-muted-foreground hover:underline">
                Docs <ExternalLink className="size-3" />
              </a>
            )}
          </div>
        </PopoverContent>
      </Popover>
    </span>
  );
}