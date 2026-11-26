// Prompt-level content-safety instructions for every AI-written customer review (first draft,
// "polish my review", and staff review polish). Safety is enforced via clear prompt guidance
// rather than a post-generation bad-word filter.

/** Strict prompt warning added to every customer review and rewrite prompt. */
export const REVIEW_CONDUCT_RULES =
  "STRICT CONTENT & LANGUAGE WARNING: Write ONLY in a natural, unique, relevant, grammatically correct, genuine, respectful, professional, and family-friendly way in the exact requested language and its own native script (use Latin script only for English, mixed styles like Hinglish/Tenglish/Tanglish, or Roman-script options). " +
  "You MUST NEVER use profanity, swear words, vulgar slang, insults, abusive or hateful language, sexual references, double meanings, innuendo, or inappropriate scenarios — in English or in ANY Indian language or regional slang/transliteration. " +
  "Never repeat sentences, stutter words, or invent experiences. " +
  "If the customer's own words contain rude, abusive, or vulgar language in any language, NEVER repeat or translate it; express only the polite, constructive core meaning instead (for example, 'the waiting time was long').";
