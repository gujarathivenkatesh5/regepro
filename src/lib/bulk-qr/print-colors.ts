import { createSessionStore } from "@/lib/session-store";

/** Texts on Bulk QR stock artwork (PNG/ZIP/PDF); each has its own colour. QR modules and paper never change. */
export const BULK_PRINT_TEXTS = [
  { key: "name", label: "Brand name", fallback: "#111111" },
  { key: "qrId", label: "QR ID", fallback: "#111111" },
  { key: "instruction", label: "Scan instruction", fallback: "#111111" },
  { key: "attribution", label: "Platform line", fallback: "#111111" },
  { key: "cta", label: "Support CTA", fallback: "#111111" },
] as const;
export type BulkPrintText = (typeof BULK_PRINT_TEXTS)[number]["key"];
export type BulkPrintColors = Partial<Record<BulkPrintText, string>>;

export function bulkTextColor(colors: BulkPrintColors | undefined, key: BulkPrintText): string {
  const v = colors?.[key]?.trim().toLowerCase();
  return v && /^#[0-9a-f]{6}$/.test(v) ? v : BULK_PRINT_TEXTS.find((t) => t.key === key)!.fallback;
}

/** Master Admin's stock-print colours, shared by the inventory and distribution download buttons in this tab. */
export const useBulkPrintColors = createSessionStore<BulkPrintColors>({});
