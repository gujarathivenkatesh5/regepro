import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { REFERRAL_LIMITS, referralConversion, referralSettingsProblems, type ReferralSettings } from "@/lib/loyalty-limits";
import { REFERRAL_REJECT_LABEL } from "@/lib/loyalty-stamps";

type Totals = { joined: number; pending: number; rewarded: number; rejected: number; expired: number; bonus_stamps: number; sharers: number };
type BizRow = { business_id: string; bid: string | null; name: string; joined: number; rewarded: number; pending: number; rejected: number; bonus_stamps: number };
type Analytics = { totals: Totals; reject_reasons: Record<string, number>; businesses: BizRow[]; programs_with_sharing: number };
type LimitsData = { settings: ReferralSettings & { updated_at: string }; can_manage: boolean };

const PERIODS = [{ v: 30, l: "30 days" }, { v: 90, l: "90 days" }, { v: 365, l: "1 year" }, { v: 0, l: "All time" }];
const LIMITS_KEY = ["admin-loyalty-limits"];
const msg = (e: unknown) => (typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : "Couldn't save");

/** Master Admin → Referral Settings: platform "Share with a friend" limits (enforced by the database) and analytics (counts only). */
export function ReferralSettingsPanel() {
  const qc = useQueryClient();
  const [days, setDays] = useState(30);
  const limits = useQuery({
    queryKey: LIMITS_KEY,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_loyalty_limits");
      if (error) throw error;
      return data as unknown as LimitsData;
    },
  });
  const stats = useQuery({
    queryKey: ["admin-referral-analytics", days],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_referral_analytics", { _days: days });
      if (error) throw error;
      return data as unknown as Analytics;
    },
  });
  const [draft, setDraft] = useState<ReferralSettings | null>(null);
  useEffect(() => { if (limits.data) setDraft(null); }, [limits.data]);
  const r = draft ?? limits.data?.settings;

  const save = useMutation({
    mutationFn: async (v: ReferralSettings) => {
      const body = { referrals_enabled: v.referrals_enabled, max_referrer_bonus: v.max_referrer_bonus, max_friend_bonus: v.max_friend_bonus, max_referrals_per_month: v.max_referrals_per_month, max_referrals_per_customer: v.max_referrals_per_customer, referral_valid_days: v.referral_valid_days };
      const { error } = await supabase.rpc("admin_save_loyalty_settings", { _s: body as never });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Referral settings saved"); setDraft(null); void qc.invalidateQueries({ queryKey: LIMITS_KEY }); void qc.invalidateQueries({ queryKey: ["admin-referral-analytics"] }); void qc.invalidateQueries({ queryKey: ["growth-admin"] }); },
    onError: (e) => toast.error(msg(e)),
  });

  if (limits.isLoading) return <div className="glass rounded-2xl p-5 text-sm text-muted-foreground">Loading…</div>;
  if (limits.error || !limits.data) return (
    <div role="alert" className="alert-clear-error glass flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-5 text-sm">
      <span>Referral settings could not be loaded. You may not have permission to see them.</span>
      <Button size="sm" variant="outline" onClick={() => void limits.refetch()}>Retry</Button>
    </div>
  );
  if (!r) return null;
  const can = limits.data.can_manage;
  const problems = referralSettingsProblems(r);
  const a = stats.data;
  const t = a?.totals;

  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="glass rounded-2xl p-5">
        <h2 className="text-lg font-semibold">Referral settings</h2>
        <p className="mt-1 text-sm text-muted-foreground">Limits for stamp-card "Share with a friend" on every business. Businesses choose their own bonuses inside these limits; the server checks them when an owner saves, when a friend joins and when bonuses are given at the counter. Lowering a limit never takes back stamps already given.</p>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex items-center justify-between gap-3 rounded-xl border border-border p-3 sm:col-span-2"><span className="text-sm font-medium">Share with a friend available</span><Switch checked={r.referrals_enabled} disabled={!can} onCheckedChange={(v) => setDraft({ ...r, referrals_enabled: v })} /></label>
          {REFERRAL_LIMITS.map((l) => (
            <div key={l.key} className="grid gap-1">
              <Label htmlFor={`rs-${l.key}`}>{l.label}</Label>
              <Input id={`rs-${l.key}`} type="number" min={l.min} max={l.max} disabled={!can} value={r[l.key]} onChange={(e) => setDraft({ ...r, [l.key]: Math.round(Number(e.target.value)) })} />
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">Fixed rules: a friend qualifies on their first counter stamp; the same mobile number never counts; each friend can be referred only once. Per-business switches and lower monthly limits are set under Loyalty Defaults & Limits → Business overrides.</p>
        {problems.length ? <ul className="mt-3 list-disc pl-5 text-sm text-destructive">{problems.map((p) => <li key={p}>{p}</li>)}</ul> : null}
        {can ? <Button className="mt-4" variant="hero" disabled={save.isPending || problems.length > 0} onClick={() => save.mutate(r)}>Save referral settings</Button> : <p className="mt-3 text-xs text-muted-foreground">You can view these settings. Changing them needs the Growth & Revenue permission.</p>}
      </div>

      <div className="glass rounded-2xl p-5">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <h3 className="min-w-0 font-semibold">Referral analytics</h3>
          <div className="flex flex-wrap gap-1">{PERIODS.map((p) => <Button key={p.v} size="sm" variant={days === p.v ? "default" : "outline"} onClick={() => setDays(p.v)}>{p.l}</Button>)}</div>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">Counts only — no customer names or numbers. "Friends joined" counts friends who opened a share link and got a card; shares that nobody opened aren't recorded.</p>
        {stats.error ? (
          <div role="alert" className="alert-clear-error mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
            <span>Analytics could not be loaded.</span>
            <Button size="sm" variant="outline" onClick={() => void stats.refetch()}>Retry</Button>
          </div>
        ) : !a || !t ? <div className="mt-3 h-24 animate-pulse rounded-xl bg-muted" /> : (
          <>
            <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat label="Friends joined" value={t.joined} />
              <Stat label="Rewarded" value={t.rewarded} />
              <Stat label="Waiting for first stamp" value={t.pending} />
              <Stat label="Conversion" value={`${referralConversion(t.rewarded, t.joined)}%`} />
              <Stat label="Rejected" value={t.rejected} />
              <Stat label="Expired" value={t.expired} />
              <Stat label="Bonus stamps given" value={t.bonus_stamps} />
              <Stat label="Customers who shared" value={t.sharers} />
            </div>
            {Object.keys(a.reject_reasons).length ? (
              <p className="mt-3 text-sm text-muted-foreground">Rejected because: {Object.entries(a.reject_reasons).map(([k, n]) => `${REFERRAL_REJECT_LABEL[k] ?? k} (${n})`).join(", ")}</p>
            ) : null}
            <p className="mt-1 text-sm text-muted-foreground">{a.programs_with_sharing} open stamp cards have sharing switched on.</p>
            {a.businesses.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No referrals in this period.</p> : (
              <div className="mt-3 min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
                <table className="w-full min-w-[640px] text-sm tabular-nums">
                  <thead className="text-left text-xs text-muted-foreground"><tr><th className="p-2">Business</th><th className="p-2 text-right">Joined</th><th className="p-2 text-right">Rewarded</th><th className="p-2 text-right">Waiting</th><th className="p-2 text-right">Rejected</th><th className="p-2 text-right">Bonus stamps</th></tr></thead>
                  <tbody>{a.businesses.map((b) => (
                    <tr key={b.business_id} className="border-t border-border">
                      <td className="p-2"><p className="font-medium">{b.name || "Unnamed"}</p><p className="font-mono text-xs text-muted-foreground">{b.bid ?? "—"}</p></td>
                      <td className="p-2 text-right">{b.joined}</td><td className="p-2 text-right">{b.rewarded}</td><td className="p-2 text-right">{b.pending}</td><td className="p-2 text-right">{b.rejected}</td><td className="p-2 text-right">{b.bonus_stamps}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return <div className="rounded-xl border border-border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-xl font-semibold tabular-nums">{typeof value === "number" ? value.toLocaleString("en-IN") : value}</p></div>;
}
