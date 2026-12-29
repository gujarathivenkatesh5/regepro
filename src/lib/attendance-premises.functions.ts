import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { callerCoordsSchema } from "./premises-geofence";
import { requireCallerWithinBusinessPremises } from "./premises-geofence.server";

/**
 * Hard-enforced staff attendance punch / dynamic QR scan.
 * Always verifies staff membership + non-View-As + caller GPS strictly against the
 * Business Setup Location premises (`businesses.latitude` & `businesses.longitude`) ONLY.
 */
export const recordPremisesAttendance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        staffId: z.string().uuid(),
        action: z.enum(["in", "out"]),
        mode: z.enum(["punch", "qr"]).default("punch"),
        qrToken: z.string().max(120).optional(),
        coords: callerCoordsSchema,
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: staff, error: staffErr } = await supabaseAdmin
      .from("staff_members")
      .select("id, business_id, user_id, status, deleted_at")
      .eq("id", data.staffId)
      .maybeSingle();
    if (staffErr) {
      throw new Error(`Could not verify staff record: ${staffErr.message}`);
    }
    if (!staff || staff.deleted_at != null || staff.status !== "active") {
      throw new Error("Your staff profile is not active for this business.");
    }
    if (staff.user_id !== context.userId) {
      throw new Error("You can only record attendance for your own staff profile.");
    }

    const viewAsRes = await context.supabase.rpc("view_as_active_for", {
      _business_id: staff.business_id,
    });
    if (!viewAsRes.error && viewAsRes.data === true) {
      throw new Error("Exit View-As before recording attendance.");
    }

    const check = await requireCallerWithinBusinessPremises({
      businessId: staff.business_id,
      feature: "attendance",
      coords: data.coords,
      maxAccuracyMeters: 250,
    });

    if (data.mode === "qr") {
      const token = (data.qrToken ?? "").trim();
      if (!token) throw new Error("Scan a valid live attendance QR code first.");
      const { data: qrRes, error: qrErr } = await context.supabase.rpc("attendance_qr_scan", {
        _staff_id: data.staffId,
        _token: token,
        _action: data.action,
        _lat: data.coords.lat,
        _lng: data.coords.lng,
        _accuracy: Math.round(data.coords.accuracy ?? 0),
      });
      if (qrErr) throw new Error(qrErr.message);
      const out = (qrRes ?? { ok: false }) as {
        ok: boolean;
        reason?: string;
        flags?: string[];
        location?: string | null;
      };
      return {
        ...out,
        distanceMeters: check.distanceMeters,
        radiusMeters: check.radiusMeters,
      };
    }

    const rpcName = data.action === "in" ? "staff_check_in" : "staff_check_out";
    const { data: rec, error: rpcErr } = await context.supabase.rpc(rpcName, {
      _staff_id: data.staffId,
      _lat: data.coords.lat,
      _lng: data.coords.lng,
      _accuracy: Math.round(data.coords.accuracy ?? 0),
    });
    if (rpcErr) throw new Error(rpcErr.message);
    const flags = ((rec as { flags?: string[] } | null)?.flags ?? []).filter(Boolean);
    return {
      ok: true as const,
      flags,
      distanceMeters: check.distanceMeters,
      radiusMeters: check.radiusMeters,
    };
  });
