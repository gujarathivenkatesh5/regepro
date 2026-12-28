// Master Admin server-side QR, Campaign & Batch deletion/override functions.
// Fixes FK constraint errors (e.g. bulk_qr_recipients_qr_id_fkey) by retiring IDs and clearing
// dependent records atomically inside a transaction with app.master_override enabled.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { chunkIds } from "./chunk";
import type { MasterOutcome, MasterResult } from "./master-qr";
import { getPg, pgConfigured, type PgSql } from "./pg.server";
import { parseAccess } from "./platform-admin";

type AdminCtx = {
  supabase: {
    rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  };
  userId: string;
};

async function requireCallerAccess(ctx: AdminCtx) {
  const [roleRes, accessRes] = await Promise.all([
    ctx.supabase.rpc("has_role", { _user_id: ctx.userId, _role: "admin" }),
    ctx.supabase.rpc("my_platform_access"),
  ]);
  const isRoleAdmin = roleRes.data === true;
  const parsed = parseAccess(accessRes.data);
  return {
    ...parsed,
    master: isRoleAdmin || parsed.master,
  };
}

async function requireMasterAdmin(ctx: AdminCtx) {
  const access = await requireCallerAccess(ctx);
  if (!access.master) throw new Error("Only the Master Admin can perform this action.");
  return access;
}

function assertDbOk(label: string, res: { error?: { message: string } | null }): void {
  if (res.error) throw new Error(`${label}: ${res.error.message}`);
}

const uuid = z.string().uuid();

export const masterQrActionServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        source: z.enum(["bulk", "smart", "review", "bulk_batch", "smart_batch"]),
        ids: z.array(uuid).min(1).max(5000),
        action: z.enum(["unlink", "reassign", "restore", "delete"]),
        reason: z.string().max(300).default(""),
        businessId: z.string().max(40).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<MasterOutcome> => {
    const access = await requireCallerAccess(context as AdminCtx);
    const canOverride = access.master || access.permissions.includes("bulk.activated.override");
    if (!canOverride) throw new Error("You do not have permission for Master Admin QR control.");
    if (data.action === "delete" && !access.master) {
      throw new Error("Only the Master Admin can permanently delete QR records.");
    }

    // Non-delete actions delegate straight to the database RPC with caller's auth session (chunked to avoid oversized payloads).
    if (data.action !== "delete") {
      const results: MasterResult[] = [];
      for (const chunk of chunkIds(data.ids, 200)) {
        const args: Record<string, unknown> = {
          _source: data.source,
          _ids: chunk,
          _action: data.action,
          _reason: data.reason.trim(),
          ...(data.action === "reassign" && data.businessId ? { _business_id: data.businessId } : {}),
        };
        const { data: rpcData, error } = await (context as AdminCtx).supabase.rpc("master_qr_action", args);
        if (error) throw new Error(error.message);
        const o = (rpcData && typeof rpcData === "object" ? rpcData : {}) as Record<string, unknown>;
        const list = Array.isArray(o["results"]) ? (o["results"] as Record<string, unknown>[]) : [];
        for (const r of list) {
          results.push({
            id: String(r["id"] ?? ""),
            label: r["label"] == null ? null : String(r["label"]),
            outcome: r["outcome"] === "processed" || r["outcome"] === "skipped" ? r["outcome"] : "failed",
            reason: String(r["reason"] ?? ""),
            ...(r["warning"] ? { warning: String(r["warning"]) } : {}),
          });
        }
      }
      return {
        processed: results.filter((r) => r.outcome === "processed").length,
        failed: results.filter((r) => r.outcome === "failed").length,
        skipped: results.filter((r) => r.outcome === "skipped").length,
        results,
      };
    }

    const cleanReason = data.reason.trim() || "Deleted by Master Admin";
    const results: MasterResult[] = [];

    if (pgConfigured() && (data.source === "bulk" || data.source === "bulk_batch")) {
      const sql = getPg();
      if (data.source === "bulk") {
        for (const id of data.ids) {
          try {
            const res = await sql.begin(async (tx) => {
              const q = tx as unknown as PgSql;
              await q`SELECT set_config('app.master_override', 'on', true)`;
              const rows = (await q`
                SELECT id, qr_id, business_id
                FROM public.bulk_qr_inventory
                WHERE id = ${id}::uuid
                LIMIT 1
              `) as unknown as Array<{ id: string; qr_id: string; business_id: string | null }>;
              const row = rows[0];
              if (!row) {
                return { id, label: null, outcome: "skipped" as const, reason: "Not found (already deleted)" };
              }
              await q`
                INSERT INTO public.retired_bulk_qr_ids (qr_id, reason, retired_by)
                VALUES (${row.qr_id}, ${cleanReason}, ${context.userId}::uuid)
                ON CONFLICT (qr_id) DO NOTHING
              `;
              await q`DELETE FROM public.bulk_qr_recipients WHERE qr_id = ${row.id}::uuid`;
              await q`DELETE FROM public.bulk_qr_manage_links WHERE inventory_id = ${row.id}::uuid`;
              await q`DELETE FROM public.bulk_qr_requests WHERE inventory_id = ${row.id}::uuid`;
              await q`DELETE FROM public.bulk_qr_inventory WHERE id = ${row.id}::uuid`;
              await q`
                INSERT INTO public.audit_logs (actor_id, business_id, action, details)
                VALUES (
                  ${context.userId}::uuid,
                  ${row.business_id},
                  'master_qr.bulk_deleted',
                  ${JSON.stringify({ inventory_id: row.id, qr_id: row.qr_id, reason: cleanReason, was_linked: Boolean(row.business_id) })}::jsonb
                )
              `;
              return {
                id: row.id,
                label: row.qr_id,
                outcome: "processed" as const,
                reason: "",
                ...(row.business_id ? { warning: "Was linked to a business; ID retired permanently." } : {}),
              };
            });
            results.push(res);
          } catch (err) {
            results.push({
              id,
              label: null,
              outcome: "failed",
              reason: err instanceof Error ? err.message : "Delete failed",
            });
          }
        }
      } else {
        for (const batchId of data.ids) {
          try {
            const res = await deleteBulkBatchTx(sql, batchId, context.userId, cleanReason);
            results.push(res);
          } catch (err) {
            results.push({
              id: batchId,
              label: null,
              outcome: "failed",
              reason: err instanceof Error ? err.message : "Batch delete failed",
            });
          }
        }
      }
      return {
        processed: results.filter((r) => r.outcome === "processed").length,
        failed: results.filter((r) => r.outcome === "failed").length,
        skipped: results.filter((r) => r.outcome === "skipped").length,
        results,
      };
    }

    // Fallback for smart / smart_batch / review (or when direct PG URL is absent):
    // for bulk without PG, clean dependents via supabaseAdmin first, then call master_qr_action.
    if (data.source === "bulk" || data.source === "bulk_batch") {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const targetInvIds: { id: string; qr_id: string }[] = [];
      for (const chunk of chunkIds(data.ids, 40)) {
        const res =
          data.source === "bulk_batch"
            ? await supabaseAdmin.from("bulk_qr_inventory").select("id, qr_id").in("batch_id", chunk)
            : await supabaseAdmin.from("bulk_qr_inventory").select("id, qr_id").in("id", chunk);
        if (res.data?.length) targetInvIds.push(...res.data);
      }
      if (targetInvIds.length > 0) {
        for (const chunk of chunkIds(targetInvIds, 40)) {
          assertDbOk(
            "retire bulk QR IDs",
            await supabaseAdmin
              .from("retired_bulk_qr_ids")
              .upsert(
                chunk.map((r) => ({ qr_id: r.qr_id, reason: cleanReason, retired_by: context.userId })),
                { onConflict: "qr_id", ignoreDuplicates: true },
              ),
          );
          const ids = chunk.map((r) => r.id);
          assertDbOk("delete bulk QR recipients", await supabaseAdmin.from("bulk_qr_recipients").delete().in("qr_id", ids));
          assertDbOk("delete bulk QR manage links", await supabaseAdmin.from("bulk_qr_manage_links").delete().in("inventory_id", ids));
          assertDbOk("delete bulk QR requests", await supabaseAdmin.from("bulk_qr_requests").delete().in("inventory_id", ids));
        }
      }
    }
    const parsedResults: MasterResult[] = [];
    for (const chunk of chunkIds(data.ids, 200)) {
      const { data: rpcData, error } = await (context as AdminCtx).supabase.rpc("master_qr_action", {
        _source: data.source,
        _ids: chunk,
        _action: "delete",
        _reason: cleanReason,
      });
      if (error) throw new Error(error.message);
      const o = (rpcData && typeof rpcData === "object" ? rpcData : {}) as Record<string, unknown>;
      const list = Array.isArray(o["results"]) ? (o["results"] as Record<string, unknown>[]) : [];
      for (const r of list) {
        parsedResults.push({
          id: String(r["id"] ?? ""),
          label: r["label"] == null ? null : String(r["label"]),
          outcome: r["outcome"] === "processed" || r["outcome"] === "skipped" ? r["outcome"] : "failed",
          reason: String(r["reason"] ?? ""),
          ...(r["warning"] ? { warning: String(r["warning"]) } : {}),
        });
      }
    }
    return {
      processed: parsedResults.filter((r) => r.outcome === "processed").length,
      failed: parsedResults.filter((r) => r.outcome === "failed").length,
      skipped: parsedResults.filter((r) => r.outcome === "skipped").length,
      results: parsedResults,
    };
  });

async function deleteBulkBatchTx(sql: PgSql, batchId: string, actorId: string, reason: string): Promise<MasterResult> {
  return sql.begin(async (tx) => {
    const q = tx as unknown as PgSql;
    await q`SELECT set_config('app.master_override', 'on', true)`;
    const batches = (await q`
      SELECT id, name, campaign_id FROM public.bulk_qr_batches WHERE id = ${batchId}::uuid LIMIT 1
    `) as unknown as Array<{ id: string; name: string; campaign_id: string }>;
    const batch = batches[0];
    if (!batch) {
      return { id: batchId, label: null, outcome: "skipped" as const, reason: "Batch not found" };
    }
    const inv = (await q`
      SELECT id, qr_id, business_id FROM public.bulk_qr_inventory WHERE batch_id = ${batchId}::uuid
    `) as unknown as Array<{ id: string; qr_id: string; business_id: string | null }>;
    if (inv.length > 0) {
      const qrIds = inv.map((r) => r.qr_id);
      const invIds = inv.map((r) => r.id);
      await q`
        INSERT INTO public.retired_bulk_qr_ids (qr_id, reason, retired_by)
        SELECT unnest(${qrIds}::text[]), ${reason}, ${actorId}::uuid
        ON CONFLICT (qr_id) DO NOTHING
      `;
      await q`DELETE FROM public.bulk_qr_recipients WHERE qr_id = ANY(${invIds}::uuid[])`;
      await q`DELETE FROM public.bulk_qr_manage_links WHERE inventory_id = ANY(${invIds}::uuid[])`;
      await q`DELETE FROM public.bulk_qr_requests WHERE inventory_id = ANY(${invIds}::uuid[])`;
      await q`DELETE FROM public.bulk_qr_inventory WHERE batch_id = ${batchId}::uuid`;
    }
    await q`UPDATE public.bulk_qr_leads SET batch_id = NULL WHERE batch_id = ${batchId}::uuid`;
    await q`DELETE FROM public.bulk_qr_batches WHERE id = ${batchId}::uuid`;
    await q`
      INSERT INTO public.audit_logs (actor_id, action, details)
      VALUES (
        ${actorId}::uuid,
        'bulk_qr.batch.force_deleted',
        ${JSON.stringify({ batch_id: batchId, batch_name: batch.name, deleted_qrs: inv.length, reason })}::jsonb
      )
    `;
    const linked = inv.filter((r) => Boolean(r.business_id)).length;
    return {
      id: batchId,
      label: batch.name,
      outcome: "processed" as const,
      reason: "",
      ...(linked > 0 ? { warning: `${inv.length} QR(s) retired (${linked} were linked to businesses).` } : {}),
    };
  });
}

export const forceDeleteBulkBatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ id: uuid, reason: z.string().trim().max(300).default("Deleted by Master Admin") }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireMasterAdmin(context as AdminCtx);
    const reason = data.reason || "Deleted by Master Admin";
    if (pgConfigured()) {
      const res = await deleteBulkBatchTx(getPg(), data.id, context.userId, reason);
      if (res.outcome === "failed") throw new Error(res.reason);
      return { ok: true, result: res };
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const inv = (await supabaseAdmin.from("bulk_qr_inventory").select("id, qr_id").eq("batch_id", data.id)).data ?? [];
    if (inv.length > 0) {
      for (const chunk of chunkIds(inv, 40)) {
        assertDbOk(
          "retire bulk QR IDs",
          await supabaseAdmin
            .from("retired_bulk_qr_ids")
            .upsert(
              chunk.map((r) => ({ qr_id: r.qr_id, reason, retired_by: context.userId })),
              { onConflict: "qr_id", ignoreDuplicates: true },
            ),
        );
        const ids = chunk.map((r) => r.id);
        assertDbOk("delete bulk QR recipients", await supabaseAdmin.from("bulk_qr_recipients").delete().in("qr_id", ids));
        assertDbOk("delete bulk QR manage links", await supabaseAdmin.from("bulk_qr_manage_links").delete().in("inventory_id", ids));
        assertDbOk("delete bulk QR requests", await supabaseAdmin.from("bulk_qr_requests").delete().in("inventory_id", ids));
      }
      assertDbOk("delete bulk QR inventory", await supabaseAdmin.from("bulk_qr_inventory").delete().eq("batch_id", data.id));
    }
    assertDbOk("detach bulk QR leads", await supabaseAdmin.from("bulk_qr_leads").update({ batch_id: null }).eq("batch_id", data.id));
    const del = await supabaseAdmin.from("bulk_qr_batches").delete().eq("id", data.id);
    if (del.error) throw new Error(del.error.message);
    await supabaseAdmin.from("audit_logs").insert({
      actor_id: context.userId,
      action: "bulk_qr.batch.force_deleted",
      details: { batch_id: data.id, deleted_qrs: inv.length, reason },
    });
    return { ok: true, result: { id: data.id, label: null, outcome: "processed" as const, reason: "" } };
  });

export const forceDeleteBulkCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ id: uuid, reason: z.string().trim().max(300).default("Deleted by Master Admin") }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireMasterAdmin(context as AdminCtx);
    const reason = data.reason || "Deleted by Master Admin";
    if (pgConfigured()) {
      const sql = getPg();
      const summary = await sql.begin(async (tx) => {
        const q = tx as unknown as PgSql;
        await q`SELECT set_config('app.master_override', 'on', true)`;
        const camps = (await q`
          SELECT id, name FROM public.bulk_qr_campaigns WHERE id = ${data.id}::uuid LIMIT 1
        `) as unknown as Array<{ id: string; name: string }>;
        const camp = camps[0];
        if (!camp) return { deletedBatches: 0, deletedQrs: 0, name: "" };

        const batches = (await q`
          SELECT id FROM public.bulk_qr_batches WHERE campaign_id = ${data.id}::uuid
        `) as unknown as Array<{ id: string }>;
        const batchIds = batches.map((b) => b.id);
        let deletedQrs = 0;

        if (batchIds.length > 0) {
          const inv = (await q`
            SELECT id, qr_id FROM public.bulk_qr_inventory WHERE batch_id = ANY(${batchIds}::uuid[])
          `) as unknown as Array<{ id: string; qr_id: string }>;
          deletedQrs = inv.length;
          if (inv.length > 0) {
            const qrIds = inv.map((r) => r.qr_id);
            const invIds = inv.map((r) => r.id);
            await q`
              INSERT INTO public.retired_bulk_qr_ids (qr_id, reason, retired_by)
              SELECT unnest(${qrIds}::text[]), ${reason}, ${context.userId}::uuid
              ON CONFLICT (qr_id) DO NOTHING
            `;
            await q`DELETE FROM public.bulk_qr_recipients WHERE qr_id = ANY(${invIds}::uuid[])`;
            await q`DELETE FROM public.bulk_qr_manage_links WHERE inventory_id = ANY(${invIds}::uuid[])`;
            await q`DELETE FROM public.bulk_qr_requests WHERE inventory_id = ANY(${invIds}::uuid[])`;
            await q`DELETE FROM public.bulk_qr_inventory WHERE batch_id = ANY(${batchIds}::uuid[])`;
          }
          await q`UPDATE public.bulk_qr_leads SET batch_id = NULL WHERE batch_id = ANY(${batchIds}::uuid[])`;
          await q`DELETE FROM public.bulk_qr_batches WHERE campaign_id = ${data.id}::uuid`;
        }
        await q`UPDATE public.bulk_qr_recipients SET campaign_id = NULL WHERE campaign_id = ${data.id}::uuid`;
        await q`UPDATE public.bulk_qr_leads SET campaign_id = NULL WHERE campaign_id = ${data.id}::uuid`;
        await q`DELETE FROM public.bulk_qr_campaigns WHERE id = ${data.id}::uuid`;
        await q`
          INSERT INTO public.audit_logs (actor_id, action, details)
          VALUES (
            ${context.userId}::uuid,
            'bulk_qr.campaign.force_deleted',
            ${JSON.stringify({ campaign_id: data.id, campaign_name: camp.name, deleted_batches: batchIds.length, deleted_qrs: deletedQrs, reason })}::jsonb
          )
        `;
        return { deletedBatches: batchIds.length, deletedQrs, name: camp.name };
      });
      return { ok: true, ...summary };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const batches = (await supabaseAdmin.from("bulk_qr_batches").select("id").eq("campaign_id", data.id)).data ?? [];
    const batchIds = batches.map((b) => b.id);
    let deletedQrs = 0;
    if (batchIds.length > 0) {
      const inv: { id: string; qr_id: string }[] = [];
      for (const bChunk of chunkIds(batchIds, 40)) {
        const res = await supabaseAdmin.from("bulk_qr_inventory").select("id, qr_id").in("batch_id", bChunk);
        if (res.data?.length) inv.push(...res.data);
      }
      deletedQrs = inv.length;
      if (inv.length > 0) {
        for (const chunk of chunkIds(inv, 40)) {
          assertDbOk(
            "retire bulk QR IDs",
            await supabaseAdmin
              .from("retired_bulk_qr_ids")
              .upsert(
                chunk.map((r) => ({ qr_id: r.qr_id, reason, retired_by: context.userId })),
                { onConflict: "qr_id", ignoreDuplicates: true },
              ),
          );
          const invIds = chunk.map((r) => r.id);
          assertDbOk("delete bulk QR recipients", await supabaseAdmin.from("bulk_qr_recipients").delete().in("qr_id", invIds));
          assertDbOk("delete bulk QR manage links", await supabaseAdmin.from("bulk_qr_manage_links").delete().in("inventory_id", invIds));
          assertDbOk("delete bulk QR requests", await supabaseAdmin.from("bulk_qr_requests").delete().in("inventory_id", invIds));
        }
        for (const bChunk of chunkIds(batchIds, 40)) {
          assertDbOk("delete bulk QR inventory", await supabaseAdmin.from("bulk_qr_inventory").delete().in("batch_id", bChunk));
        }
      }
      for (const bChunk of chunkIds(batchIds, 40)) {
        assertDbOk("detach bulk QR leads", await supabaseAdmin.from("bulk_qr_leads").update({ batch_id: null }).in("batch_id", bChunk));
      }
      assertDbOk("delete bulk QR batches", await supabaseAdmin.from("bulk_qr_batches").delete().eq("campaign_id", data.id));
    }
    assertDbOk("detach campaign recipients", await supabaseAdmin.from("bulk_qr_recipients").update({ campaign_id: null }).eq("campaign_id", data.id));
    assertDbOk("detach campaign leads", await supabaseAdmin.from("bulk_qr_leads").update({ campaign_id: null }).eq("campaign_id", data.id));
    const del = await supabaseAdmin.from("bulk_qr_campaigns").delete().eq("id", data.id);
    if (del.error) throw new Error(del.error.message);
    await supabaseAdmin.from("audit_logs").insert({
      actor_id: context.userId,
      action: "bulk_qr.campaign.force_deleted",
      details: { campaign_id: data.id, deleted_batches: batchIds.length, deleted_qrs: deletedQrs, reason },
    });
    return { ok: true, deletedBatches: batchIds.length, deletedQrs, name: "" };
  });
