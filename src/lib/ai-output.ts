import { z } from "zod";

const OUTPUT_ERROR = "The AI answer was incomplete or couldn't be read. Please try again.";

/** Accepts a JSON object/array, optionally inside one plain JSON code fence; rejects extra prose. */
export function parseAiJson(raw: string): unknown {
  const trimmed = raw.trim();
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