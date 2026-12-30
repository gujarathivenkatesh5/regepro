import { z } from "zod";

const OUTPUT_ERROR = "The AI answer was incomplete or couldn't be read. Please try again.";

/** Accepts a JSON object/array, optionally inside one plain JSON code fence; rejects extra prose. */
export function parseAiJson(raw: string): unknown {
  const trimmed = raw.replace(/^\uFEFF/, "").replace(/^\s*<think>[\s\S]*?<\/think>\s*/i, "").trim();
  const fenced = trimmed.match(/^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i);
  const source = (fenced?.[1] ?? trimmed).trim();
  const objectShape = source.startsWith("{") && source.endsWith("}");
  const arrayShape = source.startsWith("[") && source.endsWith("]");
  if (!objectShape && !arrayShape) throw new Error(OUTPUT_ERROR);
  try {
    return JSON.parse(source) as unknown;
  } catch {
    throw new Error(OUTPUT_ERROR);
  }
}

export function parseStructuredAiOutput<S extends z.ZodType>(raw: string, schema: S): z.infer<S> {
  const result = schema.safeParse(parseAiJson(raw));
  if (!result.success) {
    // Field paths only (never content) so a shape mismatch can be diagnosed from server logs.
    console.error("AI answer did not match the expected shape", result.error.issues.slice(0, 8).map((i) => `${i.path.join(".") || "(root)"}: ${i.code}`).join("; "));
    throw new Error(OUTPUT_ERROR);
  }
  return result.data;
}

export function normalizedAiText(value: string): string {
  return value.normalize("NFKC").trim().toLowerCase().replace(/\s+/gu, " ");
}

export function hasDuplicateAiText(values: readonly string[]): boolean {
  const seen = new Set<string>();
  for (const value of values) {
    const normalized = normalizedAiText(value);
    if (seen.has(normalized)) return true;
    seen.add(normalized);
  }
  return false;
}

export function uniqueAiTextList(min: number, max: number, maxLength: number) {
  return z.array(z.string().trim().min(1).max(maxLength)).min(min).max(max).superRefine((values, ctx) => {
    const seen = new Set<string>();
    values.forEach((value, index) => {
      const normalized = normalizedAiText(value);
      if (seen.has(normalized)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Items must be distinct", path: [index] });
      seen.add(normalized);
    });
  });
}
/** Shortens text to max characters, preferring a word boundary, for owner-editable AI drafts. */
export function clipAiText(value: unknown, max: number): string {
  const v = typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
  if (v.length <= max) return v;
  const cut = v.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return (space > max * 0.6 ? cut.slice(0, space) : cut).trim();
}

/** Draft text field: over-long text is clipped instead of failing; blank still fails when min > 0. */
export function draftAiText(max: number, min = 1) {
  return z.unknown().transform((v) => clipAiText(v, max)).pipe(z.string().min(min));
}

/**
 * Draft text list: blank and duplicate items are dropped, long items clipped and extra items cut to max.
 * Fewer than min usable items still fails, so a short or repetitive answer is never shown as complete.
 */
export function draftAiTextList(min: number, max: number, maxLength: number) {
  return z.unknown().transform((v) => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of Array.isArray(v) ? v : []) {
      const text = clipAiText(item, maxLength);
      const key = normalizedAiText(text);
      if (!text || seen.has(key)) continue;
      seen.add(key);
      out.push(text);
    }
    return out.slice(0, max);
  }).pipe(z.array(z.string()).min(min));
}

/** Draft object list: unusable items are dropped, duplicates (by key) removed and the list cut to max. */
export function draftAiObjectList<T extends z.ZodTypeAny>(item: T, min: number, max: number, key: (row: z.infer<T>) => string) {
  return z.unknown().transform((v) => {
    const seen = new Set<string>();
    const out: z.infer<T>[] = [];
    for (const raw of Array.isArray(v) ? v : []) {
      const parsed = item.safeParse(raw);
      if (!parsed.success) continue;
      const k = normalizedAiText(key(parsed.data));
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(parsed.data);
    }
    return out.slice(0, max);
  }).pipe(z.array(z.any()).min(min)) as unknown as z.ZodType<z.infer<T>[]>;
}
