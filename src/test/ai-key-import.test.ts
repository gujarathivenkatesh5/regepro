import { describe, expect, it } from "vitest";
import { parseAiKeyImport } from "@/lib/ai-key-import";
import { fingerprintAiKey } from "@/lib/ai-key-import.server";

describe("business AI key import parsing", () => {
  it("preserves mixed-provider assignments from CSV and JSON", () => {
    expect(parseAiKeyImport("provider,label,key\nOpenAI,Main,sk-test-123456\nGroq,Backup,gsk-test-123456", "mixed.csv").items.map((row) => row.provider)).toEqual(["OpenAI", "Groq"]);
    expect(parseAiKeyImport('[{"provider":"Gemini","label":"Main","key":"AIza-test-12345"}]', "mixed.json").items[0]?.provider).toBe("Gemini");
  });
  it("reads labeled CSV without exposing invalid key values in issues", () => {
    const parsed = parseAiKeyImport('label,key\n"Primary key","sk-test-123456789"\nBackup,short', "keys.csv");
    expect(parsed.items).toEqual([{ label: "Primary key", key: "sk-test-123456789" }]);
    expect(parsed.issues).toEqual([{ line: 3, reason: "Key must be between 8 and 500 characters." }]);
    expect(JSON.stringify(parsed.issues)).not.toContain("short");
  });

  it("reads quoted environment entries and plain text rows", () => {
    expect(parseAiKeyImport('OPENAI_API_KEY="sk-openai-123456"\nANTHROPIC_API_KEY=sk-anthropic-123456', "keys.env").items).toHaveLength(2);
    expect(parseAiKeyImport("sk-provider-key-123456\nsk-another-key-123456", "keys.txt").items).toHaveLength(2);
  });

  it("accepts JSON key lists and reports malformed JSON without the source contents", () => {
    expect(parseAiKeyImport('{"keys":[{"label":"Main","key":"sk-provider-key-123456"}]}', "keys.json").items).toEqual([{ label: "Main", key: "sk-provider-key-123456" }]);
    const bad = parseAiKeyImport('{"key":"private-secret-value"', "keys.json");
    expect(bad.issues[0]?.reason).toBe("The JSON file couldn't be read.");
    expect(JSON.stringify(bad.issues)).not.toContain("private-secret-value");
  });

  it("creates deterministic keyed fingerprints without returning the original key", async () => {
    const value = "sk-private-provider-value-123";
    const secret = "x".repeat(64);
    const fingerprint = await fingerprintAiKey(value, secret);
    expect(await fingerprintAiKey(value, secret)).toBe(fingerprint);
    expect(fingerprint).not.toContain(value);
    expect(await fingerprintAiKey(value, "y".repeat(64))).not.toBe(fingerprint);
  });
});