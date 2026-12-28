import { BUSINESS_ID_RE } from "@/lib/business-id";
// Place ID Manager. Ordinary saves go through the caller's session (RLS + has_feature switches).
// Google lookups and verification run server-side with a saved Places key; "verified" is written only
// after Google's Place Details confirms the ID.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isMasterAdmin } from "./admin-perms.server";
import { isPlausiblePlaceId, parseCoordinates, parseMapsUrl } from "./place-ids";

const bizId = z.string().regex(BUSINESS_ID_RE);
type Rpc = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> };

async function need(context: { supabase: unknown; userId: string }, businessId: string, key: string, msg: string) {
  if (await isMasterAdmin(context)) return;
  const sb = context.supabase as Rpc;
  const [{ data: manage }, { data: allowed }] = await Promise.all([
    sb.rpc("can_manage_business", { _business_id: businessId }),
    sb.rpc("has_feature", { _business_id: businessId, _key: key }),
  ]);
  if (manage !== true || allowed !== true) throw new Error(msg);
}

async function placeDb(context: { supabase: import("@supabase/supabase-js").SupabaseClient<import("@/integrations/supabase/types").Database>; userId: string }) {
  const master = await isMasterAdmin(context);
  if (!master) return { sb: context.supabase, master: false as const };
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return { sb: supabaseAdmin, master: true as const };
}

export type PlaceRecord = {
  id: string; business_id: string; branch_id: string | null; place_id: string; label: string; address: string; latitude: number | null; longitude: number | null;
  maps_url: string; verification_status: string; last_verified_at: string | null; verification_note: string; credential_id: string | null; is_primary: boolean;
  created_at: string; updated_at: string; public_id: string | null; branch_name: string | null;
};

export const listPlaceIds = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, master } = await placeDb(context);
    const [{ data: rows, error }, { data: branches }, permsRes] = await Promise.all([
      sb.from("place_id_records").select("*").eq("business_id", data.businessId).order("is_primary", { ascending: false }).order("created_at"),
      sb.from("branches").select("id, name").eq("business_id", data.businessId).is("deleted_at", null).order("name"),
      master ? Promise.resolve({ data: {} }) : context.supabase.rpc("business_permissions", { _business_id: data.businessId }),
    ]);
    if (error) throw new Error("Could not load Place IDs");
    const ids = (rows ?? []).map((r) => r.id);
    const pmap = new Map<string, string>();
    if (ids.length) {
      const { chunkIds } = await import("./chunk");
      for (const chunk of chunkIds(ids, 40)) {
        const { data: pids } = await sb.from("entity_ids").select("public_id, entity_key").eq("entity_type", "location").in("entity_key", chunk);
        for (const p of pids ?? []) pmap.set(p.entity_key, p.public_id);
      }
    }
    const bmap = new Map((branches ?? []).map((b) => [b.id, b.name]));
    const p = (permsRes.data ?? {}) as Record<string, boolean>;
    return {
      records: (rows ?? []).map((r) => ({ ...r, public_id: pmap.get(r.id) ?? null, branch_name: r.branch_id ? (bmap.get(r.branch_id) ?? null) : null })) as PlaceRecord[],
      branches: (branches ?? []) as { id: string; name: string }[],
      can: master ? { view: true, edit: true, verify: true } : { view: p["place_ids_view"] !== false, edit: p["place_ids_edit"] !== false, verify: p["place_ids_verify"] !== false },
    };
  });

const fields = z.object({
  branchId: z.string().uuid().nullable().default(null),
  label: z.string().trim().max(160).default(""),
  address: z.string().trim().max(400).default(""),
  latitude: z.number().min(-90).max(90).nullable().default(null),
  longitude: z.number().min(-180).max(180).nullable().default(null),
  mapsUrl: z.string().trim().max(500).refine((v) => v === "" || /^https:\/\//.test(v), "Maps link must start with https://").default(""),
  isPrimary: z.boolean().default(false),
});

export const savePlaceId = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => fields.extend({ businessId: bizId, id: z.string().uuid().optional(), placeId: z.string().trim().refine(isPlausiblePlaceId, "That doesn't look like a Google Place ID").optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb } = await placeDb(context);
    const row = { branch_id: data.branchId, label: data.label, address: data.address, latitude: data.latitude, longitude: data.longitude, maps_url: data.mapsUrl, is_primary: data.isPrimary };
    if (data.id) {
      const { error } = await sb.from("place_id_records").update(row).eq("id", data.id).eq("business_id", data.businessId);
      if (error) throw new Error(error.message.includes("row-level") ? "You don't have permission to edit Place IDs" : "Could not save");
      return { id: data.id };
    }
    if (!data.placeId) throw new Error("Enter a Place ID");
    const { data: created, error } = await sb.from("place_id_records").insert({ ...row, business_id: data.businessId, place_id: data.placeId }).select("id").single();
    if (error) {
      if (error.code === "23505") throw new Error("This Place ID is already saved for this business/branch");
      throw new Error(error.message.includes("row-level") ? "You don't have permission to add Place IDs" : "Could not save");
    }
    return { id: created.id };
  });

export const deletePlaceId = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb } = await placeDb(context);
    const { error, count } = await sb.from("place_id_records").delete({ count: "exact" }).eq("id", data.id).eq("business_id", data.businessId);
    if (error || !count) throw new Error("Could not remove (check your permission)");
    return { ok: true };
  });

export const placeIdUsage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, placeId: z.string().trim().refine(isPlausiblePlaceId) }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb } = await placeDb(context);
    const { data: r, error } = await sb.rpc("place_id_usage", { _business_id: data.businessId, _place_id: data.placeId });
    if (error) throw new Error("Could not check duplicates");
    return r as { same_business: number; other_businesses: number };
  });

export const importPlaceIds = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    businessId: bizId,
    rows: z.array(z.object({ place_id: z.string().refine(isPlausiblePlaceId), label: z.string().max(160), address: z.string().max(400), latitude: z.number().nullable(), longitude: z.number().nullable(), branch: z.string().max(120) })).max(5000),
  }).parse(d))
  .handler(async ({ data, context }) => {
    await need(context, data.businessId, "place_ids_edit", "You don't have permission to import Place IDs");
    const { sb } = await placeDb(context);
    const { data: branches } = await sb.from("branches").select("id, name").eq("business_id", data.businessId).is("deleted_at", null);
    const byName = new Map((branches ?? []).map((b) => [b.name.trim().toLowerCase(), b.id]));
    let added = 0; const skipped: string[] = [];
    for (const r of data.rows) {
      const branchId = r.branch ? (byName.get(r.branch.trim().toLowerCase()) ?? null) : null;
      if (r.branch && !branchId) { skipped.push(`${r.place_id.slice(0, 20)}… (branch "${r.branch}" not found)`); continue; }
      const { error } = await sb.from("place_id_records").insert({ business_id: data.businessId, branch_id: branchId, place_id: r.place_id, label: r.label, address: r.address, latitude: r.latitude, longitude: r.longitude });
      if (error) skipped.push(`${r.place_id.slice(0, 20)}… (${error.code === "23505" ? "already saved" : "not saved"})`); else added++;
    }
    return { added, skipped };
  });

export type PlaceHistoryRow = { id: number; record_id: string; action: string; place_id: string; status: string; label: string; created_at: string };
export const placeIdHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, recordId: z.string().uuid().optional() }).parse(d))
  .handler(async ({ data, context }): Promise<PlaceHistoryRow[]> => {
    const { sb } = await placeDb(context);
    let q = sb.from("place_id_history").select("id, record_id, action, before, after, created_at").eq("business_id", data.businessId).order("created_at", { ascending: false }).limit(100);
    if (data.recordId) q = q.eq("record_id", data.recordId);
    const { data: rows, error } = await q;
    if (error) throw new Error("Could not load history");
    return (rows ?? []).map((r) => {
      const snap = ((r.after ?? r.before) ?? {}) as Record<string, unknown>;
      return { id: r.id, record_id: r.record_id, action: r.action, place_id: String(snap["place_id"] ?? ""), status: String(snap["verification_status"] ?? ""), label: String(snap["label"] ?? ""), created_at: r.created_at };
    });
  });

/** Google lookup by name/address, Maps link or coordinates — needs a saved Google Places key. */
export const searchGooglePlaces = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, mode: z.enum(["text", "maps_url", "coordinates"]), query: z.string().trim().min(2).max(500) }).parse(d))
  .handler(async ({ data, context }) => {
    await need(context, data.businessId, "place_ids_edit", "You don't have permission to look up Place IDs");
    const { pickPlacesCredential, placesTextSearch, placesNearby, placeDetails, recordUse } = await import("./integration-credentials.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const cred = await pickPlacesCredential(supabaseAdmin, data.businessId);
    if (!cred) return { configured: false as const, results: [], note: "No Google Places API key is saved for this business, its agency or the platform. Add one under API credentials, or enter the Place ID manually." };
    try {
      let results;
      if (data.mode === "coordinates") {
        const c = parseCoordinates(data.query);
        if (!c) throw new Error("Enter coordinates as latitude, longitude (e.g. 17.385, 78.4867)");
        results = await placesNearby(cred.key, c.lat, c.lng);
      } else if (data.mode === "maps_url") {
        const info = parseMapsUrl(data.query);
        if (!info) throw new Error("That isn't a Google Maps link");
        if (info.placeId) { const d = await placeDetails(cred.key, info.placeId); results = "place" in d ? [d.place] : []; }
        else if (info.coords) results = await placesNearby(cred.key, info.coords.lat, info.coords.lng);
        else if (info.query) results = await placesTextSearch(cred.key, info.query);
        else throw new Error("This link has no place, coordinates or search text. Short links (maps.app.goo.gl) must be opened first and the full address copied.");
      } else results = await placesTextSearch(cred.key, data.query);
      await recordUse(supabaseAdmin, cred.id, true);
      return { configured: true as const, results, note: results.length ? "" : "Google found no matching places", source: cred.scope };
    } catch (e) {
      const msg = (e as Error).message;
      if (!/^Enter coordinates|^That isn't|^This link/.test(msg)) await recordUse(supabaseAdmin, cred.id, false, msg);
      throw new Error(msg.slice(0, 300));
    }
  });

/** Checks one saved Place ID with Google Place Details and records the real outcome. */
export const verifyPlaceId = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await need(context, data.businessId, "place_ids_verify", "You don't have permission to verify Place IDs");
    const { sb } = await placeDb(context);
    const { data: rec } = await sb.from("place_id_records").select("id, place_id, address, latitude, longitude, maps_url, label").eq("id", data.id).eq("business_id", data.businessId).maybeSingle();
    if (!rec) throw new Error("Place ID not found");
    const { pickPlacesCredential, placeDetails, recordUse } = await import("./integration-credentials.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const cred = await pickPlacesCredential(supabaseAdmin, data.businessId);
    if (!cred) throw new Error("No Google Places API key is saved, so this Place ID can't be verified yet. It stays Unverified.");
    let outcome;
    try { outcome = await placeDetails(cred.key, rec.place_id); }
    catch (e) { await recordUse(supabaseAdmin, cred.id, false, (e as Error).message); throw new Error(`Google check failed: ${(e as Error).message.slice(0, 200)}. Status unchanged.`); }
    await recordUse(supabaseAdmin, cred.id, true);
    const now = new Date().toISOString();
    if ("notFound" in outcome) {
      const upd = await supabaseAdmin.from("place_id_records").update({ verification_status: "failed", last_verified_at: now, verification_note: outcome.notFound.slice(0, 300), credential_id: cred.id }).eq("id", rec.id);
      if (upd.error) throw new Error("Couldn't save the Place ID verification result. Please try again.");
      return { status: "failed" as const, note: outcome.notFound };
    }
    const p = outcome.place;
    const note = p.placeId !== rec.place_id ? `Google returned a newer ID (${p.placeId}); update it if needed.` : `Confirmed: ${p.name}`;
    const upd = await supabaseAdmin.from("place_id_records").update({
      verification_status: "verified", last_verified_at: now, verification_note: note.slice(0, 300), credential_id: cred.id,
      address: rec.address || p.address.slice(0, 400), label: rec.label || p.name.slice(0, 160),
      latitude: rec.latitude ?? p.lat, longitude: rec.longitude ?? p.lng, maps_url: rec.maps_url || (p.mapsUrl.startsWith("https://") ? p.mapsUrl.slice(0, 500) : ""),
    }).eq("id", rec.id);
    if (upd.error) throw new Error("Couldn't save the Place ID verification result. Please try again.");
    return { status: "verified" as const, note };
  });
