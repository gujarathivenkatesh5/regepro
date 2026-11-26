// India location pages for our own products (not a directory of other businesses).
// States/UTs are the full official list; cities are a curated set of major cities and district
// headquarters — extend the list rather than generating pages for places we have not reviewed.
// Covered by src/test/catalog.test.ts.
import { COMPANY } from "@/lib/company";
import { CATALOG, catalogBySlug, locationEligible, type CatalogItem } from "@/lib/catalog";

export interface IndiaState { slug: string; name: string; kind: "state" | "ut"; languages: string[]; cities: { slug: string; name: string }[] }

function s(slug: string, name: string, kind: "state" | "ut", languages: string[], cities: string[]): IndiaState {
  return { slug, name, kind, languages, cities: cities.map((c) => ({ slug: placeSlug(c), name: c })) };
}
export function placeSlug(name: string): string {
  return name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export const INDIA_STATES: IndiaState[] = [
  s("andhra-pradesh", "Andhra Pradesh", "state", ["Telugu", "English"], ["Visakhapatnam", "Vijayawada", "Guntur", "Nellore", "Kurnool", "Tirupati", "Kakinada", "Rajahmundry", "Anantapur", "Kadapa", "Ongole", "Eluru", "Nandyal", "Srikakulam", "Vizianagaram", "Chittoor", "Machilipatnam", "Adoni"]),
  s("arunachal-pradesh", "Arunachal Pradesh", "state", ["English", "Hindi"], ["Itanagar", "Naharlagun", "Pasighat"]),
  s("assam", "Assam", "state", ["Assamese", "Bengali", "English"], ["Guwahati", "Silchar", "Dibrugarh", "Jorhat", "Tezpur"]),
  s("bihar", "Bihar", "state", ["Hindi", "English"], ["Patna", "Gaya", "Bhagalpur", "Muzaffarpur", "Darbhanga"]),
  s("chhattisgarh", "Chhattisgarh", "state", ["Hindi", "English"], ["Raipur", "Bhilai", "Bilaspur", "Korba"]),
  s("goa", "Goa", "state", ["English", "Marathi"], ["Panaji", "Margao", "Vasco da Gama", "Mapusa"]),
  s("gujarat", "Gujarat", "state", ["Gujarati", "Hindi", "English"], ["Ahmedabad", "Surat", "Vadodara", "Rajkot", "Bhavnagar", "Jamnagar", "Gandhinagar"]),
  s("haryana", "Haryana", "state", ["Hindi", "English"], ["Gurugram", "Faridabad", "Panipat", "Ambala", "Hisar", "Karnal"]),
  s("himachal-pradesh", "Himachal Pradesh", "state", ["Hindi", "English"], ["Shimla", "Dharamshala", "Mandi", "Solan"]),
  s("jharkhand", "Jharkhand", "state", ["Hindi", "English"], ["Ranchi", "Jamshedpur", "Dhanbad", "Bokaro"]),
  s("karnataka", "Karnataka", "state", ["Kannada", "English"], ["Bengaluru", "Mysuru", "Mangaluru", "Hubballi", "Belagavi", "Kalaburagi", "Ballari", "Davanagere"]),
  s("kerala", "Kerala", "state", ["Malayalam", "English"], ["Thiruvananthapuram", "Kochi", "Kozhikode", "Thrissur", "Kollam", "Kannur"]),
  s("madhya-pradesh", "Madhya Pradesh", "state", ["Hindi", "English"], ["Indore", "Bhopal", "Jabalpur", "Gwalior", "Ujjain"]),
  s("maharashtra", "Maharashtra", "state", ["Marathi", "Hindi", "English"], ["Mumbai", "Pune", "Nagpur", "Nashik", "Thane", "Aurangabad", "Solapur", "Kolhapur", "Navi Mumbai"]),
  s("manipur", "Manipur", "state", ["English"], ["Imphal"]),
  s("meghalaya", "Meghalaya", "state", ["English"], ["Shillong", "Tura"]),
  s("mizoram", "Mizoram", "state", ["English"], ["Aizawl", "Lunglei"]),
  s("nagaland", "Nagaland", "state", ["English"], ["Kohima", "Dimapur"]),
  s("odisha", "Odisha", "state", ["Odia", "English"], ["Bhubaneswar", "Cuttack", "Rourkela", "Berhampur", "Sambalpur", "Puri"]),
  s("punjab", "Punjab", "state", ["Punjabi", "Hindi", "English"], ["Ludhiana", "Amritsar", "Jalandhar", "Patiala", "Bathinda", "Mohali"]),
  s("rajasthan", "Rajasthan", "state", ["Hindi", "English"], ["Jaipur", "Jodhpur", "Udaipur", "Kota", "Ajmer", "Bikaner"]),
  s("sikkim", "Sikkim", "state", ["English"], ["Gangtok"]),
  s("tamil-nadu", "Tamil Nadu", "state", ["Tamil", "English"], ["Chennai", "Coimbatore", "Madurai", "Tiruchirappalli", "Salem", "Tirunelveli", "Vellore", "Erode"]),
  s("telangana", "Telangana", "state", ["Telugu", "Urdu", "English"], ["Hyderabad", "Warangal", "Karimnagar", "Nizamabad", "Khammam", "Mahbubnagar", "Secunderabad"]),
  s("tripura", "Tripura", "state", ["Bengali", "English"], ["Agartala"]),
  s("uttar-pradesh", "Uttar Pradesh", "state", ["Hindi", "Urdu", "English"], ["Lucknow", "Kanpur", "Noida", "Ghaziabad", "Agra", "Varanasi", "Prayagraj", "Meerut"]),
  s("uttarakhand", "Uttarakhand", "state", ["Hindi", "English"], ["Dehradun", "Haridwar", "Haldwani", "Rishikesh"]),
  s("west-bengal", "West Bengal", "state", ["Bengali", "English"], ["Kolkata", "Howrah", "Durgapur", "Siliguri", "Asansol"]),
  s("andaman-and-nicobar-islands", "Andaman and Nicobar Islands", "ut", ["Hindi", "English"], ["Port Blair"]),
  s("chandigarh", "Chandigarh", "ut", ["Hindi", "Punjabi", "English"], ["Chandigarh"]),
  s("dadra-and-nagar-haveli-and-daman-and-diu", "Dadra and Nagar Haveli and Daman and Diu", "ut", ["Gujarati", "Hindi", "English"], ["Daman", "Silvassa", "Diu"]),
  s("delhi", "Delhi", "ut", ["Hindi", "English"], ["New Delhi", "Dwarka", "Rohini"]),
  s("jammu-and-kashmir", "Jammu and Kashmir", "ut", ["Urdu", "Hindi", "English"], ["Srinagar", "Jammu"]),
  s("ladakh", "Ladakh", "ut", ["Hindi", "English"], ["Leh", "Kargil"]),
  s("lakshadweep", "Lakshadweep", "ut", ["Malayalam", "English"], ["Kavaratti"]),
  s("puducherry", "Puducherry", "ut", ["Tamil", "English"], ["Puducherry", "Karaikal"]),
];

export function stateBySlug(slug: string) { return INDIA_STATES.find((x) => x.slug === slug); }
export function cityBySlug(state: IndiaState, slug: string) { return state.cities.find((c) => c.slug === slug); }
export function locationProducts(): CatalogItem[] { return CATALOG.filter(locationEligible); }
export function locationProduct(slug: string): CatalogItem | undefined {
  const p = catalogBySlug(slug);
  return p && locationEligible(p) ? p : undefined;
}

export type IndiaPage =
  | { type: "state"; state: IndiaState }
  | { type: "india-product"; product: CatalogItem }
  | { type: "city"; state: IndiaState; city: { slug: string; name: string } }
  | { type: "state-product"; state: IndiaState; product: CatalogItem }
  | { type: "city-product"; state: IndiaState; city: { slug: string; name: string }; product: CatalogItem };

/** Resolves /india/<a>[/<b>[/<c>]] to one page, or null (→ 404). */
export function resolveIndiaPage(a: string, b?: string, c?: string): IndiaPage | null {
  const state = stateBySlug(a);
  if (b === undefined) {
    if (state) return { type: "state", state };
    const product = locationProduct(a);
    return product ? { type: "india-product", product } : null;
  }
  if (!state) return null;
  const city = cityBySlug(state, b);
  if (c === undefined) {
    if (city) return { type: "city", state, city };
    const product = locationProduct(b);
    return product ? { type: "state-product", state, product } : null;
  }
  const product = locationProduct(c);
  return city && product ? { type: "city-product", state, city, product } : null;
}

/** Every location URL we publish, for the sitemap. */
export function allIndiaPaths(): string[] {
  const products = locationProducts();
  const out: string[] = [];
  for (const p of products) out.push(`/india/${p.slug}`);
  for (const st of INDIA_STATES) {
    out.push(`/india/${st.slug}`);
    for (const p of products) out.push(`/india/${st.slug}/${p.slug}`);
    for (const ci of st.cities) {
      out.push(`/india/${st.slug}/${ci.slug}`);
      for (const p of products) out.push(`/india/${st.slug}/${ci.slug}/${p.slug}`);
    }
  }
  return out;
}

/** Honest availability line used on every location page. */
export function availabilityNote(place: string): string {
  if (place === COMPANY.city || place === COMPANY.region) return `${place}: the software works online for businesses here, and our registered address is in ${COMPANY.city}, ${COMPANY.region}. Support is by phone, WhatsApp and online.`;
  return `${place}: the software works online for businesses here. Support is by phone, WhatsApp and online — we do not have a local office or team in ${place}.`;
}
