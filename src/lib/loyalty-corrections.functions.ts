import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
const common = { reason: z.string().trim().min(3).max(300), requestId: z.string().uuid() };
export const correctStampCard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ ...common, code: z.string().trim().regex(/^[A-Za-z0-9]{6,12}$/), stamps: z.number().int().min(-50).max(50), rewards: z.number().int().min(-10).max(10) }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: result, error } = await context.supabase.rpc("owner_correct_stamp", { _code: data.code, _stamps: data.stamps, _rewards: data.rewards, _reason: data.reason, _request_id: data.requestId });
    if (error) throw new Error(error.message);
    return result;
  });
export const correctPoints = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ ...common, businessId: z.string().min(1).max(40), customerId: z.string().uuid(), points: z.number().int().refine((n) => n !== 0) }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: result, error } = await context.supabase.rpc("owner_correct_points", { _business_id: data.businessId, _customer_id: data.customerId, _points: data.points, _reason: data.reason, _request_id: data.requestId });
    if (error) throw new Error(error.message);
    return result;
  });
