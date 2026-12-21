import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { detectBrowserReviewUiLanguage } from "@/lib/review-page-config";
import {
  mergeStarterPack,
  starterPacksForBusinessType,
  VERTICAL_STARTER_PACKS,
} from "@/lib/vertical-starter-packs";

const read = (rel: string) => readFileSync(resolve(process.cwd(), rel), "utf8");

describe("vertical starter packs (non-destructive 1-click onboarding)", () => {
  it("prioritizes industry-matching packs first and merges idempotently without losing existing items", () => {
    expect(VERTICAL_STARTER_PACKS.length).toBeGreaterThanOrEqual(10);
    const photoPacks = starterPacksForBusinessType("photography_videography");
    expect(photoPacks[0]?.id).toBe("photography");

    const foodPacks = starterPacksForBusinessType("food_beverage");
    expect(foodPacks[0]?.id).toBe("restaurant");

    const existing = [
      {
        name: "Wedding Photography",
        service_type: "one-time",
        service_category: "General",
        sub_services: ["My Custom Drone Shot", "Traditional Photography"],
      },
    ];
    const first = mergeStarterPack(existing, photoPacks[0]!, (def) => ({
      name: def.name,
      service_type: def.service_type,
      service_category: def.service_category,
      sub_services: [...def.sub_services],
    }));
    expect(first.addedServices).toBe(photoPacks[0]!.services.length - 1);
    const wedding = first.next.find((s) => s.name === "Wedding Photography")!;
    expect(wedding.sub_services).toContain("My Custom Drone Shot");
    expect(wedding.sub_services).toContain("Candid Photography");
    expect(wedding.sub_services.filter((x) => x === "Traditional Photography").length).toBe(1);

    // Repeating the merge adds zero duplicates.
    const second = mergeStarterPack(first.next, photoPacks[0]!, (def) => ({
      name: def.name,
      service_type: def.service_type,
      service_category: def.service_category,
      sub_services: [...def.sub_services],
    }));
    expect(second.addedServices).toBe(0);
    expect(second.addedSubs).toBe(0);
  });
});

describe("browser review-page UI language detection", () => {
  it("maps BCP-47 locales and Accept-Language headers to canonical REVIEW_LANGUAGES IDs", () => {
    expect(detectBrowserReviewUiLanguage("te-IN,te;q=0.9,en;q=0.8")).toBe("Telugu");
    expect(detectBrowserReviewUiLanguage("hi-IN")).toBe("Hindi");
    expect(detectBrowserReviewUiLanguage("ta")).toBe("Tamil");
    expect(detectBrowserReviewUiLanguage("en-IN,en;q=0.9")).toBe("Indian English");
    expect(detectBrowserReviewUiLanguage("fr-FR,hi;q=0.7")).toBe("French");
    expect(detectBrowserReviewUiLanguage("de-DE")).toBe("German");
    expect(detectBrowserReviewUiLanguage("es-ES")).toBe("Spanish");
    expect(detectBrowserReviewUiLanguage("ar-AE")).toBe("Arabic");
    expect(detectBrowserReviewUiLanguage("ja-JP")).toBe("Japanese");
    expect(detectBrowserReviewUiLanguage("ko-KR")).toBe("Korean");
    expect(detectBrowserReviewUiLanguage("zh-CN")).toBe("Chinese (Simplified)");
    expect(detectBrowserReviewUiLanguage("id-ID")).toBe("Indonesian");
    expect(detectBrowserReviewUiLanguage("tl-PH")).toBe("Filipino");
    expect(detectBrowserReviewUiLanguage("th-TH")).toBe("Thai");
    expect(detectBrowserReviewUiLanguage("ru-RU")).toBe("Russian");
    expect(detectBrowserReviewUiLanguage("is-IS")).toBe("English");
    expect(detectBrowserReviewUiLanguage("")).toBe("English");
  });
});

describe("atomic queue RPC & display_key encryption invariants", () => {
  it("ships additive 20-atomic-automation-queue.sql wired in migrate-db.sh and background-job-runner", () => {
    const sql = read("infra/vps/postgres/20-atomic-automation-queue.sql");
    expect(sql).toContain("FOR UPDATE SKIP LOCKED");
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.claim_automation_queue_batch");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.claim_automation_queue_batch");
    expect(read("infra/vps/scripts/migrate-db.sh")).toContain("20-atomic-automation-queue.sql");
    expect(read("src/lib/background-job-runner.server.ts")).toContain("claim_automation_queue_batch");
  });

  it("encrypts loyalty_counter_terminals.display_key at rest with backward-compatible decryption", () => {
    const src = read("src/lib/loyalty-counter-qr.functions.ts");
    expect(src).toContain("ENCRYPTED_KEY_PREFIX");
    expect(src).toContain("sealDisplayKey");
    expect(src).toContain("unsealDisplayKey");
    expect(src).toContain("encryptSecret");
    expect(src).toContain("decryptSecret");
  });
});
