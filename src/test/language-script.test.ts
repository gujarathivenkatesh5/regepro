import { describe, expect, it } from "vitest";
import {
  clusivityPromptNote,
  detectArabicOrUrdu,
  detectInputLanguage,
  enforceScript,
  honorificFor,
  indicNaturalnessBlock,
  isRtlLanguage,
  languageInstruction,
  languageLabel,
  languageMode,
  transliterateToLatin,
} from "@/lib/language-script";
import { classifyReviewReply } from "@/lib/business-context";
import { buildResponsePrompt } from "@/lib/growth-prompts";
import { hasRepetitiveOpeningCliche, hasRepetitiveReplyOpeningCliche, startsWithPronoun } from "@/lib/review-diversity";
import { buildReviewPrompt } from "@/lib/review-prompt";
import { assessReviewQuality, countWords, repairReviewText } from "@/lib/review-quality";
import { resolveEffectiveReplyLanguage } from "@/lib/reply-integration";
import { REVIEW_LANGUAGES } from "@/lib/review-rules";

const NATIVE_CHARS = /[\u0900-\u0D7F]/;

describe("language labels", () => {
  it("shows native script alongside English for native languages", () => {
    expect(languageLabel("Telugu")).toBe("తెలుగు · Telugu");
    expect(languageLabel("Hindi")).toBe("हिन्दी · Hindi");
    expect(languageLabel("Sinhala")).toBe("සිංහල · Sinhala");
  });
  it("names the transliteration modes as the brief asks", () => {
    expect(languageLabel("Telugu (Roman script)")).toBe("Tenglish (Telugu in English Letters)");
    expect(languageLabel("Hindi (Roman script)")).toBe("Hinglish (Hindi in English Letters)");
    expect(languageLabel("Tamil (Roman script)")).toBe("Tanglish (Tamil in English Letters)");
    expect(languageLabel("Kannada (Roman script)")).toBe("Kanglish (Kannada in English Letters)");
    expect(languageLabel("Malayalam (Roman script)")).toBe("Manglish (Malayalam in English Letters)");
    expect(languageLabel("Telugu")).toBe("తెలుగు · Telugu");
  });
  it("keeps existing stored IDs", () => {
    for (const id of ["English", "Telugu", "Hinglish (Hindi + English)", "Telugu + English", "Telugu (Roman script)"]) {
      expect(REVIEW_LANGUAGES).toContain(id);
    }
  });
});

describe("script rules", () => {
  it("Roman modes never keep native letters", () => {
    const r = enforceScript("Chala manchi service ఉంది. Staff చాలా friendly ga మాట్లాడారు.", "Telugu (Roman script)");
    expect(NATIVE_CHARS.test(r.text)).toBe(false);
    expect(r.text).toContain("service undi");
    expect(r.problem).toBeNull();
  });
  it("transliterates common words casually", () => {
    expect(transliterateToLatin("చాలా మంచి")).toBe("chala manchi");
    expect(transliterateToLatin("बहुत")).toBe("bahut");
  });
  it("leaves a clean Roman draft untouched", () => {
    const text = "Chala manchi service andi. Definitely recommend chestanu.";
    expect(enforceScript(text, "Telugu (Roman script)")).toEqual({ text, changed: false, problem: null });
  });
  it("native Telugu keeps Telugu script and moves stray Devanagari letters into it", () => {
    const r = enforceScript("సేవ చాలా బాగుంది क", "Telugu");
    expect(/[\u0900-\u097F]/.test(r.text)).toBe(false);
    expect(r.problem).toBeNull();
  });
  it("flags a native-language draft written in English letters", () => {
    expect(enforceScript("Seva chala bagundi", "Telugu").problem).not.toBeNull();
    expect(enforceScript("Service bahut achhi thi", "Hindi").problem).not.toBeNull();
  });
  it("Hindi stays Devanagari", () => {
    expect(enforceScript("सेवा बहुत अच्छी थी", "Hindi").problem).toBeNull();
  });
  it("classifies modes", () => {
    expect(languageMode("Telugu")).toBe("native");
    expect(languageMode("Telugu (Roman script)")).toBe("roman");
    expect(languageMode("Telugu + English")).toBe("mixed");
    expect(languageMode("English")).toBe("english");
    expect(languageMode("Spanish")).toBe("native");
  });
  it("guards against unknown, invented, and machine-translated wording in every mode", () => {
    expect(languageInstruction("English")).toContain("never invent words");
    expect(languageInstruction("Telugu")).toContain("NOT stiff textbook");
    expect(languageInstruction("Telugu (Roman script)")).toContain("NEVER invent syllables");
    expect(languageInstruction("Telugu (Roman script)")).toContain("NEVER write a whole sentence in English");
    expect(languageInstruction("Telugu (Roman script)")).toContain("never misspelled forms like 'athana'");
    expect(languageInstruction("Telugu (Roman script)")).toContain("NEVER mix 'manam' with 'memu'");
    expect(languageInstruction("Telugu (Roman script)")).toContain("double honorifics");
    expect(languageInstruction("Tamil (Roman script)")).toContain("NEVER inclusive 'naama'");
    expect(languageInstruction("Malayalam (Roman script)")).toContain("NEVER inclusive 'nammal'");
    expect(languageInstruction("Telugu")).toContain("vowel marks/matras");
    expect(languageInstruction("Bengali (Roman script)")).toContain("uni");
    expect(languageInstruction("Spanish")).toContain("Write the whole text in natural, everyday Spanish");
  });
  it("does not flag a non-Indic world language as wrong script", () => {
    expect(enforceScript("Excelente servicio y muy buena atención.", "Spanish").problem).toBeNull();
  });
  it("uses exact language-specific honorifics and Indic naturalness rules (zero English impact)", () => {
    expect(honorificFor("Telugu")).toBe("garu");
    expect(honorificFor("Telugu (Roman script)")).toBe("garu");
    expect(honorificFor("Hindi")).toBe("ji");
    expect(honorificFor("Tamil")).toBe("avargal");
    expect(honorificFor("Kannada")).toBe("avaru");
    expect(indicNaturalnessBlock("English")).toBe("");
    expect(indicNaturalnessBlock("Indian English")).toBe("");
    expect(indicNaturalnessBlock("Telugu (Roman script)")).toContain("'mariyu'");
    expect(indicNaturalnessBlock("Telugu (Roman script)")).toContain("'kani'");
    expect(indicNaturalnessBlock("Hindi (Roman script)")).toContain("'evam'");
    expect(indicNaturalnessBlock("Tamil (Roman script)")).toContain("'matrum'");
    expect(indicNaturalnessBlock("Kannada")).toContain("'mattu'");
  });
  it("never injects canned opening example sentences into any language prompt", () => {
    for (const id of REVIEW_LANGUAGES) {
      const instr = languageInstruction(id);
      expect(instr, id).not.toContain("Example of the right style:");
      expect(instr, id).not.toContain("Wedding photography kosam");
      expect(instr, id).not.toContain("Service bahut achhi thi");
      expect(instr, id).not.toContain("Service romba nalla");
    }
  });
});

describe("worldwide languages parity (reviews & replies)", () => {
  const WORLD_LANGUAGES = [
    "Spanish",
    "French",
    "German",
    "Portuguese",
    "Italian",
    "Dutch",
    "Russian",
    "Arabic",
    "Turkish",
    "Indonesian",
    "Malay",
    "Vietnamese",
    "Thai",
    "Japanese",
    "Korean",
    "Chinese (Simplified)",
    "Filipino",
    "Swahili",
  ] as const;

  it("registers all 18 worldwide languages inside REVIEW_LANGUAGES with Language Naturalness Rules", () => {
    for (const lang of WORLD_LANGUAGES) {
      expect(REVIEW_LANGUAGES).toContain(lang);
      const block = indicNaturalnessBlock(lang);
      expect(block, lang).toContain(`Language Naturalness Rules (${lang})`);
      expect(block, lang).toContain("Modern everyday spoken");
    }
  });

  it("enforces exclusive vs inclusive 'we' clusivity for Indonesian, Malay, and Filipino", () => {
    expect(clusivityPromptNote("Indonesian")).toContain("'kami'");
    expect(clusivityPromptNote("Indonesian")).toContain("'kita'");
    expect(clusivityPromptNote("Malay")).toContain("'kami'");
    expect(clusivityPromptNote("Malay")).toContain("'kita'");
    expect(clusivityPromptNote("Filipino")).toContain("'kami'");
    expect(clusivityPromptNote("Filipino")).toContain("'tayo'");
    expect(clusivityPromptNote("English")).toBe("");
    expect(clusivityPromptNote("Spanish")).toBe("");
  });

  it("detects and validates Cyrillic, Arabic, Thai, Japanese, Korean, Chinese, and mixed scripts", () => {
    expect(detectInputLanguage("Отличный сервис и внимательный персонал.").script).toBe("cyrillic");
    expect(detectInputLanguage("خدمة ممتازة وفريق متعاون جداً.").script).toBe("arabic");
    expect(detectInputLanguage("บริการดีมาก ทีมงานสุภาพและตรงเวลา").script).toBe("thai");
    expect(detectInputLanguage("とても丁寧な対応で安心できました。").script).toBe("japanese");
    expect(detectInputLanguage("サービスがとても良かった and fast").isMixedScript).toBe(true);
    expect(detectInputLanguage("서비스가 친절하고 시간도 잘 지켜줬어요.").script).toBe("korean");
    expect(detectInputLanguage("服务很贴心，沟通顺畅。").script).toBe("cjk");

    expect(enforceScript("Отличный сервис и внимательный персонал.", "Russian").problem).toBeNull();
    expect(enforceScript("Great service and helpful team", "Russian").problem).not.toBeNull();
    expect(enforceScript("خدمة ممتازة وفريق متعاون.", "Arabic").problem).toBeNull();
    expect(enforceScript("Great service and helpful team", "Arabic").problem).not.toBeNull();
    expect(enforceScript("บริการดีมาก ทีมงานสุภาพ", "Thai").problem).toBeNull();
    expect(enforceScript("Great service", "Thai").problem).not.toBeNull();
    expect(enforceScript("とても丁寧な対応でした。", "Japanese").problem).toBeNull();
    expect(enforceScript("Great service", "Japanese").problem).not.toBeNull();
    expect(enforceScript("서비스가 정말 친절했어요.", "Korean").problem).toBeNull();
    expect(enforceScript("Great service", "Korean").problem).not.toBeNull();
    expect(enforceScript("服务非常周到。", "Chinese (Simplified)").problem).toBeNull();
    expect(enforceScript("Great service", "Chinese (Simplified)").problem).not.toBeNull();

    expect(resolveEffectiveReplyLanguage("match", "Отличный сервис!")).toBe("Russian");
    expect(resolveEffectiveReplyLanguage("match", "とても良かったです。")).toBe("Japanese");
    expect(resolveEffectiveReplyLanguage("match", "친절한 서비스 감사합니다.")).toBe("Korean");
    expect(resolveEffectiveReplyLanguage("match", "บริการดีมาก")).toBe("Thai");
    expect(resolveEffectiveReplyLanguage("match", "服务很棒")).toBe("Chinese (Simplified)");
  });

  it("wires naturalness, clusivity, honorifics, and anti-template rules into both review and reply prompts", () => {
    for (const lang of ["Spanish", "Arabic", "Indonesian", "Japanese", "Korean", "Russian", "Chinese (Simplified)", "Filipino"]) {
      const reviewPrompt = buildReviewPrompt({
        businessName: "Aurora Studio",
        location: "Global",
        businessType: "photography_videography",
        isGenderSpecific: false,
        reviewerGender: "",
        rating: 5,
        serviceName: "Event Coverage",
        combinedServices: "Event Coverage",
        serviceType: "one-time",
        serviceCategory: "Photography",
        staff: null,
        experience: "",
        language: lang,
        tone: "friendly",
        length: "short",
      });
      expect(reviewPrompt, `review:${lang}`).toContain(`Language Naturalness Rules (${lang})`);
      expect(reviewPrompt, `review:${lang}`).toContain("Mi experiencia/Yo");

      const replyPrompt = buildResponsePrompt({
        businessName: "Aurora Studio",
        businessCategory: "Photography",
        location: "Global",
        services: ["Event Coverage"],
        reviewerName: "Alex",
        rating: 5,
        reviewText: "Smooth experience and clear communication.",
        staff: null,
        tone: "warm",
        length: "short",
        language: lang,
        brandVoice: "",
        instructions: "",
        signature: "",
        examples: [],
        action: "generate",
        currentText: "",
        count: 1,
      });
      expect(replyPrompt, `reply:${lang}`).toContain(`Language Naturalness Rules (${lang})`);
      expect(replyPrompt, `reply:${lang}`).toContain("Post-name respectful form");
      expect(replyPrompt, `reply:${lang}`).toContain("Gracias por su valioso comentario");
    }

    const idReply = buildResponsePrompt({
      businessName: "Kopi Nusantara",
      businessCategory: "Restaurant",
      location: "Jakarta",
      services: ["Dine-in"],
      reviewerName: "",
      rating: 5,
      reviewText: "Rasanya enak dan pelayanannya cepat.",
      staff: null,
      tone: "friendly",
      length: "short",
      language: "Indonesian",
      brandVoice: "",
      instructions: "",
      signature: "",
      examples: [],
      action: "generate",
      currentText: "",
      count: 1,
    });
    expect(idReply).toContain("'kami'");
    expect(idReply).toContain("'kita'");

    // Match-mode reply inherits naturalness rules for unambiguous scripts and shared-script guards for Arabic/Devanagari.
    const jpMatchReply = buildResponsePrompt({
      businessName: "Sakura Clinic",
      businessCategory: "Healthcare",
      location: "Tokyo",
      services: ["Consultation"],
      reviewerName: "",
      rating: 5,
      reviewText: "とても丁寧な説明で安心しました。",
      staff: null,
      tone: "warm",
      length: "short",
      language: "match",
      brandVoice: "",
      instructions: "",
      signature: "",
      examples: [],
      action: "generate",
      currentText: "",
      count: 1,
    });
    expect(jpMatchReply).toContain("Language Naturalness Rules (Japanese)");
    expect(jpMatchReply).toContain("さん");

    const arMatchReply = buildResponsePrompt({
      businessName: "Al Noor Cafe",
      businessCategory: "Restaurant",
      location: "Dubai",
      services: ["Dine-in"],
      reviewerName: "",
      rating: 4,
      reviewText: "الخدمة ممتازة والمكان نظيف جداً.",
      staff: null,
      tone: "warm",
      length: "short",
      language: "match",
      brandVoice: "",
      instructions: "",
      signature: "",
      examples: [],
      action: "generate",
      currentText: "",
      count: 1,
    });
    expect(arMatchReply).toContain("Arabic vs Urdu");
  });

  it("handles RTL detection, Arabic vs Urdu disambiguation, CJK/Thai word counting, and worldwide detectors", () => {
    expect(isRtlLanguage("Arabic")).toBe(true);
    expect(isRtlLanguage("Urdu")).toBe(true);
    expect(isRtlLanguage("Urdu (Roman script)")).toBe(false);
    expect(isRtlLanguage("English")).toBe(false);
    expect(isRtlLanguage("match")).toBe(false);

    expect(detectArabicOrUrdu("خدمة ممتازة وفريق متعاون جداً.")).toBe("Arabic");
    expect(detectArabicOrUrdu("سروس بہت اچھی تھی اور وقت پر کام ہوا")).toBe("Urdu");
    expect(resolveEffectiveReplyLanguage("match", "خدمة ممتازة وفريق متعاون جداً.")).toBe("Arabic");
    expect(resolveEffectiveReplyLanguage("match", "سروس بہت اچھی تھی")).toBe("Urdu");

    // No-space script word counts should never collapse to 1 word.
    expect(countWords("サービスがとても丁寧で、時間通りに完了しました。")).toBeGreaterThanOrEqual(6);
    expect(countWords("服务非常贴心，沟通顺畅，准时完成。")).toBeGreaterThanOrEqual(5);
    expect(countWords("บริการดีมาก ทีมงานสุภาพและตรงเวลา")).toBeGreaterThanOrEqual(5);
    expect(countWords("Clear communication and punctual delivery.")).toBe(5);

    // Worldwide pronoun & cliché openers + reply clichés.
    expect(hasRepetitiveOpeningCliche("Mi experiencia con el equipo fue excelente.")).toBe(true);
    expect(hasRepetitiveOpeningCliche("Pengalaman saya cukup baik.")).toBe(true);
    expect(hasRepetitiveOpeningCliche("私の体験はとても良かったです。")).toBe(true);
    expect(hasRepetitiveOpeningCliche("Atención puntual y clara desde el inicio.")).toBe(false);
    expect(startsWithPronoun("Saya pesan layanan ini.")).toBe(true);
    expect(startsWithPronoun("私は予約しました。")).toBe(true);
    expect(hasRepetitiveReplyOpeningCliche("Gracias por su valioso comentario.")).toBe(true);
    expect(hasRepetitiveReplyOpeningCliche("Merci pour votre précieux avis.")).toBe(true);
    expect(hasRepetitiveReplyOpeningCliche("Terima kasih atas ulasan Anda.")).toBe(true);
    expect(hasRepetitiveReplyOpeningCliche("ご投稿ありがとうございます。")).toBe(true);
    expect(hasRepetitiveReplyOpeningCliche("Nos alegra que el tiempo de entrega funcionara bien.")).toBe(false);

    // Double honorific collapse for worldwide post-name honorifics.
    expect(repairReviewText("Mr. Ali Bey helped clearly.", "Turkish").text).toBe("Ali Bey helped clearly.");
    expect(repairReviewText("Ms. Siti Bu assisted us.", "Indonesian").text).toBe("Siti Bu assisted us.");
    expect(repairReviewText("Mr. Tanakaさん helped us.", "Japanese").text).toBe("Tanakaさん helped us.");

    // Indonesian/Malay/Filipino clusivity clash & worldwide textbook/contrast warnings.
    expect(
      assessReviewQuality({ text: "Kita pesan layanan ini kemarin.", language: "Indonesian", length: "very_short" }).warnings,
    ).toContain("mixed_indonesian_inclusive_exclusive");
    expect(
      assessReviewQuality({ text: "Tayo nagpa-book kahapon.", language: "Filipino", length: "very_short" }).warnings,
    ).toContain("mixed_filipino_inclusive_exclusive");
    expect(
      assessReviewQuality({
        text: "El servicio estuvo muy bien, pero el equipo fue amable y rápido.",
        language: "Spanish",
        length: "short",
      }).warnings,
    ).toContain("positive_contrast_misuse");
    expect(
      assessReviewQuality({
        text: "Le service est rapide, néanmoins tout est propre et agréable.",
        language: "French",
        length: "short",
      }).warnings,
    ).toContain("textbook_word");

    // Non-English mixed complaints detected inside 4–5 star reviews.
    expect(classifyReviewReply(4, "Excelente comida, entrega muy tarde.").primaryType).toBe("mixed");
    expect(classifyReviewReply(4, "Makanan enak, pengiriman lambat.").types).toContain("delivery_complaint");
    expect(classifyReviewReply(5, "サービスは良い、改善提案があります。").hasSuggestion).toBe(true);
  });
});
