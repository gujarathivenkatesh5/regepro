import { describe, expect, it } from "vitest";
import {
  cleanImageUrls,
  effectivePrice,
  enquiryHref,
  filterListings,
  formatDuration,
  isOrderable,
  listingImages,
  priceDisplay,
  type ShopListing,
} from "@/lib/digital-shop";

const base: ShopListing = {
  id: "1",
  name: "Gold ring",
  description: "22k",
  price: 100,
  tax: 3,
  unit: "pcs",
  category: "Rings",
  image: null,
  in_stock: true,
};

describe("picture links (https and VPS media uploads)", () => {
  it("accepts https links and VPS /api/media/<uuid> paths without duplicates", () => {
    expect(
      cleanImageUrls(
        "https://a.com/x.jpg\nhttps://a.com/x.jpg, /api/media/12345678-1234-1234-1234-1234567890ab",
      ),
    ).toEqual({
      ok: true,
      urls: ["https://a.com/x.jpg", "/api/media/12345678-1234-1234-1234-1234567890ab"],
    });
  });
  it("refuses http, data and non-links", () => {
    expect(cleanImageUrls("http://a.com/x.jpg").ok).toBe(false);
    expect(cleanImageUrls("data:image/png;base64,AAAA").ok).toBe(false);
    expect(cleanImageUrls("my photo").ok).toBe(false);
  });
  it("refuses more than 8 links", () => {
    expect(cleanImageUrls(Array.from({ length: 9 }, (_, i) => `https://a.com/${i}.jpg`)).ok).toBe(
      false,
    );
  });
  it("puts the main picture first", () => {
    expect(
      listingImages({
        image: "https://a.com/m.jpg",
        images: ["https://a.com/2.jpg", "https://a.com/m.jpg"],
      }),
    ).toEqual(["https://a.com/m.jpg", "https://a.com/2.jpg"]);
  });
});

describe("prices", () => {
  it("uses the sale price only when lower", () => {
    expect(effectivePrice({ price: 100, sale_price: 80 })).toBe(80);
    expect(effectivePrice({ price: 100, sale_price: 120 })).toBe(100);
    expect(effectivePrice({ price: 100, sale_price: null })).toBe(100);
  });
  it("shows from-prices, crossed-out prices and price on request", () => {
    expect(priceDisplay({ price: 100, sale_price: 80, price_mode: "from" })).toEqual({
      mode: "from",
      amount: 80,
      was: 100,
      prefix: "From ",
    });
    expect(priceDisplay({ price: 100, sale_price: null, price_mode: "enquiry" }).amount).toBeNull();
  });
  it("price-on-request, out-of-stock or enquiry-only shops cannot be ordered", () => {
    expect(isOrderable({ price_mode: "fixed", in_stock: true }, true)).toBe(true);
    expect(isOrderable({ price_mode: "enquiry", in_stock: true }, true)).toBe(false);
    expect(isOrderable({ price_mode: "fixed", in_stock: false }, true)).toBe(false);
    expect(isOrderable({ price_mode: "fixed", in_stock: true }, false)).toBe(false);
  });
});

describe("catalogue browsing", () => {
  const items: ShopListing[] = [
    { ...base, id: "a", name: "Haircut", kind: "service", category: "Hair", price: 300 },
    {
      ...base,
      id: "b",
      name: "Ebook",
      kind: "digital",
      category: "Books",
      price: 50,
      featured: true,
    },
    {
      ...base,
      id: "c",
      name: "Bridal package",
      kind: "service",
      category: "Hair",
      price: 0,
      price_mode: "enquiry",
      tags: ["wedding"],
    },
  ];
  it("filters by type, category and search text including tags", () => {
    expect(filterListings(items, { kind: "service" }).map((l) => l.id)).toEqual(["a", "c"]);
    expect(filterListings(items, { category: "Books" }).map((l) => l.id)).toEqual(["b"]);
    expect(filterListings(items, { q: "wedding" }).map((l) => l.id)).toEqual(["c"]);
  });
  it("featured first by default; price-on-request last when sorting by price", () => {
    expect(filterListings(items, {})[0]?.id).toBe("b");
    expect(filterListings(items, { sort: "price_asc" }).map((l) => l.id)).toEqual(["b", "a", "c"]);
  });
  it("formats service durations", () => {
    expect(formatDuration(45)).toBe("45 min");
    expect(formatDuration(90)).toBe("1 hr 30 min");
    expect(formatDuration(null)).toBe("");
  });
  it("WhatsApp enquiry needs a number", () => {
    expect(enquiryHref("+918885288817", "Shop", "Ring")).toContain("wa.me/918885288817");
    expect(enquiryHref("", "Shop", "Ring")).toBe("");
  });
});
