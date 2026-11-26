import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Copy } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RecordIdBadge, copyText } from "@/components/ids/RecordIdBadge";
import { resolveRecordId, type ResolvedRecord } from "@/lib/quick-nav.functions";
import { ENTITY_TYPES, ENTITY_TYPE_IDS, entityLabel, isValidPublicId, normalisePublicId, type EntityType } from "@/lib/public-ids";
import { BUSINESS_SECTION_IDS, ROUTE_DIRECTORY, absoluteUrl, businessSectionPath, recordPath, type BusinessSection } from "@/lib/route-builder";
import { publicOrigin } from "@/lib/public-origin";

export function IdToolsPanel({ isAdmin }: { isAdmin: boolean }) {
  const resolve = useServerFn(resolveRecordId);
  const qc = useQueryClient();
  const [lookup, setLookup] = useState("");
  const [result, setResult] = useState<ResolvedRecord | null | undefined>(undefined);
  const [type, setType] = useState<EntityType>("business");
  const [id, setId] = useState("");
  const [section, setSection] = useState<BusinessSection | "">("");
  const { data: settings } = useQuery({ queryKey: ["id-settings"], queryFn: async () => (await supabase.from("id_settings").select("default_length").maybeSingle()).data });

  const built = isValidPublicId(id) ? (type === "business" && section ? businessSectionPath(id, section) : recordPath(type, id)) : "";
  const origin = publicOrigin();

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">ID lookup</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); try { setResult(await resolve({ data: { q: lookup } })); } catch (er) { toast.error((er as Error).message); } }}>
              <Input value={lookup} onChange={(e) => setLookup(e.target.value)} placeholder="BUS7K92M8X, BIZ-…, 123456" aria-label="ID to look up" className="font-mono" />
              <Button type="submit" disabled={lookup.trim().length < 4}>Look up</Button>
            </form>
            {result === null && <p className="text-sm text-muted-foreground">No record you can access has this ID.</p>}
            {result && (
              <div className="space-y-2 rounded-md border border-border p-3 text-sm">
                <div className="font-medium">{result.label ?? entityLabel(result.entity_type)}</div>
                <div className="text-muted-foreground">{entityLabel(result.entity_type)}{result.legacy ? " · matched an older ID" : ""}{result.retired ? " · retired" : ""}</div>
                <RecordIdBadge publicId={result.public_id} />
                <div><Button asChild size="sm"><a href={recordPath(result.entity_type as EntityType, result.public_id)}>Open record</a></Button></div>
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">URL builder</CardTitle></CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2">
            <div><Label>Record type</Label>
              <Select value={type} onValueChange={(v) => { setType(v as EntityType); setSection(""); }}>
                <SelectTrigger aria-label="Record type"><SelectValue /></SelectTrigger>
                <SelectContent>{ENTITY_TYPE_IDS.map((t) => <SelectItem key={t} value={t}>{ENTITY_TYPES[t].label} ({ENTITY_TYPES[t].prefix})</SelectItem>)}</SelectContent>
              </Select></div>
            <div><Label htmlFor="ub-id">ID</Label><Input id="ub-id" value={id} onChange={(e) => setId(normalisePublicId(e.target.value))} className="font-mono" placeholder={`${ENTITY_TYPES[type].prefix}…`} /></div>
            {type === "business" && (
              <div className="sm:col-span-2"><Label>Section</Label>
                <Select value={section || "none"} onValueChange={(v) => setSection(v === "none" ? "" : (v as BusinessSection))}>
                  <SelectTrigger aria-label="Section"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="none">Record page</SelectItem>{BUSINESS_SECTION_IDS.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                </Select></div>
            )}
            <div className="sm:col-span-2">
              {id && !isValidPublicId(id) && <p className="text-xs text-destructive">IDs are 8 or 10 characters: a 3-letter prefix plus letters/numbers (no O, 0, I or 1).</p>}
              {id && isValidPublicId(id) && id.slice(0, 3) !== ENTITY_TYPES[type].prefix && <p className="text-xs text-destructive">This ID's prefix doesn't match the chosen record type.</p>}
              {built && (
                <div className="mt-1 flex items-center gap-2 rounded-md bg-muted px-2 py-1">
                  <code className="flex-1 break-all text-xs">{absoluteUrl(origin, built)}</code>
                  <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Copy URL" onClick={() => void copyText(absoluteUrl(origin, built), "URL copied")}><Copy className="h-3.5 w-3.5" /></Button>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {isAdmin && settings && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">ID length for new records</CardTitle></CardHeader>
          <CardContent className="flex flex-wrap items-center gap-3 text-sm">
            <Select value={String(settings.default_length)} onValueChange={async (v) => {
              const { error } = await supabase.from("id_settings").update({ default_length: Number(v), updated_at: new Date().toISOString() }).eq("id", true);
              if (error) toast.error("Couldn't change the setting"); else { toast.success("Saved — existing IDs never change"); void qc.invalidateQueries({ queryKey: ["id-settings"] }); }
            }}>
              <SelectTrigger className="w-40" aria-label="ID length"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="10">10 characters</SelectItem><SelectItem value="8">8 characters</SelectItem></SelectContent>
            </Select>
            <span className="text-muted-foreground">Applies only to records created from now on. Existing IDs are permanent.</span>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Route directory</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader><TableRow><TableHead>Area</TableHead><TableHead>Page</TableHead><TableHead>Address</TableHead></TableRow></TableHeader>
            <TableBody>
              {ROUTE_DIRECTORY.filter((r) => isAdmin || r.area !== "Admin").map((r) => (
                <TableRow key={r.path}>
                  <TableCell className="text-sm text-muted-foreground">{r.area}</TableCell>
                  <TableCell className="text-sm">{r.path.includes("<") ? r.label : <a className="text-primary hover:underline" href={r.path}>{r.label}</a>}</TableCell>
                  <TableCell className="font-mono text-xs">{r.path}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="mt-3 text-xs text-muted-foreground">Record collections: {ENTITY_TYPE_IDS.map((t) => `${ENTITY_TYPES[t].collection} (${ENTITY_TYPES[t].prefix})`).join(", ")}.</p>
        </CardContent>
      </Card>
    </div>
  );
}
