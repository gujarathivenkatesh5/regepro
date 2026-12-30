import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const uuid = z.string().uuid();

/** Deletes a single notification owned by the authenticated user via service-role after verifying auth. */
export const deleteBellNotification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows, error } = await supabaseAdmin
      .from("notifications")
      .delete()
      .eq("id", data.id)
      .eq("user_id", context.userId)
      .select("id");
    if (error) throw new Error(error.message);
    return { ok: true, deleted: (rows ?? []).length };
  });

/** Clears either read notifications or all notifications owned by the authenticated user. */
export const clearBellNotifications = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ mode: z.enum(["read", "all"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let q = supabaseAdmin
      .from("notifications")
      .delete()
      .eq("user_id", context.userId);
    if (data.mode === "read") {
      q = q.not("read_at", "is", null);
    }
    const { data: rows, error } = await q.select("id");
    if (error) throw new Error(error.message);
    return { ok: true, deleted: (rows ?? []).length };
  });

/** Marks one unread notification (when `id` is provided) or all unread notifications as read. */
export const markBellNotificationsRead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: uuid.optional() }).parse(d ?? {}))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const readAt = new Date().toISOString();
    let q = supabaseAdmin
      .from("notifications")
      .update({ read_at: readAt })
      .eq("user_id", context.userId)
      .is("read_at", null);
    if (data.id) {
      q = q.eq("id", data.id);
    }
    const { data: rows, error } = await q.select("id");
    if (error) throw new Error(error.message);
    return { ok: true, updated: (rows ?? []).length, readAt };
  });
