// Shared CSV parsing, formula-safe formatting, UTF-8 BOM download & sample templates.
// Pure module (zero external deps) so every importer & exporter shares one reliable contract.

/**
 * Parses CSV/TSV/semicolon-separated text.
 * - Strips UTF-8 BOM
 * - Auto-detects comma, semicolon, or tab delimiter from the header row
 * - Supports quoted fields, escaped double-quotes (""), and newlines inside quotes
 */
export function parseCsvRows(text: string): { delimiter: "," | ";" | "\t"; rows: string[][] } {
  const s = (text ?? "").replace(/^\uFEFF/, "");
  const firstLine = s.split(/\r?\n/, 1)[0] ?? "";
  let delimiter: "," | ";" | "\t" = ",";
  let commas = 0;
  let semis = 0;
  let tabs = 0;
  let inQ = false;
  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i]!;
    if (ch === '"') inQ = !inQ;
    else if (!inQ) {
      if (ch === ",") commas++;
      else if (ch === ";") semis++;
      else if (ch === "\t") tabs++;
    }
  }
  if (tabs > commas && tabs > semis) delimiter = "\t";
  else if (semis > commas) delimiter = ";";

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (q) {
      if (ch === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        q = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      q = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return { delimiter, rows };
}

/** Parses CSV text into lowercase-trimmed header objects, matching flexible aliases cleanly. */
export function parseCsvObjects(text: string): { headers: string[]; objects: Record<string, string>[] } {
  const { rows } = parseCsvRows(text);
  const [head, ...body] = rows;
  if (!head) return { headers: [], objects: [] };
  const headers = head.map((h) => h.trim());
  const keys = headers.map((h) => h.toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " "));
  const objects = body.map((r) => {
    const obj: Record<string, string> = {};
    keys.forEach((k, idx) => {
      if (k) obj[k] = (r[idx] ?? "").trim();
    });
    return obj;
  });
  return { headers, objects };
}

/** Neutralises spreadsheet formula injection (`=`, `+`, `-`, `@`, tab, CR) on text cells. */
export function safeCsvCell(v: unknown, alwaysQuote = false): string {
  let s = v == null ? "" : String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (alwaysQuote || /[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function buildCsvText(header: readonly string[], rows: readonly (readonly unknown[])[], opts?: { alwaysQuote?: boolean }): string {
  const aq = opts?.alwaysQuote ?? false;
  return [header, ...rows].map((r) => r.map((c) => safeCsvCell(c, aq)).join(",")).join("\r\n");
}

/** Downloads a UTF-8 BOM CSV safe for Excel, Google Sheets, and Safari (delayed URL revoke). */
export function downloadCsvFile(filename: string, header: readonly string[], rows: readonly (readonly unknown[])[], opts?: { alwaysQuote?: boolean }): void {
  const text = `\uFEFF${buildCsvText(header, rows, opts)}`;
  const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Downloads a raw pre-built CSV string with UTF-8 BOM and delayed revoke. */
export function downloadRawCsvFile(filename: string, csvText: string): void {
  const withBom = csvText.startsWith("\uFEFF") ? csvText : `\uFEFF${csvText}`;
  const blob = new Blob([withBom], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Built-in sample CSV patterns exercising min-length, standard, and max-realistic entries. */
export const SAMPLE_CSVS = {
  crmLeads: {
    filename: "sample-crm-leads.csv",
    header: ["Name", "Type", "Business Category", "Contact Person", "Phone", "Email", "Interested In", "Value", "Source", "Notes"],
    rows: [
      ["A1", "Business", "Retail", "Arjun", "9876543210", "", "Smart QR", 0, "walk_in", "Walk-in inquiry"],
      ["Priya Sharma", "Individual", "", "", "+91 98765 11223", "priya@example.com", "Family Portrait Session", 4500, "referral", "Prefers weekend slot"],
      ["Sri Lakshmi Super Speciality Hospital & Diagnostic Centre (Main Branch)", "Business", "Hospital & Diagnostics", "Dr. Rao", "9000368674", "admin@slsshospital.example", "Multi-branch Reputation & CRM Suite", 85000, "campaign", ""],
    ],
  },
  bulkQrContacts: {
    filename: "sample-bulk-qr-contacts.csv",
    header: ["name", "contact", "email", "business", "city"],
    rows: [
      ["A", "9876543210", "", "A Store", "Kurnool"],
      ["Dr V Suresh Kumar Reddy", "+91 81066 60138", "clinic@example.com", "Reddy Surgical Care", "Hyderabad"],
      ["Wakefit - Mattress and Furnishing Store in Kurnool Andhra Pradesh", "8068426536", "kurnool@example.com", "Wakefit Kurnool", "Kurnool"],
    ],
  },
  recipientDirectory: {
    filename: "sample-recipient-directory.csv",
    header: ["name", "mobile", "email", "business", "city", "notes"],
    rows: [
      ["R", "9848011223", "", "R Mart", "Vijayawada", "Min length sample"],
      ["Peace International School", "9652168557", "office@peace.example", "Peace International School", "Kurnool", "Interested in NFC + QR stands"],
      ["Apollo Diagnostics - Home Collection & Full Body Checkups", "9000368674", "care@apollo-sample.example", "Apollo Diagnostics", "Kurnool", "Request follow-up call"],
    ],
  },
  placeIds: {
    filename: "sample-place-ids.csv",
    header: ["place_id", "label", "address", "latitude", "longitude", "branch"],
    rows: [
      ["ChIJN1t_tDeuEmsRUsoyG83frY4", "Main Branch", "42 MG Road, Kurnool, Andhra Pradesh 518001", "15.8281", "78.0373", "Main"],
      ["ChIJrTLr-GyuEmsRBfy61i59si0", "Express Counter", "Opposite Railway Station, Secunderabad, Telangana 500003", "17.4399", "78.4983", "Express"],
    ],
  },
  reviews: {
    filename: "sample-reviews.csv",
    header: ["Platform", "Name", "Rating", "Review", "Date"],
    rows: [
      ["Google", "K", 5, "Fast service!", "2026-12-20"],
      ["Google", "Ananya Sharma", 5, "Staff explained everything clearly and the counter checkout was smooth.", "2026-12-22"],
      ["Justdial", "Prakash Rao", 4, "Good ambience and parking space, wait time was around 10 minutes on Sunday evening.", "22/12/2026"],
    ],
  },
  redirects: {
    filename: "sample-url-redirects.csv",
    header: ["source_path", "destination_url", "status_code", "match_type", "notes"],
    rows: [
      ["/old-menu", "https://reviewgeniepro.in/menu", 301, "exact", "Menu page moved"],
      ["/promo/*", "https://reviewgeniepro.in/offers", 302, "wildcard", "Seasonal offer wildcard"],
    ],
  },
} as const;

export type SampleCsvKey = keyof typeof SAMPLE_CSVS;

export function downloadSampleCsv(key: SampleCsvKey): void {
  const s = SAMPLE_CSVS[key];
  // Static sample rows are trusted literals, so keep "+91 ..." phone numbers un-prefixed for clean re-import.
  const csv = [s.header, ...s.rows]
    .map((r) =>
      r
        .map((c) => {
          const str = String(c ?? "");
          return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
        })
        .join(","),
    )
    .join("\r\n");
  downloadRawCsvFile(s.filename, csv);
}
