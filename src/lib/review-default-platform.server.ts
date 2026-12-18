import { createPublicClient } from "./public-client.server";
import { reviewDestination } from "./review-rules";
import { BUILT_IN_DEFAULT_PLATFORM, resolveSharePlatforms, type DefaultReviewPlatform, type PublicPlatformRow, type SharePlatform } from "./review-platforms";

/** Master Admin's fallback platform; a failed read keeps the built-in default so the page never loses its button. */
export async function readDefaultReviewPlatform(): Promise<DefaultReviewPlatform> {
  const { data: rows, error } = await createPublicClient().rpc("public_default_review_platform");
  if (error) {
    console.error("Default review platform lookup failed", error.message);
    return BUILT_IN_DEFAULT_PLATFORM;
  }
  const row = rows?.[0];
  return row ? { enabled: row.enabled, name: row.display_name, note: row.note } : BUILT_IN_DEFAULT_PLATFORM;
}

/** The same destination list the review page shows, for server-built pages (staff appreciation). */
export async function loadSharePlatforms(b: { id: string; name: string; location: string; google_place_id: string | null; manual_review_url: string | null }): Promise<SharePlatform[]> {
  const [rows, fallback] = await Promise.all([
    createPublicClient().rpc("public_review_destinations", { _business_id: b.id }),
    readDefaultReviewPlatform(),
  ]);
  if (rows.error) console.error("Public review destination lookup failed", rows.error.message);
  return resolveSharePlatforms(
    reviewDestination(b.google_place_id ?? "", b.manual_review_url ?? "", b.name, b.location),
    (rows.data ?? []) as PublicPlatformRow[],
    fallback,
  );
}
