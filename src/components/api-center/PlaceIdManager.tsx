import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Copy, ExternalLink, History, MapPin, Search, ShieldCheck, Star, Trash2, Upload, Download } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { SmartConfigHelper } from "@/components/shared/SmartConfigHelper";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RecordIdBadge, copyText } from "@/components/ids/RecordIdBadge";
import { deletePlaceId, importPlaceIds, listPlaceIds, placeIdHistory, placeIdUsage, savePlaceId, searchGooglePlaces, verifyPlaceId, type PlaceHistoryRow, type PlaceRecord } from "@/lib/place-ids.functions";
import { isPlausiblePlaceId, mapsUrlForPlace, parseCoordinates, parsePlaceCsv, placesToCsv } from "@/lib/place-ids";
import { downloadRawCsvFile, downloadSampleCsv } from "@/lib/csv-tools";
import { VerificationBadge, fmtDate } from "./shared";

type GResult = { placeId: string; name: string; address: string; lat: number | null; lng: number | null; mapsUrl: string };
const NO_BRANCH = "__business__";

export function PlaceIdManager({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const list = useServerFn(listPlaceIds);
  const save = useServerFn(savePlaceId);
  const remove = useServerFn(deletePlaceId);
  const usage = useServerFn(placeIdUsage);
  const google = useServerFn(searchGooglePlaces);
  const verify = useServerFn(verifyPlaceId);
  const importFn = useServerFn(importPlaceIds);
  const historyFn = useServerFn(placeIdHistory);
  const key = ["place-ids", businessId];
  const { data, isLoading, error } = useQuery({ queryKey: key, queryFn: () => list({ data: { businessId } }) });
  const refresh = () => qc.invalidateQueries({ queryKey: key });

  const [mode, setMode] = useState<"text" | "maps_url" | "coordinates">("text");
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<GResult[] | null>(null);
  const [note, setNote] = useState("");

  const empty = { placeId: "", label: "", branchId: NO_BRANCH, address: "", coords: "", mapsUrl: "", isPrimary: false };
  const [form, setForm] = useState(empty);
  const [dup, setDup] = useState<string>("");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<PlaceRecord | null>(null);
  const [history, setHistory] = useState<{ title: string; rows: PlaceHistoryRow[] } | null>(null);
  const [filter, setFilter] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  if (isLoading) return <p className="text-sm text-muted-foreground">Loading Place IDs…</p>;
  if (error || !data) return <p className="text-sm text-destructive">Couldn't load Place IDs. You may not have permission for this business.</p>;
  const { records, branches, can } = data;
  if (!can.view) return <p className="text-sm text-muted-foreground">Place IDs aren't available here — the business may be archived, or viewing Place IDs is switched off for your access.</p>;

  const runSearch = async () => {
    setSearching(true); setResults(null); setNote("");
    try {
      const r = await google({ data: { businessId, mode, query } });
      setResults(r.results); setNote(r.note);
    } catch (e) { toast.error((e as Error).message); } finally { setSearching(false); }
  };

  const checkDup = async (pid: string) => {
    setDup("");
    if (!isPlausiblePlaceId(pid)) return;
    try {
      const u = await usage({ data: { businessId, placeId: pid } });
      const parts = [];
      if (u.same_business) parts.push(`already saved ${u.same_business} time(s) for this business`);
      if (u.other_businesses) parts.push(`also used by ${u.other_businesses} of your other business(es)`);
      setDup(parts.length ? `Duplicate: ${parts.join("; ")}.` : "");
    } catch (e) {
      console.error("[PlaceIdManager] duplicate check failed:", e);
      setDup(`Could not check for duplicates right now: ${e instanceof Error ? e.message : "unknown error"}.`);
    }
  };

  const addRecord = async (input: { placeId: string; label: string; branchId: string; address: string; lat: number | null; lng: number | null; mapsUrl: string; isPrimary: boolean }, thenVerify = false) => {
    setBusy("add");
    try {
      const r = await save({ data: { businessId, placeId: input.placeId.trim(), label: input.label, branchId: input.branchId === NO_BRANCH ? null : input.branchId, address: input.address, latitude: input.lat, longitude: input.lng, mapsUrl: input.mapsUrl, isPrimary: input.isPrimary } });
      toast.success("Place ID saved (unverified)");
      if (thenVerify && can.verify) {
        try { const v = await verify({ data: { businessId, id: r.id } }); toast[v.status === "verified" ? "success" : "error"](v.status === "verified" ? "Verified with Google" : `Google check failed: ${v.note}`); }
        catch (e) { toast.error((e as Error).message); }
      }
      setForm(empty); setDup(""); await refresh();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  };

  const submitManual = async () => {
    if (!isPlausiblePlaceId(form.placeId)) { toast.error("Enter a valid Place ID (letters, numbers, - and _)"); return; }
    const c = form.coords ? parseCoordinates(form.coords) : null;
    if (form.coords && !c) { toast.error("Coordinates must look like 17.385, 78.4867"); return; }
    await addRecord({ placeId: form.placeId, label: form.label, branchId: form.branchId, address: form.address, lat: c?.lat ?? null, lng: c?.lng ?? null, mapsUrl: form.mapsUrl, isPrimary: form.isPrimary });
  };

  const doVerify = async (r: PlaceRecord) => {
    setBusy(r.id);
    try { const v = await verify({ data: { businessId, id: r.id } }); toast[v.status === "verified" ? "success" : "error"](v.status === "verified" ? v.note : `Google says: ${v.note}`); await refresh(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  };

  const exportCsv = () => {
    const csv = placesToCsv(records.map((r) => ({ place_id: r.place_id, label: r.label, address: r.address, latitude: r.latitude, longitude: r.longitude, branch: r.branch_name ?? "", verification_status: r.verification_status, public_id: r.public_id ?? "" })));
    downloadRawCsvFile(`place-ids-${businessId}.csv`, csv);
  };

  const onImport = async (file: File) => {
    const { rows, errors } = parsePlaceCsv(await file.text());
    if (rows.length === 0) { toast.error(errors[0] ?? "No valid rows found"); return; }
    try {
      const r = await importFn({ data: { businessId, rows } });
      toast.success(`Imported ${r.added} Place ID(s)${r.skipped.length ? `, skipped ${r.skipped.length}` : ""}`);
      if (errors.length || r.skipped.length) toast.info([...errors, ...r.skipped].slice(0, 5).join("\n"));
      await refresh();
    } catch (e) { toast.error((e as Error).message); }
  };

  const shown = records.filter((r) => !filter || `${r.place_id} ${r.label} ${r.address} ${r.branch_name ?? ""} ${r.public_id ?? ""}`.toLowerCase().includes(filter.toLowerCase()));

  return (
    <div className="space-y-4">
      {can.edit && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-base"><Search className="h-4 w-4" /> Find with Google Places</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row">
                <Select value={mode} onValueChange={(v) => setMode(v as typeof mode)}>
                  <SelectTrigger className="w-full sm:w-44" aria-label="Search by"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="text">Name or address</SelectItem>
                    <SelectItem value="maps_url">Google Maps link</SelectItem>
                    <SelectItem value="coordinates">Coordinates</SelectItem>
                  </SelectContent>
                </Select>
                <Input className="min-w-[140px] flex-1" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === "Enter" && query.trim().length >= 2 && void runSearch()}
                  placeholder={mode === "coordinates" ? "17.385, 78.4867" : mode === "maps_url" ? "https://www.google.com/maps/place/…" : "Business name, full address"} aria-label="Search text" />
                <Button onClick={runSearch} disabled={searching || query.trim().length < 2}>{searching ? "Searching…" : "Search"}</Button>
              </div>
              {note && <p className="text-xs text-muted-foreground">{note}</p>}
              {results && results.length > 0 && (
                <ul className="divide-y divide-border rounded-md border border-border">
                  {results.map((g) => (
                    <li key={g.placeId} className="flex items-start gap-2 p-2 text-sm">
                      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                      <div className="min-w-0 flex-1">
                        <div className="font-medium">{g.name || "Unnamed place"}</div>
                        <div className="text-xs text-muted-foreground">{g.address}</div>
                        <div className="break-all font-mono text-xs">{g.placeId}</div>
                      </div>
                      <Button size="sm" variant="outline" disabled={busy === "add"} onClick={() => addRecord({ placeId: g.placeId, label: g.name, branchId: form.branchId, address: g.address, lat: g.lat, lng: g.lng, mapsUrl: g.mapsUrl.startsWith("https://") ? g.mapsUrl : "", isPrimary: false }, true)}>Save</Button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-muted-foreground">Results come straight from Google. Saved IDs are marked verified only after a Google check succeeds.</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">Enter a Place ID manually</CardTitle></CardHeader>
            <CardContent className="grid gap-2 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2"><Label htmlFor="pid">Place ID</Label><SmartConfigHelper provider="google_places" /></div>
                <Input id="pid" value={form.placeId} onChange={(e) => setForm({ ...form, placeId: e.target.value })} onBlur={(e) => void checkDup(e.target.value.trim())} placeholder="ChIJ…" className="font-mono" />
                {dup && <p className="mt-1 text-xs text-destructive">{dup}</p>}</div>
              <div><Label htmlFor="plabel">Label</Label><Input id="plabel" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} /></div>
              <div><Label>Assign to</Label>
                <Select value={form.branchId} onValueChange={(v) => setForm({ ...form, branchId: v })}>
                  <SelectTrigger aria-label="Assign to"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_BRANCH}>Whole business</SelectItem>
                    {branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
                  </SelectContent>
                </Select></div>
              <div className="sm:col-span-2"><Label htmlFor="paddr">Address</Label><Input id="paddr" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
              <div><Label htmlFor="pcoords">Latitude, longitude</Label><Input id="pcoords" value={form.coords} onChange={(e) => setForm({ ...form, coords: e.target.value })} placeholder="17.385, 78.4867" /></div>
              <div><Label htmlFor="pmaps">Google Maps link</Label><Input id="pmaps" value={form.mapsUrl} onChange={(e) => setForm({ ...form, mapsUrl: e.target.value })} placeholder="https://…" /></div>
              <label className="flex items-center gap-2 text-sm sm:col-span-2"><Checkbox checked={form.isPrimary} onCheckedChange={(v) => setForm({ ...form, isPrimary: v === true })} /> Primary for {form.branchId === NO_BRANCH ? "the business (used for the Google review link)" : "this branch"}</label>
              <div className="sm:col-span-2"><Button onClick={submitManual} disabled={busy === "add"}>Save Place ID</Button></div>
            </CardContent>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader className="flex flex-col gap-2 space-y-0 pb-2 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base">Saved Place IDs ({records.length})</CardTitle>
          <div className="flex flex-wrap gap-2">
            <Input placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} className="h-8 w-40" aria-label="Filter Place IDs" />
            <Button size="sm" variant="outline" onClick={exportCsv} disabled={!records.length}><Download /> Export</Button>
            {can.edit && <Button size="sm" variant="ghost" onClick={() => downloadSampleCsv("placeIds")}><Download /> Sample CSV</Button>}
            {can.edit && <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}><Upload /> Import CSV</Button>}
            <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onImport(f); e.target.value = ""; }} />
            <Button size="sm" variant="ghost" onClick={async () => { try { setHistory({ title: "All Place ID changes", rows: await historyFn({ data: { businessId } }) }); } catch (er) { toast.error((er as Error).message); } }}><History /> History</Button>
          </div>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {shown.length === 0 ? <p className="text-sm text-muted-foreground">No Place IDs saved yet.</p> : (
            <Table>
              <TableHeader><TableRow>
                <TableHead>Place</TableHead><TableHead>Location ID</TableHead><TableHead>Place ID</TableHead><TableHead>Assigned to</TableHead>
                <TableHead>Coordinates</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Actions</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {shown.map((r) => {
                  const maps = r.maps_url || mapsUrlForPlace(r.place_id, r.label);
                  return (
                    <TableRow key={r.id}>
                      <TableCell className="max-w-56"><div className="flex items-center gap-1 font-medium">{r.is_primary && <Star className="h-3.5 w-3.5 fill-current" aria-label="Primary" />}{r.label || "—"}</div><div className="truncate text-xs text-muted-foreground">{r.address}</div></TableCell>
                      <TableCell>{r.public_id ? <RecordIdBadge publicId={r.public_id} showOpen={false} /> : "—"}</TableCell>
                      <TableCell><button type="button" className="inline-flex min-h-7 max-w-44 items-center gap-1 truncate py-1 font-mono text-xs hover:underline" title="Copy Place ID" onClick={() => void copyText(r.place_id, "Place ID copied")}><span className="truncate">{r.place_id}</span><Copy className="h-3 w-3 shrink-0" /></button></TableCell>
                      <TableCell className="text-sm">{r.branch_name ?? "Whole business"}</TableCell>
                      <TableCell className="text-xs">{r.latitude != null && r.longitude != null ? `${r.latitude.toFixed(5)}, ${r.longitude.toFixed(5)}` : "—"}</TableCell>
                      <TableCell><VerificationBadge status={r.verification_status} /><div className="text-[11px] text-muted-foreground">{r.last_verified_at ? fmtDate(r.last_verified_at) : "never checked"}</div></TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          {can.verify && <Button size="icon" variant="ghost" className="h-8 w-8" title="Verify with Google" aria-label="Verify with Google" disabled={busy === r.id} onClick={() => doVerify(r)}><ShieldCheck className="h-4 w-4" /></Button>}
                          <Button size="icon" variant="ghost" className="h-8 w-8" title="Copy Google Maps link" aria-label="Copy Google Maps link" onClick={() => void copyText(maps, "Maps link copied")}><Copy className="h-4 w-4" /></Button>
                          <Button asChild size="icon" variant="ghost" className="h-8 w-8"><a href={maps} target="_blank" rel="noopener noreferrer" title="Open in Google Maps" aria-label="Open in Google Maps"><ExternalLink className="h-4 w-4" /></a></Button>
                          {can.edit && !r.is_primary && <Button size="icon" variant="ghost" className="h-8 w-8" title="Make primary" aria-label="Make primary" onClick={async () => { try { await save({ data: { businessId, id: r.id, branchId: r.branch_id, label: r.label, address: r.address, latitude: r.latitude, longitude: r.longitude, mapsUrl: r.maps_url, isPrimary: true } }); toast.success("Primary Place ID set"); await refresh(); } catch (e) { toast.error((e as Error).message); } }}><Star className="h-4 w-4" /></Button>}
                          <Button size="icon" variant="ghost" className="h-8 w-8" title="History" aria-label="History" onClick={async () => { try { setHistory({ title: r.label || r.place_id, rows: await historyFn({ data: { businessId, recordId: r.id } }) }); } catch (e) { toast.error((e as Error).message); } }}><History className="h-4 w-4" /></Button>
                          {can.edit && <Button size="icon" variant="ghost" className="h-8 w-8" title="Remove" aria-label="Remove" onClick={() => setConfirmDelete(r)}><Trash2 className="h-4 w-4" /></Button>}
                        </div>
                        {r.verification_note && <div className="mt-1 max-w-64 text-right text-[11px] text-muted-foreground">{r.verification_note}</div>}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={!!confirmDelete} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Remove this Place ID?</AlertDialogTitle>
            <AlertDialogDescription>{confirmDelete?.place_id}. Its permanent location ID is retired and never reused. The removal is kept in history.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={async () => { if (!confirmDelete) return; try { await remove({ data: { businessId, id: confirmDelete.id } }); toast.success("Removed"); await refresh(); } catch (e) { toast.error((e as Error).message); } setConfirmDelete(null); }}>Remove</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!history} onOpenChange={(o) => !o && setHistory(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>History · {history?.title}</DialogTitle></DialogHeader>
          <ul className="max-h-96 space-y-2 overflow-y-auto text-sm">
            {(history?.rows ?? []).map((h, i) => (
              <li key={i} className="rounded-md border border-border p-2"><span className="font-medium capitalize">{h.action}</span> · {fmtDate(h.created_at)}
                <div className="break-all font-mono text-xs text-muted-foreground">{h.place_id} · {h.status}</div></li>
            ))}
            {history?.rows.length === 0 && <li className="text-muted-foreground">No changes yet.</li>}
          </ul>
        </DialogContent>
      </Dialog>
    </div>
  );
}
