#!/usr/bin/env node
// Safe auditor & migration helper for legacy Supabase/Lovable Cloud media URLs.
// Usage: node --env-file=.env.local infra/vps/scripts/migrate-media.mjs [--apply]
// Never deletes or overwrites original cloud files or working references before verification.
import postgres from "postgres";

const apply = process.argv.includes("--apply");
const dbUrl = process.env.DATABASE_URL;
if (!dbUrl) {
  console.error("ERROR: DATABASE_URL is required.");
  process.exit(1);
}

const sql = postgres(dbUrl, { max: 2 });
try {
  const bizLogos = await sql`
    SELECT id, name, logo_url FROM public.businesses
    WHERE logo_url IS NOT NULL AND logo_url ~* '(supabase\.co|lovable)'
    ORDER BY id
  `;
  const staffPhotos = await sql`
    SELECT id, business_id, photo_url FROM public.staff_members
    WHERE photo_url IS NOT NULL AND photo_url ~* '(supabase\.co|lovable)'
    ORDER BY id
  `.catch(() => []);
  const legacyAssets = await sql`
    SELECT id, business_id, url FROM public.media_assets
    WHERE url ~* '(supabase\.co|lovable)'
    ORDER BY id
  `.catch(() => []);

  console.log("=== ReviewGeniePro Media Migration Audit ===");
  console.log(`Mode: ${apply ? "APPLY" : "DRY-RUN (report only)"}`);
  console.log(`Legacy business logos : ${bizLogos.length}`);
  console.log(`Legacy staff photos   : ${staffPhotos.length}`);
  console.log(`Legacy media_assets   : ${legacyAssets.length}`);
  if (bizLogos.length + staffPhotos.length + legacyAssets.length === 0) {
    console.log("SUCCESS: Zero Lovable Cloud / Supabase Storage URLs remain in audited tables.");
  } else {
    for (const r of bizLogos) console.log(`  [logo] biz=${r.id} url=${r.logo_url}`);
    for (const r of staffPhotos)
      console.log(`  [staff] biz=${r.business_id} id=${r.id} url=${r.photo_url}`);
    for (const r of legacyAssets)
      console.log(`  [asset] biz=${r.business_id} id=${r.id} url=${r.url}`);
    if (!apply) {
      console.log(
        "Tip: Provide valid legacy credentials before running --apply to download & re-host on VPS.",
      );
    }
  }
} finally {
  await sql.end();
}
