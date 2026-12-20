// Self-hosted persistent VPS storage server implementing the Supabase Storage v1 REST contract.
// All authorization is enforced directly by PostgreSQL RLS policies on storage.objects
// (using the caller's verified JWT claims inside a scoped transaction).
// Private buckets are NEVER exposed without authorization.
import { createFileRoute } from "@tanstack/react-router";
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

const ALLOWED_BUCKETS = new Set(["hr-documents", "finance-receipts", "design-assets"]);
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/plain",
]);

function firstNonEmpty(...names: string[]): string {
  for (const name of names) {
    const val = (process.env[name] ?? "").trim();
    if (val) return val;
  }
  return "";
}

function safeEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();
  return timingSafeEqual(digest(a), digest(b));
}

function safeDecodeSegment(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function storageRoot(): string {
  return path.resolve(firstNonEmpty("STORAGE_ROOT") || "/var/lib/reviewgeniepro/storage");
}

function jwtSecret(): string {
  return firstNonEmpty("JWT_SECRET", "GOTRUE_JWT_SECRET");
}

function serviceRoleKey(): string {
  return firstNonEmpty("SUPABASE_SERVICE_ROLE_KEY", "SERVICE_ROLE_KEY");
}

/** Dedicated storage signing secret derived via domain-separated HMAC if STORAGE_SIGNING_SECRET is unset. */
function storageSigningKey(): string {
  const dedicated = firstNonEmpty("STORAGE_SIGNING_SECRET");
  if (dedicated) return dedicated;
  const base = jwtSecret();
  if (!base) return "";
  return createHmac("sha256", base).update("rgp-storage-signed-url-v1").digest("base64url");
}

type VerifiedIdentity =
  | { role: "service_role"; userId: null }
  | { role: "authenticated"; userId: string }
  | { role: "anon"; userId: null };

function base64UrlDecode(segment: string): Buffer {
  const padded = segment.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(segment.length / 4) * 4, "=");
  return Buffer.from(padded, "base64");
}

function verifyJwtHs256(token: string, secret: string): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;
  const expected = createHmac("sha256", secret).update(`${headerB64}.${payloadB64}`).digest();
  let provided: Buffer;
  try {
    provided = base64UrlDecode(sigB64);
  } catch {
    return null;
  }
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) return null;
  try {
    const header = JSON.parse(base64UrlDecode(headerB64).toString("utf8")) as { alg?: string };
    if (header.alg !== "HS256") return null;
    const payload = JSON.parse(base64UrlDecode(payloadB64).toString("utf8")) as Record<string, unknown>;
    const exp = payload["exp"];
    if (typeof exp !== "number" || !Number.isFinite(exp) || exp * 1000 < Date.now()) return null;
    const nbf = payload["nbf"];
    if (typeof nbf === "number" && Number.isFinite(nbf) && nbf * 1000 > Date.now() + 60_000) return null;
    return payload;
  } catch {
    return null;
  }
}

function resolveIdentity(request: Request): VerifiedIdentity | null {
  const authHeader = request.headers.get("authorization") ?? "";
  const apiKey = (request.headers.get("apikey") ?? "").trim();
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : apiKey;
  if (!token) return null;

  const srvKey = serviceRoleKey();
  if (srvKey && safeEqual(token, srvKey)) {
    return { role: "service_role", userId: null };
  }

  const secret = jwtSecret();
  if (!secret) return null;
  const payload = verifyJwtHs256(token, secret);
  if (!payload) return null;

  if (payload["role"] === "service_role") return { role: "service_role", userId: null };
  if (payload["role"] === "authenticated" && typeof payload["sub"] === "string" && payload["sub"].length > 0) {
    return { role: "authenticated", userId: payload["sub"] };
  }
  return { role: "anon", userId: null };
}

function sanitizeObjectPath(raw: string): string | null {
  const decoded = safeDecodeSegment(raw);
  if (decoded === null) return null;
  const clean = decoded.replace(/^\/+/, "").trim();
  if (!clean || clean.includes("\0") || clean.includes("\\") || clean.length > 500) return null;
  const segments = clean.split("/");
  for (const seg of segments) {
    if (!seg || seg === "." || seg === ".." || seg.startsWith("..")) return null;
  }
  return segments.join("/");
}

function safeDiskPath(bucket: string, objectName: string): string | null {
  const root = path.resolve(storageRoot(), bucket);
  const resolved = path.resolve(root, objectName);
  if (!resolved.startsWith(`${root}${path.sep}`)) return null;
  return resolved;
}

function signDownloadToken(bucket: string, objectName: string, expiresAtSec: number): string {
  const key = storageSigningKey();
  if (!key) throw new Error("Storage signing key not configured");
  const payload = `${bucket}\n${objectName}\n${expiresAtSec}`;
  return createHmac("sha256", key).update(payload).digest("base64url");
}

function verifyDownloadToken(bucket: string, objectName: string, expiresAtSec: number, sig: string): boolean {
  const key = storageSigningKey();
  if (!key || !Number.isFinite(expiresAtSec) || expiresAtSec * 1000 < Date.now()) return false;
  const expected = signDownloadToken(bucket, objectName, expiresAtSec);
  return safeEqual(expected, sig);
}

function jsonErr(message: string, status: number): Response {
  return Response.json({ statusCode: String(status), error: message, message }, { status });
}

async function withRls<T>(
  identity: VerifiedIdentity,
  fn: (tx: import("postgres").TransactionSql) => Promise<T>,
): Promise<T> {
  const { getPg } = await import("@/lib/pg.server");
  const sql = getPg();
  const result = await sql.begin(async (tx) => {
    if (identity.role === "service_role") {
      await tx`SELECT set_config('request.jwt.claim.role', 'service_role', true)`;
      await tx`SET LOCAL ROLE service_role`;
    } else if (identity.role === "authenticated" && identity.userId) {
      await tx`SELECT set_config('request.jwt.claim.sub', ${identity.userId}, true), set_config('request.jwt.claim.role', 'authenticated', true)`;
      await tx`SET LOCAL ROLE authenticated`;
    } else {
      await tx`SELECT set_config('request.jwt.claim.role', 'anon', true)`;
      await tx`SET LOCAL ROLE anon`;
    }
    return fn(tx);
  });
  return result as T;
}

async function handleUpload(request: Request, bucket: string, objectName: string, upsert: boolean): Promise<Response> {
  if (!ALLOWED_BUCKETS.has(bucket)) return jsonErr("Bucket not found", 404);
  const identity = resolveIdentity(request);
  if (!identity || identity.role === "anon") return jsonErr("Unauthorized", 401);

  const contentType = (request.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  let bodyBytes: Uint8Array;
  let mimeType = contentType || "application/octet-stream";

  if (contentType === "multipart/form-data") {
    const form = await request.formData();
    const fileEntry = form.get("") ?? form.get("file");
    if (!fileEntry || typeof fileEntry === "string") return jsonErr("No file uploaded", 400);
    bodyBytes = new Uint8Array(await fileEntry.arrayBuffer());
    mimeType = (fileEntry.type || "application/octet-stream").toLowerCase();
  } else {
    bodyBytes = new Uint8Array(await request.arrayBuffer());
  }

  if (bodyBytes.byteLength === 0) return jsonErr("Empty file", 400);
  if (bodyBytes.byteLength > MAX_UPLOAD_BYTES) return jsonErr("File exceeds 10 MB limit", 413);
  if (!ALLOWED_MIME.has(mimeType)) return jsonErr(`File type not allowed: ${mimeType}`, 415);

  const diskPath = safeDiskPath(bucket, objectName);
  if (!diskPath) return jsonErr("Invalid path", 400);

  const newObjectId = randomUUID();
  const metadata = { mimetype: mimeType, size: bodyBytes.byteLength };
  let savedId: string = newObjectId;
  let insertedNew = false;

  try {
    const row = await withRls(identity, async (tx) => {
      if (upsert) {
        const [r] = await tx`
          INSERT INTO storage.objects (id, bucket_id, name, owner, metadata)
          VALUES (${newObjectId}, ${bucket}, ${objectName}, ${identity.userId}, ${tx.json(metadata)})
          ON CONFLICT (bucket_id, name) DO UPDATE
          SET metadata = EXCLUDED.metadata, updated_at = now()
          RETURNING id
        `;
        return r as { id: string } | undefined;
      }
      const [r] = await tx`
        INSERT INTO storage.objects (id, bucket_id, name, owner, metadata)
        VALUES (${newObjectId}, ${bucket}, ${objectName}, ${identity.userId}, ${tx.json(metadata)})
        RETURNING id
      `;
      return r as { id: string } | undefined;
    });
    if (row?.id) {
      savedId = row.id;
      insertedNew = row.id === newObjectId;
    }
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === "42501") return jsonErr("Forbidden", 403);
    if (code === "23505") return jsonErr("The resource already exists", 409);
    console.error("[storage] metadata write failed:", err instanceof Error ? err.message : err);
    return jsonErr("Storage metadata error", 500);
  }

  const tmpPath = `${diskPath}.${randomUUID()}.tmp`;
  try {
    await mkdir(path.dirname(diskPath), { recursive: true });
    await writeFile(tmpPath, bodyBytes);
    await rename(tmpPath, diskPath);
  } catch (err) {
    await rm(tmpPath, { force: true }).catch(() => {});
    if (insertedNew) {
      await withRls({ role: "service_role", userId: null }, async (tx) => {
        await tx`DELETE FROM storage.objects WHERE id = ${savedId}`;
      }).catch(() => {});
    }
    console.error("[storage] disk write failed:", err instanceof Error ? err.message : err);
    return jsonErr("Failed to save file", 500);
  }

  return Response.json({ Key: `${bucket}/${objectName}`, Id: savedId }, { status: 200 });
}

async function handleDownload(request: Request, bucket: string, objectName: string, skipAuthForSigned: boolean): Promise<Response> {
  if (!ALLOWED_BUCKETS.has(bucket)) return jsonErr("Bucket not found", 404);
  const diskPath = safeDiskPath(bucket, objectName);
  if (!diskPath) return jsonErr("Invalid path", 400);

  let row: { metadata: { mimetype?: string; size?: number } | null } | undefined;
  if (skipAuthForSigned) {
    const url = new URL(request.url);
    const sig = url.searchParams.get("token") ?? "";
    const exp = Number(url.searchParams.get("exp") ?? "0");
    if (!verifyDownloadToken(bucket, objectName, exp, sig)) return jsonErr("Invalid or expired link", 403);
    row = await withRls({ role: "service_role", userId: null }, async (tx) => {
      const [found] = await tx`SELECT metadata FROM storage.objects WHERE bucket_id = ${bucket} AND name = ${objectName} LIMIT 1`;
      return found as { metadata: { mimetype?: string; size?: number } | null } | undefined;
    });
  } else {
    const identity = resolveIdentity(request);
    if (!identity || identity.role === "anon") return jsonErr("Unauthorized", 401);
    row = await withRls(identity, async (tx) => {
      const [found] = await tx`SELECT metadata FROM storage.objects WHERE bucket_id = ${bucket} AND name = ${objectName} LIMIT 1`;
      return found as { metadata: { mimetype?: string; size?: number } | null } | undefined;
    });
  }

  if (!row) return jsonErr("Object not found", 404);

  try {
    const info = await stat(diskPath);
    if (!info.isFile()) return jsonErr("Object not found", 404);
    const data = await readFile(diskPath);
    const mimeType = row.metadata?.mimetype ?? "application/octet-stream";
    return new Response(new Uint8Array(data), {
      status: 200,
      headers: {
        "content-type": mimeType,
        "content-length": String(info.size),
        "cache-control": "private, max-age=300",
        "x-content-type-options": "nosniff",
      },
    });
  } catch {
    return jsonErr("Object file missing on disk", 404);
  }
}

async function handleList(request: Request, bucket: string): Promise<Response> {
  if (!ALLOWED_BUCKETS.has(bucket)) return jsonErr("Bucket not found", 404);
  const identity = resolveIdentity(request);
  if (!identity || identity.role === "anon") return jsonErr("Unauthorized", 401);

  const body = (await request.json().catch(() => ({}))) as {
    prefix?: string;
    limit?: number;
    offset?: number;
  };
  const prefix = (body.prefix ?? "").replace(/^\/+/, "");
  const limit = Math.min(1000, Math.max(1, Number(body.limit ?? 100)));
  const offset = Math.max(0, Number(body.offset ?? 0));
  const normalizedPrefix = prefix && !prefix.endsWith("/") ? `${prefix}/` : prefix;

  const rows = await withRls(identity, async (tx) => {
    const pattern = normalizedPrefix ? `${normalizedPrefix.replace(/[%_\\]/g, "\\$&")}%` : "%";
    return tx`
      SELECT id, name, owner, metadata, created_at, updated_at, last_accessed_at
      FROM storage.objects
      WHERE bucket_id = ${bucket} AND name LIKE ${pattern}
      ORDER BY name ASC
      LIMIT ${limit} OFFSET ${offset}
    `;
  });

  const prefixLen = normalizedPrefix.length;
  const seenFolders = new Set<string>();
  const items: unknown[] = [];
  for (const r of rows as unknown as Array<{
    id: string;
    name: string;
    owner: string | null;
    metadata: Record<string, unknown> | null;
    created_at: string;
    updated_at: string;
    last_accessed_at: string;
  }>) {
    const rel = r.name.slice(prefixLen);
    const slashIdx = rel.indexOf("/");
    if (slashIdx >= 0) {
      const folder = rel.slice(0, slashIdx);
      if (!seenFolders.has(folder)) {
        seenFolders.add(folder);
        items.push({ name: folder, id: null, updated_at: null, created_at: null, last_accessed_at: null, metadata: null });
      }
    } else if (rel) {
      items.push({
        name: rel,
        id: r.id,
        owner: r.owner,
        metadata: r.metadata,
        created_at: r.created_at,
        updated_at: r.updated_at,
        last_accessed_at: r.last_accessed_at,
      });
    }
  }
  return Response.json(items);
}

async function handleDeleteBatch(request: Request, bucket: string): Promise<Response> {
  if (!ALLOWED_BUCKETS.has(bucket)) return jsonErr("Bucket not found", 404);
  const identity = resolveIdentity(request);
  if (!identity || identity.role === "anon") return jsonErr("Unauthorized", 401);

  const body = (await request.json().catch(() => ({}))) as { prefixes?: string[] };
  const rawNames = Array.isArray(body.prefixes) ? body.prefixes : [];
  const names = rawNames.map((n) => sanitizeObjectPath(String(n))).filter((n): n is string => n !== null);
  if (!names.length) return Response.json([]);

  const deleted = await withRls(identity, async (tx) => {
    return tx`
      DELETE FROM storage.objects
      WHERE bucket_id = ${bucket} AND name = ANY(${names})
      RETURNING id, bucket_id, name
    `;
  });

  for (const row of deleted as unknown as Array<{ name: string }>) {
    const diskPath = safeDiskPath(bucket, row.name);
    if (diskPath) await unlink(diskPath).catch(() => {});
  }
  return Response.json(deleted);
}

async function handleCreateSignedUrl(request: Request, bucket: string, objectName: string): Promise<Response> {
  if (!ALLOWED_BUCKETS.has(bucket)) return jsonErr("Bucket not found", 404);
  const identity = resolveIdentity(request);
  if (!identity || identity.role === "anon") return jsonErr("Unauthorized", 401);

  const found = await withRls(identity, async (tx) => {
    const [row] = await tx`SELECT id FROM storage.objects WHERE bucket_id = ${bucket} AND name = ${objectName} LIMIT 1`;
    return row;
  });
  if (!found) return jsonErr("Object not found", 404);

  const body = (await request.json().catch(() => ({}))) as { expiresIn?: number };
  const ttl = Math.min(3600 * 24, Math.max(30, Number(body.expiresIn ?? 3600)));
  const exp = Math.floor(Date.now() / 1000) + ttl;
  const token = signDownloadToken(bucket, objectName, exp);
  const encodedPath = objectName.split("/").map(encodeURIComponent).join("/");
  return Response.json({
    signedURL: `/object/sign/${encodeURIComponent(bucket)}/${encodedPath}?token=${encodeURIComponent(token)}&exp=${exp}`,
  });
}

function parseSplat(splat: string): string[] {
  return splat.split("/").filter(Boolean);
}

export const Route = createFileRoute("/storage/v1/$")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const parts = parseSplat(params._splat ?? "");
        if (parts[0] === "object" && parts[1] === "sign" && parts.length >= 4) {
          const bucket = safeDecodeSegment(parts[2] ?? "");
          const objectName = sanitizeObjectPath(parts.slice(3).join("/"));
          if (!bucket || !objectName) return jsonErr("Invalid path", 400);
          return handleDownload(request, bucket, objectName, true);
        }
        if (parts[0] === "object" && parts[1] === "authenticated" && parts.length >= 4) {
          const bucket = safeDecodeSegment(parts[2] ?? "");
          const objectName = sanitizeObjectPath(parts.slice(3).join("/"));
          if (!bucket || !objectName) return jsonErr("Invalid path", 400);
          return handleDownload(request, bucket, objectName, false);
        }
        if (parts[0] === "object" && parts.length >= 3) {
          const bucket = safeDecodeSegment(parts[1] ?? "");
          const objectName = sanitizeObjectPath(parts.slice(2).join("/"));
          if (!bucket || !objectName) return jsonErr("Invalid path", 400);
          return handleDownload(request, bucket, objectName, false);
        }
        return jsonErr("Not found", 404);
      },
      POST: async ({ request, params }) => {
        const parts = parseSplat(params._splat ?? "");
        if (parts[0] === "object" && parts[1] === "list" && parts.length === 3) {
          const bucket = safeDecodeSegment(parts[2] ?? "");
          if (!bucket) return jsonErr("Invalid bucket", 400);
          return handleList(request, bucket);
        }
        if (parts[0] === "object" && parts[1] === "sign" && parts.length >= 4) {
          const bucket = safeDecodeSegment(parts[2] ?? "");
          const objectName = sanitizeObjectPath(parts.slice(3).join("/"));
          if (!bucket || !objectName) return jsonErr("Invalid path", 400);
          return handleCreateSignedUrl(request, bucket, objectName);
        }
        if (parts[0] === "object" && parts.length >= 3) {
          const bucket = safeDecodeSegment(parts[1] ?? "");
          const objectName = sanitizeObjectPath(parts.slice(2).join("/"));
          if (!bucket || !objectName) return jsonErr("Invalid path", 400);
          const upsert = request.headers.get("x-upsert") === "true";
          return handleUpload(request, bucket, objectName, upsert);
        }
        return jsonErr("Not found", 404);
      },
      PUT: async ({ request, params }) => {
        const parts = parseSplat(params._splat ?? "");
        if (parts[0] === "object" && parts.length >= 3) {
          const bucket = safeDecodeSegment(parts[1] ?? "");
          const objectName = sanitizeObjectPath(parts.slice(2).join("/"));
          if (!bucket || !objectName) return jsonErr("Invalid path", 400);
          return handleUpload(request, bucket, objectName, true);
        }
        return jsonErr("Not found", 404);
      },
      DELETE: async ({ request, params }) => {
        const parts = parseSplat(params._splat ?? "");
        if (parts[0] === "object" && parts.length === 2) {
          const bucket = safeDecodeSegment(parts[1] ?? "");
          if (!bucket) return jsonErr("Invalid bucket", 400);
          return handleDeleteBatch(request, bucket);
        }
        if (parts[0] === "object" && parts.length >= 3) {
          const bucket = safeDecodeSegment(parts[1] ?? "");
          const objectName = sanitizeObjectPath(parts.slice(2).join("/"));
          if (!bucket || !objectName) return jsonErr("Invalid path", 400);
          const identity = resolveIdentity(request);
          if (!identity || identity.role === "anon") return jsonErr("Unauthorized", 401);
          const deleted = await withRls(identity, async (tx) => {
            return tx`DELETE FROM storage.objects WHERE bucket_id = ${bucket} AND name = ${objectName} RETURNING id, name`;
          });
          if ((deleted as unknown[]).length === 0) return jsonErr("Object not found", 404);
          const diskPath = safeDiskPath(bucket, objectName);
          if (diskPath) await unlink(diskPath).catch(() => {});
          return Response.json({ message: "Successfully deleted" });
        }
        return jsonErr("Not found", 404);
      },
    },
  },
});
