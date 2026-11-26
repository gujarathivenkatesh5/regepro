import { describe, expect, it } from "vitest";
import {
  UNIVERSAL_ICONS, detectDuplicateKeys, detectMissingMappings, resolveIcon, sanitizeSvg,
} from "@/lib/icon-registry";

describe("Universal SVG icon registry", () => {
  it("has no duplicate built-in icon keys", () => {
    expect(detectDuplicateKeys(UNIVERSAL_ICONS.map((i) => i.id))).toEqual([]);
  });

  it("resolves industries, food dishes, services, and platforms", () => {
    expect(resolveIcon("food_beverage").id).toBe("ind.food");
    expect(resolveIcon("Hyderabadi Dum Biryani", "food").id).toBe("food.biryani");
    expect(resolveIcon("Masala Dosa", "food").id).toBe("food.south_indian");
    expect(resolveIcon("Google Business Profile", "platform").id).toBe("plat.google");
  });

  it("detects missing mappings for unknown targets", () => {
    expect(detectMissingMappings(["food_beverage", "quantum_teleportation"])).toEqual(["quantum_teleportation"]);
  });

  it("accepts clean SVGs and rejects scripts, event handlers, and external links", () => {
    expect(sanitizeSvg('<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>').ok).toBe(true);
    expect(sanitizeSvg('<svg><script>alert(1)</script></svg>').ok).toBe(false);
    expect(sanitizeSvg('<svg onload="alert(1)"><circle r="5"/></svg>').ok).toBe(false);
    expect(sanitizeSvg('<svg><image href="https://evil.example/x.png"/></svg>').ok).toBe(false);
    expect(sanitizeSvg('<svg><foreignObject><div>hi</div></foreignObject></svg>').ok).toBe(false);
  });
});