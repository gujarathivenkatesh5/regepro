// Universal ID lookup, permission-aware search and record detail. Everything runs as the caller
// (resolve_entity_id / search_records hide records the caller may not see, without revealing they exist).
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type ResolvedRecord = {
  public_id: string; entity_type: string; entity_key: string; business_id: string | null; group_id: string | null;
  legacy: boolean; retired: boolean; label: string | null; created_at: string;
};
export type SearchHit = { entity_type: string; public_id: string; label: string; sublabel: string; business_id: string | null };

export const resolveRecordId = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ q: z.string().max(40) }).parse(d))
  .handler(async ({ data, context }): Promise<ResolvedRecord | null> => {
    const { data: r, error } = await context.supabase.rpc("resolve_entity_id", { _q: data.q });
    if (error) throw new Error("Lookup failed");
    return (r as ResolvedRecord | null) ?? null;
  });

export const searchRecords = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ q: z.string().trim().max(120) }).parse(d))
  .handler(async ({ data, context }): Promise<{ exact: ResolvedRecord | null; hits: SearchHit[] }> => {
    if (data.q.length < 2) return { exact: null, hits: [] };
    const [exact, hits] = await Promise.all([
      data.q.length <= 40 ? context.supabase.rpc("resolve_entity_id", { _q: data.q }) : Promise.resolve({ data: null, error: null }),
      context.supabase.rpc("search_records", { _q: data.q, _limit: 20 }),
    ]);
    if (hits.error) throw new Error("Search failed");
    return { exact: (exact.data as ResolvedRecord | null) ?? null, hits: (hits.data ?? []) as SearchHit[] };
  });

export type RecordDetail = {
  record: ResolvedRecord;
  parent: { public_id: string; entity_type: string; label: string | null } | null;
  related: { entity_type: string; count: number }[];
  linkedBusinesses: { public_id: string; label: string | null }[];
  places: { public_id: string | null; place_id: string; label: string; verification_status: string }[];
  owners: string[];
  history: { at: string; action: string; detail: string }[];
  historyNote: string;
};

export const getRecordDetail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().max(40) }).parse(d))
  .handler(async ({ data, context }): Promise<RecordDetail | null> => {
    const sb = context.supabase;
    const { data: raw, error } = await sb.rpc("resolve_entity_id", { _q: data.id });
    if (error) throw new Error("Lookup failed");
    const record = raw as ResolvedRecord | null;
    if (!record) return null;
    const out: RecordDetail = { record, parent: null, related: [], linkedBusinesses: [], places: [], owners: [], history: [], historyNote: "" };
    const t = record.entity_type;

    if (record.business_id && t !== "business") {
      const { data: p } = await sb.rpc("resolve_entity_id", { _q: record.business_id });
      const parent = p as ResolvedRecord | null;
      if (parent) out.parent = { public_id: parent.public_id, entity_type: parent.entity_type, label: parent.label };
    }

    if (t === "business") {
      const bid = record.entity_key;
      const [{ data: ents }, { data: places }, { data: owners }, { data: links }] = await Promise.all([
        sb.from("entity_ids").select("entity_type").eq("business_id", bid).neq("entity_type", "business").limit(5000),
        sb.from("place_id_records").select("id, place_id, label, verification_status").eq("business_id", bid).limit(20),
        sb.from("business_owners").select("email").eq("business_id", bid).limit(10),
        sb.from("business_group_members").select("group_id").eq("business_id", bid).eq("status", "active"),
      ]);
      const counts = new Map<string, number>();
      for (const e of ents ?? []) counts.set(e.entity_type, (counts.get(e.entity_type) ?? 0) + 1);
      out.related = [...counts.entries()].map(([entity_type, count]) => ({ entity_type, count })).sort((a, b) => b.count - a.count);
      const pids = (places ?? []).map((p) => p.id);
      const { data: pe } = pids.length ? await sb.from("entity_ids").select("public_id, entity_key").eq("entity_type", "location").in("entity_key", pids) : { data: [] };
      const pm = new Map((pe ?? []).map((x) => [x.entity_key, x.public_id]));
      out.places = (places ?? []).map((p) => ({ public_id: pm.get(p.id) ?? null, place_id: p.place_id, label: p.label, verification_status: p.verification_status }));
      out.owners = (owners ?? []).map((o) => o.email).filter(Boolean);
      const gids = (links ?? []).map((l) => l.group_id);
      if (gids.length && !out.parent) {
        const { data: g } = await sb.from("entity_ids").select("public_id, entity_type, entity_key").in("entity_key", gids).in("entity_type", ["agency", "enterprise", "group"]).limit(1);
        const first = g?.[0];
        if (first) { const { data: gl } = await sb.rpc("resolve_entity_id", { _q: first.public_id }); const r = gl as ResolvedRecord | null; if (r) out.parent = { public_id: r.public_id, entity_type: r.entity_type, label: r.label }; }
      }
      const { data: audit, error: aerr } = await sb.from("audit_logs").select("created_at, action, details").eq("business_id", bid).order("created_at", { ascending: false }).limit(25);
      if (!aerr && audit?.length) out.history = audit.map((a) => ({ at: a.created_at, action: a.action, detail: a.details ? JSON.stringify(a.details).slice(0, 160) : "" }));
      else out.historyNote = "Business activity history is visible to platform admins in the Activity log.";
    } else if (t === "agency" || t === "enterprise" || t === "group") {
      const { data: members } = await sb.from("business_group_members").select("business_id").eq("group_id", record.group_id ?? record.entity_key).eq("status", "active").limit(200);
      const bids = (members ?? []).map((m) => m.business_id);
      if (bids.length) {
        const { chunkIds } = await import("./chunk");
        const nm = new Map<string, string>();
        const beRows: { public_id: string; entity_key: string }[] = [];
        for (const chunk of chunkIds(bids, 40)) {
          const [beRes, namesRes] = await Promise.all([
            sb.from("entity_ids").select("public_id, entity_key").eq("entity_type", "business").in("entity_key", chunk),
            sb.from("businesses").select("id, name").in("id", chunk),
          ]);
          for (const b of namesRes.data ?? []) nm.set(b.id, b.name);
          beRows.push(...(beRes.data ?? []));
        }
        out.linkedBusinesses = beRows.map((b) => ({ public_id: b.public_id, label: nm.get(b.entity_key) ?? null }));
      }
      out.historyNote = "Organization changes are recorded in the platform Activity log.";
    } else if (t === "location") {
      const { data: h } = await sb.from("place_id_history").select("created_at, action, after").eq("record_id", record.entity_key).order("created_at", { ascending: false }).limit(25);
      out.history = (h ?? []).map((x) => ({ at: x.created_at, action: x.action, detail: x.after ? `status: ${(x.after as Record<string, unknown>)["verification_status"] ?? ""}` : "" }));
    } else if (t === "api_config") {
      const { data: h } = await sb.from("integration_credential_events").select("created_at, action, detail").eq("credential_id", record.entity_key).order("created_at", { ascending: false }).limit(25);
      out.history = (h ?? []).map((x) => ({ at: x.created_at, action: x.action, detail: JSON.stringify(x.detail ?? {}).slice(0, 160) }));
    } else {
      out.historyNote = "Changes to this record are shown on its working screen.";
    }
    return out;
  });
