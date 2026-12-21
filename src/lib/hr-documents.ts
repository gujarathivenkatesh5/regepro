// Private HR documents per staff member. The database + storage rules decide who can see each file
// (can_manage_staff_documents / can_read_hr_file); these helpers only shape the screens.
// Covered by src/test/hr-documents.test.ts.

export const HR_BUCKET = "hr-documents";
export const MAX_HR_FILE_BYTES = 10 * 1024 * 1024;

export const DOC_CATEGORIES = [
  { value: "id_proof", label: "ID proof" },
  { value: "contract", label: "Contract" },
  { value: "offer_letter", label: "Offer / appointment letter" },
  { value: "certificate", label: "Certificate" },
  { value: "policy", label: "Policy / handbook" },
  { value: "other", label: "Other" },
] as const;
export type DocCategory = (typeof DOC_CATEGORIES)[number]["value"];

export const ALLOWED_HR_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "text/plain": "txt",
};

export function categoryLabel(c: string): string {
  return DOC_CATEGORIES.find((x) => x.value === c)?.label ?? "Other";
}

/** Error message for a file that cannot be uploaded, or null when it is fine. */
export function checkHrFile(file: { size: number; type: string }): string | null {
  if (!ALLOWED_HR_TYPES[file.type]) return "Only PDF, photos (JPG/PNG/WebP), Word, Excel or text files";
  if (file.size <= 0) return "The file is empty";
  if (file.size > MAX_HR_FILE_BYTES) return "Files can be at most 10 MB";
  return null;
}

/** Storage path <business>/<staff>/<random>.<ext> — the original name is kept only in the database. */
export function hrFilePath(businessId: string, staffId: string, mime: string, random: string): string {
  const ext = ALLOWED_HR_TYPES[mime] ?? "bin";
  return `${businessId}/${staffId}/${random.replace(/[^a-zA-Z0-9-]/g, "")}.${ext}`;
}

/** Download name: original name without path characters, falls back to the title. */
export function downloadName(fileName: string, title: string, mime: string): string {
  const clean = [...fileName]
    .filter((ch) => ch.charCodeAt(0) > 0x1f && !'\\/:*?"<>|'.includes(ch))
    .join("")
    .trim();
  if (clean) return clean.slice(0, 150);
  const base = title.replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 100) || "document";
  return `${base}.${ALLOWED_HR_TYPES[mime] ?? "bin"}`;
}

export type ExpiryState = "none" | "valid" | "expiring" | "expired";
/** Expired on/after the date passes; "expiring" within 30 days (dates as YYYY-MM-DD). */
export function expiryState(expiresOn: string | null | undefined, today: string): ExpiryState {
  if (!expiresOn) return "none";
  if (expiresOn < today) return "expired";
  const days = (Date.parse(`${expiresOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000;
  return days <= 30 ? "expiring" : "valid";
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
