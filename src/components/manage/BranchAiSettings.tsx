import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Save, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { SectionCard } from "./shared";
import { useSavedDraft } from "@/hooks/use-saved-draft";
import { assignAiKeyBranches, myAiBranches, saveAiBranch } from "@/lib/ai-branch.functions";
import { AI_FEATURES, KEY_STRATEGIES } from "@/lib/ai-features";
import { isTextGenerationModelType } from "@/lib/ai-hub-rules";
import type { BranchSettings } from "@/lib/ai-branch-rules";
import { emitLiveSync } from "@/lib/live-sync";

const EMPTY: BranchSettings = { key_strategy: null, routes: {} };
const selector = "h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-sm sm:w-auto";

export function BranchAiSettings({ businessId, providers, models }: { businessId: string; providers: { id: string; name: string }[]; models: { provider_id: string; model_id: string; model_type: string; test_status: string }[] }) {
  const get = useServerFn(myAiBranches); const save = useServerFn(saveAiBranch); const assign = useServerFn(assignAiKeyBranches);
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["ai-branches", businessId], queryFn: () => get({ data: { businessId } }) });
  const [branchId, setBranchId] = useState(""); const [busy, setBusy] = useState(false);
  const existing = query.data?.settings.find((setting) => setting.branchId === branchId);
  const saved = useMemo(() => existing ? { key_strategy: existing.key_strategy, routes: existing.routes } : EMPTY, [existing]);
  const [draft, setDraft, markSaved] = useSavedDraft(`${businessId}:${branchId}`, EMPTY, saved);

  async function persist(inherit: boolean) {
    if (!branchId || busy) return;
    setBusy(true);
    try {
      await save({ data: { businessId, branchId, settings: inherit ? null : draft } });
      markSaved(inherit ? EMPTY : draft);
      await Promise.all([
        query.refetch(),
        qc.invalidateQueries({ queryKey: ["my-ai", businessId] }),
        qc.invalidateQueries({ queryKey: ["my-ai-speed", businessId] }),
        qc.invalidateQueries({ queryKey: ["my-ai-overview", businessId] }),
      ]);
      emitLiveSync({ businessId, domains: ["ai"] });
      toast.success("Branch AI settings saved");
    } catch { toast.error("Branch AI settings could not be saved."); }
    finally { setBusy(false); }
  }
  async function assignBranches(keyId: string, branchIds: string[]) {
    setBusy(true);
    try {
      await assign({ data: { businessId, keyId, branchIds } });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["ai-branches", businessId] }),
        qc.invalidateQueries({ queryKey: ["my-ai", businessId] }),
        qc.invalidateQueries({ queryKey: ["my-ai-speed", businessId] }),
      ]);
      emitLiveSync({ businessId, domains: ["ai"] });
      toast.success("Key branch assignment saved");
    }
    catch { toast.error("Key branches could not be saved."); }
    finally { setBusy(false); }
  }

  return <SectionCard title="Branch AI settings">
    {query.error ? <div role="alert"><p className="text-destructive">Branch settings unavailable.</p><Button variant="outline" onClick={() => void query.refetch()}>Retry</Button></div> : query.isLoading ? <Loader2 className="animate-spin" /> : <div className="grid min-w-0 grid-cols-1 gap-4">
      <div className="flex flex-wrap items-center gap-2"><select aria-label="AI branch" className={selector} value={branchId} onChange={(e) => setBranchId(e.target.value)}><option value="">Choose branch</option>{query.data?.branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select>{branchId && <span className="text-sm text-muted-foreground">{existing ? "Branch overrides" : "Inherited business defaults"}</span>}</div>
      {branchId && <>
        <label className="flex flex-wrap items-center gap-2 text-sm">Key selection<select aria-label="Branch key strategy" className={selector} value={draft.key_strategy ?? ""} onChange={(e) => { const strategy = KEY_STRATEGIES.find((strategy) => strategy === e.target.value) ?? null; setDraft((value) => ({ ...value, key_strategy: strategy })); }}><option value="">Inherit business strategy</option>{KEY_STRATEGIES.map((strategy) => <option key={strategy} value={strategy}>{strategy.replaceAll("_", " ")}</option>)}</select></label>
        <div className="grid gap-3">{AI_FEATURES.map((feature) => {
          const route = draft.routes[feature.id];
          const setRoute = (change: Partial<NonNullable<typeof route>>) => setDraft((value) => ({ ...value, routes: { ...value.routes, [feature.id]: { provider_id: null, model: "", backup_provider_id: null, backup_model: "", key_group: "", ...value.routes[feature.id], ...change } } }));
          return <div key={feature.id} className="flex flex-wrap items-center gap-2 border-b border-border pb-2 text-sm"><span className="w-48 font-medium">{feature.label}</span>
            <select aria-label={`${feature.label} branch provider`} className={selector} value={route?.provider_id ?? ""} onChange={(e) => setRoute({ provider_id: e.target.value || null, model: "" })}><option value="">Use business default</option>{providers.map((provider) => <option key={provider.id} value={provider.id}>{provider.name}</option>)}</select>
            {route?.provider_id && <select aria-label={`${feature.label} branch model`} className={selector} value={route.model} onChange={(e) => setRoute({ model: e.target.value })}><option value="">Tested text model</option>{models.filter((model) => model.provider_id === route.provider_id && model.test_status === "ok" && isTextGenerationModelType(model.model_type)).map((model) => <option key={model.model_id} value={model.model_id}>{model.model_id}</option>)}</select>}
            <Input aria-label={`${feature.label} branch key group`} className="w-36" placeholder="Any key group" maxLength={80} value={route?.key_group ?? ""} onChange={(e) => setRoute({ key_group: e.target.value })} />
            {route ? <Button aria-label={`Restore ${feature.label} inheritance`} size="icon" variant="ghost" title="Use business default" onClick={() => setDraft((value) => { const routes = { ...value.routes }; delete routes[feature.id]; return { ...value, routes }; })}><Undo2 /></Button> : <span className="text-xs text-muted-foreground">Inherited</span>}
          </div>;
        })}</div>
        <div className="flex gap-2"><Button variant="hero" disabled={busy || Object.values(draft.routes).some((route) => !!route.provider_id && !route.model)} onClick={() => void persist(false)}><Save />Save branch settings</Button><Button variant="outline" disabled={busy} onClick={() => void persist(true)}><Undo2 />Use business defaults</Button></div>
      </>}
      <h3 className="font-medium">Key branch access</h3>
      {query.data?.keys.map((key) => <div key={key.id} className="flex flex-wrap items-center gap-3 border-b border-border pb-2 text-sm"><span className="w-40 font-medium">{key.label}</span><label className="flex items-center gap-2"><Checkbox aria-label={`${key.label} business-wide`} disabled={busy} checked={!key.branch_ids.length} onCheckedChange={(checked) => { if (checked) void assignBranches(key.id, []); }} />Business-wide</label>{query.data.branches.map((branch) => <label key={branch.id} className="flex items-center gap-2"><Checkbox aria-label={`${key.label} access to ${branch.name}`} disabled={busy} checked={key.branch_ids.includes(branch.id)} onCheckedChange={(checked) => void assignBranches(key.id, checked ? [...key.branch_ids, branch.id] : key.branch_ids.filter((id) => id !== branch.id))} />{branch.name}</label>)}</div>)}
    </div>}
  </SectionCard>;
}