export type ParsedAiKey = { label: string; key: string; provider?: string };
export type AiKeyImportParseResult = { items: ParsedAiKey[]; issues: { line: number; reason: string }[] };

function csvFields(line: string): string[] {
  const fields: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      if (quoted && line[index + 1] === '"') { field += '"'; index += 1; }
      else quoted = !quoted;
    } else if (char === "," && !quoted) {
      fields.push(field.trim()); field = "";
    } else field += char;
  }
  fields.push(field.trim());
  return fields;
}

function cleanValue(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'")))) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function parseAiKeyImport(text: string, fileName: string): AiKeyImportParseResult {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const extension = fileName.toLowerCase().split(".").pop() ?? "";
  const content = text.trim();
  const issues: AiKeyImportParseResult["issues"] = [];
  let rows: { line: number; label: string; key: string; provider?: string }[] = [];

  if (extension === "json" || content.startsWith("[") || content.startsWith("{")) {
    try {
      const parsed: unknown = JSON.parse(content);
      const values = Array.isArray(parsed) ? parsed : (parsed && typeof parsed === "object" && "keys" in parsed && Array.isArray(parsed.keys) ? parsed.keys : null);
      if (!values) return { items: [], issues: [{ line: 1, reason: "Expected a JSON array or an object with a keys array." }] };
      rows = values.map((entry, index) => {
        if (!entry || typeof entry !== "object") return { line: index + 1, label: "", key: "" };
        const item = entry as Record<string, unknown>;
        return { line: index + 1, label: typeof item["label"] === "string" ? item["label"] : "", key: typeof item["key"] === "string" ? item["key"] : "", ...(typeof item["provider"] === "string" ? { provider: item["provider"] } : {}) };
      });
    } catch {
      return { items: [], issues: [{ line: 1, reason: "The JSON file couldn't be read." }] };
    }
  } else if (extension === "csv" || (lines[0]?.includes(",") ?? false)) {
    const header = csvFields(lines[0] ?? "").map((field) => field.toLowerCase());
    const providerColumn = header.indexOf("provider");
    const keyColumn = header.indexOf("key");
    const labelColumn = header.findIndex((field) => field === "label" || field === "name");
    lines.forEach((line, index) => {
      if (!line.trim()) return;
      if (keyColumn >= 0) {
        if (index === 0) return;
        const fields = csvFields(line);
        rows.push({ line: index + 1, label: fields[labelColumn] ?? "", key: fields[keyColumn] ?? "", ...(providerColumn >= 0 ? { provider: fields[providerColumn] ?? "" } : {}) });
        return;
      }
      const [first = "", second = ""] = csvFields(line);
      if (index === 0 && /^(label|name)$/i.test(first) && /^key$/i.test(second)) return;
      rows.push({ line: index + 1, label: first, key: second });
    });
  } else if (extension === "env" || lines.some((line) => /^(export\s+)?[A-Za-z_][A-Za-z0-9_]*=/.test(line.trim()) && !line.trim().startsWith("#"))) {
    lines.forEach((line, index) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) return;
      const normalized = trimmed.replace(/^export\s+/, "");
      const separator = normalized.indexOf("=");
      if (separator < 1) { issues.push({ line: index + 1, reason: "Expected NAME=key format." }); return; }
      const label = normalized.slice(0, separator).trim();
      const key = cleanValue(normalized.slice(separator + 1).replace(/\s+#.*$/, ""));
      rows.push({ line: index + 1, label, key });
    });
  } else {
    lines.forEach((line, index) => {
      const key = cleanValue(line);
      if (key) rows.push({ line: index + 1, label: `Imported key ${rows.length + 1}`, key });
    });
  }

  const items: ParsedAiKey[] = [];
  for (const row of rows) {
    const key = cleanValue(row.key);
    if (key.length < 8 || key.length > 500) { issues.push({ line: row.line, reason: "Key must be between 8 and 500 characters." }); continue; }
    const label = row.label.trim().slice(0, 80) || `Imported key ${items.length + 1}`;
    items.push({ label, key, ...(row.provider ? { provider: row.provider.trim() } : {}) });
  }
  return { items, issues };
}