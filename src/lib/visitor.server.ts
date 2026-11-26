import { getRequestHeader } from "@tanstack/react-start/server";

/** Anonymous per-visitor key (SHA-256 of IP + browser + business). Used only for rate limits and duplicate checks. */
export async function visitorHash(businessId: string): Promise<string> {
  const ip =
    getRequestHeader("cf-connecting-ip") ??
    getRequestHeader("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown";
  const ua = getRequestHeader("user-agent") ?? "";
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${ip}|${ua}|${businessId}`));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
