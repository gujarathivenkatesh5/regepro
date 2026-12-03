import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { friendlyDbError } from "@/lib/db-errors";
import type { PaletteId } from "@/lib/theme";
import { PaletteGrid } from "@/components/theme/BusinessThemeSettings";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";

type Policy = { palette: PaletteId; mode: "light" | "dark"; enforce: boolean };

/** Master Admin: platform default theme for business customer pages, optionally enforced on every business. */
export function PlatformThemePolicyCard() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["platform-theme-policy"],
    queryFn: async () => {
      const { data, error } = await supabase.from("platform_theme_policy").select("palette, mode, enforce").maybeSingle();
      if (error) throw error;
      return ((data as Policy | null) ?? { palette: "default", mode: "dark", enforce: false }) as Policy;
    },
  });
  const [p, setP] = useState<Policy>({ palette: "default", mode: "dark", enforce: false });
  useEffect(() => { if (q.data) setP(q.data); }, [q.data]);
  const save = useMutation({
    mutationFn: async (v: Policy) => {
      const { data, error } = await supabase.from("platform_theme_policy").update({ palette: v.palette, mode: v.mode, enforce: v.enforce, updated_at: new Date().toISOString() }).eq("id", true).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Only the Master Admin can change this.");
    },
    onSuccess: () => { toast.success("Platform theme saved"); void qc.invalidateQueries({ queryKey: ["platform-theme-policy"] }); void qc.invalidateQueries({ queryKey: ["business-theme"] }); },
    onError: (e) => toast.error(friendlyDbError(e as { message?: string }, "Couldn't save the platform theme.")),
  });
  return (
    <section className="grid gap-3 rounded-2xl border border-border bg-card p-4">
      <div>
        <h3 className="text-lg font-semibold">Business page theme</h3>
        <p className="text-sm text-muted-foreground">Default theme for businesses that haven't picked one. Switch on "Use for every business" to override every business's own choice.</p>
      </div>
      {q.error ? <div role="alert"><p className="text-destructive text-sm">Couldn't load the platform theme.</p><Button variant="outline" size="sm" onClick={() => void q.refetch()}>Retry</Button></div>
        : q.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p>
        : <>
          <PaletteGrid value={p} onChange={(c) => setP({ ...p, ...c })} disabled={save.isPending} />
          <label className="flex items-center justify-between gap-3 rounded-xl border border-border p-3 text-sm">
            <span className="min-w-0"><span className="font-medium">Use for every business</span><span className="block text-xs text-muted-foreground">When on, owners can't override it; their saved themes return when you switch it off.</span></span>
            <Switch checked={p.enforce} onCheckedChange={(v) => setP({ ...p, enforce: v })} aria-label="Use for every business" />
          </label>
          <Button className="justify-self-start" disabled={save.isPending} onClick={() => save.mutate(p)}>Save platform theme</Button>
        </>}
    </section>
  );
}
