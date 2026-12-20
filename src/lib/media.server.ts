// Centralized Persistent VPS Media Storage Service
// Default provider: local VPS filesystem (MEDIA_STORAGE_PATH or STORAGE_ROOT/uploads).
// Provider abstraction ready for future S3/Cloudflare R2/MinIO without changing callers.
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import {
  buildStorageRelDir,
  isPathInsideRoot,
  RESPONSIVE_WIDTHS,
  sanitizeSvgContent,
  sniffFileSignature,
  type MediaCategory,
} from "./media-rules";

export function mediaStorageRoot(): string {
  const configured = (process.env["MEDIA_STORAGE_PATH"] || "").trim();
  if (configured) return path.resolve(configured);
  const base = (process.env["STORAGE_ROOT"] || path.resolve(process.cwd(), "var/storage")).trim();
  return path.resolve(base, "uploads");
}

export function activeMediaProvider(): "local" | "s3" | "r2" | "minio" {
  const p = (process.env["MEDIA_STORAGE_PROVIDER"] || "local").trim().toLowerCase();
  if (p === "s3" || p === "r2" || p === "minio") return p;
  return "local";
}

async function atomicWrite(targetPath: string, data: Buffer): Promise<void> {
  const dir = path.dirname(targetPath);
  await fs.mkdir(dir, { recursive: true });
  const tmp = `${targetPath}.${crypto.randomUUID()}.tmp`;
  await fs.writeFile(tmp, data);
  await fs.rename(tmp, targetPath);
}

export type StoredMediaResult = {
  storageProvider: "local" | "s3" | "r2" | "minio";
  storagePath: string;
  optimizedPath: string | null;
  thumbnailPath: string | null;
  variantPaths: Record<string, string>;
  storedFilename: string;
  mimeType: string;
  fileExtension: string;
  fileSize: number;
  optimizedSize: number | null;
  width: number | null;
  height: number | null;
  sha256: string;
};

/**
 * Validates file magic bytes, sanitizes SVG, writes atomically outside release dir,
 * strips EXIF/metadata, corrects orientation, generates WebP + 150/320/640/1280px variants.
 */
export async function storeMediaBuffer(opts: {
  buffer: Buffer;
  originalFilename: string;
  businessId?: string | null;
  category: MediaCategory;
  accessType: "public" | "private";
  maxUploadMb?: number;
  compressionQuality?: number;
  generateThumbnails?: boolean;
}): Promise<StoredMediaResult> {
  const maxBytes =
    Math.max(1, opts.maxUploadMb ?? Number(process.env["MAX_UPLOAD_SIZE_MB"] || 20)) * 1024 * 1024;
  if (opts.buffer.length === 0) throw new Error("Empty file uploaded.");
  if (opts.buffer.length > maxBytes) {
    throw new Error(
      `File exceeds maximum allowed size (${Math.round(maxBytes / 1024 / 1024)} MB).`,
    );
  }

  const sig = sniffFileSignature(new Uint8Array(opts.buffer));
  if (!sig)
    throw new Error("Unsupported or unsafe file type. Upload JPEG, PNG, WebP, GIF, SVG, or PDF.");

  let cleanBuffer = opts.buffer;
  if (sig.mime === "image/svg+xml") {
    const check = sanitizeSvgContent(opts.buffer.toString("utf8"));
    if (!check.ok) throw new Error(check.error);
    cleanBuffer = Buffer.from(check.svg, "utf8");
  }

  const root = mediaStorageRoot();
  const relDir = buildStorageRelDir({
    businessId: opts.businessId ?? null,
    category: opts.category,
    accessType: opts.accessType,
  });
  const baseId = crypto.randomUUID();
  const storedFilename = `${baseId}.${sig.ext}`;
  const storagePath = `${relDir}/${storedFilename}`;
  const absOrig = path.resolve(root, storagePath);
  if (!isPathInsideRoot(root, absOrig)) throw new Error("Invalid storage path.");

  await atomicWrite(absOrig, cleanBuffer);
  const sha256 = crypto.createHash("sha256").update(cleanBuffer).digest("hex");

  let width: number | null = null;
  let height: number | null = null;
  let optimizedPath: string | null = null;
  let optimizedSize: number | null = null;
  let thumbnailPath: string | null = null;
  const variantPaths: Record<string, string> = {};

  const optimizeEnabled = process.env["IMAGE_OPTIMIZATION_ENABLED"] !== "false";
  const quality = Math.min(98, Math.max(40, opts.compressionQuality ?? 82));
  const rasterImage =
    sig.mime === "image/jpeg" ||
    sig.mime === "image/png" ||
    sig.mime === "image/webp" ||
    sig.mime === "image/gif";

  if (rasterImage) {
    try {
      const meta = await sharp(cleanBuffer).rotate().metadata();
      width = meta.width ?? null;
      height = meta.height ?? null;

      if (optimizeEnabled) {
        const optBuf = await sharp(cleanBuffer).rotate().webp({ quality }).toBuffer();
        optimizedPath = `${relDir}/${baseId}.opt.webp`;
        const absOpt = path.resolve(root, optimizedPath);
        if (isPathInsideRoot(root, absOpt)) {
          await atomicWrite(absOpt, optBuf);
          optimizedSize = optBuf.length;
        }
      }

      if (opts.generateThumbnails !== false) {
        for (const [key, maxW] of Object.entries(RESPONSIVE_WIDTHS)) {
          const targetW = width && width < maxW ? width : maxW; // never upscale smaller images
          const vBuf = await sharp(cleanBuffer)
            .rotate()
            .resize({ width: targetW, withoutEnlargement: true })
            .webp({ quality })
            .toBuffer();
          const vRel = `thumbnails/${relDir}/${baseId}.${key}.webp`;
          const vAbs = path.resolve(root, vRel);
          if (isPathInsideRoot(root, vAbs)) {
            await atomicWrite(vAbs, vBuf);
            variantPaths[key] = vRel;
            if (key === "thumb") thumbnailPath = vRel;
          }
        }
      }
    } catch {
      // Keep original safely if Sharp cannot transform an exotic image variant
    }
  }

  return {
    storageProvider: activeMediaProvider(),
    storagePath,
    optimizedPath,
    thumbnailPath,
    variantPaths,
    storedFilename,
    mimeType: sig.mime,
    fileExtension: sig.ext,
    fileSize: cleanBuffer.length,
    optimizedSize,
    width,
    height,
    sha256,
  };
}

export async function readMediaFile(relPath: string): Promise<Buffer> {
  const root = mediaStorageRoot();
  const abs = path.resolve(root, relPath);
  if (!isPathInsideRoot(root, abs)) throw new Error("Invalid path.");
  return fs.readFile(abs);
}

export async function deleteMediaFiles(paths: Array<string | null | undefined>): Promise<void> {
  const root = mediaStorageRoot();
  for (const rel of paths) {
    if (!rel) continue;
    const abs = path.resolve(root, rel);
    if (!isPathInsideRoot(root, abs)) continue;
    await fs.rm(abs, { force: true }).catch(() => undefined);
  }
}

export async function diskCapacityStats(): Promise<{
  root: string;
  exists: boolean;
  totalBytes: number;
  freeBytes: number;
  usedBytes: number;
}> {
  const root = mediaStorageRoot();
  await fs.mkdir(root, { recursive: true });
  try {
    const stat = await fs.statfs(root);
    const totalBytes = Number(stat.blocks) * Number(stat.bsize);
    const freeBytes = Number(stat.bavail) * Number(stat.bsize);
    return {
      root,
      exists: true,
      totalBytes,
      freeBytes,
      usedBytes: Math.max(0, totalBytes - freeBytes),
    };
  } catch {
    return { root, exists: true, totalBytes: 0, freeBytes: 0, usedBytes: 0 };
  }
}
