import { z } from "zod";

/** Campaign/batch are display names (the database assigns the IDs). Batch name is optional and derived from the campaign. */
const name = (label: string) =>
  z.string({ required_error: `Enter a ${label}` }).transform((s) => s.replace(/\s+/g, " ").trim())
    .refine((s) => s.length >= 2, `${label[0]!.toUpperCase()}${label.slice(1)} must have at least 2 characters (spaces don't count)`)
    .refine((s) => s.length <= 100, `${label[0]!.toUpperCase()}${label.slice(1)} must be 100 characters or fewer`);

export const batchInputSchema = z.object({
  campaign: name("campaign name"),
  batch: z.string().optional().nullable().transform((s) => (s ?? "").replace(/\s+/g, " ").trim())
    .refine((s) => s.length === 0 || s.length >= 2, "Batch name must have at least 2 characters, or leave it empty")
    .refine((s) => s.length <= 100, "Batch name must be 100 characters or fewer"),
  quantity: z.number({ invalid_type_error: "Enter how many QR codes to generate" }).int("Quantity must be a whole number").min(1, "Generate at least 1 QR code").max(5000, "Generate at most 5,000 QR codes per batch"),
  source: z.string().max(100, "Source must be 100 characters or fewer").default(""),
  notes: z.string().max(500, "Notes must be 500 characters or fewer").default(""),
  expiresAt: z.string().datetime().nullable().default(null),
});
export type BatchInput = z.output<typeof batchInputSchema>;

/** Field → message map, so the form can show errors next to each field and the server can reply in plain words. */
export function batchInputErrors(input: unknown): Record<string, string> {
  const r = batchInputSchema.safeParse(input);
  if (r.success) return {};
  const out: Record<string, string> = {};
  for (const i of r.error.issues) { const k = String(i.path[0] ?? "form"); if (!out[k]) out[k] = i.message; }
  return out;
}

export function parseBatchInput(input: unknown, today = new Date()): BatchInput {
  const r = batchInputSchema.safeParse(input);
  if (!r.success) throw new Error(Object.values(batchInputErrors(input)).join(". "));
  const d = r.data;
  return { ...d, batch: d.batch || `${d.campaign} ${today.toISOString().slice(0, 10)}`.slice(0, 100) };
}

export type ContactRow = { row: number; name: string; contact: string };
export type ContactRowError = { row: number; reason: string };

/** Splits imported rows into valid and invalid ones; never invents a contact. Duplicates (same contact, ignoring spaces/case) are rejected after the first. */
export function splitContactRows(raw: Record<string, string | undefined>[], channel: "whatsapp" | "sms" | "email") {
  const valid: ContactRow[] = []; const invalid: ContactRowError[] = []; const seen = new Set<string>();
  const pick = (r: Record<string, string | undefined>, keys: string[]) => {
    for (const k of keys) {
      const v = r[k];
      if (v !== undefined && v.trim() !== "") return v.trim();
    }
    for (const [k, v] of Object.entries(r)) {
      const norm = k.toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
      if (keys.includes(norm) && v && v.trim() !== "") return v.trim();
    }
    return "";
  };
  raw.forEach((r, i) => {
    const row = i + 2; // header is row 1
    const name = pick(r, ["name", "full name", "business name", "business", "company name", "company", "contact name", "contact person", "recipient", "shop", "store", "owner", "client", "customer"]).slice(0, 100);
    const emailVal = pick(r, ["email", "e mail", "email address", "mail"]).replace(/^'/, "");
    const phoneVal = pick(r, ["contact", "phone", "phone number", "mobile", "mobile number", "whatsapp", "whatsapp number", "number", "tel", "telephone", "cell", "mob", "ph"]).replace(/^'/, "");
    const contact = channel === "email"
      ? (emailVal || (phoneVal.includes("@") ? phoneVal : ""))
      : (phoneVal || (emailVal && !emailVal.includes("@") ? emailVal : ""));
    if (!contact) { invalid.push({ row, reason: "Contact is empty" }); return; }
    if (contact.length > 255) { invalid.push({ row, reason: "Contact is too long" }); return; }
    if (channel === "email") {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)) { invalid.push({ row, reason: "Not a valid email address" }); return; }
    } else {
      const digits = contact.replace(/[\s().-]/g, "");
      if (!/^\+?\d{7,15}$/.test(digits)) { invalid.push({ row, reason: "Not a valid phone number (7–15 digits, country code allowed)" }); return; }
    }
    const key = channel === "email" ? contact.toLowerCase() : contact.replace(/[\s().-]/g, "");
    if (seen.has(key)) { invalid.push({ row, reason: "Duplicate contact in this file" }); return; }
    seen.add(key);
    valid.push({ row, name, contact: channel === "email" ? contact : key });
  });
  return { valid, invalid };
}
