import { describe, expect, it } from "vitest";
import { assessReviewQuality, countWords, repairReviewText } from "@/lib/review-quality";

describe("universal deterministic review quality engine", () => {
  it("repairs double honorifics, glued punctuation, English typos, stutter words, and code fences", () => {
    const raw = '```text\nHere is your 5-star review:\nMr. Venkatesh garu helped with the the entire event,momments were great.\n```';
    const out = repairReviewText(raw, "Telugu (Roman script)");
    expect(out.text).toBe("Venkatesh garu helped with the entire event, moments were great.");
    expect(out.repairs).toEqual(
      expect.arrayContaining(["code_fence", "preamble_or_markup", "spacing", "double_honorific", "duplicate_word", "english_typo"]),
    );
  });

  it("repairs unambiguous clipped Roman Telugu spellings without touching English drafts", () => {
    const te = repairReviewText("Nenu chesukunanu, athana panlu chusukunaru.", "Telugu (Roman script)");
    expect(te.text).toBe("Nenu chesukunnanu, ayana panulu chusukunnaru.");
    expect(te.repairs).toContain("roman_telugu_spelling");

    const en = repairReviewText("Good experience, definitely recommend.", "English");
    expect(en.text).toBe("Good experience, definitely recommend.");
    expect(en.repairs).toEqual([]);
  });

  it("preserves paragraph breaks and handles script normalization", () => {
    const out = repairReviewText("First para here.\n\n\n\nSecond para ఉంది.", "Telugu (Roman script)");
    expect(out.text).toBe("First para here.\n\nSecond para undi.");
    expect(out.repairs).toContain("script_normalized");
    expect(out.scriptProblem).toBeNull();
  });

  it("flags mixed clusive pronouns, English sentence leaks, word target misses, and missing items", () => {
    const report = assessReviewQuality({
      text: "Manam book chesam. Memu happy ga feel ayyamu. Glad I picked them for this special occasion.",
      language: "Telugu (Roman script)",
      length: "long",
      expectedItems: ["Traditional Photography", "Candid Photography"],
    });
    expect(report.inLengthRange).toBe(false);
    expect(report.warnings).toEqual(
      expect.arrayContaining([
        "below_word_target",
        "mixed_telugu_inclusive_exclusive",
        "english_sentence_leak",
        "missing_selected_item",
      ]),
    );
    expect(report.warnings.some((w) => /^expected_\d+_paragraphs$/.test(w))).toBe(false);
    expect(report.missingItems).toEqual(["Traditional Photography", "Candid Photography"]);
    expect(report.score).toBeLessThan(60);
  });

  it("gives a clean 100 score when length, script, pronouns, and selected items match", () => {
    const text = "I booked them for a complete home cleaning service. The Deep Kitchen Cleaning removed all grease carefully. The Bathroom Sanitizing left every tile fresh and spotless without any harsh smell. Arriving right on schedule made the whole morning easy to manage.";
    const report = assessReviewQuality({
      text,
      language: "English",
      length: "short",
      expectedItems: ["Deep Kitchen Cleaning", "Bathroom Sanitizing"],
    });
    expect(countWords(text)).toBe(41);
    expect(report.inLengthRange).toBe(true);
    expect(report.warnings).toEqual([]);
    expect(report.score).toBe(100);
  });

  it("repairs real-world Tenglish errors and SMS shorthand caught in live drafts", () => {
    const raw = "Team crt ga time ki vacharu, traditional mariyu candid renduti kuda andarki nachayi. Output chala baga ochindi, unna andi, chala manchi decision ani pinchindi.";
    const out = repairReviewText(raw, "Telugu (Roman script)");
    expect(out.text).toBe("Team correct ga time ki vacharu, traditional and candid rendintini kuda andariki nachayi. Output chala baga vachindi, undi andi, chala manchi decision anipinchindi.");
    expect(out.repairs).toEqual(expect.arrayContaining(["sms_shorthand", "roman_telugu_spelling"]));
  });

  it("flags Telugu singular/plural verb clash, positive 'kani' misuse, and textbook Indic words", () => {
    const bad = assessReviewQuality({
      text: "Vivaham kosam memu photography book chesukunnanu, kani team chala baga manage chesaru.",
      language: "Telugu (Roman script)",
      length: "very_short",
      expectedItems: [],
    });
    expect(bad.warnings).toEqual(
      expect.arrayContaining([
        "mixed_telugu_singular_plural",
        "positive_contrast_misuse",
        "textbook_indic_word",
      ]),
    );
  });

  it("does not raise false missing_selected_item warnings for native-script Indic drafts", () => {
    const report = assessReviewQuality({
      text: "సేవ చాలా బాగుంది. సమయానికి పూర్తి చేసి చాలా స్పష్టంగా వివరించారు.",
      language: "Telugu",
      length: "very_short",
      expectedItems: ["Wedding Photography", "Candid Photography"],
    });
    expect(report.missingItems).toEqual([]);
    expect(report.warnings).not.toContain("missing_selected_item");
  });

  it("strips leaked meta-check preambles, fixes 'dhairyam isthu', and aligns plural recommend endings", () => {
    const raw = "Final outputs final check passed. Review text:\n\nChala manchi quality tho maa pelli kosam services book chesukunnamu. Team prathi vishayam lo dhairyam isthu, patience tho help chesaru. Similar events plan chese andariki recommend chestanu.";
    const out = repairReviewText(raw, "Telugu (Roman script)");
    expect(out.text.startsWith("Chala manchi quality")).toBe(true);
    expect(out.text).not.toContain("Final check");
    expect(out.text).not.toContain("Review text");
    expect(out.text).toContain("support isthu");
    expect(out.text).toContain("recommend chestamu.");
    expect(out.repairs).toEqual(expect.arrayContaining(["preamble_or_markup", "roman_telugu_spelling"]));
  });

  it("flags omitted selected staff and staff notes, while handling honorifics cleanly", () => {
    const missing = assessReviewQuality({
      text: "Great clinic and timely checkup. The process was smooth and clear from start to finish.",
      language: "English",
      length: "very_short",
      expectedStaff: ["Dr. Ramesh"],
      staffNotes: { "Dr. Ramesh": "explained every scan patiently" },
    });
    expect(missing.warnings).toContain("missing_selected_staff");
    expect(missing.warnings).toContain("missing_staff_note");

    const present = assessReviewQuality({
      text: "Ramesh explained every scan clearly and answered our questions without rushing the appointment.",
      language: "English",
      length: "very_short",
      expectedStaff: ["Dr. Ramesh"],
      staffNotes: { "Dr. Ramesh": "explained every scan patiently" },
    });
    expect(present.warnings).not.toContain("missing_selected_staff");
    expect(present.warnings).not.toContain("missing_staff_note");
  });

  it("merges choppy 3-4 micro-paragraphs on medium reviews while preserving balanced text and flagging Dependable", () => {
    const fragmented = [
      "Booked them for a deep kitchen clean and balcony wash last weekend morning.",
      "Every corner was scrubbed carefully and the team arrived right on schedule.",
      "Communication stayed clear throughout the visit with no surprise charges at billing.",
      "Happy with how fresh everything looks and glad we picked them.",
    ].join("\n\n");
    const before = assessReviewQuality({
      text: `${fragmented} Dependable team.`,
      language: "English",
      length: "medium",
    });
    expect(before.warnings).toEqual(expect.arrayContaining(["micro_paragraphs", "ai_cliche_phrase"]));

    const repaired = repairReviewText(fragmented, "English");
    expect(repaired.repairs).toContain("merged_micro_paragraphs");
    expect(repaired.text.split(/\n{2,}/)).toHaveLength(2);
    expect(countWords(repaired.text)).toBe(countWords(fragmented));
  });
});
