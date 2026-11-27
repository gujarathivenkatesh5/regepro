import { isSecretHeaderName, redactErrorText } from "./ai-hub-rules";

export function redactDiagnosticText(text: string, credential: string, headers: Record<string, string> = {}): string {
  const values = [credential, ...Object.entries(headers).filter(([name]) => isSecretHeaderName(name)).map(([, value]) => value)];
  for (const value of values) {
    if (!value) continue;
    text = text.split(value).join("[REDACTED]");
    if (/^(Bearer|Basic) /i.test(value)) text = text.split(value.slice(value.indexOf(" ") + 1)).join("[REDACTED]");
  }
  return redactErrorText(text);
}

/** Sanitize values and secret-named properties before diagnostic data crosses the server boundary. */
export function redactDiagnosticValue(value: unknown, credential: string, headers: Record<string, string> = {}, depth = 0): unknown {
  if (depth > 20) return "[OMITTED]";
  if (typeof value === "string") return redactDiagnosticText(value, credential, headers);
  if (Array.isArray(value)) return value.map((item) => redactDiagnosticValue(item, credential, headers, depth + 1));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([name, item]) => [redactDiagnosticText(name, credential, headers), isSecretHeaderName(name) ? "[REDACTED]" : redactDiagnosticValue(item, credential, headers, depth + 1)]));
  return value;
}