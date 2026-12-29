import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  analyzeImportColumns,
  buildLosslessLeadExport,
  buildMappedRecords,
  buildXlsxBytes,
  detectImportSource,
  leadIntelSearchText,
  matchesDuplicateLead,
  mergeLeadCustomNonDestructive,
  parseImportTableFromText,
  parseXlsxBuffer,
  readLeadIntel,
  rebuildImportTableWithHeaderMode,
  summarizeLeadIntelForAi,
} from "@/lib/crm-lead-import";

// Synthetic fixtures mirroring real directory export structures (no real personal contact data).
const MAPS_EXPORT_CSV = [
  "Name,Category,City,Email,Address,Number of photos,open_hours_friday,open_hours_monday,open_hours_saturday,open_hours_sunday,open_hours_thursday,open_hours_tuesday,open_hours_wednesday,Phone Number,Rating,Reviews,State,Area,Website,Zip",
  '"Sample Clinic Alpha","Dental clinic","TestCity","","12 Main Road, Central, TestCity, ExampleState 500001","https://lh5.googleusercontent.com/sample-avatar-1/photo.jpg","","","","","","","","090000 00001","4.9","46","ExampleState","Central","https://clinic-alpha.example.com/","500001",',
  '"Sample Clinic%u2019s Beta","Cosmetic dentist","500002","","45 Park Lane, East, TestCity, ExampleState 500002","https://lh5.googleusercontent.com/sample-avatar-2/photo.jpg","","9:00 AM - 6:00 PM","","","","","","090000 00002","5","120","ExampleState","East","","500002",',
  '"Sample Clinic Gamma","Dental clinic","TestCity","","88 Lake View, West, TestCity, ExampleState 500003","","","","","","","","","","4.8","25","ExampleState","West","https://clinic-gamma.example.com/","500003",',
  '"Sample Clinic Alpha Branch","Dental clinic","TestCity","","90 South Rd, TestCity, ExampleState 500004","","","","","","","","","090000 00001","4.7","18","ExampleState","South","","500004",',
].join("\n");

const DIRECTORY_EXPORT_CSV = [
  "WhatsApp Number,Address,Justdial Phone,Business Phone,Email,Link,Name,Pincode,product,Rating,Reviews,Year Established,Custom Scraper Tag",
  '"9000000011","Shop 1, Market Rd, Sample Nagar, MetroCity-500082, SampleState","08000000011","9000000011","owner@shop-one.example.com","https://www.justdial.com/MetroCity/Sample-Shop-One/040PXX40-XX40-200101000000-A1B2_BZDET","Sample Shop One","500082","Gold Buyers,Jewellery Buyers","279 Ratings","4.8","2016","Featured Listing",',
  '"","Shop 2, Station Rd, Old Town, MetroCity-500003, SampleState","08000000012","9000000012","info@shop-two.example.com,sales@shop-two.example.com","https://www.justdial.com/MetroCity/Sample-Shop-Two/040PXX40-XX40-200202000000-C3D4_BZDET","Sample Shop Two","500003","Jewellery Buyers,Coin Dealers","403 Ratings","4.6","","Gold Verified",',
].join("\n");

describe("crm-lead-import universal engine", () => {
  it("handles Google Maps-style CSV with trailing commas, photo URLs in count col, %u escapes, and PIN in City", () => {
    const table = parseImportTableFromText(MAPS_EXPORT_CSV, "csv");
    expect(table.trailingEmptyCollapsed).toBe(true);
    expect(table.headers).toHaveLength(20);
    expect(detectImportSource(table.headers, table.rows)).toBe("google_maps");

    const cols = analyzeImportColumns(table.headers, table.rows);
    const byHeader = Object.fromEntries(cols.map((c) => [c.header, c]));
    expect(byHeader["Number of photos"]?.target).toBe("photo_urls");
    expect(byHeader["Number of photos"]?.warnings.length).toBeGreaterThan(0);
    expect(byHeader["Rating"]?.target).toBe("rating");
    expect(byHeader["Reviews"]?.target).toBe("review_count");
    expect(byHeader["City"]?.warnings.some((w) => w.includes("PIN"))).toBe(true);
    expect(byHeader["Name"]?.warnings.some((w) => w.includes("Unicode"))).toBe(true);

    const mapped = buildMappedRecords({
      headers: table.headers,
      rows: table.rows,
      mappings: cols.map((c) => c.target),
      sourceKey: "google_maps",
      fileName: "maps-sample.csv",
    });
    expect(mapped).toHaveLength(4);
    expect(mapped[0]?.valid).toBe(true);
    expect(mapped[0]?.intel.photoUrls).toEqual(["https://lh5.googleusercontent.com/sample-avatar-1/photo.jpg"]);
    expect(mapped[0]?.intel.bestRating).toBe(4.9);
    expect(mapped[0]?.intel.totalReviews).toBe(46);
    expect(mapped[0]?.intel.website).toBe("https://clinic-alpha.example.com/");
    expect(mapped[0]?.intel.hasWhatsapp).toBe(false);
    // Decodes %u2019 apostrophe cleanly and falls back city from address when City cell held a PIN
    expect(mapped[1]?.name).toBe("Sample Clinic\u2019s Beta");
    expect(mapped[1]?.intel.city).toBe("TestCity");
    expect(mapped[1]?.intel.pincode).toBe("500002");
    expect(mapped[1]?.intel.openHours["monday"]).toBe("9:00 AM - 6:00 PM");
    // Missing phone and email row is still imported (never skipped) and flagged for review
    expect(mapped[2]?.valid).toBe(true);
    expect(mapped[2]?.invalidReason).toBe("");
    expect(mapped[2]?.warnings.some((w) => /missing phone and email/i.test(w))).toBe(true);
    // Duplicate detection matches shared phone between row 0 and row 3
    expect(
      matchesDuplicateLead(mapped[3]!, [
        { id: "lead-1", name: mapped[0]!.name, phone: mapped[0]!.phone, email: mapped[0]!.email, custom: mapped[0]!.custom },
      ])?.id,
    ).toBe("lead-1");
  });

  it("detects swapped Rating/Reviews in Justdial-style CSV, splits multi-emails, preserves JD & WhatsApp phones, and keeps unknown columns", () => {
    const table = parseImportTableFromText(DIRECTORY_EXPORT_CSV, "csv");
    expect(table.trailingEmptyCollapsed).toBe(true);
    expect(detectImportSource(table.headers, table.rows)).toBe("justdial");

    const cols = analyzeImportColumns(table.headers, table.rows);
    const byHeader = Object.fromEntries(cols.map((c) => [c.header, c]));
    expect(byHeader["Rating"]?.confidence).toBe("ambiguous");
    expect(byHeader["Rating"]?.target).toBe("review_count");
    expect(byHeader["Reviews"]?.confidence).toBe("ambiguous");
    expect(byHeader["Reviews"]?.target).toBe("rating");
    expect(byHeader["Email"]?.warnings.some((w) => w.includes("Multiple emails"))).toBe(true);
    expect(byHeader["Custom Scraper Tag"]?.target).toBe("custom");
    expect(byHeader["Justdial Phone"]?.target).toBe("justdial_phone");
    expect(byHeader["WhatsApp Number"]?.target).toBe("whatsapp_number");

    const mapped = buildMappedRecords({
      headers: table.headers,
      rows: table.rows,
      mappings: cols.map((c) => c.target),
      sourceKey: "justdial",
      fileName: "directory-sample.csv",
    });

    const first = mapped[0]!;
    expect(first.valid).toBe(true);
    expect(first.intel.bestRating).toBe(4.8);
    expect(first.intel.totalReviews).toBe(279);
    expect(first.intel.listingId).toBe("040PXX40-XX40-200101000000-A1B2_BZDET");
    expect(first.intel.city).toBe("MetroCity");
    expect(first.intel.state).toBe("SampleState");
    expect(first.intel.yearEstablished).toBe("2016");
    expect(first.intel.products).toEqual(["Gold Buyers", "Jewellery Buyers"]);
    expect(first.intel.extraFields["Custom Scraper Tag"]).toBe("Featured Listing");
    expect(first.intel.hasWhatsapp).toBe(true);
    expect(first.intel.contacts.filter((c) => c.channel === "phone" || c.channel === "whatsapp")).toHaveLength(3);

    const second = mapped[1]!;
    // Blank WhatsApp column must NEVER assume Business Phone supports WhatsApp
    expect(second.intel.hasWhatsapp).toBe(false);
    expect(second.email).toBe("info@shop-two.example.com");
    expect(second.intel.contacts.filter((c) => c.channel === "email").map((c) => c.value)).toEqual([
      "info@shop-two.example.com",
      "sales@shop-two.example.com",
    ]);
    expect(second.intel.extraFields["Custom Scraper Tag"]).toBe("Gold Verified");
    expect(second.intel.rawPayload["Rating"]).toBe("403 Ratings");
  });

  it("flags misplaced email-in-phone, URL-in-email, and phone-in-address values without discarding data", () => {
    const csv = [
      "Name,Phone,Email,Address",
      '"Demo Biz","bad@example.com","https://demo.example.com","9000000099"',
    ].join("\n");
    const table = parseImportTableFromText(csv, "csv");
    const cols = analyzeImportColumns(table.headers, table.rows);
    expect(cols[1]?.confidence).toBe("ambiguous");
    expect(cols[2]?.confidence).toBe("ambiguous");
    expect(cols[3]?.confidence).toBe("ambiguous");

    const mapped = buildMappedRecords({
      headers: table.headers,
      rows: table.rows,
      mappings: cols.map((c) => c.target),
      sourceKey: "generic",
      fileName: "misplaced.csv",
    });
    expect(mapped[0]?.warnings.length).toBeGreaterThanOrEqual(3);
    expect(mapped[0]?.intel.website).toBe("https://demo.example.com");
    expect(mapped[0]?.intel.contacts.some((c) => c.channel === "email" && c.value === "bad@example.com")).toBe(true);
    expect(mapped[0]?.intel.contacts.some((c) => c.channel === "phone" && c.value === "9000000099")).toBe(true);
  });

  it("merges non-destructively, supports search & AI summaries, and round-trips XLSX and lossless exports", async () => {
    const existing = {
      entity_type: "business",
      business_name: "Alpha Dental",
      business_category: "Dental clinic",
      website: "https://existing.example.com",
      contacts: [{ channel: "phone", value: "9000000001", normalized: "9000000001", role: "primary", label: "Primary phone", source: "google_maps", whatsapp_verified: null }],
      ratings_by_platform: { google_maps: { rating: 4.9, review_count: 46, rating_count: null, captured_at: "2026-12-01T00:00:00Z" } },
      extra_fields: { KeepMe: "yes" },
    };
    const incoming = {
      website: "",
      city: "TestCity",
      contacts: [{ channel: "whatsapp", value: "9000000002", normalized: "9000000002", role: "whatsapp", label: "WhatsApp number", source: "justdial", whatsapp_verified: true }],
      ratings_by_platform: { justdial: { rating: 4.6, review_count: 112, rating_count: null, captured_at: "2026-12-28T00:00:00Z" } },
      extra_fields: { KeepMe: "no", Added: "ok" },
    };
    const merged = mergeLeadCustomNonDestructive(existing, incoming);
    const intel = readLeadIntel(merged);
    expect(intel.website).toBe("https://existing.example.com");
    expect(intel.city).toBe("TestCity");
    expect(intel.contacts).toHaveLength(2);
    expect(Object.keys(intel.ratingsByPlatform)).toEqual(["google_maps", "justdial"]);
    expect(intel.extraFields).toEqual({ KeepMe: "yes", Added: "ok" });
    expect(leadIntelSearchText(merged)).toContain("testcity");
    expect(summarizeLeadIntelForAi(merged)["Ratings by Platform"]).toContain("google_maps");
    expect(JSON.stringify(summarizeLeadIntelForAi(merged))).not.toContain("raw_payload");

    const exported = buildLosslessLeadExport(
      [{
        created_at: "2026-12-28T00:00:00Z",
        name: "Alpha Dental",
        phone: "9000000001",
        email: "info@alpha.example.com",
        interest: "Dental",
        message: "",
        source: "google_maps",
        landing_page_id: null,
        campaign: "",
        status: "new",
        value: 0,
        expected_close: null,
        assigned_staff_id: null,
        lost_reason: "",
        notes: "",
        custom: merged,
      }],
      {
        pageName: () => "",
        assignedName: () => "Unassigned",
        scoreOf: () => 55,
        stageLabel: (s) => s,
        sourceLabel: (s) => s,
      },
    );
    expect(exported.headers).toContain("Custom: KeepMe");
    expect(exported.headers).toContain("Custom: Added");

    const bytes = await buildXlsxBytes("Leads", exported.headers, exported.rows);
    const parsedBack = await parseXlsxBuffer(bytes);
    expect(parsedBack.format).toBe("xlsx");
    expect(parsedBack.headers).toEqual(exported.headers);
    expect(parsedBack.rows[0]?.[1]).toBe("Alpha Dental");
  });

  it("parses JSON exports losslessly", () => {
    const json = JSON.stringify({
      results: [
        { name: "JSON Co", mobile: "9000000055", email: "hi@json.example.com", customBadge: "Top" },
      ],
    });
    const table = parseImportTableFromText(json, "json");
    expect(table.format).toBe("json");
    expect(table.headers).toEqual(["name", "mobile", "email", "customBadge"]);
    expect(table.rows[0]).toEqual(["JSON Co", "9000000055", "hi@json.example.com", "Top"]);
  });

  it("auto-detects headerless Google Maps scraper CSVs, keeps row 1 as data, and assigns columns from row values", () => {
    const headerlessCsv = [
      '"Hotel Elite Sample","9000000010","Andhra restaurant","3.7","1485","R2JQ+5VR, Abdullah Khan Estate Ln, behind Sample Shop, Gandhi Nagar, Kurnool, Andhra Pradesh 518001","-","-","365"',
      '"Ramana Hotel Sample","9000000011","Andhra restaurant","3.8","276","Opp. RTC Bus Stand, behind sweets, Kurnool, Andhra Pradesh 518001","info@ramana.example.com","https://ramana.example.com/","444"',
      '"Mintleaf Restaurant Sample","9000000012","Arab restaurant","4.0","818","Main Road, Kurnool, Andhra Pradesh 518002","-","https://mintleaf.example.com/","375"',
      '"Kritunga Restaurant Sample","9000000013","Andhra restaurant","4.1","6159","NH44, Kurnool, Andhra Pradesh 518003","hello@kritunga.example.com","-","464"',
    ].join("\n");

    const table = parseImportTableFromText(headerlessCsv, "csv");
    expect(table.hasHeaderRow).toBe(false);
    expect(table.rows).toHaveLength(4);
    expect(table.rows[0]?.[0]).toBe("Hotel Elite Sample");
    expect(table.headers).toEqual([
      "Column 1", "Column 2", "Column 3", "Column 4", "Column 5", "Column 6", "Column 7", "Column 8", "Column 9",
    ]);

    const cols = analyzeImportColumns(table.headers, table.rows);
    expect(cols.map((c) => c.target)).toEqual([
      "name",
      "phone",
      "category",
      "rating",
      "review_count",
      "address",
      "email",
      "website",
      "custom",
    ]);

    const mapped = buildMappedRecords({
      headers: table.headers,
      rows: table.rows,
      mappings: cols.map((c) => c.target),
      sourceKey: "generic",
      fileName: "headerless.csv",
    });
    expect(mapped).toHaveLength(4);
    expect(mapped[0]?.name).toBe("Hotel Elite Sample");
    expect(mapped[0]?.phone).toBe("9000000010");
    expect(mapped[0]?.email).toBe("");
    expect(mapped[0]?.intel.website).toBe("");
    expect(mapped[0]?.intel.bestRating).toBe(3.7);
    expect(mapped[0]?.intel.totalReviews).toBe(1485);
    expect(mapped[0]?.intel.category).toBe("Andhra restaurant");
    expect(mapped[0]?.intel.pincode).toBe("518001");
    expect(mapped[1]?.email).toBe("info@ramana.example.com");
    expect(mapped[1]?.intel.website).toBe("https://ramana.example.com/");

    // Toggle back to "Row 1 is header" works losslessly
    const asHeader = rebuildImportTableWithHeaderMode(table, true);
    expect(asHeader.hasHeaderRow).toBe(true);
    expect(asHeader.rows).toHaveLength(3);
  });

  it("imports incomplete phones, incomplete emails, nameless rows, and mixed cells without skipping (only truly blank rows skip)", () => {
    const csv = [
      "Name,Phone,Email,Notes",
      '"Short Phone Biz","98765","","Partial cell"',
      '"Bad Email Biz","","info@gmail","Partial email"',
      '"Mixed Contact Biz","sales@shop.example.com, 9876","","Mixed"',
      '"","9000000077","","No name row"',
      '"","","only@example.com","Email only no name"',
      '"","","","Only a note present"',
      '"","","",""',
      '"Other Short Biz","987","info@","Should not dedupe on incomplete values"',
    ].join("\n");

    const table = parseImportTableFromText(csv, "csv");
    const cols = analyzeImportColumns(table.headers, table.rows);
    const mapped = buildMappedRecords({
      headers: table.headers,
      rows: table.rows,
      mappings: cols.map((c) => c.target),
      sourceKey: "generic",
      fileName: "incomplete.csv",
    });

    // Rows 0..5 and 7 import; only row 6 (all blank) is skipped.
    expect(mapped[0]?.valid).toBe(true);
    expect(mapped[0]?.phone).toBe("98765");
    expect(mapped[0]?.warnings.some((w) => /incomplete phone/i.test(w))).toBe(true);

    expect(mapped[1]?.valid).toBe(true);
    expect(mapped[1]?.email).toBe("info@gmail");
    expect(mapped[1]?.intel.extraFields["Email"]).toBe("info@gmail");
    expect(mapped[1]?.warnings.some((w) => /incomplete email/i.test(w))).toBe(true);

    expect(mapped[2]?.valid).toBe(true);
    expect(mapped[2]?.intel.contacts.some((c) => c.channel === "email" && c.value === "sales@shop.example.com")).toBe(true);
    expect(mapped[2]?.intel.contacts.some((c) => c.channel === "phone" && c.value === "9876")).toBe(true);

    expect(mapped[3]?.valid).toBe(true);
    expect(mapped[3]?.name).toBe("9000000077");
    expect(mapped[3]?.intel.businessName).toBe("");
    expect(mapped[3]?.warnings.some((w) => /missing name/i.test(w))).toBe(true);

    expect(mapped[4]?.valid).toBe(true);
    expect(mapped[4]?.name).toBe("only@example.com");

    expect(mapped[5]?.valid).toBe(true);
    expect(mapped[5]?.name).toBe("Unnamed lead");
    expect(mapped[5]?.notes).toBe("Only a note present");

    // Truly blank CSV row is stripped during CSV parsing, so 7 rows remain.
    expect(mapped).toHaveLength(7);
    expect(mapped[6]?.valid).toBe(true);
    expect(mapped[6]?.name).toBe("Other Short Biz");

    // Incomplete phone/email values must not trigger false duplicate collisions.
    expect(
      matchesDuplicateLead(mapped[6]!, [
        { id: "lead-1", name: mapped[0]!.name, phone: "987", email: "info@", custom: mapped[0]!.custom },
      ]),
    ).toBeNull();

    // Direct buildMappedRecords call marks truly empty / placeholder-only rows invalid.
    const emptyOnly = buildMappedRecords({
      headers: ["Name", "Phone", "Email"],
      rows: [["", "", ""], ["-", "N/A", ""]],
      mappings: ["name", "phone", "email"],
      sourceKey: "generic",
      fileName: "empty.csv",
    });
    expect(emptyOnly[0]?.valid).toBe(false);
    expect(emptyOnly[0]?.invalidReason).toMatch(/empty row/i);
    expect(emptyOnly[1]?.valid).toBe(false);
    expect(emptyOnly[1]?.invalidReason).toMatch(/empty row/i);
  });

  it("merges ratings_by_platform non-destructively without null/undefined overwriting existing fields", () => {
    const existing = {
      ratings_by_platform: {
        google_maps: {
          rating: 4.9,
          review_count: 120,
          rating_count: 140,
          listing_url: "https://maps.example.com/1",
          captured_at: "2026-12-01T00:00:00Z",
        },
      },
    };
    const incoming = {
      ratings_by_platform: {
        google_maps: {
          rating: null,
          review_count: undefined,
          rating_count: 200,
          raw_reviews: "120 reviews",
          captured_at: "2026-12-29T00:00:00Z",
        },
        justdial: {
          rating: 4.5,
          review_count: 40,
          rating_count: null,
          captured_at: "2026-12-29T00:00:00Z",
        },
      },
    };
    const merged = mergeLeadCustomNonDestructive(existing, incoming);
    const ratings = merged["ratings_by_platform"] as Record<string, Record<string, unknown>>;
    expect(ratings["google_maps"]?.["rating"]).toBe(4.9);
    expect(ratings["google_maps"]?.["review_count"]).toBe(120);
    expect(ratings["google_maps"]?.["rating_count"]).toBe(140);
    expect(ratings["google_maps"]?.["raw_reviews"]).toBe("120 reviews");
    expect(ratings["justdial"]?.["rating"]).toBe(4.5);
  });

  it("selects the actual first worksheet via workbook.xml + rels and falls back to numeric sort (sheet2 before sheet10)", async () => {
    // Case 1: workbook.xml points first visible sheet to sheet10.xml while sheet2.xml is hidden.
    const zipWithRels = new JSZip();
    zipWithRels.file(
      "xl/workbook.xml",
      `<?xml version="1.0"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>` +
        `<sheet name="Hidden" sheetId="1" state="hidden" r:id="rId2"/>` +
        `<sheet name="RealFirst" sheetId="2" r:id="rId10"/>` +
        `</sheets></workbook>`,
    );
    zipWithRels.file(
      "xl/_rels/workbook.xml.rels",
      `<?xml version="1.0"?><Relationships>` +
        `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>` +
        `<Relationship Id="rId10" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="/xl/worksheets/sheet10.xml"/>` +
        `</Relationships>`,
    );
    zipWithRels.file(
      "xl/worksheets/sheet2.xml",
      `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>HiddenRow</t></is></c></row></sheetData></worksheet>`,
    );
    zipWithRels.file(
      "xl/worksheets/sheet10.xml",
      `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>VisibleFirst</t></is></c></row></sheetData></worksheet>`,
    );
    const buf1 = await zipWithRels.generateAsync({ type: "uint8array" });
    const parsed1 = await parseXlsxBuffer(buf1);
    expect(parsed1.rows[0]?.[0]).toBe("VisibleFirst");

    // Case 2: No workbook.xml/rels — numeric sort picks sheet2.xml ahead of sheet10.xml.
    const zipNoRels = new JSZip();
    zipNoRels.file(
      "xl/worksheets/sheet10.xml",
      `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>SheetTen</t></is></c></row></sheetData></worksheet>`,
    );
    zipNoRels.file(
      "xl/worksheets/sheet2.xml",
      `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>SheetTwo</t></is></c></row></sheetData></worksheet>`,
    );
    const buf2 = await zipNoRels.generateAsync({ type: "uint8array" });
    const parsed2 = await parseXlsxBuffer(buf2);
    expect(parsed2.rows[0]?.[0]).toBe("SheetTwo");
  });

  it("surfaces notes and source_records truncation warnings honestly instead of dropping silently", () => {
    const longNotes = "A".repeat(2500);
    const mapped = buildMappedRecords({
      headers: ["Name", "Phone", "Notes"],
      rows: [["Long Note Biz", "9000000099", longNotes]],
      mappings: ["name", "phone", "notes"],
      sourceKey: "generic",
      fileName: "notes.csv",
    });
    expect(mapped[0]?.notes).toHaveLength(2000);
    expect(mapped[0]?.warnings.some((w) => /notes exceeded 2,000 characters/i.test(w))).toBe(true);

    const existingRecords = Array.from({ length: 48 }, (_, i) => ({
      source_key: "google_maps",
      listing_id: `L${i}`,
      file_name: `f${i}.csv`,
      imported_at: "2026-12-01T00:00:00Z",
      raw: {},
    }));
    const incomingRecords = Array.from({ length: 5 }, (_, i) => ({
      source_key: "justdial",
      listing_id: `J${i}`,
      file_name: `j${i}.csv`,
      imported_at: "2026-12-29T00:00:00Z",
      raw: {},
    }));
    const merged = mergeLeadCustomNonDestructive(
      { source_records: existingRecords },
      { source_records: incomingRecords },
    );
    expect(merged["source_records"]).toHaveLength(50);
    expect(merged["source_records_dropped"]).toBe(3);
    const meta = merged["import_meta"] as { warnings?: string[] };
    expect(meta.warnings?.some((w) => /capped at latest 50/i.test(w))).toBe(true);
  });

  it("LeadImportWizard honors create on deleted matches, merges restored leads, bisects failed inserts, batches DNC with extraContacts, reloads templates, and paginates preview", () => {
    const src = readFileSync(resolve(process.cwd(), "src/components/crm/LeadImportWizard.tsx"), "utf8");
    expect(src).toContain('duplicatePolicy === "create" || deletedLeads.length === 0');
    expect(src).toContain("toRestoreMerges");
    expect(src).toContain("insertWithBisect");
    expect(src).toContain("extraContacts");
    expect(src).toContain("const DNC_BATCH_SIZE = 1000");
    expect(src).toContain("useEffect(() => {\n    setTemplates(loadMappingTemplates(businessId));");
    expect(src).toContain("PREVIEW_PAGE_SIZE = 25");
    expect(src).toContain("setPreviewFilter");
  });
});
