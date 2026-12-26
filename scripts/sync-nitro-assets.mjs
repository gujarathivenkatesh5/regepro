// Reconciles Nitro's baked publicAssets metadata in .output/server/index.mjs against
// the final flushed files in .output/public/. Prevents the VitePWA/Workbox race where
// Nitro records a partial /sw.js byte length (truncating sw.js at runtime and causing
// "ServiceWorker script evaluation failed").
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = process.cwd();
const serverEntry = path.resolve(root, ".output/server/index.mjs");
const swPath = path.resolve(root, ".output/public/sw.js");
const pushSwPath = path.resolve(root, ".output/public/push-sw.js");

if (!fs.existsSync(serverEntry)) {
  throw new Error(`[sync-nitro-assets] Missing ${serverEntry}`);
}

for (const script of [swPath, pushSwPath]) {
  if (fs.existsSync(script)) {
    execFileSync(process.execPath, ["--check", script], { stdio: "inherit" });
  }
}

function makeEtag(buf) {
  const hash = crypto
    .createHash("sha1")
    .update(buf)
    .digest("base64")
    .replace(/=+$/, "");
  return `"${buf.length.toString(16)}-${hash}"`;
}

let content = fs.readFileSync(serverEntry, "utf8");
const blockRe =
  /("(\/[^"]+)":\s*\{[^}]*?"etag":\s*)("(?:\\.|[^"])*")([^}]*?"mtime":\s*)"([^"]+)"([^}]*?"size":\s*)(\d+)([^}]*?"path":\s*"([^"]+)"[^}]*?\})/g;

let fixed = 0;
let checked = 0;

content = content.replace(
  blockRe,
  (full, p1, urlPath, _oldEtag, p2, _oldMtime, p3, oldSizeStr, p4, relPath) => {
    checked++;
    const fullPath = path.resolve(path.dirname(serverEntry), relPath);
    if (!fs.existsSync(fullPath)) return full;
    const stat = fs.statSync(fullPath);
    const oldSize = Number(oldSizeStr);
    if (stat.size === oldSize) return full;

    const buf = fs.readFileSync(fullPath);
    const newEtag = makeEtag(buf);
    const newMtime = stat.mtime.toISOString();
    fixed++;
    console.log(
      `[sync-nitro-assets] Fixed ${urlPath}: size ${oldSize} -> ${stat.size} bytes (etag ${newEtag})`,
    );
    return `${p1}${JSON.stringify(newEtag)}${p2}"${newMtime}"${p3}${stat.size}${p4}`;
  },
);

if (fixed > 0) {
  fs.writeFileSync(serverEntry, content, "utf8");
}

// Sanity re-check every asset recorded in Nitro's manifest.
const verifyRe = /"(\/[^"]+)":\s*\{[^}]*"size":\s*(\d+),\s*"path":\s*"([^"]+)"/g;
let m;
let mismatches = 0;
while ((m = verifyRe.exec(content)) !== null) {
  const [, urlPath, recStr, relPath] = m;
  const fullPath = path.resolve(path.dirname(serverEntry), relPath);
  const actual = fs.existsSync(fullPath) ? fs.statSync(fullPath).size : -1;
  if (actual !== Number(recStr)) {
    console.error(`[sync-nitro-assets] STILL MISMATCHED: ${urlPath} recorded=${recStr} actual=${actual}`);
    mismatches++;
  }
}

if (mismatches > 0) {
  throw new Error(`[sync-nitro-assets] ${mismatches} asset size mismatch(es) remain.`);
}

console.log(`[sync-nitro-assets] Verified ${checked} assets (${fixed} fixed, 0 mismatches).`);
