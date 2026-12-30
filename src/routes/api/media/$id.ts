// Secure VPS media delivery route: GET /api/media/<uuid>?variant=orig|opt|thumb|sm|md|lg
// Public assets: immutable cache + ETag + 304 support.
// Private assets: requires valid authenticated user managing the business (or Master Admin).
import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { createPublicClient } from "@/lib/public-client.server";
import { externalMediaUrl } from "@/lib/media-rules";
import { readMediaFile } from "@/lib/media.server";
import { asUntypedDb } from "@/lib/untyped-db";

function userClient(token: string) {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("Server is not configured.");
  return createClient<Database>(url, key, {
    global: {
      headers: { Authorization: `Bearer ${token}` },
      fetch: (input, init) => {
        const h = new Headers(init?.headers);
        if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`) h.delete("Authorization");
        h.set("apikey", key);
        return fetch(input, { ...init, headers: h });
      },
    },
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
}

interface MediaAssetRow {
  id: string;
  business_id: string | null;
  owner_user_id: string | null;
  storage_path: string;
  optimized_path: string | null;
  thumbnail_path: string | null;
  variant_paths: Record<string, string> | null;
  mime_type: string;
  access_type: "public" | "private";
  sha256: string | null;
  status: string;
  original_filename: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const Route = createFileRoute("/api/media/$id")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        if (!UUID_RE.test(params.id)) return new Response("Invalid media id", { status: 400 });
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: asset, error } = await asUntypedDb(supabaseAdmin)
          .from<MediaAssetRow>("vps_media_assets")
          .select(
            "id, business_id, owner_user_id, storage_path, optimized_path, thumbnail_path, variant_paths, mime_type, access_type, sha256, status, original_filename",
          )
          .eq("id", params.id)
          .eq("status", "active")
          .maybeSingle();

        if (error || !asset) return new Response("Not found", { status: 404 });

        const extUrl = externalMediaUrl(asset.variant_paths);
        if (extUrl) {
          return new Response(null, {
            status: 302,
            headers: {
              Location: extUrl,
              "Cache-Control": "public, max-age=3600",
            },
          });
        }

        // Enforce strict authorization for private assets
        if (asset.access_type === "private") {
          const authHeader = request.headers.get("authorization") || "";
          const token = authHeader.toLowerCase().startsWith("bearer ")
            ? authHeader.slice(7).trim()
            : "";
          if (!token) return new Response("Authentication required", { status: 401 });
          const pub = createPublicClient();
          const { data: userRes } = await pub.auth.getUser(token);
          const uid = userRes?.user?.id;
          if (!uid) return new Response("Unauthorized", { status: 401 });
          const { data: isAdmin } = await supabaseAdmin.rpc("has_role", {
            _user_id: uid,
            _role: "admin",
          });
          const allowedOwner = asset.owner_user_id && asset.owner_user_id === uid;
          let allowedBiz = false;
          if (!isAdmin && !allowedOwner && asset.business_id) {
            const sb = userClient(token);
            const { data: mgr } = await sb.rpc("can_manage_business", {
              _business_id: asset.business_id,
            });
            allowedBiz = mgr === true;
          }
          if (!isAdmin && !allowedOwner && !allowedBiz)
            return new Response("Forbidden", { status: 403 });
        }

        const url = new URL(request.url);
        const variant = (url.searchParams.get("variant") || "opt").toLowerCase();
        const variants = (asset.variant_paths ?? {}) as Record<string, string>;
        let relPath: string = asset.storage_path;
        let contentType: string = asset.mime_type;

        if (variant === "thumb" && ((Object.hasOwn(variants, "thumb") && variants["thumb"]) || asset.thumbnail_path)) {
          relPath = (Object.hasOwn(variants, "thumb") && variants["thumb"]) || asset.thumbnail_path || relPath;
          contentType = "image/webp";
        } else if (variant !== "orig" && Object.hasOwn(variants, variant) && variants[variant]) {
          relPath = variants[variant]!;
          contentType = "image/webp";
        } else if (variant === "opt" && asset.optimized_path) {
          relPath = asset.optimized_path;
          contentType = "image/webp";
        }

        const etag = `"${asset.sha256 ? String(asset.sha256).slice(0, 16) : asset.id}-${variant}"`;
        if (request.headers.get("if-none-match") === etag) {
          return new Response(null, { status: 304, headers: { ETag: etag } });
        }

        try {
          const buf = await readMediaFile(relPath);
          return new Response(new Uint8Array(buf), {
            status: 200,
            headers: {
              "Content-Type": contentType,
              "Content-Length": String(buf.length),
              "X-Content-Type-Options": "nosniff",
              ETag: etag,
              "Cache-Control":
                asset.access_type === "public"
                  ? "public, max-age=31536000, immutable"
                  : "private, max-age=300",
            },
          });
        } catch {
          return new Response("File missing on storage", { status: 404 });
        }
      },
    },
  },
});
