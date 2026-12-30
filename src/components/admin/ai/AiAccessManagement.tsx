// AI Access Management: switch Hybrid / BYOK / Admin-Managed on or off per account level, set the default Hybrid
// order, and assign each business its mode with clear status badges. All enforcement is server-side.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ACCESS_MODES, ACCESS_MODE_LABELS, ACCOUNT_LEVELS, ACCOUNT_LEVEL_LABELS, toAccessMode, type AccessMode, type AccountLevel } from "@/lib/ai-access-modes";
import { assignBusinessAiMode, getAiAccessManagement, saveAiModeSwitch, saveDefaultHybridOrder, type BusinessAccessRow } from "@/lib/ai-access-admin.functions";
import { errorMessage } from "@/lib/db";
import { emitLiveSync } from "@/lib/live-sync";

const err = (e: unknown) => errorMessage(e);
const MODE_HINT: Record<AccessMode, string> = {
  hybrid: "Own keys and admin-managed models together, in the chosen order, with automatic backup.",
  byok: "Only the account's own API keys. Nothing is billed to the platform.",
  managed: "Models and keys set up by the admin. No API key needed.",
};

function BusinessRow({ b, onAssign, busy }: { b: BusinessAccessRow; onAssign: (mode: "platform" | "byok" | "hybrid" | "off", order: "own_first" | "managed_first" | null) => void; busy: boolean }) {
  const current = b.aiEnabled ? b.mode : "off";
  return <tr className="border-t align-top">
    <td className="p-2"><p className="font-medium">{b.name}</p><p className="text-xs text-muted-foreground">{b.bid}{b.parents.length ? ` · in ${b.parents.join(", ")}` : " · standalone"}</p></td>
    <td className="p-2"><div className="flex flex-wrap gap-1">
      {b.aiEnabled ? <Badge variant="secondary">{ACCESS_MODE_LABELS[toAccessMode(b.mode)]}</Badge> : <Badge variant="outline">AI off</Badge>}
      {b.workingKeys > 0 && <Badge variant="outline">Own key verified ({b.workingKeys})</Badge>}
      {b.allowPlatform && <Badge variant="outline">Admin-managed approved</Badge>}
      {b.monthlyQuota !== null && <Badge variant={b.monthRequests >= b.monthlyQuota ? "destructive" : "outline"}>{b.monthRequests >= b.monthlyQuota ? "Quota used up" : `Quota ${b.monthRequests}/${b.monthlyQuota}`}</Badge>}
      {b.blocked && <Badge variant="destructive">Restricted</Badge>}
    </div>{b.blocked && <p className="mt-1 max-w-sm text-xs text-destructive">{b.blocked}</p>}</td>
    <td className="p-2"><Select value={current} disabled={busy} onValueChange={(v) => onAssign(v as "platform" | "byok" | "hybrid" | "off", b.hybridOrder as "own_first" | "managed_first" | null)}>
      <SelectTrigger className="w-44" aria-label={`AI mode for ${b.name}`}><SelectValue /></SelectTrigger>
      <SelectContent><SelectItem value="hybrid">Hybrid</SelectItem><SelectItem value="byok">BYOK (own keys)</SelectItem><SelectItem value="platform">Admin-Managed</SelectItem><SelectItem value="off">AI off</SelectItem></SelectContent>
    </Select></td>
    <td className="p-2"><Select value={b.hybridOrder ?? "inherit"} disabled={busy || current !== "hybrid"} onValueChange={(v) => onAssign(current, v === "inherit" ? null : v as "own_first" | "managed_first")}>
      <SelectTrigger className="w-44" aria-label={`Hybrid order for ${b.name}`}><SelectValue /></SelectTrigger>
      <SelectContent><SelectItem value="inherit">Platform default</SelectItem><SelectItem value="own_first">Own key first</SelectItem><SelectItem value="managed_first">Admin-managed first</SelectItem></SelectContent>
    </Select></td>
  </tr>;
}

export function AiAccessManagement() {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const load = useServerFn(getAiAccessManagement);
  const sw = useServerFn(saveAiModeSwitch); const ord = useServerFn(saveDefaultHybridOrder); const assign = useServerFn(assignBusinessAiMode);
  const q = useQuery({ queryKey: ["ai-access-mgmt", search, page], queryFn: () => load({ data: { search, page } }) });
  const done = (msg: string, businessId?: string) => {
    toast.success(msg);
    emitLiveSync({ domains: ["ai"], ...(businessId ? { businessId } : {}) });
    void qc.invalidateQueries({ queryKey: ["ai-access-mgmt"] });
    void qc.invalidateQueries({ queryKey: ["ai-model-speed"] });
    void qc.invalidateQueries({ queryKey: ["ai-custom-policy-platform"] });
    void qc.invalidateQueries({ queryKey: ["ai-overview"] });
    void qc.invalidateQueries({ queryKey: ["ai-setup"] });
    if (businessId) {
      void qc.invalidateQueries({ queryKey: ["my-ai", businessId] });
      void qc.invalidateQueries({ queryKey: ["my-ai-overview", businessId] });
      void qc.invalidateQueries({ queryKey: ["my-ai-speed", businessId] });
      void qc.invalidateQueries({ queryKey: ["my-ai-models", businessId] });
      void qc.invalidateQueries({ queryKey: ["my-ai-custom-policy", businessId] });
      void qc.invalidateQueries({ queryKey: ["my-access", businessId] });
      void qc.invalidateQueries({ queryKey: ["business-ai", businessId] });
    } else {
      void qc.invalidateQueries({ queryKey: ["my-ai"] });
      void qc.invalidateQueries({ queryKey: ["my-ai-overview"] });
      void qc.invalidateQueries({ queryKey: ["my-ai-speed"] });
      void qc.invalidateQueries({ queryKey: ["my-ai-models"] });
      void qc.invalidateQueries({ queryKey: ["my-ai-custom-policy"] });
      void qc.invalidateQueries({ queryKey: ["my-access"] });
      void qc.invalidateQueries({ queryKey: ["business-ai"] });
    }
  };
  const toggle = useMutation({ mutationFn: (v: { level: AccountLevel; mode: AccessMode; enabled: boolean }) => sw({ data: v }), onSuccess: () => done("AI mode switch saved."), onError: (e) => toast.error(err(e)) });
  const order = useMutation({ mutationFn: (o: "own_first" | "managed_first") => ord({ data: { order: o } }), onSuccess: () => done("Default Hybrid order saved."), onError: (e) => toast.error(err(e)) });
  const setMode = useMutation({ mutationFn: (v: { businessId: string; mode: "platform" | "byok" | "hybrid" | "off"; hybridOrder: "own_first" | "managed_first" | null }) => assign({ data: v }), onSuccess: (_res, vars) => done("Business AI mode saved.", vars.businessId), onError: (e) => toast.error(err(e)) });

  if (q.isPending) return <p className="text-sm text-muted-foreground">Loading AI access settings…</p>;
  if (q.isError) return <div className="rounded-xl border border-destructive/40 p-4 text-sm">{err(q.error)} <Button type="button" size="sm" variant="outline" onClick={() => q.refetch()}>Try again</Button></div>;
  const d = q.data;
  const isOn = (level: string, mode: string) => d.policy.find((p) => p.level === level && p.mode === mode)?.enabled ?? true;
  const pages = Math.max(1, Math.ceil(d.total / d.pageSize));
  return <div className="grid min-w-0 grid-cols-1 gap-4">
    <section className="min-w-0 overflow-hidden rounded-xl border bg-card p-4">
      <h3 className="font-medium">Which AI modes each account type may use</h3>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Switching a mode off stops it for that account type straight away. A business inside an agency or enterprise needs the mode on at both levels. Accounts using a switched-off mode see a clear message; they are never moved to another mode silently.</p>
      <div className="mt-3 min-w-0 max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[520px] text-sm">
        <thead><tr className="text-left text-muted-foreground"><th className="p-2 font-medium">Account type</th>{ACCESS_MODES.map((m) => <th key={m} className="p-2 font-medium whitespace-nowrap" title={MODE_HINT[m]}>{ACCESS_MODE_LABELS[m]}</th>)}</tr></thead>
        <tbody>{ACCOUNT_LEVELS.map((l) => <tr key={l} className="border-t"><td className="p-2 whitespace-nowrap">{ACCOUNT_LEVEL_LABELS[l]}</td>
          {ACCESS_MODES.map((m) => <td key={m} className="p-2"><Switch checked={isOn(l, m)} disabled={toggle.isPending} aria-label={`${ACCESS_MODE_LABELS[m]} for ${ACCOUNT_LEVEL_LABELS[l]}`} onCheckedChange={(enabled) => toggle.mutate({ level: l, mode: m, enabled })} /></td>)}</tr>)}</tbody>
      </table></div>
      <ul className="mt-3 grid gap-1 text-xs leading-relaxed text-muted-foreground">{ACCESS_MODES.map((m) => <li key={m}><span className="font-medium text-foreground">{ACCESS_MODE_LABELS[m]}:</span> {MODE_HINT[m]}</li>)}</ul>
    </section>
    <section className="grid min-w-0 grid-cols-1 gap-3 overflow-hidden rounded-xl border bg-card p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="min-w-0"><h3 className="font-medium">Default Hybrid order</h3><p className="mt-1 text-sm leading-relaxed text-muted-foreground">What Hybrid tries first. The other source is used only as a backup, and only when the account is allowed to use it.</p></div>
      <Select value={d.hybridOrder} disabled={order.isPending} onValueChange={(v) => order.mutate(v as "own_first" | "managed_first")}>
        <SelectTrigger className="w-full sm:w-56" aria-label="Default Hybrid order"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="own_first">Own key first, then admin-managed</SelectItem><SelectItem value="managed_first">Admin-managed first, then own key</SelectItem></SelectContent>
      </Select>
    </section>
    <section className="min-w-0 overflow-hidden rounded-xl border bg-card p-4">
      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"><div className="min-w-0"><h3 className="font-medium">Business AI modes</h3><p className="mt-1 text-sm leading-relaxed text-muted-foreground">Assign each business its mode. Limits, allowed models and hub permissions stay in Access Control.</p></div>
        <Input className="w-full sm:w-64" placeholder="Search name or Business ID" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} aria-label="Search businesses" /></div>
      <div className="mt-3 min-w-0 max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[760px] text-sm">
        <thead><tr className="text-left text-muted-foreground"><th className="p-2 font-medium">Business</th><th className="p-2 font-medium">Status</th><th className="p-2 font-medium">AI mode</th><th className="p-2 font-medium">Hybrid order</th></tr></thead>
        <tbody>{d.businesses.map((b) => <BusinessRow key={b.id} b={b} busy={setMode.isPending} onAssign={(mode, hybridOrder) => setMode.mutate({ businessId: b.id, mode, hybridOrder })} />)}</tbody>
      </table>{d.businesses.length === 0 && <p className="p-3 text-sm text-muted-foreground">No businesses match.</p>}</div>
      {pages > 1 && <div className="mt-3 flex flex-wrap items-center gap-2 text-sm"><Button type="button" size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button><span>Page {page + 1} of {pages}</span><Button type="button" size="sm" variant="outline" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</Button></div>}
    </section>
  </div>;
}
