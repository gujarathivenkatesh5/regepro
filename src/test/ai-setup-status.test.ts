import { describe, expect, it } from "vitest";
import { planTargets, type FeatureRoute } from "@/lib/ai-features";

const route = (o: Partial<FeatureRoute> = {}): FeatureRoute => ({ provider_id: "P", model: "m1", backup_provider_id: null, backup_model: "", byok_policy: "optional", fallback_to_builtin: false, ...o });
const SETUP = "AI is not set up for this business yet. Add your own AI key.";

describe("own-key setup status", () => {
  it("says 'not set up' only when no key is saved", () => {
    const p = planTargets({ businessRoute: null, platformRoute: route(), allowByok: true, allowPlatform: false, isBusiness: true, hasBusinessKeys: false, hasSavedKeys: false });
    expect(p.reason).toBe(SETUP);
  });
  it("a saved but untested key asks for a test instead of setup", () => {
    const p = planTargets({ businessRoute: null, platformRoute: route(), allowByok: true, allowPlatform: false, isBusiness: true, hasBusinessKeys: false, hasSavedKeys: true });
    expect(p.reason).not.toBe(SETUP);
    expect(p.reason).toMatch(/test/i);
  });
  it("a tested key with no tested model asks for a model test", () => {
    const p = planTargets({ businessRoute: null, platformRoute: route(), allowByok: true, allowPlatform: false, isBusiness: true, hasBusinessKeys: true, hasSavedKeys: true });
    expect(p.fallbackReason).toBe("no_route");
    expect(p.reason).toMatch(/Model Library/);
  });
  it("platform mode without platform approval still runs the business's own key", () => {
    const p = planTargets({ businessRoute: route({ provider_id: "O", model: "own" }), platformRoute: route(), allowByok: true, allowPlatform: false, isBusiness: true, hasBusinessKeys: true, preferredMode: "platform" });
    expect(p.targets).toEqual([{ providerId: "O", model: "own", scope: "business" }]);
    expect(p.reason).toBeUndefined();
  });
  it("platform mode with platform approval skips own keys", () => {
    const p = planTargets({ businessRoute: route({ provider_id: "O", model: "own" }), platformRoute: route(), allowByok: true, allowPlatform: true, isBusiness: true, hasBusinessKeys: true, preferredMode: "platform" });
    expect(p.targets.every((t) => t.scope === "platform")).toBe(true);
  });
});
