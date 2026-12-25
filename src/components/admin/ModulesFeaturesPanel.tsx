// Master Admin → Modules & Features: every module from the one registry, with its real platform switch,
// plan control, businesses with custom settings and honest status. Per-business changes stay in Access Control.
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Loader2, Search } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SectionCard } from "@/components/manage/shared";
import { errorMessage } from "@/lib/db";
import { FEATURE_KEYS } from "@/lib/entitlements";
import { MODULE_AREAS, MODULE_CATALOG, WARNING_LABELS, isPlanFeatureKey, moduleWarnings, plansIncluding, type CatalogModule } from "@/lib/module-catalog";
import { modulesOverview, setModulePlanControl, setModuleSwitch } from "@/lib/modules-admin.functions";

type Pending = { kind: "switch"; key: string; label: string; enabled: boolean } | { kind: "plan"; key: string; label: string; planGated: boolean };
const STATUS_LABEL = { live: "Live", partial: "Partly working", planned: "Planned" } as const;

export function ModulesFeaturesPanel({ onOpenAccess }: { onOpenAccess?: (() => void) | undefined }) {
  const qc = useQueryClient();
  const load = useServerFn(modulesOverview);
  const doSwitch = useServerFn(setModuleSwitch);
  const doPlan = useServerFn(setModulePlanControl);
  const q = useQuery({ queryKey: ["modules-overview"], queryFn: () => load() });
  const [text, setText] = useState("");
  const [area, setArea] = useState("all");
  const [status, setStatus] = useState("all");
  const [pending, setPending] = useState<Pending | null>(null);
  const [reason, setReason] = useState("");
  const [noticeDismissed, setNoticeDismissed] = useState(false);
  const [regDismissed, setRegDismissed] = useState(false);

  const save = useMutation({
    mutationFn: async (p: Pending) => p.kind === "switch"
      ? doSwitch({ data: { key: p.key, enabled: p.enabled, reason } })
      : doPlan({ data: { key: p.key, planGated: p.planGated, reason } }),
    onSuccess: () => { toast.success("Saved"); setPending(null); setReason(""); void qc.invalidateQueries({ queryKey: ["modules-overview"] }); void qc.invalidateQueries({ queryKey: ["module-access"] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const d = q.data;
  const rows = useMemo(() => {
    if (!d) return [];
    return MODULE_CATALOG.map((e) => {
      const db = d.inDatabase[e.key];
      const planGated = db?.planGated ?? isPlanFeatureKey(e.key);
      const switchOn = d.switches[e.key] !== false;
      const parentKey = isPlanFeatureKey(e.key) ? e.key : e.parent;
      const parentOn = !parentKey || d.switches[parentKey] !== false;
      const warnings = moduleWarnings(e, { inDatabase: !!db, planGated, switchOn, parentOn, activePlans: d.plans });
      return { e, planGated, switchOn, parentOn, warnings, plans: plansIncluding(e, d.plans), custom: d.custom[e.key] ?? { on: 0, off: 0 }, updatedAt: db?.updatedAt };
    });
  }, [d]);
  const t = text.trim().toLowerCase();
  const shown = rows.filter((r) => (area === "all" || r.e.area === area) && (status === "all" || (status === "warn" ? r.warnings.length > 0 : status === "off" ? !r.switchOn || !r.parentOn : r.e.status === status))
    && (!t || r.e.label.toLowerCase().includes(t) || r.e.key.includes(t)));

  if (q.isLoading) return <div className="glass h-40 animate-pulse rounded-2xl" />;
  if (q.error || !d) return <SectionCard title="Modules & Features"><p className="text-sm text-destructive">{errorMessage(q.error)}</p><Button className="mt-3" size="sm" onClick={() => void q.refetch()}>Try again</Button></SectionCard>;

  const active = rows.filter((r) => r.e.status !== "planned" && r.switchOn && r.parentOn).length;
  const stats = [
    ["Registered modules", rows.length], ["Active", active], ["Switched off", rows.filter((r) => !r.switchOn || !r.parentOn).length],
    ["Partly working", rows.filter((r) => r.e.status === "partial").length], ["Planned (not built)", rows.filter((r) => r.e.status === "planned").length],
    ["Not tied to a plan feature", rows.filter((r) => r.warnings.includes("no_plan_feature")).length],
    ["Businesses with custom settings", new Set(Object.keys(d.custom)).size ? Object.values(d.custom).reduce((a, c) => a + c.on + c.off, 0) : 0],
  ] as const;
  const ask = (p: Pending) => { setReason(""); setPending(p); };

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <SectionCard title="Modules & Features" description="Every module of the platform from one registry. Switches here apply to all businesses at once; plans decide the rest; per-business exceptions are set in Access Control.">
        {d.registeredNow > 0 && !regDismissed && (
          <Alert variant="success" className="mb-3" onDismiss={() => setRegDismissed(true)}>
            <CheckCircle2 className="size-4" />
            <AlertDescription>{d.registeredNow} new module(s) were registered automatically.</AlertDescription>
          </Alert>
        )}
        {!d.master && !noticeDismissed && (
          <Alert variant="warning" className="mb-3" onDismiss={() => setNoticeDismissed(true)}>
            <AlertTriangle className="size-4" />
            <AlertDescription>You can view this page. Only the Master Admin can change platform switches and plan control.</AlertDescription>
          </Alert>
        )}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {stats.map(([label, n]) => <div key={label} className="rounded-xl border p-3"><div className="text-2xl font-semibold tabular-nums">{n}</div><div className="text-xs text-muted-foreground">{label}</div></div>)}
        </div>
      </SectionCard>

      <SectionCard title="Plan features" description="Each plan picks from these features in Subscription Plans. Switching one off here turns off every module that belongs to it.">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURE_KEYS.map((f) => {
            const on = d.switches[f.key] !== false;
            const inPlans = d.plans.filter((p) => p.features === null || p.features.includes(f.key)).map((p) => p.name);
            return (
              <div key={f.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl border p-3">
                <div className="min-w-0"><div className="truncate font-medium">{f.label}</div><div className="truncate text-xs text-muted-foreground">{inPlans.length ? `In: ${inPlans.join(", ")}` : "Not in any active plan"}</div></div>
                <Switch aria-label={`${f.label} for the whole platform`} checked={on} disabled={!d.master} onCheckedChange={(v) => ask({ kind: "switch", key: f.key, label: f.label, enabled: v })} />
              </div>
            );
          })}
        </div>
      </SectionCard>

      <SectionCard title="All modules" actions={onOpenAccess ? <Button size="sm" variant="glass" onClick={onOpenAccess}>Per-business settings → Access Control</Button> : undefined}>
        <div className="mb-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_200px_200px]">
          <div className="relative"><Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" /><Input aria-label="Search modules" className="pl-9" placeholder="Search modules…" value={text} onChange={(e) => setText(e.target.value)} /></div>
          <Select value={area} onValueChange={setArea}><SelectTrigger aria-label="Area"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All areas</SelectItem>{MODULE_AREAS.map((a) => <SelectItem key={a} value={a}>{a}</SelectItem>)}</SelectContent></Select>
          <Select value={status} onValueChange={setStatus}><SelectTrigger aria-label="Status"><SelectValue /></SelectTrigger><SelectContent>
            <SelectItem value="all">Any status</SelectItem><SelectItem value="live">Live</SelectItem><SelectItem value="partial">Partly working</SelectItem><SelectItem value="planned">Planned</SelectItem><SelectItem value="off">Switched off</SelectItem><SelectItem value="warn">Needs attention</SelectItem>
          </SelectContent></Select>
        </div>
        <ul className="grid gap-2">
          {shown.map((r) => <ModuleRow key={r.e.key} r={r} master={d.master} plans={d.plans} onAsk={ask} />)}
          {shown.length === 0 && <li className="text-sm text-muted-foreground">No modules match.</li>}
        </ul>
      </SectionCard>

      <SectionCard title="Recent changes">
        {d.history.length === 0 ? <p className="text-sm text-muted-foreground">No platform module changes yet.</p> : (
          <ul className="grid gap-1 text-sm">
            {d.history.map((h) => <li key={h.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2"><span className="min-w-0 truncate"><b>{h.target_label}</b> · {h.action === "module.switch" ? "platform switch" : "plan control"} {h.prev_status} → {h.new_status}{h.reason ? ` — ${h.reason}` : ""}</span><span className="shrink-0 text-xs text-muted-foreground">{new Date(h.created_at).toLocaleString()}</span></li>)}
          </ul>
        )}
      </SectionCard>

      <Dialog open={!!pending} onOpenChange={(o) => { if (!o) setPending(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{pending?.kind === "switch" ? `${pending.enabled ? "Switch on" : "Switch off"} “${pending.label}” for every business?` : pending ? `${pending.planGated ? "Let plans decide" : "Include in every plan"}: “${pending.label}”` : ""}</DialogTitle>
            <DialogDescription>{pending?.kind === "switch" ? (pending.enabled ? "Businesses get it back according to their plan and their own settings." : "It disappears from every business dashboard immediately, whatever their plan or custom settings.") : pending?.planGated ? "Only businesses whose plan includes its plan feature (or that have a custom setting) will see it." : "Every business can use it, whatever their plan, unless switched off."}</DialogDescription>
          </DialogHeader>
          <Textarea aria-label="Reason" placeholder="Reason (kept in the change history)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPending(null)}>Cancel</Button>
            <Button disabled={reason.trim().length < 3 || save.isPending} onClick={() => pending && save.mutate(pending)}>{save.isPending && <Loader2 className="animate-spin" />}Confirm</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

type Row = { e: CatalogModule; planGated: boolean; switchOn: boolean; parentOn: boolean; warnings: ReturnType<typeof moduleWarnings>; plans: string[]; custom: { on: number; off: number }; updatedAt: string | undefined };

function ModuleRow({ r, master, plans, onAsk }: { r: Row; master: boolean; plans: { id: string; name: string }[]; onAsk: (p: Pending) => void }) {
  const { e } = r;
  const switchable = !e.core && e.status !== "planned";
  const planEditable = switchable && !!e.parent && !isPlanFeatureKey(e.key);
  const parentLabel = FEATURE_KEYS.find((f) => f.key === (isPlanFeatureKey(e.key) ? e.key : e.parent))?.label;
  const planNames = r.plans.map((id) => plans.find((p) => p.id === id)?.name ?? id);
  return (
    <li className="rounded-xl border p-3">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{e.label}</span>
            <Badge variant={e.status === "live" ? "secondary" : "outline"}>{STATUS_LABEL[e.status]}</Badge>
            {e.core && <Badge variant="outline">Always on</Badge>}
            <span className="text-xs text-muted-foreground">{e.area}</span>
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            {e.core ? "Core section every business needs." : e.status === "planned" ? "Not built yet — not shown to businesses." : (
              <>Plan feature: {parentLabel ?? "none"} · {r.planGated ? `Follows plans${planNames.length ? ` (${planNames.join(", ")})` : " — no active plan includes it"}` : "Available on every plan"}
                {r.custom.on + r.custom.off > 0 && <> · Custom for {r.custom.on + r.custom.off} business(es) ({r.custom.on} on, {r.custom.off} off)</>}
                {e.limits?.length ? <> · Limits: {e.limits.join(", ").replaceAll("_", " ")}</> : null}</>
            )}
          </div>
          {e.missing && <p className="mt-1 text-xs">Missing: {e.missing}</p>}
          {r.warnings.filter((w) => w !== "planned" && w !== "partial").map((w) => <p key={w} className="mt-1 flex items-center gap-1 text-xs text-warning"><AlertTriangle className="size-3 shrink-0" />{WARNING_LABELS[w]}</p>)}
        </div>
        {switchable && (
          <div className="grid shrink-0 justify-items-end gap-2">
            <label className="flex items-center gap-2 text-xs">On for platform
              <Switch aria-label={`${e.label} for the whole platform`} checked={r.switchOn} disabled={!master} onCheckedChange={(v) => onAsk({ kind: "switch", key: e.key, label: e.label, enabled: v })} />
            </label>
            {planEditable && (
              <label className="flex items-center gap-2 text-xs">Plans decide
                <Switch aria-label={`${e.label} follows plans`} checked={r.planGated} disabled={!master} onCheckedChange={(v) => onAsk({ kind: "plan", key: e.key, label: e.label, planGated: v })} />
              </label>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
