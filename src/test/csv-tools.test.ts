import { describe, expect, it } from "vitest";
import { buildCsvText, parseCsvObjects, parseCsvObjectsSmart, parseCsvRows, SAMPLE_CSVS, safeCsvCell } from "@/lib/csv-tools";
import { csvToLeads } from "@/lib/crm-rules";
import { splitContactRows } from "@/lib/bulk-qr/batch-input";
import { parsePlaceCsv } from "@/lib/place-ids";
import { csvToReviews } from "@/lib/review-platforms";
import { parseRedirectsCsv } from "@/lib/url-redirects";

describe("csv-tools: parseCsvRows & safeCsvCell", () => {
  it("strips UTF-8 BOM and auto-detects comma, semicolon, and tab delimiters", () => {
    expect(parseCsvRows("\uFEFFa,b\n1,2")).toEqual({ delimiter: ",", rows: [["a", "b"], ["1", "2"]] });
    expect(parseCsvRows("a;b\n1;2")).toEqual({ delimiter: ";", rows: [["a", "b"], ["1", "2"]] });
    expect(parseCsvRows("a\tb\n1\t2")).toEqual({ delimiter: "\t", rows: [["a", "b"], ["1", "2"]] });
  });

  it("handles quoted fields, escaped quotes, embedded commas, and multiline cells", () => {
    const r = parseCsvRows('name,note\n"A ""B"", Inc.","line 1\nline 2"');
    expect(r.rows).toEqual([
      ["name", "note"],
      ['A "B", Inc.', "line 1\nline 2"],
    ]);
  });

  it("neutralises spreadsheet formulas without touching plain numbers", () => {
    expect(safeCsvCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(safeCsvCell("+919876543210")).toBe("'+919876543210");
    expect(safeCsvCell("-cmd")).toBe("'-cmd");
    expect(safeCsvCell("@evil")).toBe("'@evil");
    expect(safeCsvCell(12500)).toBe("12500");
    expect(safeCsvCell(-5)).toBe("-5");
  });
});

describe("sample CSV patterns round-trip through every importer", () => {
  it("crmLeads sample imports cleanly (min-length to long names)", () => {
    const s = SAMPLE_CSVS.crmLeads;
    const text = buildCsvText(s.header, s.rows);
    const out = csvToLeads(text);
    expect(out.leads).toHaveLength(s.rows.length);
    expect(out.skipped).toBe(0);
    expect(out.leads[0]?.name).toBe("A1");
    expect(out.leads[2]?.value).toBe(85000);
  });

  it("bulkQrContacts sample imports cleanly for whatsapp and sms", () => {
    const s = SAMPLE_CSVS.bulkQrContacts;
    const text = buildCsvText(s.header, s.rows);
    const { objects } = parseCsvObjects(text);
    const wa = splitContactRows(objects, "whatsapp");
    expect(wa.valid).toHaveLength(3);
    expect(wa.invalid).toHaveLength(0);
    expect(wa.valid[0]?.name).toBe("A");
    const em = splitContactRows(objects, "email");
    expect(em.valid).toHaveLength(2);
    expect(em.invalid).toHaveLength(1);
  });

  it("bulkQrContacts supports alias headers without confusing contact name and contact", () => {
    const { objects } = parseCsvObjects("Contact Name;Phone Number;E-mail\nRaju;9866638401;raju@example.com");
    const wa = splitContactRows(objects, "whatsapp");
    expect(wa.valid).toEqual([{ row: 2, name: "Raju", contact: "9866638401" }]);
  });

  it("placeIds sample imports cleanly and handles min/max fields", () => {
    const s = SAMPLE_CSVS.placeIds;
    const text = buildCsvText(s.header, s.rows);
    const out = parsePlaceCsv(text);
    expect(out.rows).toHaveLength(s.rows.length);
    expect(out.errors).toEqual([]);
  });

  it("placeIds reports detected headers when place_id is missing", () => {
    const out = parsePlaceCsv("Business,Link\nShop,https://example.com");
    expect(out.rows).toHaveLength(0);
    expect(out.errors[0]).toContain("Found: Business, Link");
  });

  it("reviews sample imports cleanly with both YYYY-MM-DD and DD/MM/YYYY dates", () => {
    const s = SAMPLE_CSVS.reviews;
    const text = buildCsvText(s.header, s.rows);
    const out = csvToReviews(text, "google");
    expect(out.reviews).toHaveLength(s.rows.length);
    expect(out.skipped).toBe(0);
    expect(out.reviews[0]?.reviewer_name).toBe("K");
    expect(out.reviews[2]?.review_date).toBe("2026-12-22");
  });

  it("redirects sample imports cleanly", () => {
    const s = SAMPLE_CSVS.redirects;
    const text = buildCsvText(s.header, s.rows);
    const out = parseRedirectsCsv(text);
    expect(out).toHaveLength(s.rows.length);
    expect(out[1]?.match_type).toBe("wildcard");
  });
});

describe("min-length & max-length boundaries", () => {
  it("clamps overly long names/notes/reviews to documented column caps", () => {
    const longName = "X".repeat(250);
    const longText = "Z".repeat(6000);
    const leads = csvToLeads(`Name,Phone\n${longName},9876543210`);
    expect(leads.leads[0]?.name.length).toBe(120);

    const contacts = splitContactRows([{ name: longName, contact: "9876543210" }], "whatsapp");
    expect(contacts.valid[0]?.name.length).toBe(100);

    const reviews = csvToReviews(`Name,Rating,Review\n${longName},5,${longText}`, "google");
    expect(reviews.reviews[0]?.reviewer_name.length).toBe(120);
    expect(reviews.reviews[0]?.review_text.length).toBe(5000);

    const places = parsePlaceCsv(`place_id,label,address\nChIJN1t_tDeuEmsRUsoyG83frY4,${"L".repeat(300)},${"A".repeat(600)}`);
    expect(places.rows[0]?.label.length).toBe(160);
    expect(places.rows[0]?.address.length).toBe(400);
  });

  it("safely rejects empty/whitespace-only and invalid rows", () => {
    expect(csvToLeads("").leads).toEqual([]);
    expect(csvToLeads("   \n  ").leads).toEqual([]);
    expect(splitContactRows([{ name: "A", contact: "123" }], "whatsapp").valid).toEqual([]);
    expect(splitContactRows([{ name: "A", contact: "not-an-email" }], "email").valid).toEqual([]);
    expect(csvToReviews("Name,Rating\nA,0\nB,6\nC,abc", "google").reviews).toEqual([]);
    expect(parsePlaceCsv("place_id\nbad").rows).toEqual([]);
  });

  it("auto-maps headerless CSVs in contacts, reviews, and place IDs without dropping row 1", () => {
    const smart = parseCsvObjectsSmart("Raju,9866638401,raju@example.com\nSita,9848011223,sita@example.com");
    expect(smart.hasHeaderRow).toBe(false);
    expect(smart.objects).toHaveLength(2);
    expect(splitContactRows(smart.objects, "whatsapp").valid).toHaveLength(2);
    expect(splitContactRows(smart.objects, "email").valid).toHaveLength(2);

    const rev = csvToReviews("Google,Raju,5,Great service and clean shop,2026-12-20\nGoogle,Sita,4,Good staff,2026-12-21", "google");
    expect(rev.reviews).toHaveLength(2);
    expect(rev.reviews[0]?.rating).toBe(5);
    expect(rev.reviews[0]?.review_text).toBe("Great service and clean shop");

    const places = parsePlaceCsv("ChIJN1t_tDeuEmsRUsoyG83frY4\nChIJrTLr-GyuEmsRBfy61i59si0");
    expect(places.rows).toHaveLength(2);
    expect(places.errors).toEqual([]);
  });
});
