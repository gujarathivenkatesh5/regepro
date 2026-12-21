import { z } from "zod";
import { whatsappNumberField } from "../whatsapp";

export const PRIMARY_PRODUCTS = ["basic", "smart"] as const;
export const SUPPORT_PHONE = "8885288817";
export const SUPPORT_TEL = "tel:+918885288817";
export function googleReviewUrl(value: string): boolean {
  try { const u = new URL(value); return u.protocol === "https:" && !u.username && !u.password && ((u.hostname === "search.google.com" && u.pathname === "/local/writereview" && !!u.searchParams.get("placeid")) || (u.hostname === "g.page" && /^\/r\/[^/]+\/review\/?$/.test(u.pathname))); } catch { return false; }
}
const optionalUrl = z.string().max(500).refine((v) => !v || /^https:\/\//.test(v), "Use an HTTPS link");
const isPhoneNumber = (v: string) => /^\+?\d[\d\s\-()]{6,18}\d$/.test(v.trim()) && v.replace(/\D/g, "").length >= 8 && v.replace(/\D/g, "").length <= 15;
export const registrationSchema = z.object({
  product: z.enum(PRIMARY_PRODUCTS), destination: z.enum(["webpage", "google"]),
  name: z.string().trim().min(2).max(200), category: z.string().regex(/^[a-z0-9_-]{1,60}$/), owner: z.string().trim().min(2).max(100),
  mobile: z.string().trim().refine(isPhoneNumber, "Enter a valid mobile number (8–15 digits, country code allowed)"), state: z.string().trim().max(100), district: z.string().trim().max(100), city: z.string().trim().min(2).max(100), locality: z.string().trim().max(100), address: z.string().trim().max(300),
  country: z.string().trim().min(2).max(100).default("India"), postalCode: z.string().trim().max(30).default(""), latitude: z.number().min(-90).max(90).nullable().default(null), longitude: z.number().min(-180).max(180).nullable().default(null),
  whatsapp: whatsappNumberField.default(""), email: z.string().max(255).refine((v) => !v || z.string().email().safeParse(v).success, "Enter a valid email").default(""),
  description: z.string().max(1000).default(""), website: optionalUrl.default(""), maps: optionalUrl.default(""), googleReview: z.string().max(500).default(""),
  logo: z.string().max(700000).refine((v) => !v || /^data:image\/(png|jpeg|webp);base64,/.test(v) || /^https:\/\//.test(v), "Use a PNG, JPEG or WebP logo").default(""),
  branches: z.number().int().min(1).max(1000).default(1), employees: z.number().int().min(0).max(100000).default(0), departments: z.number().int().min(0).max(1000).default(0),
  trialConsent: z.boolean().default(false), consent: z.literal(true, { errorMap: () => ({ message: "Confirm registration to continue" }) }),
}).superRefine((v, ctx) => {
  if (v.destination === "google" && !googleReviewUrl(v.googleReview)) ctx.addIssue({ code: "custom", path: ["googleReview"], message: "Enter a Google review invitation link" });
  if (v.product === "smart") for (const key of ["description", "maps", "whatsapp", "email"] as const) if (!v[key]) ctx.addIssue({ code: "custom", path: [key], message: "Required for Smart AI registration" });
  if (v.product === "basic" && v.trialConsent) ctx.addIssue({ code: "custom", path: ["trialConsent"], message: "Basic QR never starts an AI trial" });
  if (v.product === "smart" && v.destination !== "webpage") ctx.addIssue({ code: "custom", path: ["destination"], message: "Smart AI uses the branded review destination" });
});
export type Registration = z.infer<typeof registrationSchema>;
export type BulkBrand = { name: string; logo: string; phone: string; cta: string; attribution: string; version: number; trialDays: number };
export type Invitation = { available: boolean; reason?: string; qrId?: string; campaign?: string; activated?: boolean; product?: "basic" | "smart"; destination?: string; googleUrl?: string; businessBid?: string; brand?: BulkBrand };
export type BulkProfile = { qrId: string; product: string; destination: string; googleUrl: string; brand: BulkBrand; business: { bid: string; name: string; description: string; logo: string; phone: string; whatsapp: string; address: string; city: string; state: string; website: string; maps: string; review: string } };
export function destinationPayload(q: { qrId: string; destination: string; googleUrl: string }, origin: string) { return q.destination === "google" ? q.googleUrl : `${origin}/qr-business/${q.qrId}`; }
export function invitationMessage(link: string, brand: BulkBrand, recipient = "") { return `Hello${recipient ? ` ${recipient}` : ""}! We are offering businesses a free digital QR through ${brand.name}.\n\nRegister your business and activate your Free Basic QR. You can also explore our Smart AI Review solution.\n\nRegister here: ${link}\n\n${brand.name}\n\n${brand.cta}`; }