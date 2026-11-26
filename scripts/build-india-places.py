"""Builds data/india-places.csv.gz (every village/town/locality) from:
  1. data/sources/india-locations-2026.zip — the owner's state > district > mandal > village file (main list), and
  2. data/india-localities.csv.gz — India Post localities, used to add PIN codes and every place missing from (1).
Also writes src/lib/india-districts.ts. Load into the database with scripts/load-india-places.py."""
import collections, csv, difflib, gzip, io, json, re, zipfile

def slug(s): return re.sub(r"-+", "-", re.sub(r"[^a-z0-9]+", "-", s.lower())).strip("-")
def comp(s): return re.sub(r"[^a-z]", "", s.lower())
def title(s): return " ".join(w.capitalize() for w in s.split("-"))

# Old India Post district name -> district slug in the new file (renames the fuzzy match gets wrong or misses).
ALIAS = {
    ("andhra-pradesh", "Cuddapah"): "ysr-kadapa", ("assam", "Karimganj"): "sribhumi", ("assam", "North Cachar Hills"): "dima-hasao",
    ("bihar", "Kaimur (Bhabua)"): "kaimur", ("chhattisgarh", "Kawardha"): "kabirdham", ("gujarat", "Kachchh"): "kutch",
    ("gujarat", "The Dangs"): "dang", ("haryana", "Gurgaon"): "gurugram", ("karnataka", "Bangalore"): "bengaluru-urban",
    ("karnataka", "Belgaum"): "belagavi", ("karnataka", "Bellary"): "ballari", ("karnataka", "Bijapur(KAR)"): "vijayapura",
    ("karnataka", "Gulbarga"): "kalaburagi", ("karnataka", "Mysore"): "mysuru", ("madhya-pradesh", "East Nimar"): "khandwa",
    ("madhya-pradesh", "West Nimar"): "khargone", ("madhya-pradesh", "Hoshangabad"): "narmadapuram",
    ("maharashtra", "Ahmed Nagar"): "ahilyanagar", ("maharashtra", "Aurangabad"): "chhatrapati-sambhajinagar",
    ("maharashtra", "Osmanabad"): "dharashiv", ("maharashtra", "Raigarh(MH)"): "raigad", ("odisha", "Baleswar"): "balasore",
    ("odisha", "Sonapur"): "subarnapur", ("punjab", "Mohali"): "sahibzada-ajit-singh-nagar", ("punjab", "Muktsar"): "sri-muktsar-sahib",
    ("punjab", "Nawanshahr"): "shahid-bhagat-singh-nagar", ("punjab", "Ropar"): "rupnagar", ("tamil-nadu", "Tuticorin"): "thoothukudi",
    ("uttar-pradesh", "Allahabad"): "prayagraj", ("uttar-pradesh", "Faizabad"): "ayodhya", ("uttar-pradesh", "Jyotiba Phule Nagar"): "amroha",
    ("uttar-pradesh", "Kheri"): "lakhimpur-kheri", ("uttar-pradesh", "Sant Ravidas Nagar"): "bhadohi",
    ("west-bengal", "East Midnapore"): "purba-medinipur", ("west-bengal", "West Midnapore"): "paschim-medinipur",
    ("west-bengal", "Medinipur"): "paschim-medinipur", ("west-bengal", "North Dinajpur"): "uttar-dinajpur",
    ("west-bengal", "South Dinajpur"): "dakshin-dinajpur",
}
# Districts the new file does not have: kept as their own district, from India Post.
ADD = {("chhattisgarh", "Gariaband"), ("maharashtra", "Mumbai"), ("punjab", "Fazilka"), ("punjab", "Pathankot"),
       ("rajasthan", "Ganganagar"), ("rajasthan", "Hanumangarh"), ("tamil-nadu", "Chennai"), ("uttarakhand", "Almora"), ("west-bengal", "Kolkata")}
CURRENT = {"andhra-pradesh", "telangana"}  # current districts in the file; other states are census-era

z = zipfile.ZipFile("data/sources/india-locations-2026.zip")
index = json.loads(z.read("index.json"))
districts = {}   # (state, dslug) -> {name, source, mandals: {mslug: {name, villages: {vslug: [name, pin, src]}}}}
for st in index["states"]:
    s = st["slug"]; d = json.loads(z.read(f"{s}.json"))
    for D in d["districts"]:
        dd = districts[(s, D["slug"])] = {"name": D["name"], "source": "c" if s in CURRENT else "s", "mandals": {}}
        for M in D["mandals"]:
            if not M["localities"]: continue  # empty / placeholder mandals
            names = M.get("localityNames") or [title(v) for v in M["localities"]]
            dd["mandals"][M["slug"]] = {"name": M["name"], "villages": {v: [n, "", "f"] for v, n in zip(M["localities"], names)}}

def build_indexes():
    mandal_by, vill_by, dnames = collections.defaultdict(list), collections.defaultdict(list), collections.defaultdict(dict)
    for (s, ds), D in districts.items():
        dnames[s][comp(D["name"])] = ds
        for ms, M in D["mandals"].items():
            mandal_by[(s, ms)].append((ds, ms))
            for v in M["villages"]: vill_by[(s, v)].append((ds, ms))
    return mandal_by, vill_by, dnames
mandal_by, vill_by, dnames = build_indexes()

def map_district(s, name, ds):
    if (s, name) in ADD: return None
    if (s, name) in ALIAS: return ALIAS[(s, name)]
    if (s, ds) in districts: return ds
    k = comp(name)
    if k in dnames[s]: return dnames[s][k]
    m = difflib.get_close_matches(k, list(dnames[s]), 1, 0.75)
    return dnames[s][m[0]] if m else None

stats = collections.Counter()
with gzip.open("data/india-localities.csv.gz", "rt") as f:
    old = list(csv.DictReader(f))
for r in old:
    s, name, taluk = r["state_slug"], r["name"].strip(), r["taluk"].strip()
    vs, ts = slug(name), slug(taluk)
    if not vs: continue
    tds = map_district(s, r["district"], r["district_slug"])
    hits = vill_by.get((s, vs), [])
    pick = [h for h in hits if h[1] == ts] or [h for h in hits if h[0] == tds]
    if not pick and len(hits) == 1 and s in CURRENT: pick = hits  # AP/TG districts were split since the postal list
    if len(pick) >= 1:
        ds, ms = pick[0]; v = districts[(s, ds)]["mandals"][ms]["villages"][vs]
        if not v[1]: v[1] = r["pincode"]; stats["pin added"] += 1
        else: stats["already had pin"] += 1
        continue
    # Not in the new file: add it under the matching mandal, else under its district.
    target = None
    cands = mandal_by.get((s, ts), []) if ts else []
    cands = [c for c in cands if c[0] == tds] or cands
    if cands: target = cands[0]
    else:
        if tds is None:
            tds = slug(r["district"])
            if (s, tds) not in districts:
                districts[(s, tds)] = {"name": r["district"], "source": "p", "mandals": {}}; stats["district added"] += 1
        D = districts[(s, tds)]
        if ts:
            m = difflib.get_close_matches(comp(taluk), {comp(M["name"]): k for k, M in D["mandals"].items()}.keys(), 1, 0.85)
            ms = {comp(M["name"]): k for k, M in D["mandals"].items()}[m[0]] if m else ts
            mname = taluk
        else:
            ms, mname = "other-places", "Other places"
        if ms not in D["mandals"]: D["mandals"][ms] = {"name": mname, "villages": {}}; stats["mandal added"] += 1
        mandal_by[(s, ms)].append((tds, ms)); target = (tds, ms)
    ds, ms = target; vill = districts[(s, ds)]["mandals"][ms]["villages"]
    if vs in vill:
        if not vill[vs][1]: vill[vs][1] = r["pincode"]
        continue
    vill[vs] = [name, r["pincode"], "p"]; vill_by[(s, vs)].append(target); stats["place added"] += 1

rows = 0
buf = io.StringIO(); w = csv.writer(buf)
w.writerow(["state_slug", "district_slug", "mandal_slug", "slug", "name", "pincode", "source"])
mandal_rows = []
for (s, ds), D in sorted(districts.items()):
    for ms, M in sorted(D["mandals"].items()):
        mandal_rows.append([s, ds, ms, M["name"], len(M["villages"])])
        for vs, (n, pin, src) in sorted(M["villages"].items()):
            w.writerow([s, ds, ms, vs, n, pin, src]); rows += 1
with gzip.open("data/india-places.csv.gz", "wt", newline="") as f: f.write(buf.getvalue())
with gzip.open("data/india-mandals.csv.gz", "wt", newline="") as f:
    mw = csv.writer(f); mw.writerow(["state_slug", "district_slug", "slug", "name", "villages"]); mw.writerows(mandal_rows)

out = ["// Generated by scripts/build-india-places.py from the owner's location file + India Post (see data/README.md) — do not edit by hand.",
       "// Districts per state: [slug, name, mandals, villages, source] — source c = current districts, s = census-era, p = India Post only.",
       "export const INDIA_DISTRICTS: Record<string, [string, string, number, number, \"c\" | \"s\" | \"p\"][]> = {"]
by_state = collections.defaultdict(list)
for (s, ds), D in districts.items():
    by_state[s].append([ds, D["name"], len(D["mandals"]), sum(len(M["villages"]) for M in D["mandals"].values()), D["source"]])
for s in sorted(by_state):
    out.append(f"  {json.dumps(s)}: {json.dumps(sorted(by_state[s], key=lambda x: x[1]), ensure_ascii=False)},")
out.append("};")
open("src/lib/india-districts.ts", "w").write("\n".join(out) + "\n")
print(rows, "places;", len(mandal_rows), "mandals;", len(districts), "districts;", dict(stats))
