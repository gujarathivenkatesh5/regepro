import { createPublicClient } from "./public-client.server";

export async function publicQrAvailable(businessId: string, source: string): Promise<boolean> {
  if (!source) return true;
  const { data, error } = await createPublicClient().rpc("public_review_qr_available", {
    _business_id: businessId, _source: source.trim().toLowerCase(),
  });
  if (error) throw new Error("Couldn't check this QR code. Please try again.");
  return data === true;
}

export async function assertPublicQrAvailable(businessId: string, source: unknown) {
  const value = typeof source === "string" ? source : "";
  if (!(await publicQrAvailable(businessId, value))) throw new Error("This QR code is inactive or unavailable.");
}