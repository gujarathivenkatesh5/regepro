// Step 1 of a new business's setup: connect an AI provider with the business's own key (tested), or skip
// when the admin's policy allows. Skipping marks AI as "not configured"; it never switches on admin AI.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ArrowRight, CheckCircle2, KeyRound, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { BusinessAiKeysCard } from "@/components/manage/BusinessAiKeysCard";
import { emitLiveSync } from "@/lib/live-sync";
import { errorMessage } from "@/lib/db";

type State = { step: "required" | "optional" | "off"; status: "not_started" | "configured" | "skipped"; tested_keys: number; byok_allowed: boolean };

export function useAiOnboarding(businessId: string, enabled: boolean) {
  return useQuery({ queryKey: ["ai-onboarding", businessId], enabled, refetchInterval: (q) => (q.state.data?.status === "not_started" ? 4000 : false), queryFn: async () => {
    const { data, error } = await supabase.rpc("ai_onboarding_state", { _business_id: businessId });
    if (error) throw error; return data as unknown as State;
  } });
}

export function AiOnboardingStep({ businessId, state }: { businessId: string; state: State }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<"configured" | "skipped" | null>(null);
  const canSkip = state.step !== "required" || !state.byok_allowed;
  async function finish(status: "configured" | "skipped") {
    setBusy(status);
    const { error } = await supabase.rpc("set_ai_onboarding", { _business_id: businessId, _status: status });
    setBusy(null);
    if (error) { toast.error(errorMessage(error)); void qc.invalidateQueries({ queryKey: ["ai-onboarding", businessId] }); return; }
    toast.success(status === "configured" ? "AI connected — now set up your business." : "Skipped — AI is marked as not set up. You can add a key any time in AI & API configuration.");
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["ai-onboarding", businessId] }),
      qc.invalidateQueries({ queryKey: ["my-ai", businessId] }),
      qc.invalidateQueries({ queryKey: ["manage", businessId] }),
    ]);
    emitLiveSync({ businessId, domains: ["ai"] });
  }
  return <div className="space-y-5 pb-24">
    <section className="glass rounded-2xl p-5">
      <p className="text-xs font-semibold uppercase tracking-wider text-primary">Step 1 of 2 · AI setup</p>
      <h2 className="mt-1 flex items-center gap-2 text-xl font-semibold"><KeyRound className="size-5" /> Connect your AI provider</h2>
      <p className="mt-2 text-sm text-muted-foreground">Add your own key from OpenAI, Google Gemini, Anthropic or another provider, then press <strong>Test</strong>. Your key is stored encrypted and never shown again in full. Your AI use is billed to your own provider account — administrator AI is never used silently.</p>
      {!state.byok_allowed && <p className="mt-3 rounded-md border border-border p-3 text-sm">Your administrator hasn't turned on own AI keys for this business yet. You can continue; AI follows the administrator's settings.</p>}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button variant="hero" disabled={!!busy || state.tested_keys < 1} onClick={() => finish("configured")}>{busy === "configured" ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Continue with my AI key</Button>
        {canSkip && <Button variant="ghost" disabled={!!busy} onClick={() => finish("skipped")}>{busy === "skipped" ? <Loader2 className="animate-spin" /> : <ArrowRight />} Skip for now</Button>}
        <span className="text-xs text-muted-foreground">{state.tested_keys > 0 ? `${state.tested_keys} tested key${state.tested_keys === 1 ? "" : "s"} ready.` : "No tested key yet."}{!canSkip && " Your administrator requires an AI key before setup."}</span>
      </div>
    </section>
    {state.byok_allowed && <BusinessAiKeysCard businessId={businessId} />}
  </div>;
}
