// Authenticated server functions for ReviewGeniePro's Centralized VPS Media Storage.
// All uploads verify magic bytes, sanitize SVG, optimize via Sharp, and store binaries
// outside the application release directory.
import crypto from "node:crypto";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  externalMediaUrl,
  MEDIA_CATEGORIES,
  safeSegment,
  validateExternalImageUrl,
} from "./media-rules";
import { asUntypedDb } from "./untyped-db";
import { readAllPages } from "./complete-read";

export interface VpsMediaAssetRow {
  id: string;
  business_id: string | null;
  owner_user_id: string | null;
  storage_provider: string;
  storage_path: string;
  optimized_path: string | null;
  thumbnail_path: string | null;
  variant_paths: Record<string, string> | null;
  original_filename: string;
  stored_filename: string;
  mime_type: string;
  file_extension: string;
  file_size: number;
  optimized_size: number | null;
  width: number | null;
  height: number | null;
  media_category: string;
  access_type: "public" | "private";
  sha256: string | null;
  alt_text: string;
  status: string;
  created_at: string;
}

export interface MediaStorageSettingsRow {
  id: boolean;
  provider: "local" | "s3" | "r2" | "minio";
  max_upload_mb: number;
  max_dimension_px: number;
  compression_quality: number;
  business_quota_mb: number;
  generate_thumbnails: boolean;
}

const uuid = z.string().uuid();
const bizId = z.string().min(1).max(40);

async function requireBizOrAdmin(supabase: SupabaseClient<Database>, businessId: string | null) {
  const userId = (await supabase.auth.getUser()).data.user?.id ?? "";
  const { data: isAdmin } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (isAdmin === true) return { userId, isAdmin: true };
  if (!businessId) {
    throw new Error("Only Master Admin can manage platform-level media.");
  }
  const { data: canBiz } = await supabase.rpc("can_manage_business", {
    _business_id: businessId,
  });
  if (canBiz === true) return { userId, isAdmin: false };
  throw new Error("You don't have permission to manage media for this business.");
}

async function dbAdmin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return asUntypedDb(supabaseAdmin);
}

export const uploadMediaAsset = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId.nullable().default(null),
        originalFilename: z.string().trim().min(1).max(255),
        base64: z.string().min(4).max(30_000_000),
        category: z.enum(MEDIA_CATEGORIES).default("general"),
        accessType: z.enum(["public", "private"]).default("public"),
        altText: z.string().max(240).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { userId } = await requireBizOrAdmin(context.supabase, data.businessId);
    const db = await dbAdmin();
    const { data: settings } = await db
      .from<MediaStorageSettingsRow>("media_storage_settings")
      .select("*")
      .eq("id", true)
      .maybeSingle();
    const rawBase64 = data.base64.includes(",") ? data.base64.split(",")[1]! : data.base64;
    const buffer = Buffer.from(rawBase64, "base64");

    // Enforce per-business quota if configured
    if (data.businessId && settings?.business_quota_mb) {
      const usedRows = await readAllPages<{ file_size: number }>((from, to) =>
        db
          .from<{ file_size: number }>("vps_media_assets")
          .select("file_size")
          .eq("business_id", data.businessId)
          .eq("status", "active")
          .order("id")
          .range(from, to),
      );
      const usedBytes = usedRows.reduce((s, r) => s + Number(r.file_size ?? 0), 0);
      if (usedBytes + buffer.length > Number(settings.business_quota_mb) * 1024 * 1024) {
        throw new Error(`Business storage quota (${settings.business_quota_mb} MB) reached.`);
      }
    }

    const { storeMediaBuffer } = await import("./media.server");
    const stored = await storeMediaBuffer({
      buffer,
      originalFilename: data.originalFilename,
      businessId: data.businessId,
      category: data.category,
      accessType: data.accessType,
      maxUploadMb: Number(settings?.max_upload_mb ?? 20),
      compressionQuality: Number(settings?.compression_quality ?? 82),
      generateThumbnails: settings?.generate_thumbnails !== false,
    });

    const { data: row, error } = await db
      .from<VpsMediaAssetRow>("vps_media_assets")
      .insert({
        business_id: data.businessId,
        owner_user_id: userId,
        storage_provider: stored.storageProvider,
        storage_path: stored.storagePath,
        optimized_path: stored.optimizedPath,
        thumbnail_path: stored.thumbnailPath,
        variant_paths: stored.variantPaths,
        original_filename: data.originalFilename,
        stored_filename: stored.storedFilename,
        mime_type: stored.mimeType,
        file_extension: stored.fileExtension,
        file_size: stored.fileSize,
        optimized_size: stored.optimizedSize,
        width: stored.width,
        height: stored.height,
        media_category: data.category,
        access_type: data.accessType,
        sha256: stored.sha256,
        alt_text: data.altText,
        status: "active",
      })
      .select("*")
      .single();

    if (error || !row) throw new Error(error?.message ?? "Failed to save media record.");
    return {
      ...row,
      url: `/api/media/${row.id}`,
      thumbUrl: `/api/media/${row.id}?variant=thumb`,
    };
  });

/** Registers an external public https:// image link as a 0-byte media record so galleries & libraries avoid disk storage. */
export const registerExternalMediaUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId.nullable().default(null),
        url: z.string().trim().min(8).max(1000),
        category: z.enum(MEDIA_CATEGORIES).default("general"),
        altText: z.string().max(240).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { userId } = await requireBizOrAdmin(context.supabase, data.businessId);
    if (data.category === "document") {
      throw new Error("Documents must be uploaded securely rather than linked externally.");
    }
    const check = validateExternalImageUrl(data.url);
    if (!check.ok) throw new Error(check.error);
    const db = await dbAdmin();
    const { activeMediaProvider } = await import("./media.server");
    const assetId = crypto.randomUUID();
    const scope = data.businessId ? safeSegment(data.businessId) : "platform";
    const { data: row, error } = await db
      .from<VpsMediaAssetRow>("vps_media_assets")
      .insert({
        id: assetId,
        business_id: data.businessId,
        owner_user_id: userId,
        storage_provider: activeMediaProvider(),
        storage_path: `external/${scope}/${assetId}`,
        optimized_path: null,
        thumbnail_path: null,
        variant_paths: { externalUrl: check.url },
        original_filename: check.filename,
        stored_filename: assetId,
        mime_type: "image/external",
        file_extension: "url",
        file_size: 0,
        optimized_size: 0,
        width: null,
        height: null,
        media_category: data.category,
        access_type: "public",
        sha256: "",
        alt_text: data.altText || check.filename.replace(/\.[^.]+$/, ""),
        status: "active",
      })
      .select("*")
      .single();

    if (error || !row) throw new Error(error?.message ?? "Failed to save image URL record.");
    return {
      ...row,
      url: check.url,
      thumbUrl: check.url,
    };
  });

export const listBusinessMedia = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        category: z.string().max(40).default("all"),
        search: z.string().max(80).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBizOrAdmin(context.supabase, data.businessId);
    const db = await dbAdmin();
    let q = db
      .from<VpsMediaAssetRow>("vps_media_assets")
      .select("*")
      .eq("business_id", data.businessId)
      .eq("status", "active")
      .order("created_at", { ascending: false })
      .limit(120);
    if (data.category !== "all") q = q.eq("media_category", data.category);
    const { data: rows, error } = await q;
    if (error) throw new Error(error.message);
    const s = data.search.trim().toLowerCase();
    const filtered = (rows ?? []).filter(
      (r) =>
        !s ||
        String(r.original_filename).toLowerCase().includes(s) ||
        String(r.media_category).toLowerCase().includes(s),
    );
    const totalBytes = filtered.reduce((sum, r) => sum + Number(r.file_size ?? 0), 0);
    return {
      items: filtered.map((r) => {
        const externalUrl = externalMediaUrl(r.variant_paths);
        return {
          ...r,
          url: externalUrl ?? `/api/media/${r.id}`,
          thumbUrl: externalUrl ?? `/api/media/${r.id}?variant=thumb`,
        };
      }),
      totalBytes,
    };
  });

export const deleteMediaAsset = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bizId.nullable(), assetId: uuid }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { userId, isAdmin } = await requireBizOrAdmin(context.supabase, data.businessId);
    const db = await dbAdmin();
    const { data: asset } = await db
      .from<VpsMediaAssetRow>("vps_media_assets")
      .select("*")
      .eq("id", data.assetId)
      .maybeSingle();
    if (!asset) throw new Error("Media asset not found.");
    const allowed =
      isAdmin ||
      (asset.business_id ? asset.business_id === data.businessId : asset.owner_user_id === userId);
    if (!allowed) throw new Error("Forbidden");
    const isExternal = externalMediaUrl(asset.variant_paths) !== null;
    if (!isExternal) {
      const { deleteMediaFiles } = await import("./media.server");
      const variants = Object.values((asset.variant_paths ?? {}) as Record<string, string>);
      await deleteMediaFiles(
        [
          asset.storage_path,
          asset.optimized_path ?? "",
          asset.thumbnail_path ?? "",
          ...variants,
        ].filter(Boolean),
      );
    }
    const delQuery = db.from("vps_media_assets").delete().eq("id", asset.id);
    const { error: delErr } = await (asset.business_id
      ? delQuery.eq("business_id", asset.business_id)
      : delQuery.is("business_id", null));
    if (delErr) {
      console.error("[deleteMediaAsset] delete failed", delErr);
      throw new Error("Could not delete media record.");
    }
    return { ok: true };
  });

export const getAdminStorageControl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const userId = (await context.supabase.auth.getUser()).data.user?.id ?? "";
    const { data: isAdmin } = await context.supabase.rpc("has_role", {
      _user_id: userId,
      _role: "admin",
    });
    if (isAdmin !== true) throw new Error("Only Master Admin can view Storage Control Center.");
    const db = await dbAdmin();
    const { activeMediaProvider, diskCapacityStats } = await import("./media.server");
    const [disk, settingsRes, assets, legacyLogos] = await Promise.all([
      diskCapacityStats(),
      db
        .from<MediaStorageSettingsRow>("media_storage_settings")
        .select("*")
        .eq("id", true)
        .maybeSingle(),
      readAllPages<
        Pick<
          VpsMediaAssetRow,
          | "id"
          | "business_id"
          | "original_filename"
          | "media_category"
          | "file_size"
          | "optimized_size"
          | "status"
          | "created_at"
        >
      >((from, to) =>
        db
          .from<
            Pick<
              VpsMediaAssetRow,
              | "id"
              | "business_id"
              | "original_filename"
              | "media_category"
              | "file_size"
              | "optimized_size"
              | "status"
              | "created_at"
            >
          >("vps_media_assets")
          .select(
            "id, business_id, original_filename, media_category, file_size, optimized_size, status, created_at",
          )
          .order("file_size", { ascending: false })
          .order("id")
          .range(from, to),
      ),
      readAllPages<{ id: string; logo_url: string | null }>((from, to) =>
        db
          .from<{ id: string; logo_url: string | null }>("businesses")
          .select("id, logo_url")
          .not("logo_url", "is", null)
          .order("id")
          .range(from, to),
      ),
    ]);
    const active = assets.filter((a) => a.status === "active");
    const totalUsedBytes = active.reduce((s, a) => s + Number(a.file_size ?? 0), 0);
    const totalOptBytes = active.reduce(
      (s, a) => s + Number(a.optimized_size ?? a.file_size ?? 0),
      0,
    );
    const byBiz = new Map<string, { files: number; bytes: number }>();
    for (const a of active) {
      const k = a.business_id || "platform";
      const cur = byBiz.get(k) ?? { files: 0, bytes: 0 };
      byBiz.set(k, { files: cur.files + 1, bytes: cur.bytes + Number(a.file_size ?? 0) });
    }
    const externalLogos = legacyLogos.filter(
      (b) => typeof b.logo_url === "string" && /supabase\.co|lovable/i.test(b.logo_url),
    ).length;

    return {
      provider: activeMediaProvider(),
      disk,
      settings: settingsRes.data ?? {
        provider: "local",
        max_upload_mb: 20,
        max_dimension_px: 4096,
        compression_quality: 82,
        business_quota_mb: 1024,
        generate_thumbnails: true,
      },
      summary: {
        totalFiles: active.length,
        failedUploads: assets.filter((a) => a.status === "failed").length,
        totalUsedBytes,
        totalOptimizedBytes: totalOptBytes,
        savedPercent:
          totalUsedBytes > 0
            ? Math.max(0, Math.round(((totalUsedBytes - totalOptBytes) / totalUsedBytes) * 100))
            : 0,
        legacyCloudRefs: externalLogos,
      },
      byBusiness: [...byBiz.entries()]
        .map(([businessId, v]) => ({ businessId, ...v }))
        .sort((a, b) => b.bytes - a.bytes)
        .slice(0, 20),
      largestAssets: active.slice(0, 10),
    };
  });

export const saveStorageSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        provider: z.enum(["local", "s3", "r2", "minio"]),
        maxUploadMb: z.number().int().min(1).max(100),
        compressionQuality: z.number().int().min(40).max(98),
        businessQuotaMb: z.number().int().min(50).max(102400),
        generateThumbnails: z.boolean(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const userId = (await context.supabase.auth.getUser()).data.user?.id ?? "";
    const { data: isAdmin } = await context.supabase.rpc("has_role", {
      _user_id: userId,
      _role: "admin",
    });
    if (isAdmin !== true) throw new Error("Only Master Admin can update storage settings.");
    const db = await dbAdmin();
    const { error } = await db.from("media_storage_settings").upsert({
      id: true,
      provider: data.provider,
      max_upload_mb: data.maxUploadMb,
      compression_quality: data.compressionQuality,
      business_quota_mb: data.businessQuotaMb,
      generate_thumbnails: data.generateThumbnails,
      updated_by: userId,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });
