import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Moon, Sun } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { friendlyDbError } from "@/lib/db-errors";
import { PALETTES, type PaletteId } from "@/lib/theme";
import { ThemeStudio } from "@/components/theme/ThemeStudio";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Choice = { palette: PaletteId; mode: "light" | "dark" };

export function PaletteGrid({
  value,
  onChange,
  disabled,
}: {
  value: Choice;
  onChange: (c: Choice) => void;
  disabled?: boolean;
}) {
  return (
    <div className="grid gap-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {PALETTES.map((p) => (
          <button
            key={p.id}
            type="button"
            disabled={disabled}
            aria-pressed={value.palette === p.id}
            aria-label={`Theme ${p.label}`}
            onClick={() => onChange({ ...value, palette: p.id })}
            className={cn(
              "flex items-center gap-2 rounded-xl border p-2 text-left text-sm disabled:opacity-50",
              value.palette === p.id ? "border-primary ring-2 ring-primary/40" : "border-border",
            )}
          >
            <span className="flex shrink-0">
              {p.swatch.map((c) => (
                <span
                  key={c}
                  className="size-4 rounded-full border border-border first:ml-0 -ml-1"
                  style={{ background: c }}
                />
              ))}
            </span>
            <span className="min-w-0 truncate">{p.label}</span>
            {value.palette === p.id && <Check className="ml-auto size-4 shrink-0 text-primary" />}
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          disabled={disabled}
          variant={value.mode === "light" ? "default" : "outline"}
          onClick={() => onChange({ ...value, mode: "light" })}
        >
          <Sun /> Light
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={disabled}
          variant={value.mode === "dark" ? "default" : "outline"}
          onClick={() => onChange({ ...value, mode: "dark" })}
        >
          <Moon /> Dark
        </Button>
      </div>
    </div>
  );
}

/** Owner picks the theme customers see on this business's pages. Stored per business; never changes another business. */
export function BusinessThemeSettings({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const saved = useQuery({
    queryKey: ["business-theme-settings", businessId],
    queryFn: async () => {
      const [t, p] = await Promise.all([
        supabase
          .from("business_themes")
          .select("palette, mode")
          .eq("business_id", businessId)
          .maybeSingle(),
        supabase.from("platform_theme_policy").select("palette, mode, enforce").maybeSingle(),
      ]);
      if (t.error) throw t.error;
      if (p.error) throw p.error;
      return {
        theme: t.data as Choice | null,
        policy: p.data as (Choice & { enforce: boolean }) | null,
      };
    },
  });
  const [choice, setChoice] = useState<Choice>({ palette: "default", mode: "dark" });
  useEffect(() => {
    if (saved.data)
      setChoice(
        saved.data.theme ??
          (saved.data.policy
            ? { palette: saved.data.policy.palette, mode: saved.data.policy.mode }
            : { palette: "default", mode: "dark" }),
      );
  }, [saved.data]);
  const save = useMutation({
    mutationFn: async (c: Choice) => {
      const { error } = await supabase
        .from("business_themes")
        .upsert(
          { business_id: businessId, palette: c.palette, mode: c.mode },
          { onConflict: "business_id" },
        );
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Theme saved. Your customer pages now use it.");
      void qc.invalidateQueries({ queryKey: ["business-theme-settings", businessId] });
      void qc.invalidateQueries({ queryKey: ["business-theme"] });
    },
    onError: (e) =>
      toast.error(friendlyDbError(e as { message?: string }, "Couldn't save the theme.")),
  });
  if (saved.error)
    return (
      <div role="alert" className="text-sm">
        <p className="text-destructive">The theme could not be loaded.</p>
        <Button variant="outline" size="sm" onClick={() => void saved.refetch()}>
          Retry
        </Button>
      </div>
    );
  if (saved.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const enforced = !!saved.data?.policy?.enforce;
  return (
    <div className="grid gap-3">
      <p className="text-xs text-muted-foreground">
        Customers see this theme on your review page, QR pages, business card, landing pages,
        booking, shop, order and queue pages. It only affects this business.
      </p>
      {enforced && (
        <p className="rounded-xl bg-muted/50 p-3 text-xs">
          The platform currently uses one theme for every business, so your choice is saved but
          customers see the platform theme until that is switched off.
        </p>
      )}
      <PaletteGrid value={choice} onChange={setChoice} disabled={save.isPending} />
      <Button
        className="justify-self-start"
        disabled={save.isPending}
        onClick={() => save.mutate(choice)}
      >
        Save theme
      </Button>
      <div className="mt-4">
        <ThemeStudio businessId={businessId} />
      </div>
    </div>
  );
}
