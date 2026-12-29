import { BUSINESS_ID_RE } from "@/lib/business-id";
// Google Business Profile management for a linked business: read profile, completeness, performance and
// search keywords; edits are checked with validateOnly first and applied only when the owner confirms.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requirePermission } from "./perm.server";
import { daysToPeriods, profileCompleteness, type DayHours, type GLocation } from "./gbp-rules";

const businessId = z.string().regex(BUSINESS_ID_RE);
const READ_MASK =
  "name,title,phoneNumbers,categories,websiteUri,regularHours,specialHours,profile,storefrontAddress,serviceArea,metadata";

/** The business's own Google connection; null state when the owner hasn't connected or picked a location. */
async function ownerAccess(id: string) {
  const { ownerGoogle, OwnerGoogleUnavailable } = await import("./social/owner-google.server");
  try {
    return { g: await ownerGoogle(id), state: "ok" as const };
  } catch (e) {
    if (e instanceof OwnerGoogleUnavailable) {
      const state =
        e.reason === "not_configured"
          ? ("not_configured" as const)
          : e.reason === "expired"
            ? ("expired" as const)
            : ("not_connected" as const);
      return { g: null, state, message: e.message };
    }
    throw e;
  }
}
async function requireLocation(id: string) {
  const a = await ownerAccess(id);
  if (!a.g) throw new Error(a.message ?? "Connect your own Google account first.");
  if (!a.g.location)
    throw new Error(
      "Choose your Google location under Integrations & Social Media → Connected accounts first.",
    );
  return { g: a.g, ref: a.g.location };
}

export const getGbpProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { businessId: string }) => z.object({ businessId }).parse(d))
  .handler(async ({ data, context }) => {
    await requirePermission(context.supabase, data.businessId, "seo.view", context.userId);
    const access = await ownerAccess(data.businessId);
    if (!access.g) {
      return {
        state:
          access.state === "not_configured"
            ? ("not_configured" as const)
            : access.state === "expired"
              ? ("expired" as const)
              : ("not_connected" as const),
        message: access.message,
      };
    }
    if (!access.g.location) return { state: "not_linked" as const };
    const ref = access.g.location;
    const gbpFetch = access.g.fetch;
    const loc = await gbpFetch<GLocation>(
      `/business_information/v1/${ref.location}?readMask=${READ_MASK}`,
    );
    let voice: { hasVoiceOfMerchant?: boolean } = {};
    try {
      voice = await gbpFetch(`/verifications/v1/${ref.location}/VoiceOfMerchantState`);
    } catch {
      /* optional */
    }
    const merged: GLocation = {
      ...loc,
      metadata: { ...loc.metadata, hasVoiceOfMerchant: !!voice.hasVoiceOfMerchant },
    };
    return { state: "ok" as const, location: merged, completeness: profileCompleteness(merged) };
  });

export const getGbpPerformance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { businessId: string; days: number }) =>
    z.object({ businessId, days: z.number().int().min(7).max(180) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requirePermission(context.supabase, data.businessId, "seo.view", context.userId);
    const { g, ref } = await requireLocation(data.businessId);
    const gbpFetch = g.fetch;
    const end = new Date(Date.now() - 3 * 86_400_000);
    const start = new Date(end.getTime() - data.days * 86_400_000);
    const d = (x: Date, p: string) =>
      `${p}.year=${x.getUTCFullYear()}&${p}.month=${x.getUTCMonth() + 1}&${p}.day=${x.getUTCDate()}`;
    const metrics = [
      "BUSINESS_IMPRESSIONS_DESKTOP_MAPS",
      "BUSINESS_IMPRESSIONS_DESKTOP_SEARCH",
      "BUSINESS_IMPRESSIONS_MOBILE_MAPS",
      "BUSINESS_IMPRESSIONS_MOBILE_SEARCH",
      "CALL_CLICKS",
      "WEBSITE_CLICKS",
      "BUSINESS_DIRECTION_REQUESTS",
      "BUSINESS_BOOKINGS",
    ];
    const qs = `${metrics.map((m) => `dailyMetrics=${m}`).join("&")}&${d(start, "dailyRange.startDate")}&${d(end, "dailyRange.endDate")}`;
    type Series = {
      multiDailyMetricTimeSeries?: {
        dailyMetricTimeSeries?: {
          dailyMetric: string;
          timeSeries?: { datedValues?: { value?: string }[] };
        }[];
      }[];
    };
    const r = await gbpFetch<Series>(
      `/performance/v1/${ref.location}:fetchMultiDailyMetricsTimeSeries?${qs}`,
    );
    const totals: Record<string, number> = {};
    for (const group of r.multiDailyMetricTimeSeries ?? [])
      for (const s of group.dailyMetricTimeSeries ?? [])
        totals[s.dailyMetric] = (s.timeSeries?.datedValues ?? []).reduce(
          (a, v) => a + Number(v.value ?? 0),
          0,
        );
    const keywords: { keyword: string; value: number }[] = [];
    try {
      const m0 = new Date(end.getTime() - data.days * 86_400_000);
      type Kw = {
        searchKeywordsCounts?: {
          searchKeyword: string;
          insightsValue?: { value?: string; threshold?: string };
        }[];
        nextPageToken?: string;
      };
      let kwPage = "";
      for (let i = 0; i < 10; i++) {
        const kw = await gbpFetch<Kw>(
          `/performance/v1/${ref.location}/searchkeywords/impressions/monthly?monthlyRange.startMonth.year=${m0.getUTCFullYear()}&monthlyRange.startMonth.month=${m0.getUTCMonth() + 1}&monthlyRange.endMonth.year=${end.getUTCFullYear()}&monthlyRange.endMonth.month=${end.getUTCMonth() + 1}&pageSize=100${kwPage ? `&pageToken=${encodeURIComponent(kwPage)}` : ""}`,
        );
        for (const k of kw.searchKeywordsCounts ?? []) {
          keywords.push({
            keyword: k.searchKeyword,
            value: Number(k.insightsValue?.value ?? k.insightsValue?.threshold ?? 0),
          });
        }
        kwPage = kw.nextPageToken ?? "";
        if (!kwPage) break;
      }
    } catch {
      /* keywords are optional */
    }
    return {
      from: start.toISOString().slice(0, 10),
      to: end.toISOString().slice(0, 10),
      totals,
      keywords,
    };
  });

const patchSchema = z.object({
  businessId,
  confirm: z.boolean(),
  description: z.string().max(750).optional(),
  phone: z.string().max(30).optional(),
  website: z.string().url().max(300).optional().or(z.literal("")),
  hours: z
    .array(
      z.object({
        day: z.enum(["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"]),
        open: z.string().regex(/^\d\d:\d\d$/),
        close: z.string().regex(/^\d\d:\d\d$/),
      }),
    )
    .max(28)
    .optional(),
});

export const updateGbpProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => patchSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { data: owner } = await context.supabase.rpc("can_manage_business", {
      _business_id: data.businessId,
    });
    if (!owner)
      throw new Error("Only the business owner or a manager can change the Google profile");
    const { g, ref } = await requireLocation(data.businessId);
    if (data.website && /(id-preview--|lovableproject\.com|gpt-eng\.com)/.test(data.website))
      throw new Error("Use your own domain or the published site address, not a preview link");
    const body: Record<string, unknown> = { name: ref.location };
    const mask: string[] = [];
    if (data.description !== undefined) {
      body["profile"] = { description: data.description };
      mask.push("profile.description");
    }
    if (data.phone !== undefined) {
      body["phoneNumbers"] = { primaryPhone: data.phone };
      mask.push("phoneNumbers.primaryPhone");
    }
    if (data.website !== undefined) {
      body["websiteUri"] = data.website;
      mask.push("websiteUri");
    }
    if (data.hours !== undefined) {
      body["regularHours"] = { periods: daysToPeriods(data.hours as DayHours[]) };
      mask.push("regularHours");
    }
    if (!mask.length) throw new Error("Nothing to change");
    const path = `/business_information/v1/${ref.location}?updateMask=${mask.join(",")}${data.confirm ? "" : "&validateOnly=true"}`;
    await g.fetch(path, { method: "PATCH", body });
    if (data.confirm) {
      const fieldPatterns: Record<string, RegExp> = {
        "profile.description": /\b(description|about|bio|profile\.description)\b/i,
        "phoneNumbers.primaryPhone": /\b(phone|telephone|call|number|phonenumbers\.primaryphone)\b/i,
        "websiteUri": /\b(website|url|link|websiteuri)\b/i,
        "regularHours": /\b(hours|opening|schedule|timing|regularhours)\b/i,
      };
      const activePatterns = mask.map((field) => fieldPatterns[field]).filter((re): re is RegExp => Boolean(re));
      const { data: approvedItems, error: loadRepairErr } = await context.supabase
        .from("repair_items" as never)
        .select("id, category, title, fix" as never)
        .eq("business_id", data.businessId)
        .eq("source", "gbp")
        .eq("status", "approved");
      if (loadRepairErr) {
        console.error("Failed to load GBP repair items:", loadRepairErr.message);
      } else if (activePatterns.length > 0) {
        const rows = (approvedItems ?? []) as { id: string; category?: string | null; title?: string | null; fix?: unknown }[];
        const matchedIds = rows
          .filter((item) => {
            const haystack = `${item.category ?? ""} ${item.title ?? ""} ${typeof item.fix === "string" ? item.fix : JSON.stringify(item.fix ?? "")}`;
            return activePatterns.some((re) => re.test(haystack));
          })
          .map((item) => item.id);
        if (matchedIds.length > 0) {
          const { error: repairErr } = await context.supabase
            .from("repair_items" as never)
            .update({ status: "applied", applied_at: new Date().toISOString() } as never)
            .eq("business_id", data.businessId)
            .eq("source", "gbp")
            .eq("status", "approved")
            .in("id", matchedIds);
          if (repairErr) console.error("Failed to mark matching GBP repair items applied:", repairErr.message);
        }
      }
    }
    return { ok: true, validatedOnly: !data.confirm, fields: mask };
  });
