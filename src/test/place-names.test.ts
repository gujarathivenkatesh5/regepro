import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  needsPlaceProtection, PLACE_PROTECTION_MARKER, placeProtectionBlock, protectedPlaces,
  repairPlaceSpellings, splitPlaceParts, verifiedPlace, withPlaceProtection,
} from "@/lib/place-names";

describe("place-name protection: always on", () => {
  it("covers review writing, replies and staff review polish, with no option to switch it off", () => {
    expect(needsPlaceProtection("review")).toBe(true);
    expect(needsPlaceProtection("review_reply")).toBe(true);
    expect(needsPlaceProtection("staff")).toBe(true);
    const src = readFileSync(`${process.cwd()}/src/lib/ai.server.ts`, "utf8");
    // Applied in the one shared generation function every review/reply path uses.
    expect(src).toMatch(/opts\.protectPlaces \|\| needsPlaceProtection\(opts\.feature \?\? task\)/);
    // The Studio translator (used for reviews and replies too) forces it on.
    expect(readFileSync(`${process.cwd()}/src/lib/studio.functions.ts`, "utf8")).toMatch(/tool === "translator" \? \{ protectPlaces: true \}/);
    expect(src).toMatch(/withPlaceProtection\(rawInput, places\)/);
    expect(src).toMatch(/repairPlaceSpellings\(text, places\)/);
  });

  it("keeps the brief's Telugu spellings", () => {
    expect(verifiedPlace("Kurnool")?.spelling.telugu).toBe("కర్నూలు");
    expect(verifiedPlace("Hyderabad")?.spelling.telugu).toBe("హైదరాబాద్");
    expect(verifiedPlace("Vijayawada")?.spelling.telugu).toBe("విజయవాడ");
    expect(verifiedPlace("Visakhapatnam")?.spelling.telugu).toBe("విశాఖపట్నం");
    expect(verifiedPlace("Tirupati")?.spelling.telugu).toBe("తిరుపతి");
    expect(verifiedPlace("vizag")?.canonical).toBe("Visakhapatnam");
  });
});

describe("protected names come from the saved business profile", () => {
  it("complete address", () => {
    const p = protectedPlaces({ name: "Apple Dental Care", location: "Gandhinagar Kurnool", address: "D.No 12-3-45, Gandhinagar, Kurnool, Andhra Pradesh 518001", city: "Kurnool", state: "Andhra Pradesh", country: "India" });
    expect(p.names).toEqual(["Apple Dental Care"]);
    expect(p.places).toEqual(expect.arrayContaining(["Gandhinagar Kurnool", "Kurnool", "Andhra Pradesh", "Gandhinagar", "India"]));
    expect(p.places.some((x) => /\d/.test(x))).toBe(false);
    expect(p.summary).toContain("Kurnool");
  });

  it("only a city", () => {
    const p = protectedPlaces({ name: "Pista House", city: "Hyderabad" });
    expect(p.places).toEqual(["Hyderabad"]);
  });

  it("district and mandal but no city", () => {
    const p = protectedPlaces({ name: "Yeddula Dress World", address: "Kodumur Mandal, Kurnool District", district: "Kurnool" });
    expect(p.places).toEqual(expect.arrayContaining(["Kodumur Mandal", "Kurnool District", "Kurnool", "Kodumur"]));
  });

  it("village-level address", () => {
    const p = protectedPlaces({ name: "Sri Lakshmi Kirana", address: "Main Road, Pyalakurthy village, Kodumuru mandal, Kurnool dist" });
    expect(p.places).toEqual(expect.arrayContaining(["Pyalakurthy village", "Kodumuru mandal", "Kodumur", "Kurnool"]));
  });

  it("multiple branches", () => {
    const p = protectedPlaces({ name: "Vishnu Dental Care", city: "Kurnool", branches: [{ name: "Vishnu Dental Nandyal", city: "Nandyal" }, { name: "Vishnu Dental Vijayawada", city: "Vijayawada", address: "Benz Circle" }] });
    expect(p.names).toEqual(["Vishnu Dental Care", "Vishnu Dental Nandyal", "Vishnu Dental Vijayawada"]);
    expect(p.places).toEqual(expect.arrayContaining(["Kurnool", "Nandyal", "Vijayawada", "Benz Circle"]));
  });

  it("incomplete location data still gets the rules, without inventing a place", () => {
    const p = protectedPlaces({ name: "Glam Studios" });
    expect(p.places).toEqual([]);
    const block = placeProtectionBlock(p);
    expect(block).toContain(PLACE_PROTECTION_MARKER);
    expect(block).toContain("No business location is on record");
    expect(block).toContain("never use the customer's own location");
  });

  it("drops PIN codes and door numbers", () => {
    expect(splitPlaceParts("#4-56, 518002, Dharmapet")).toEqual(["Dharmapet"]);
  });
});

describe("prompt block", () => {
  const p = protectedPlaces({ name: "Apple Dental Care", location: "Gandhinagar, Kurnool", state: "Andhra Pradesh" });
  const block = placeProtectionBlock(p);

  it("lists verified spellings for every supported script and forbids meaning-translation", () => {
    expect(block).toContain('Telugu "కర్నూలు"');
    expect(block).toContain('Hindi/Devanagari "कुरनूल"');
    expect(block).toMatch(/NEVER translate them by their ordinary dictionary meaning/);
    expect(block).toContain('"Apple Dental Care"');
  });

  it("never forces the location into the text and forbids invented visits", () => {
    expect(block).toMatch(/Do NOT add the location just because it is listed/);
    expect(block).toMatch(/Never invent visits/);
    expect(block).not.toMatch(/must mention|always mention|include the location/i);
  });

  it("is added once, before the task prompt", () => {
    const once = withPlaceProtection("Write the review now:", p);
    expect(once.startsWith(`**${PLACE_PROTECTION_MARKER}`)).toBe(true);
    expect(withPlaceProtection(once, p)).toBe(once);
  });
});

describe("spelling repair after writing", () => {
  const p = protectedPlaces({ name: "Kurnool Dental Care", city: "Kurnool", state: "Andhra Pradesh", branches: [{ name: "Vizag Branch", city: "Visakhapatnam" }] });

  it("Telugu text: English place name becomes the verified Telugu spelling", () => {
    expect(repairPlaceSpellings("Kurnool లో సేవ చాలా బాగుంది.", p)).toBe("కర్నూలు లో సేవ చాలా బాగుంది.");
  });

  it("Hindi text uses the Devanagari spelling", () => {
    expect(repairPlaceSpellings("Kurnool में सेवा बहुत अच्छी थी।", p)).toBe("कुरनूल में सेवा बहुत अच्छी थी।");
  });

  it("business and branch names stay exactly as written", () => {
    expect(repairPlaceSpellings("Kurnool Dental Care సేవ చాలా బాగుంది, Kurnool లో ఉత్తమం.", p)).toBe("Kurnool Dental Care సేవ చాలా బాగుంది, కర్నూలు లో ఉత్తమం.");
    expect(repairPlaceSpellings("Vizag Branch సిబ్బంది చాలా మంచివారు.", p)).toBe("Vizag Branch సిబ్బంది చాలా మంచివారు.");
  });

  it("English and English-letter styles are unchanged", () => {
    expect(repairPlaceSpellings("Great service in Kurnool.", p)).toBe("Great service in Kurnool.");
    expect(repairPlaceSpellings("Kurnool lo service chala bagundi.", p)).toBe("Kurnool lo service chala bagundi.");
  });

  it("a place without a verified spelling for that script is left as written", () => {
    const q = protectedPlaces({ city: "Pyalakurthy" });
    expect(repairPlaceSpellings("Pyalakurthy లో సేవ బాగుంది.", q)).toBe("Pyalakurthy లో సేవ బాగుంది.");
    expect(repairPlaceSpellings("Kurnool లో సేవ బాగుంది.", q)).toBe("Kurnool లో సేవ బాగుంది.");
  });
});
