import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Layers, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { BULK_SCOPES, bulkModeAllowed, type BulkScope } from "@/lib/account-control";
import { bulkAccess } from "@/lib/accounts.functions";

const MODE_LABELS: Record<string, string> = { enable: "Turn on", disable: "Turn off", restrict: "Restrict (always off)", inherit: "Clear (back to plan default)" };

/** Apply one or more feature switches to a whole account type, or to everyone in a branch, department or team. */
export function BulkAccessCard() {
  const [scope, setScope] = useState<BulkScope>("all_agencies");
  const [business, setBusiness] = useState("");
  const [scopeId, setScopeId] = useState("");
  const [keys, setKeys] = useState<string[]>([]);
  const [mode, setMode] = useState("disable");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const fn = useServerFn(bulkAccess);
  const def = BULK_SCOPES.find((s) => s.id === scope)!;

  const { data: catalogue = [], isError: catErr } = useQuery({
    queryKey: ["access-catalogue"],
    queryFn: async () => {
      const { data, error } = await supabase.from("access_permissions").select("key, label, category").order("position");
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: businesses = [], isError: bizErr } = useQuery({
    queryKey: ["bulk-businesses"],
    enabled: def.needsBusiness,
    queryFn: async () => {
      const { readAllPages } = await import("@/lib/complete-read");
      return readAllPages<{ id: string; name: string }>((from, to) =>
        supabase.from("businesses").select("id, name").is("deleted_at", null).is("archived_at", null).neq("account_status", "archived").order("name").order("id").range(from, to),
      );
    },
  });
  const { data: options = [], isError: optErr } = useQuery({
    queryKey: ["bulk-scope-options", scope, business], enabled: def.needsBusiness && !!business,
    queryFn: async (): Promise<{ id: string; name: string }[]> => {
      if (scope === "branch") {
        const { data, error } = await supabase.from("branches").select("id, name").eq("business_id", business).is("deleted_at", null).is("archived_at", null).order("name");
        if (error) throw error;
        return data ?? [];
      }
      if (scope === "department") {
        const { data, error } = await supabase.from("departments").select("id, name").eq("business_id", business).order("name");
        if (error) throw error;
        return data ?? [];
      }
      const { data, error } = await supabase.from("staff_members").select("team_name").eq("business_id", business).is("deleted_at", null).is("archived_at", null);
      if (error) throw error;
      return [...new Set((data ?? []).map((r) => r.team_name).filter((t): t is string => !!t))].sort().map((t) => ({ id: t, name: t }));
    },
  });

  async function apply() {
    setBusy(true);
    try {
      const r = await fn({ data: { scope, scopeId, businessId: def.needsBusiness ? business : null, keys, mode: mode as "enable", reason } });
      toast.success(`Applied to ${r.targets} ${def.needsBusiness ? "people" : "accounts"}`);
      setKeys([]); setReason("");
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }

  const ready = keys.length > 0 && bulkModeAllowed(scope, mode) && (mode === "inherit" || reason.trim().length >= 3) && (!def.needsBusiness || (business && scopeId));
  return (
    <div className="glass rounded-2xl p-5">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><Layers className="size-5" /> Bulk feature control</h2>
      {(catErr || bizErr || optErr) && (
        <p role="alert" className="mt-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          Some bulk control options couldn&apos;t be loaded. Refresh the page and try again.
        </p>
      )}
      <p className="text-sm text-muted-foreground">Switch features for a whole account type, or restrict them for everyone in one branch, department or team. Uses the same rules and history as single changes.</p>
      <div className="mt-3 grid gap-3 md:grid-cols-3">
        <div><Label>Apply to</Label>
          <Select value={scope} onValueChange={(v) => { const s = v as BulkScope; setScope(s); setScopeId(""); if (!bulkModeAllowed(s, mode)) setMode("restrict"); }}>
            <SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{BULK_SCOPES.map((s) => <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>)}</SelectContent></Select></div>
        {def.needsBusiness && <div><Label>Business</Label>
          <Select value={business} onValueChange={(v) => { setBusiness(v); setScopeId(""); }}><SelectTrigger><SelectValue placeholder="Choose a business" /></SelectTrigger>
            <SelectContent>{businesses.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}</SelectContent></Select></div>}
        {def.needsBusiness && <div><Label className="capitalize">{scope}</Label>
          <Select value={scopeId} onValueChange={setScopeId} disabled={!business}><SelectTrigger><SelectValue placeholder={options.length ? `Choose a ${scope}` : `No ${scope}s yet`} /></SelectTrigger>
            <SelectContent>{options.map((o) => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}</SelectContent></Select></div>}
        <div><Label>Change</Label>
          <Select value={mode} onValueChange={setMode}><SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{def.modes.map((m) => <SelectItem key={m} value={m}>{MODE_LABELS[m]}</SelectItem>)}</SelectContent></Select></div>
        <div className="md:col-span-2"><Label htmlFor="bulk-reason">Reason</Label><Input id="bulk-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></div>
      </div>
      <div className="mt-3 grid max-h-56 gap-1 overflow-y-auto rounded-xl border border-border p-3 sm:grid-cols-2 lg:grid-cols-3">
        {catalogue.map((c) => (
          <label key={c.key} className="flex items-center gap-2 text-sm">
            <Checkbox checked={keys.includes(c.key)} onCheckedChange={(v) => setKeys((k) => v ? [...k, c.key] : k.filter((x) => x !== c.key))} />
            <span>{c.label}</span>
          </label>
        ))}
      </div>
      <Button className="mt-3" variant="hero" disabled={!ready || busy} onClick={() => { if (confirm(`Apply "${MODE_LABELS[mode]}" for ${keys.length} feature(s) to ${def.label.toLowerCase()}?`)) void apply(); }}>{busy && <Loader2 className="animate-spin" />} Apply</Button>
    </div>
  );
}
