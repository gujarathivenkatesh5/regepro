// Design images live in the private "design-assets" bucket: <business id>/<file> for a business,
// official/<file> for Master Admin templates. Designs store "asset:<path>" and the image is read
// through a short-lived signed link, so nothing large is kept inside the design itself.
import { supabase } from "@/integrations/supabase/client";
import { compressDesignAsset } from "@/lib/image-compression";

export const ASSET_PREFIX = "asset:";
export const DESIGN_ASSET_BUCKET = "design-assets";
export const MAX_UPLOAD_BYTES = 10_000_000;

export function isAssetSrc(src: string | undefined): src is string {
  return !!src && src.startsWith(ASSET_PREFIX);
}

/** Folder an image is uploaded to: the business id, or "official" for Master Admin templates. */
export function assetFolder(businessId: string | null): string {
  return businessId && businessId !== "SAMPLE" ? businessId : "official";
}

const signed = new Map<string, { url: string; until: number }>();

/** A signed link (valid for an hour) for an "asset:" image; empty when it can't be read. */
export async function assetUrl(src: string): Promise<string> {
  const path = src.slice(ASSET_PREFIX.length);
  const hit = signed.get(path);
  if (hit && hit.until > Date.now()) return hit.url;
  // Download through the signed-in session and keep a local copy, so no reusable storage link exists.
  const { data, error } = await supabase.storage.from(DESIGN_ASSET_BUCKET).download(path);
  if (error || !data) return "";
  const url = URL.createObjectURL(data);
  signed.set(path, { url, until: Date.now() + 10 * 60_000 });
  return url;
}

async function shrink(file: File): Promise<{ blob: Blob; ext: string; type: string }> {
  const blob = await compressDesignAsset(file);
  return { blob, ext: blob.type === "image/webp" ? "webp" : "png", type: blob.type };
}

/** Uploads an image for a design and returns the "asset:" reference to store in it. */
export async function uploadDesignImage(file: File, businessId: string | null): Promise<string> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) throw new Error("Use a PNG, JPG or WebP image");
  if (file.size > 40_000_000) throw new Error("Use an image under 40 MB");
  const { blob, ext, type } = await shrink(file);
  if (blob.size > MAX_UPLOAD_BYTES) throw new Error("This image is still over 10 MB after resizing. Use a smaller image.");
  const path = `${assetFolder(businessId)}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from(DESIGN_ASSET_BUCKET).upload(path, blob, { contentType: type, upsert: false });
  if (error) throw new Error("The image couldn't be uploaded. Please try again.");
  return `${ASSET_PREFIX}${path}`;
}
