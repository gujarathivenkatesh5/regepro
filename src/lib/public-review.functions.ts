import { BUSINESS_ID_RE } from "@/lib/business-id";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const businessId = z.string().regex(BUSINESS_ID_RE, "Invalid business ID");

/** Review pages fetch only review context and public business details. */
export const getPublicReviewBusiness = createServerFn({ method: "GET" })
  .inputValidator((data: { id: string }) => ({ id: businessId.parse(data.id) }))
  .handler(async ({ data }) => {
    const { loadPublicBusiness } = await import("./public-review.server");
    return loadPublicBusiness(data.id);
  });

/** The business card does not load review-writing settings or staff context. */
export const getPublicCardBusiness = createServerFn({ method: "GET" })
  .inputValidator((data: { id: string }) => ({ id: businessId.parse(data.id) }))
  .handler(async ({ data }) => {
    const { loadPublicCardBusiness } = await import("./public-review.server");
    return loadPublicCardBusiness(data.id);
  });