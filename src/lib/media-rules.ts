// Pure media storage validation, magic-byte sniffing, SVG sanitization, and path safety rules.
// Covered by src/test/media-rules.test.ts.

export const MEDIA_CATEGORIES = [
  "logo",
  "branding",
  "profile",
  "product",
  "service",
  "gallery",
  "campaign",
  "loyalty",
  "theme",
  "location",
  "document",
  "platform",
  "general",
] as const;
export type MediaCategory = (typeof MEDIA_CATEGORIES)[number];

export const RESPONSIVE_WIDTHS = {
  thumb: 150,
  sm: 320,
  md: 640,
  lg: 1280,
} as const;
export type MediaVariant = "orig" | "opt" | keyof typeof RESPONSIVE_WIDTHS;

export const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/svg+xml",
]);

export const ALLOWED_DOC_MIMES = new Set(["application/pdf"]);

/** Checks file magic bytes to defeat spoofed extensions or Content-Type headers. */
export function sniffFileSignature(bytes: Uint8Array): { mime: string; ext: string } | null {
  if (bytes.length < 4) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg" };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return { mime: "image/png", ext: "png" };
  }
  // GIF: GIF87a / GIF89a
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return { mime: "image/gif", ext: "gif" };
  }
  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mime: "image/webp", ext: "webp" };
  }
  // PDF: %PDF-
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    return { mime: "application/pdf", ext: "pdf" };
  }
  // SVG text check (caller must run sanitizeSvgContent)
  const head = new TextDecoder("utf-8", { fatal: false }).decode(bytes.slice(0, 512)).trimStart();
  if (/^(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(head)) {
    return { mime: "image/svg+xml", ext: "svg" };
  }
  return null;
}

/** Rejects dangerous scripts, event handlers, foreignObject, and external javascript/data URIs inside SVG. */
export function sanitizeSvgContent(
  svg: string,
): { ok: true; svg: string } | { ok: false; error: string } {
  if (/<\s*script\b/i.test(svg)) return { ok: false, error: "SVG cannot contain <script> tags." };
  if (/<\s*foreignObject\b/i.test(svg))
    return { ok: false, error: "SVG cannot contain <foreignObject>." };
  if (/javascript\s*:/i.test(svg))
    return { ok: false, error: "SVG cannot contain javascript: URIs." };
  if (/\son[a-z]+\s*=/i.test(svg))
    return { ok: false, error: "SVG cannot contain inline event handlers." };
  if (/<\s*iframe\b|<\s*embed\b|<\s*object\b/i.test(svg))
    return { ok: false, error: "SVG cannot embed active content." };
  return { ok: true, svg: svg.trim() };
}

/** Prevents path traversal or arbitrary directory escapes. */
export function safeSegment(input: string, fallback = "general"): string {
  const clean = input.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  return clean || fallback;
}

export function isPathInsideRoot(resolvedRoot: string, candidatePath: string): boolean {
  const root = resolvedRoot.endsWith("/") ? resolvedRoot : `${resolvedRoot}/`;
  return candidatePath === resolvedRoot || candidatePath.startsWith(root);
}

/** Maps a media asset to its clean persistent VPS directory structure. */
export function buildStorageRelDir(opts: {
  businessId?: string | null;
  category: MediaCategory;
  accessType: "public" | "private";
}): string {
  if (opts.category === "document" && opts.businessId) {
    return `documents/${safeSegment(opts.businessId)}`;
  }
  if (opts.category === "platform" || !opts.businessId) {
    return `platform/${safeSegment(opts.category, "assets")}`;
  }
  const sub =
    opts.category === "logo"
      ? "logos"
      : opts.category === "profile"
        ? "profiles"
        : opts.category === "product"
          ? "products"
          : opts.category === "service"
            ? "services"
            : opts.category === "gallery"
              ? "galleries"
              : opts.category === "campaign"
                ? "campaigns"
                : opts.category === "theme"
                  ? "themes"
                  : opts.category === "location"
                    ? "locations"
                    : opts.category;
  return `${opts.accessType === "private" ? "private/" : ""}businesses/${safeSegment(opts.businessId)}/${sub}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** idx).toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function isPrivateOrLocalHostname(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (!h || h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) {
    return true;
  }
  if (/^127\.|^10\.|^192\.168\.|^169\.254\.|^0\./.test(h)) return true;
  const m172 = h.match(/^172\.(\d+)\./);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  const m100 = h.match(/^100\.(\d+)\./);
  if (m100 && Number(m100[1]) >= 64 && Number(m100[1]) <= 127) return true;
  if (h === "::1" || h.startsWith("fe80:") || h.startsWith("fc") || h.startsWith("fd")) return true;
  return false;
}

/** Validates an external public https:// image link (zero server/bucket storage). */
export function validateExternalImageUrl(
  raw: string,
): { ok: true; url: string; filename: string } | { ok: false; error: string } {
  const v = raw.trim();
  if (!v) return { ok: false, error: "Paste an https:// image URL." };
  if (v.length > 1000) return { ok: false, error: "Image URL must be 1000 characters or less." };
  if (/[\s<>'"()\\]/.test(v)) return { ok: false, error: "Image URL contains unsupported characters." };
  let parsed: URL;
  try {
    parsed = new URL(v);
  } catch {
    return { ok: false, error: "Enter a valid public https:// image URL." };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, error: "Only public https:// image links are supported." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "Image URL cannot contain embedded credentials." };
  }
  if (isPrivateOrLocalHostname(parsed.hostname) || !parsed.hostname.includes(".")) {
    return { ok: false, error: "Enter a public https:// domain image URL." };
  }
  const normalized = parsed.toString();
  if (/[\s<>'"()\\]/.test(normalized)) {
    return { ok: false, error: "Image URL contains unsupported characters." };
  }
  const rawSeg = parsed.pathname.split("/").filter(Boolean).pop() ?? "";
  const filename = decodeURIComponent(rawSeg).replace(/[^\w.-]/g, "-").slice(0, 120) || "external-image";
  return { ok: true, url: normalized, filename };
}

/** Extracts an external https:// image URL stored in `vps_media_assets.variant_paths`. */
export function externalMediaUrl(variantPaths: unknown): string | null {
  if (!variantPaths || typeof variantPaths !== "object") return null;
  const raw = (variantPaths as Record<string, unknown>)["externalUrl"];
  if (typeof raw !== "string") return null;
  return /^https:\/\/[^\s<>'"()\\]{4,1000}$/i.test(raw) ? raw : null;
}
