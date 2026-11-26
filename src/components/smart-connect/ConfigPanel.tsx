import { readAllPages } from "@/lib/complete-read";
import { ReadState, readsReady } from "./ReadState";
import { PUBLISHED_ORIGIN, publicOriginFor } from "@/lib/public-origin";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isValidBaseUrl } from "@/lib/smart-connect";
import { errText, useScSettings } from "./data";

const AUDIT_PREFIXES = ["smart_batch.", "nfc_chip.", "physical_order.", "physical_product."];

/** Website address used in printed codes / smart chips, plus the module's audit log. */
export function ConfigPanel() {
  const qc = useQueryClient();
  const settingsQuery = useScSettings();
  const settings = settingsQuery.data;
  const [base, setBase] = useState("");
  useEffect(() => { setBase(settings?.base_url ?? ""); }, [settings?.base_url]);
  const save = useMutation({
    mutationFn: async () => {
      const url = base.trim().replace(/\/+$/, "").toLowerCase();
      // Printed QR codes and chips must open without a login, so the private preview address is refused.
      if (url && publicOriginFor(url) !== url) throw new Error(`Use your live website address (for example ${PUBLISHED_ORIGIN}), not a preview address — customers would be asked to log in.`);
      const { error } = await supabase.from("smart_connect_settings").update({ base_url: url, updated_at: new Date().toISOString() }).eq("id", true).select("id").single();
      if (error) throw new Error("The website address could not be saved. Reload and retry.");
    },
    onSuccess: () => { toast.success("Saved"); qc.invalidateQueries({ queryKey: ["sc"] }); },
    onError: (e) => toast.error(errText(e)),
  });
  const logsQuery = useQuery({
    queryKey: ["sc", "audit"],
    queryFn: async () => {
      return readAllPages((from, to) => supabase.from("audit_logs").select("id, action, details, created_at")
        .or(AUDIT_PREFIXES.map((p) => `action.like.${p}*`).join(",")).order("created_at", { ascending: false }).order("id").range(from, to));
    },
  });
  const logs = logsQuery.data ?? [];
  const cleaned = base.trim().replace(/\/+$/, "").toLowerCase();
  if (!readsReady([settingsQuery, logsQuery])) return <ReadState reads={[settingsQuery, logsQuery]} />;
  return (
    <div className="space-y-4">
      <div className="glass rounded-2xl p-4">
        <p className="font-medium">Website address for printed codes and NFC smart links</p>
        <p className="text-sm text-muted-foreground">Every printed QR and smart chip points to this address + /s/CODE. Use your final website address (e.g. https://reviewgeniepro.com) before printing — codes already printed keep the address they were printed with.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Input className="max-w-md" value={base} onChange={(e) => setBase(e.target.value)} placeholder="https://yourdomain.com" />
          <Button variant="hero" disabled={!isValidBaseUrl(cleaned) || save.isPending} onClick={() => save.mutate()}>Save</Button>
        </div>
        {base && !isValidBaseUrl(cleaned) && <p className="mt-1 text-xs text-destructive">Enter just the https:// address, without a path.</p>}
        <p className="mt-2 text-xs text-muted-foreground">Product prices are set per product in “Products & stock”.</p>
      </div>
      <div className="glass overflow-x-auto rounded-2xl">
        <p className="p-3 font-medium">Audit log</p>
        {logs.length === 0 ? <p className="px-3 pb-3 text-sm text-muted-foreground">Nothing recorded yet. Code-level changes are in each code's history.</p> : (
          <table className="w-full min-w-[600px] text-sm">
            <tbody>{logs.map((l) => (
              <tr key={l.id} className="border-t border-border/50">
                <td className="p-3 whitespace-nowrap text-muted-foreground">{new Date(l.created_at).toLocaleString()}</td>
                <td className="font-medium">{l.action}</td>
                <td className="max-w-96 truncate pr-3 text-xs text-muted-foreground">{JSON.stringify(l.details)}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
    </div>
  );
}
