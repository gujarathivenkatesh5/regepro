import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ExternalLink, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { SectionCard } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import { friendlyDbError } from "@/lib/db-errors";
import { DEFAULT_PLATFORM_NOTE, resolveSharePlatforms, sharePlatformLabel } from "@/lib/review-platforms";
import { reviewDestination } from "@/lib/review-rules";

const KEY = ["review-default-platform"];

/** Master Admin only: the review button customers get when a business has no usable review link of its own. */
export function DefaultReviewPlatformPanel() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: KEY,
    queryFn: async () => {
      const { data, error } = await supabase.from("review_default_platform").select("enabled, display_name, note, updated_at").maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const [enabled, setEnabled] = useState(true);
  const [name, setName] = useState("Google");
  const [note, setNote] = useState("");
  useEffect(() => {
    if (!q.data) return;
    setEnabled(q.data.enabled);
    setName(q.data.display_name);
    setNote(q.data.note);
  }, [q.data]);

  const save = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.from("review_default_platform").update({ enabled, display_name: name.trim(), note: note.trim() }).eq("id", true).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Only the main admin can change this setting.");
    },
    onSuccess: () => { toast.success("Default review platform saved"); void qc.invalidateQueries({ queryKey: KEY }); },
    onError: (e) => toast.error(friendlyDbError(e)),
  });

  const nameOk = name.trim().length >= 1 && name.trim().length <= 40;
  const dirty = !!q.data && (enabled !== q.data.enabled || name.trim() !== q.data.display_name || note.trim() !== q.data.note);
  // The preview runs the same rule as the customer page, for a business with no link of its own.
  const preview = resolveSharePlatforms(reviewDestination("", "", "Example Business", "Hyderabad"), [], { enabled, name, note })[0];

  return (
    <SectionCard title="Default review platform" description="Shown on a customer review page only when the business has no working review link of its own. A business with its own links never shows this.">
      {q.isLoading ? <Loader2 className="animate-spin" /> : q.error || !q.data ? (
        <p className="text-sm text-destructive">Couldn't load this setting. Only the main admin can see it.</p>
      ) : (
        <div className="grid min-w-0 grid-cols-1 gap-4">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <Label htmlFor="drp-on" className="min-w-0">Show a default button when a business has no review link</Label>
            <Switch id="drp-on" checked={enabled} onCheckedChange={setEnabled} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="drp-name">Platform name on the button</Label>
            <Input id="drp-name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} aria-invalid={!nameOk} />
            {!nameOk && <p className="text-xs text-destructive">Enter a name of 1 to 40 characters.</p>}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="drp-note">Note under the button (optional)</Label>
            <Textarea id="drp-note" value={note} maxLength={200} rows={2} placeholder={DEFAULT_PLATFORM_NOTE} onChange={(e) => setNote(e.target.value)} />
          </div>
          <p className="text-xs text-muted-foreground">
            Where it leads: a Google Maps search for that business's own name and place. It is never one shared address, so a customer cannot land on another business's page.
          </p>
          <div className="rounded-xl border border-border p-3">
            <p className="text-xs font-medium text-muted-foreground">Preview for a business with no link</p>
            {preview ? (
              <>
                <Button variant="glass" className="mt-2 min-h-11" asChild>
                  <a href={preview.url} target="_blank" rel="noopener noreferrer"><ExternalLink /> {sharePlatformLabel(preview)}</a>
                </Button>
                <p className="mt-2 text-xs text-muted-foreground">{preview.note}</p>
              </>
            ) : (
              <p className="mt-2 text-sm">This business hasn't added a public review link yet.</p>
            )}
          </div>
          <div>
            <Button variant="hero" disabled={!dirty || !nameOk || save.isPending} onClick={() => save.mutate()}>
              {save.isPending && <Loader2 className="animate-spin" />} Save
            </Button>
          </div>
        </div>
      )}
    </SectionCard>
  );
}
