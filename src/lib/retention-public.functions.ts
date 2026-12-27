// Narrow public helper for the universal post-interaction retention loop.
// Strictly rating-agnostic — never hides offers, loyalty, or review links by rating.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { BUSINESS_ID_RE } from "./business-id";
import { asUntypedDb } from "./untyped-db";
import type { DiscountType } from "./promotion-engine";

export type PublicRetentionOffer = {
  id: string;
  code: string;
  title: string;
  discount_type: DiscountType;
  discount_value: number;
  expires_at: string | null;
};

export type PublicRetentionLoyalty = {
  id: string;
  name: string;
  reward: string;
  stamps_required: number;
};

export type PublicNextVisitLoop = {
  businessId: string;
  businessName: string;
  offers: PublicRetentionOffer[];
  loyaltyPrograms: PublicRetentionLoyalty[];
  bookingEnabled: boolean;
};

export const getPublicNextVisitLoop = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE) }).parse(d))
  .handler(async ({ data }): Promise<PublicNextVisitLoop | null> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = asUntypedDb(supabaseAdmin);

    const { data: bizRow } = await db
      .from("businesses")
      .select("id, name, deleted_at, account_status")
      .eq("id", data.businessId)
      .maybeSingle();
    const biz = bizRow as {
      id: string;
      name?: string;
      deleted_at?: string | null;
      account_status?: string | null;
    } | null;
    if (!biz || biz.deleted_at) return null;
    const status = (biz.account_status ?? "").toLowerCase();
    if (status === "suspended" || status === "archived" || status === "inactive") return null;

    const nowIso = new Date().toISOString();
    const [offersRes, programsRes, bookingRes] = await Promise.all([
      supabaseAdmin
        .from("promotion_offers")
        .select("id, code, title, discount_type, discount_value, expires_at, starts_at, used_count, max_uses")
        .eq("scope", "business")
        .eq("business_id", data.businessId)
        .eq("visibility", "public")
        .eq("status", "active")
        .is("deleted_at", null)
        .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
        .order("created_at", { ascending: false })
        .limit(6),
      db
        .from("loyalty_programs")
        .select("id, name, reward, stamps_required")
        .eq("business_id", data.businessId)
        .eq("card_type", "stamp")
        .eq("active", true)
        .is("archived_at", null)
        .order("created_at", { ascending: false })
        .limit(2),
      db
        .from("booking_settings")
        .select("enabled")
        .eq("business_id", data.businessId)
        .maybeSingle(),
    ]);

    const nowMs = Date.now();
    const rawOffers = (offersRes.data ?? []) as {
      id: string;
      code: string;
      title: string;
      discount_type: DiscountType;
      discount_value: number;
      expires_at: string | null;
      starts_at: string | null;
      used_count: number;
      max_uses: number | null;
    }[];
    const offers: PublicRetentionOffer[] = rawOffers
      .filter((o) => {
        if (o.starts_at && Date.parse(o.starts_at) > nowMs) return false;
        if (o.max_uses !== null && Number(o.used_count ?? 0) >= Number(o.max_uses)) return false;
        return true;
      })
      .slice(0, 2)
      .map(({ id, code, title, discount_type, discount_value, expires_at }) => ({
        id,
        code,
        title,
        discount_type,
        discount_value,
        expires_at,
      }));

    const loyaltyPrograms = (programsRes.data ?? []) as PublicRetentionLoyalty[];
    const bookingEnabled = (bookingRes.data as { enabled?: boolean } | null)?.enabled === true;

    return {
      businessId: biz.id,
      businessName: biz.name?.trim() || "this business",
      offers,
      loyaltyPrograms,
      bookingEnabled,
    };
  });
