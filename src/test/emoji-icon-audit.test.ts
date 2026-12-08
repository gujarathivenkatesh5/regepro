// Source audit: interface code must render icons as SVG, never emoji characters.
// Rating stars (★) and check marks are text symbols, not emoji, and are allowed.
// Marketing/AI copy that is deliberately written content (not an icon) is listed in ALLOWED.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOTS = ["src/components", "src/routes"];
const ALLOWED = new Set(["src/components/admin/BrandPanel.tsx"]); // shareable social-post text the admin copies
const EMOJI = /\p{Extended_Pictographic}/u;
const TEXT_SYMBOLS = new Set(["★", "☆", "✓", "✔", "©", "®", "™", "↔", "↩", "↪", "⇄", "▲", "▼", "◀", "▶"]);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.(tsx?|json)$/.test(n) ? [p] : [];
  });
}

describe("no emoji used as interface icons", () => {
  it("components and pages contain no emoji characters", () => {
    const hits: string[] = [];
    for (const f of ROOTS.flatMap((r) => files(join(process.cwd(), r)))) {
      const rel = f.slice(process.cwd().length + 1);
      if (ALLOWED.has(rel)) continue;
      readFileSync(f, "utf8").split("\n").forEach((line, i) => {
        for (const ch of line) if (EMOJI.test(ch) && !TEXT_SYMBOLS.has(ch)) { hits.push(`${rel}:${i + 1} ${ch}`); break; }
      });
    }
    expect(hits).toEqual([]);
  });
});
