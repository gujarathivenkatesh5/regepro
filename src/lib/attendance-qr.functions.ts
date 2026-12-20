import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { DisplayCode } from "./attendance-qr";

export type AttendanceDisplay = { active: boolean; business: string; location: string | null; terminal: string; timezone: string; server_ms: number; codes?: DisplayCode[] };

/** The attendance screen. No sign-in: the long private key in the link is the terminal's credential, and only
 *  the business name, location and the next few codes are returned. Regenerating the terminal ends old links. */
export const getAttendanceDisplay = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ key: z.string().regex(/^[A-Za-z0-9_-]{30,60}$/) }).parse(d))
  .handler(async ({ data }): Promise<AttendanceDisplay | null> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const result = await supabaseAdmin.rpc("attendance_display", { _key: data.key });
    if (result.error) throw new Error("display_unavailable");
    return (result.data as AttendanceDisplay | null) ?? null;
  });
