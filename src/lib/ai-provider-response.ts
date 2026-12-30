import { z } from "zod";

const pageSchema = z.object({
  data: z.array(z.object({ id: z.string().trim().min(1) })).optional(),
  models: z.array(z.object({ name: z.string().trim().min(1) })).optional(),
  nextPageToken: z.string().nullable().optional(), next_page_token: z.string().nullable().optional(),
  has_more: z.boolean().optional(), last_id: z.string().optional(),
}).refine((page) => page.data !== undefined || page.models !== undefined);

export function parseModelPage(raw: unknown) {
  const parsed = pageSchema.safeParse(raw);
  if (!parsed.success) throw new Error("Provider returned an invalid model-list response; the connection was not verified.");
  const page = parsed.data;
  if (page.has_more && !page.last_id && !page.nextPageToken && !page.next_page_token) throw new Error("Provider model list is incomplete: no continuation cursor.");
  return { ids: page.data?.map((m) => m.id) ?? page.models?.map((m) => m.name.replace(/^models\//, "")) ?? [], nextCursor: page.nextPageToken ?? page.next_page_token ?? (page.has_more ? page.last_id ?? null : null) };
}

export function responseText(content: unknown): string {
  if (typeof content === "string") return content;
  if (content == null) return "";
  const parts = z.array(z.object({ type: z.string().trim().min(1) }).passthrough()).safeParse(content);
  if (!parts.success) throw new Error("Provider returned an invalid answer format");
  const texts: string[] = [];
  for (const part of parts.data) {
    if (part.type === "text") {
      if (typeof part["text"] !== "string") throw new Error("Provider returned an invalid answer format");
      texts.push(part["text"]);
    }
  }
  return texts.join("");
}