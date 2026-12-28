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
  const probeLines = s.split(/\r?\n/).filter((l) => l.trim().length > 0).slice(0, 5);
  let delimiter: "," | ";" | "\t" = ",";
  const scoreDelim = (d: "," | ";" | "\t") => {
    const counts = probeLines.map((line) => {
      let n = 0;
      let inQ = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i]!;
        if (ch === '"') inQ = !inQ;
        else if (!inQ && ch === d) n++;
      }
      return n;
    });
    const total = counts.reduce((a, b) => a + b, 0);
    if (total === 0) return -1;
    // Prefer delimiters with consistent counts across lines.
    const first = counts[0]!;
    const consistent = counts.filter((c) => c === first && c > 0).length;
    return consistent * 1000 + total;
  };
  const commaScore = scoreDelim(",");
  const semiScore = scoreDelim(";");
  const tabScore = scoreDelim("\t");
  if (tabScore > commaScore && tabScore > semiScore) delimiter = "\t";
  else if (semiScore > commaScore) delimiter = ";";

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

/** Detects whether row 0 of a CSV looks like data rather than column headings. */
export function isLikelyDataRow(row: readonly string[]): boolean {
  if (!row.length) return false;
  let dataHits = 0;
  let headerHits = 0;
  const knownHeaders = new Set([
    "name", "full name", "business", "business name", "company", "company name", "customer", "customer name",
    "contact", "contact name", "contact person", "phone", "phone number", "mobile", "mobile number",
    "whatsapp", "email", "e mail", "email address", "city", "state", "area", "address", "pincode", "zip",
    "rating", "reviews", "review", "platform", "source", "date", "notes", "note", "balance", "stamps",
    "points", "visits", "birthday", "dob", "place id", "label", "branch", "latitude", "longitude",
  ]);
  for (const cell of row) {
    const v = (cell ?? "").trim();
    if (!v || /^(-+|–+|—+|n\/?a|null|none)$/i.test(v)) { dataHits++; continue; }
    const norm = v.toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
    if (knownHeaders.has(norm)) { headerHits += 2; continue; }
    if (
      /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ||
      /^https?:\/\//i.test(v) ||
      /^\+?\d[\d\s().-]{6,20}$/.test(v) ||
      /^\d+(?:\.\d+)?$/.test(v.replace(/,/g, "")) ||
      v.length > 42 ||
      v.includes(",")
    ) {
      dataHits++;
    }
  }
  return dataHits >= 1 && headerHits === 0 && dataHits >= Math.ceil(row.length * 0.3);
}

/**
 * Parses CSV text into header-keyed objects.
 * When row 0 looks like actual data (no header row), keeps row 0 as data and auto-assigns
 * `name`, `phone`, `email`, `city` keys by inspecting column value patterns.
 */
export function parseCsvObjectsSmart(text: string): { headers: string[]; objects: Record<string, string>[]; hasHeaderRow: boolean } {
  const { rows } = parseCsvRows(text);
  if (!rows.length) return { headers: [], objects: [], hasHeaderRow: true };
  if (!isLikelyDataRow(rows[0]!)) {
    const [head, ...body] = rows;
    const rawHeaders = (head ?? []).map((h, i) => h.trim() || `column_${i + 1}`);
    const seen = new Map<string, number>();
    const headers = rawHeaders.map((h) => {
      const k = h.toLowerCase();
      const n = seen.get(k) ?? 0;
      seen.set(k, n + 1);
      return n === 0 ? h : `${h} (${n + 1})`;
    });
    const keys = headers.map((h) => h.toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " "));
    const objects = body.map((r) => {
      const obj: Record<string, string> = {};
      keys.forEach((k, idx) => {
        if (k) obj[k] = (r[idx] ?? "").trim();
      });
      return obj;
    });
    return { headers, objects, hasHeaderRow: true };
  }
  // Headerless mode: infer role per column from actual cell values.
  const colCount = Math.max(...rows.map((r) => r.length));
  const sample = rows.slice(0, 60);
  const roles: string[] = Array.from({ length: colCount }, (_, ci) => {
    const vals = sample.map((r) => (r[ci] ?? "").trim()).filter((v) => v && !/^(-+|n\/?a|null)$/i.test(v));
    if (!vals.length) return `column ${ci + 1}`;
    const ratio = (fn: (s: string) => boolean) => vals.filter(fn).length / vals.length;
    if (ratio((v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) >= 0.5) return "email";
    if (ratio((v) => /^\+?\d[\d\s().-]{6,20}$/.test(v) && v.replace(/\D/g, "").length >= 7) >= 0.5) return "contact";
    if (ratio((v) => /^https?:\/\//i.test(v)) >= 0.5) return "website";
    return "";
  });
  let nameAssigned = false;
  for (let ci = 0; ci < colCount; ci++) {
    if (!roles[ci]) {
      const vals = sample.map((r) => (r[ci] ?? "").trim()).filter(Boolean);
      const isLongAddr = vals.some((v) => v.includes(",") && /\b[1-9]\d{5}\b/.test(v));
      if (!nameAssigned && !isLongAddr && vals.length > 0) {
        roles[ci] = "name";
        nameAssigned = true;
      } else if (isLongAddr) {
        roles[ci] = "address";
      } else {
        roles[ci] = `column ${ci + 1}`;
      }
    }
  }
  const deduped = new Map<string, number>();
  const finalHeaders = roles.map((r) => {
    const n = deduped.get(r) ?? 0;
    deduped.set(r, n + 1);
    return n === 0 ? r : `${r} ${n + 1}`;
  });
  const objects = rows.map((r) => {
    const obj: Record<string, string> = {};
    finalHeaders.forEach((k, idx) => {
      obj[k] = (r[idx] ?? "").trim();
    });
    return obj;
  });
  return { headers: finalHeaders, objects, hasHeaderRow: false };
}

/** Parses CSV text into lowercase-trimmed header objects, matching flexible aliases cleanly. */
export function parseCsvObjects(text: string): { headers: string[]; objects: Record<string, string>[] } {
  const { rows } = parseCsvRows(text);
  const [head, ...body] = rows;
  if (!head) return { headers: [], objects: [] };
  const rawHeaders = head.map((h, i) => h.trim() || `column_${i + 1}`);
  const seen = new Map<string, number>();
  const headers = rawHeaders.map((h) => {
    const k = h.toLowerCase();
    const n = seen.get(k) ?? 0;
    seen.set(k, n + 1);
    return n === 0 ? h : `${h} (${n + 1})`;
  });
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
