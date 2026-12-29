import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { hasPlatformPermOrMaster } from "./admin-perms.server";
import { readAllPages } from "./complete-read";

/** Smart Connect permission authorizes assignment references, not broader business records. */
export const smartConnectReferences = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ businessId: z.string().min(1).max(40).nullable() }).parse(input))
  .handler(async ({ data, context }) => {
    if (!(await hasPlatformPermOrMaster(context, "smart_connect.manage"))) throw new Error("Smart Connect access denied");
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const id = data.businessId;
    if (!id) return { businesses: await readAllPages((from, to) => db.from("businesses").select("id,name").is("deleted_at", null).order("name").order("id").range(from, to)), branches: [], staff: [], landings: [], offers: [] };
    const [branches, staff, landings, offers] = await Promise.all([
      readAllPages((from, to) => db.from("branches").select("id,name").eq("business_id", id).is("deleted_at", null).order("position").order("id").range(from, to)),
      readAllPages((from, to) => db.from("staff_members").select("id,full_name,display_name,appreciation_code").eq("business_id", id).is("deleted_at", null).order("full_name").order("id").range(from, to)),
      readAllPages((from, to) => db.from("landing_pages").select("slug,title,status").eq("business_id", id).is("deleted_at", null).order("title").order("id").range(from, to)),
      readAllPages((from, to) => db.from("promotion_offers").select("code,title,status").eq("business_id", id).is("deleted_at", null).order("title").order("id").range(from, to)),
    ]);
    return { businesses: [], branches, staff, landings, offers };
  });

/** Delete an NFC chip record (and its encoding logs) for Master Admin or Smart Connect managers. */
export const deleteNfcChip = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ chipId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    if (!(await hasPlatformPermOrMaster(context, "smart_connect.manage"))) {
      throw new Error("Smart Connect access denied");
    }
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const { data: existing, error: findErr } = await db
      .from("nfc_chips")
      .select("id, label, chip_uid, status, business_id, smart_code_id")
      .eq("id", data.chipId)
      .maybeSingle();
    if (findErr) throw new Error(findErr.message);
    if (!existing) throw new Error("NFC chip not found.");
    if (existing.status === "locked") {
      throw new Error("Locked NFC chips cannot be deleted.");
    }
    if (existing.smart_code_id != null) {
      throw new Error("Unlink this NFC chip from its smart code before deleting it.");
    }
    const { error: logDelErr } = await db.from("nfc_encoding_logs").delete().eq("chip_id", data.chipId);
    if (logDelErr) throw new Error(`Couldn't remove NFC encoding logs: ${logDelErr.message}`);
    const { error: delErr } = await db.from("nfc_chips").delete().eq("id", data.chipId);
    if (delErr) throw new Error(delErr.message);
    const { error: auditErr } = await db.from("audit_logs").insert({
      actor_id: context.userId,
      business_id: existing.business_id,
      action: "nfc_chip.deleted",
      details: { chip: existing.id, label: existing.label, status: existing.status, chip_uid: existing.chip_uid },
    });
    if (auditErr) {
      console.error("[smart-connect] audit_logs insert failed after deleting chip:", auditErr.message);
      throw new Error(`NFC chip deleted, but audit log failed: ${auditErr.message}`);
    }
    return { ok: true };
  });