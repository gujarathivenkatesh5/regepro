// Self-hosted cron request authentication (supports CRON_SECRET and legacy LOVABLE_CRON_SECRET during transition).
// Uses SHA-256 + timingSafeEqual to prevent timing attacks.

function firstNonEmpty(...names: string[]): string {
  for (const name of names) {
    const val = (process.env[name] ?? "").trim();
    if (val) return val;
  }
  return "";
}

export function cronSecretConfigured(): boolean {
  return firstNonEmpty("CRON_SECRET", "LOVABLE_CRON_SECRET").length > 0;
}

export async function authenticateCronRequest(request: Request): Promise<Response | null> {
  const currentSecret = firstNonEmpty("CRON_SECRET", "LOVABLE_CRON_SECRET");
  const previousSecret = firstNonEmpty("CRON_SECRET_PREVIOUS", "LOVABLE_CRON_SECRET_PREVIOUS");

  if (!currentSecret) {
    return new Response("Server configuration error", { status: 500 });
  }

  const match = /^Bearer ([^\s,]+)$/.exec(request.headers.get("authorization") ?? "");
  const token = match?.[1];
  if (!token) {
    return new Response("Unauthorized", { status: 401 });
  }

  const { createHash, timingSafeEqual } = await import("node:crypto");
  const digest = (value: string) => createHash("sha256").update(value, "utf8").digest();
  const providedDigest = digest(token);
  const currentMatches = timingSafeEqual(providedDigest, digest(currentSecret));
  const previousMatches = previousSecret.length > 0 && timingSafeEqual(providedDigest, digest(previousSecret));

  if (!currentMatches && !previousMatches) {
    return new Response("Unauthorized", { status: 401 });
  }

  return null;
}
