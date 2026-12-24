import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Copy, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { crmAssist } from "@/lib/crm.functions";
import { CRM_TASKS, type CrmTask } from "@/lib/crm-prompts";
import { errorText } from "@/components/people/usePeopleRefs";

/** AI helper for one lead/customer, or the whole pipeline. Output is a draft for a person to check. */
export function AiPanel({ businessId, leadId, customerId, scope }: { businessId: string; leadId?: string; customerId?: string; scope: "record" | "business" }) {
  const run = useServerFn(crmAssist);
  const [busy, setBusy] = useState<CrmTask | null>(null);
  const [out, setOut] = useState("");
  async function go(task: CrmTask) {
    setBusy(task);
    try {
      const r = await run({ data: { businessId, task, ...(leadId ? { leadId } : {}), ...(customerId ? { customerId } : {}) } });
      setOut(r.text);
    } catch (e) { toast.error(errorText(e)); } finally { setBusy(null); }
  }
  return (
    <div className="grid gap-2 rounded-xl border border-dashed border-border p-3">
      <p className="flex items-center gap-1.5 text-sm font-medium"><Sparkles className="size-4 text-primary" /> AI assistant <span className="text-xs font-normal text-muted-foreground">— drafts only, check before using</span></p>
      <div className="flex flex-wrap gap-1">
        {CRM_TASKS.filter((t) => t.scope === scope).map((t) => (
          <Button key={t.id} size="sm" variant="glass" disabled={!!busy} onClick={() => go(t.id)}>
            {busy === t.id && <Loader2 className="animate-spin" />} {t.label}
          </Button>
        ))}
      </div>
      {out && (
        <div className="grid gap-2">
          <p className="whitespace-pre-wrap rounded-lg bg-secondary/40 p-3 text-sm">{out}</p>
          <Button size="sm" variant="ghost" className="justify-self-start" onClick={() => { void navigator.clipboard.writeText(out).then(() => toast.success("Copied"), () => toast.error("Could not copy")); }}><Copy /> Copy</Button>
        </div>
      )}
    </div>
  );
}
