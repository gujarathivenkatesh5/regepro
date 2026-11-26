import { useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ExternalLink, Link2, Loader2, MessageSquareReply, Plus, RefreshCw, Save, Trash2, Upload } from "lucide-react";
import { getGoogleStatus, linkGoogleProfile, listGoogleProfiles, syncGoogleReviews } from "@/lib/google-reviews.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { needsEscalation } from "@/lib/growth-rules";
import { ReviewDestinationManager } from "./ReviewDestinationManager";
import {
  CONNECTION_LABEL, PRESET_PLATFORMS, csvToReviews, customPlatformKey, platformLabel, platformOptions, platformStats, suggestedFor,
} from "@/lib/review-platforms";
import { SectionCard, SimpleSelect, Stat } from "./shared";

type PlatformDbRow = Tables<"review_platforms">;

export function useReviewPlatforms(businessId: string) {
  return useQuery({
    queryKey: ["review-platforms", businessId],
    queryFn: async () => {
      const { data, error } = await supabase.from("review_platforms").select("*").eq("business_id", businessId).order("created_at");
      if (error) throw error;
      return data as PlatformDbRow[];
    },
  });
}

export function PlatformsTab({ businessId, businessType, onReply }: { businessId: string; businessType: string | null; onReply?: (source: string) => void }) {
  const qc = useQueryClient();
  const { data: rows = [] } = useReviewPlatforms(businessId);
  const globalRows = rows.filter((row) => !row.branch_id);
  const { data: reviews = [], isLoading } = useQuery({
    queryKey: ["review-inbox", businessId],
    queryFn: async () => {
      const { data, error } = await supabase.from("review_inbox").select("*").eq("business_id", businessId).order("review_date", { ascending: false }).order("created_at", { ascending: false }).limit(2000);
      if (error) throw error;
      return data;
    },
  });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["review-platforms", businessId] }); void qc.invalidateQueries({ queryKey: ["review-inbox", businessId] }); };
  const stats = useMemo(() => platformStats(reviews), [reviews]);
  const suggested = suggestedFor(businessType);
  const presets = [...PRESET_PLATFORMS].sort((a, b) => Number(suggested.includes(b.key)) - Number(suggested.includes(a.key)));
  const byKey = new Map(globalRows.map((r) => [r.platform_key, r]));

  async function upsert(key: string, name: string, patch: { enabled?: boolean; profile_url?: string }, isCustom = false) {
    const cur = byKey.get(key);
    const row = { business_id: businessId, branch_id: null, platform_key: key, name, is_custom: isCustom, enabled: cur?.enabled ?? true, profile_url: cur?.profile_url ?? "", ...patch };
    const { error } = cur
      ? await supabase.from("review_platforms").update(row).eq("id", cur.id)
      : await supabase.from("review_platforms").insert(row);
    if (error) { toast.error(error.message.includes("profile_url") ? "Profile link must start with https://" : error.message); return false; }
    refresh();
    return true;
  }

  const [newName, setNewName] = useState("");
  const [newUrl, setNewUrl] = useState("");
  async function addCustom() {
    const key = customPlatformKey(newName);
    if (!key) { toast.error("Enter a platform name"); return; }
    if (byKey.has(key) || PRESET_PLATFORMS.some((p) => p.name.toLowerCase() === newName.trim().toLowerCase())) { toast.error("That platform is already in the list"); return; }
    if (await upsert(key, newName.trim().slice(0, 60), { profile_url: newUrl.trim(), enabled: true }, true)) { setNewName(""); setNewUrl(""); toast.success("Platform added"); }
  }
  async function removeCustom(r: PlatformDbRow) {
    if (reviews.some((x) => x.source === r.platform_key)) { toast.error("Reviews use this platform — hide it instead"); return; }
    const { error } = await supabase.from("review_platforms").delete().eq("id", r.id);
    if (error) toast.error(error.message); else refresh();
  }

  const total = reviews.length;
  const avg = total ? (reviews.reduce((a, r) => a + r.rating, 0) / total).toFixed(1) : "–";
  const customs = globalRows.filter((r) => r.is_custom);

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Platforms with reviews" value={isLoading ? "…" : stats.length} />
        <Stat label="Reviews, all platforms" value={total} />
        <Stat label="Average rating" value={avg} />
        <Stat label="Unanswered" value={reviews.filter((r) => r.reply_status === "unanswered").length} />
      </div>

      <SectionCard title="Reviews by platform" description="Every platform in one place. Numbers come only from reviews you added or imported.">
        {stats.length === 0 ? (
          <p className="text-sm text-muted-foreground">No reviews yet. Add them in the Review reply studio or import a CSV below.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground"><tr><th className="py-2 pr-3">Platform</th><th className="pr-3">Reviews</th><th className="pr-3">Average</th><th className="pr-3">Unanswered</th><th className="pr-3">Latest</th><th></th></tr></thead>
              <tbody>
                {stats.map((s) => (
                  <tr key={s.key} className="border-t border-border/50">
                    <td className="py-2 pr-3 font-medium">{platformLabel(s.key, rows)}</td>
                    <td className="pr-3">{s.count}</td>
                    <td className="pr-3">{s.average.toFixed(1)}★</td>
                    <td className="pr-3">{s.unanswered}</td>
                    <td className="pr-3">{s.lastDate ?? "–"}</td>
                    <td>{onReply && <Button size="sm" variant="glass" onClick={() => onReply(s.key)}><MessageSquareReply /> Reply</Button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <GoogleCard businessId={businessId} onSynced={refresh} />

      <ReviewDestinationManager businessId={businessId} rows={rows} onChanged={refresh} />

      <ImportCard businessId={businessId} rows={rows} onDone={refresh} />

      <SectionCard title="Your review platforms" description={`Save your profile link and choose which platforms appear in your lists. Other platforms: ${CONNECTION_LABEL} — nothing is fetched or posted for them automatically.`}>
        <div className="grid gap-2">
          {presets.map((p) => {
            const r = byKey.get(p.key);
            return <PlatformLine key={p.key} name={p.name} suggested={suggested.includes(p.key)} enabled={r?.enabled ?? true} url={r?.profile_url ?? ""} onToggle={(v) => void upsert(p.key, p.name, { enabled: v })} onSaveUrl={(u) => upsert(p.key, p.name, { profile_url: u })} />;
          })}
          {customs.map((r) => (
            <PlatformLine key={r.id} name={r.name} custom enabled={r.enabled} url={r.profile_url} onToggle={(v) => void upsert(r.platform_key, r.name, { enabled: v }, true)} onSaveUrl={(u) => upsert(r.platform_key, r.name, { profile_url: u }, true)} onRemove={() => void removeCustom(r)} />
          ))}
        </div>
        <div className="mt-4 grid gap-2 rounded-lg border border-dashed border-border p-3 md:grid-cols-[1fr_1.5fr_auto] md:items-end">
          <div className="grid gap-1.5"><Label htmlFor="np-name">Add your own platform</Label><Input id="np-name" maxLength={60} placeholder="e.g. WeddingWire" value={newName} onChange={(e) => setNewName(e.target.value)} /></div>
          <div className="grid gap-1.5"><Label htmlFor="np-url">Profile link (optional)</Label><Input id="np-url" maxLength={500} placeholder="https://…" value={newUrl} onChange={(e) => setNewUrl(e.target.value)} /></div>
          <Button variant="hero" onClick={() => void addCustom()}><Plus /> Add</Button>
        </div>
      </SectionCard>
    </div>
  );
}

function PlatformLine({ name, enabled, url, suggested, custom, onToggle, onSaveUrl, onRemove }: { name: string; enabled: boolean; url: string; suggested?: boolean; custom?: boolean; onToggle: (v: boolean) => void; onSaveUrl: (u: string) => Promise<boolean>; onRemove?: () => void }) {
  const [u, setU] = useState(url);
  const [busy, setBusy] = useState(false);
  return (
    <div className="grid gap-2 rounded-lg border border-border/60 p-3 md:grid-cols-[180px_1fr_auto] md:items-center">
      <div className="flex flex-wrap items-center gap-2">
        <Switch checked={enabled} onCheckedChange={onToggle} aria-label={`Show ${name}`} />
        <span className="font-medium">{name}</span>
        {suggested && <Badge variant="secondary">Suggested</Badge>}
        {custom && <Badge variant="outline">Custom</Badge>}
      </div>
      <Input aria-label={`${name} profile link`} placeholder="https://… your profile page" maxLength={500} value={u} onChange={(e) => setU(e.target.value)} />
      <div className="flex gap-1">
        <Button size="sm" variant="glass" disabled={busy || u === url} onClick={async () => { setBusy(true); if (await onSaveUrl(u.trim())) toast.success("Saved"); setBusy(false); }}>{busy ? <Loader2 className="animate-spin" /> : <Save />} Save</Button>
        {url && <Button size="sm" variant="ghost" asChild><a href={url} target="_blank" rel="noreferrer" aria-label={`Open ${name}`}><ExternalLink /></a></Button>}
        {onRemove && <Button size="sm" variant="ghost" onClick={onRemove} aria-label={`Remove ${name}`}><Trash2 /></Button>}
      </div>
    </div>
  );
}

function ImportCard({ businessId, rows, onDone }: { businessId: string; rows: PlatformDbRow[]; onDone: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [fallback, setFallback] = useState("google");
  const [busy, setBusy] = useState(false);
  async function onFile(f: File) {
    setBusy(true);
    try {
      const { reviews, skipped } = csvToReviews(await f.text(), fallback, rows);
      if (!reviews.length) { toast.error(`No reviews found${skipped ? ` (${skipped} rows had no 1–5 rating)` : ""}`); return; }
      const { data: u } = await supabase.auth.getUser();
      const payload = reviews.map((r) => ({ ...r, business_id: businessId, escalated: needsEscalation(r.rating, r.review_text), created_by: u.user?.id ?? null }));
      for (let i = 0; i < payload.length; i += 200) {
        const { error } = await supabase.from("review_inbox").insert(payload.slice(i, i + 200));
        if (error) { toast.error(error.message); return; }
      }
      toast.success(`Imported ${reviews.length} review${reviews.length === 1 ? "" : "s"}${skipped ? `, skipped ${skipped}` : ""}`);
      onDone();
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }
  return (
    <SectionCard title="Import reviews from a CSV" description="Columns: Platform, Name, Rating (1–5), Review, Date (YYYY-MM-DD or DD/MM/YYYY). Rows without a rating are skipped. Copy only real reviews.">
      <div className="flex flex-wrap items-end gap-3">
        <SimpleSelect id="imp-fallback" label="If the platform column is empty or unknown" value={fallback} onChange={setFallback} options={platformOptions(rows)} className="min-w-56" />
        <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" aria-label="Reviews CSV file" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); }} />
        <Button variant="hero" disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? <Loader2 className="animate-spin" /> : <Upload />} Choose CSV</Button>
      </div>
    </SectionCard>
  );
}

function GoogleCard({ businessId, onSynced }: { businessId: string; onSynced: () => void }) {
  const status = useServerFn(getGoogleStatus);
  const sync = useServerFn(syncGoogleReviews);
  const list = useServerFn(listGoogleProfiles);
  const link = useServerFn(linkGoogleProfile);
  const q = useQuery({ queryKey: ["google-status", businessId], queryFn: () => status({ data: { businessId } }) });
  const [busy, setBusy] = useState(false);
  const [profiles, setProfiles] = useState<{ ref: string; title: string; address: string }[] | null>(null);
  const [pick, setPick] = useState("");
  const s = q.data;

  async function syncNow() {
    setBusy(true);
    try {
      const r = await sync({ data: { businessId } });
      toast.success(`Google reviews synced: ${r.added} new, ${r.updated} updated`);
      onSynced();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Sync failed"); }
    finally { setBusy(false); void q.refetch(); }
  }
  async function loadProfiles() {
    setBusy(true);
    try { setProfiles(await list()); } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't load Google profiles"); }
    finally { setBusy(false); }
  }
  async function save(ref: string) {
    const p = profiles?.find((x) => x.ref === ref);
    setBusy(true);
    try { await link({ data: { businessId, ref, title: p ? [p.title, p.address].filter(Boolean).join(" · ").slice(0, 200) : "" } }); toast.success(ref ? "Google profile linked" : "Google profile unlinked"); void q.refetch(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't save"); }
    finally { setBusy(false); }
  }

  return (
    <SectionCard title="Google Business Profile" description="When linked, new Google reviews arrive here automatically (checked every 30 minutes) and approved replies can be published on Google with one click.">
      {q.isLoading ? <p className="text-sm text-muted-foreground">Checking…</p> : !s ? <p className="text-sm text-muted-foreground">Couldn't check the Google connection.</p> : !s.connected ? (
        <p className="text-sm text-muted-foreground">Google isn't connected to Business Growth OS yet. Until then, add Google reviews by hand or import a CSV.</p>
      ) : (
        <div className="grid gap-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            {s.linked ? <Badge variant="secondary">Linked: {s.linkedTitle}</Badge> : <Badge variant="outline">Not linked</Badge>}
            {s.lastSynced && <span className="text-xs text-muted-foreground">Last synced {new Date(s.lastSynced).toLocaleString()}</span>}
            {s.linked && <Button size="sm" variant="hero" className="ml-auto" disabled={busy} onClick={() => void syncNow()}>{busy ? <Loader2 className="animate-spin" /> : <RefreshCw />} Sync now</Button>}
          </div>
          {s.error && <p className="rounded-lg bg-destructive/15 p-2 text-xs text-destructive">Last sync problem: {s.error}</p>}
          {!s.linked && !s.isAdmin && <p className="text-muted-foreground">Ask the Business Growth OS team to link your Google profile. Add our Google account as a manager of your profile first.</p>}
          {s.isAdmin && (
            <div className="grid gap-2 rounded-lg border border-dashed border-border p-3">
              <p className="text-xs text-muted-foreground">Admin only: choose which Google profile belongs to this business.</p>
              {profiles === null ? (
                <Button size="sm" variant="glass" className="w-fit" disabled={busy} onClick={() => void loadProfiles()}><Link2 /> Choose Google profile</Button>
              ) : profiles.length === 0 ? <p className="text-xs">The connected Google account manages no profiles.</p> : (
                <div className="flex flex-wrap items-end gap-2">
                  <SimpleSelect id="g-profile" label="Google profile" value={pick || "__none"} onChange={setPick} className="min-w-72" options={[{ value: "__none", label: "Choose…" }, ...profiles.map((p) => ({ value: p.ref, label: [p.title, p.address].filter(Boolean).join(" · ") }))]} />
                  <Button size="sm" variant="hero" disabled={busy || !pick || pick === "__none"} onClick={() => void save(pick)}>Link</Button>
                </div>
              )}
              {s.linked && <Button size="sm" variant="ghost" className="w-fit" disabled={busy} onClick={() => void save("")}>Unlink</Button>}
            </div>
          )}
        </div>
      )}
    </SectionCard>
  );
}
