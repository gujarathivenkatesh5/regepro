import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SectionCard, SimpleSelect } from "@/components/manage/shared";
import { db, errorMessage } from "@/lib/db";
import { buildCombinations, keywordKey, LOCATION_TYPES, parseKeywordLines, parsePlaces, withoutExisting, type KeywordCombo, type LocationType } from "@/lib/keyword-combos";

/** Reads every saved keyword for the business (paged by actual response size) so duplicates are never missed. */
export async function loadExistingKeywords(businessId: string): Promise<{ keyword: string; location: string }[]> {
  const all: { keyword: string; location: string }[] = [];
  for (let from = 0; ; ) {
    const { data, error } = await db.from("seo_keywords").select("keyword, location").eq("business_id", businessId).order("id").range(from, from + 999);
    if (error) throw error;
    all.push(...(data ?? []));
    if (!data || data.length === 0) break;
    from += data.length;
    if (data.length < 1000) break;
  }
  return all;
}

async function insertKeywords(businessId: string, rows: Record<string, string>[]): Promise<number> {
  let done = 0;
  for (let i = 0; i < rows.length; i += 100) {
    const chunk = rows.slice(i, i + 100).map((r) => ({ business_id: businessId, keyword: r["keyword"] ?? "", ...r }));
    const { error } = await db.from("seo_keywords").insert(chunk);
    if (error) throw Object.assign(new Error(errorMessage(error)), { done });
    done += chunk.length;
  }
  return done;
}

export function KeywordPlanner({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const services = useQuery({
    queryKey: ["keyword-planner-services", businessId],
    queryFn: async () => { const { data, error } = await db.from("business_services").select("name").eq("business_id", businessId).order("position"); if (error) throw error; return ((data ?? []) as { name: string }[]).map((s) => s.name).filter(Boolean); },
  });
  const [picked, setPicked] = useState<string[]>([]);
  const [extra, setExtra] = useState("");
  const [placesText, setPlacesText] = useState("");
  const [placeType, setPlaceType] = useState<LocationType>("city");
  const [nearMe, setNearMe] = useState(true);
  const [preview, setPreview] = useState<KeywordCombo[] | null>(null);
  const [skipped, setSkipped] = useState(0);
  const [importText, setImportText] = useState("");
  const [busy, setBusy] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ["records", "seo_keywords", businessId] });

  async function makePreview() {
    const list = [...picked, ...extra.split("\n").map((s) => s.trim()).filter(Boolean)];
    const places = parsePlaces(placesText, placeType);
    if (!list.length) { toast.error("Choose or type at least one service."); return; }
    if (!places.length && !nearMe) { toast.error("Add at least one place, or tick “near me”."); return; }
    setBusy(true);
    try {
      const all = buildCombinations(list, places, nearMe);
      const fresh = withoutExisting(all, await loadExistingKeywords(businessId));
      setSkipped(all.length - fresh.length); setPreview(fresh);
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  }

  async function addPreview() {
    if (!preview?.length) return;
    setBusy(true);
    try {
      const n = await insertKeywords(businessId, preview.map((c) => ({ keyword: c.keyword, service: c.service, location: c.location, location_type: c.location_type, source: "combination", intent: "local" })));
      toast.success(`${n} keywords added`); setPreview(null); void refresh();
    } catch (e) { const done = (e as { done?: number }).done ?? 0; toast.error(`${done ? `${done} added, then: ` : ""}${errorMessage(e)}`); void refresh(); setPreview(null); }
    finally { setBusy(false); }
  }

  async function importLines() {
    const lines = parseKeywordLines(importText);
    if (!lines.length) { toast.error("Paste at least one keyword."); return; }
    setBusy(true);
    try {
      const have = new Set((await loadExistingKeywords(businessId)).map((e) => keywordKey(e.keyword, e.location)));
      const rows = lines.filter((l) => !have.has(keywordKey(l.keyword, l.location)));
      if (!rows.length) { toast.info("All of these keywords are already saved."); return; }
      const n = await insertKeywords(businessId, rows.map((r) => ({ keyword: r.keyword, location: r.location, source: "import" })));
      toast.success(`${n} keywords imported${lines.length - n ? `, ${lines.length - n} already saved` : ""}`); setImportText(""); void refresh();
    } catch (e) { const done = (e as { done?: number }).done ?? 0; toast.error(`${done ? `${done} imported, then: ` : ""}${errorMessage(e)}`); void refresh(); }
    finally { setBusy(false); }
  }

  return (
    <div className="grid gap-4">
      <SectionCard title="Service + place keywords" description="Combine your services with the towns, mandals, villages, localities and PIN codes you serve. These are ideas to track — no search volumes are invented, so check real data before relying on one.">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="grid content-start gap-2">
            <Label>Services</Label>
            {services.isLoading ? <p className="text-sm text-muted-foreground">Loading services…</p> : services.error ? <p role="alert" className="text-sm text-destructive">Couldn't load your services. Type them below instead.</p> : (
              <div className="flex flex-wrap gap-2">{(services.data ?? []).map((s: string) => (
                <label key={s} className="flex items-center gap-2 rounded-md border border-border px-2 py-1 text-sm"><Checkbox checked={picked.includes(s)} onCheckedChange={(v) => setPicked((p) => v === true ? [...p, s] : p.filter((x) => x !== s))} />{s}</label>
              ))}{!services.data?.length && <p className="text-sm text-muted-foreground">No services in Business Setup yet.</p>}</div>
            )}
            <Label htmlFor="kp-extra">Other services (one per line)</Label>
            <Textarea id="kp-extra" rows={3} value={extra} onChange={(e) => setExtra(e.target.value)} placeholder={"Old gold buyers\nGold loan release"} />
          </div>
          <div className="grid content-start gap-2">
            <Label htmlFor="kp-places">Places (one per line, optionally “name, type”)</Label>
            <Textarea id="kp-places" rows={5} value={placesText} onChange={(e) => setPlacesText(e.target.value)} placeholder={"Austin\nRound Rock, city\nDowntown, area\n78701"} />
            <SimpleSelect id="kp-type" label="Type for lines without one" value={placeType} onChange={(v) => setPlaceType(v as LocationType)} options={LOCATION_TYPES.map(([value, label]) => ({ value, label }))} />
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={nearMe} onCheckedChange={(v) => setNearMe(v === true)} /> Also add “service near me”</label>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="hero" disabled={busy} onClick={() => void makePreview()}>{busy ? <Loader2 className="animate-spin" /> : null} Preview combinations</Button>
          {preview && preview.length > 0 && <Button disabled={busy} onClick={() => void addPreview()}><Plus /> Add {preview.length} keywords</Button>}
        </div>
        {preview && (
          <div className="mt-3 grid gap-2">
            <p className="text-sm text-muted-foreground">{preview.length} new{skipped ? ` · ${skipped} already saved and skipped` : ""}{preview.length >= 500 ? " · limited to 500 at a time" : ""}</p>
            <div className="flex max-h-60 flex-wrap gap-1.5 overflow-auto">{preview.map((c) => <span key={c.keyword} className="rounded-md bg-muted px-2 py-0.5 text-xs">{c.keyword}</span>)}</div>
          </div>
        )}
      </SectionCard>
      <SectionCard title="Import keywords" description="Paste one keyword per line. Add a place after a comma if you like, e.g. “AC repair, Kurnool”. Keywords you already have are skipped.">
        <Textarea aria-label="Keywords to import" rows={4} value={importText} onChange={(e) => setImportText(e.target.value)} />
        <Button className="mt-3" disabled={busy} onClick={() => void importLines()}>Import keywords</Button>
      </SectionCard>
    </div>
  );
}
