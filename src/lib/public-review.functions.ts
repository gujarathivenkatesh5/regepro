import { BUSINESS_ID_RE } from "@/lib/business-id";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const businessId = z.string().regex(BUSINESS_ID_RE, "Invalid business ID");

export const getPublicQrAvailable = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => z.object({ businessId, source: z.string().max(60) }).parse(data))
  .handler(async ({ data }) => {
    const { publicQrAvailable } = await import("./qr-lifecycle.server");
    return publicQrAvailable(data.businessId, data.source);
  });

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

/** Authoritative public review page configuration fingerprint, add-on links, and dynamic aspects. */
export const getPublicReviewConfig = createServerFn({ method: "GET" })
  .inputValidator((data: { id: string }) => ({ id: businessId.parse(data.id) }))
  .handler(async ({ data }) => {
    const { loadPublicReviewConfig } = await import("./public-review-config.server");
    return loadPublicReviewConfig(data.id);
  });

/** Preloads a business's public theme on SSR so customer pages never flash the default or visitor theme. */
export const getPublicBusinessTheme = createServerFn({ method: "GET" })
  .inputValidator((data: { id: string }) => ({ id: z.string().trim().min(1).max(80).parse(data.id) }))
  .handler(async ({ data }) => {
    const { loadPublicBusinessTheme } = await import("./public-review.server");
    return loadPublicBusinessTheme(data.id);
  });

/** Loads verified order items for a post-order review link (?order=<uuid>&t=<hmac>); returns null cleanly on mismatch. */
export const getPublicOrderReviewContext = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) =>
    z
      .object({
        businessId,
        orderId: z.string().uuid(),
        token: z.string().regex(/^[a-f0-9]{32}$/),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { loadPublicOrderReviewContext } = await import("./public-review.server");
    return loadPublicOrderReviewContext(data.businessId, data.orderId, data.token);
  });