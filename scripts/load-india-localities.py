"""Loads data/india-localities.csv.gz into india_localities (skips existing rows) and regenerates src/lib/india-districts.ts.
Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment."""
import collections, csv, gzip, json, os, requests

url = os.environ["SUPABASE_URL"] + "/rest/v1/india_localities?on_conflict=state_slug,district_slug,slug"
key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
headers = {"apikey": key, "Content-Type": "application/json", "Prefer": "return=minimal,resolution=ignore-duplicates"}
if not key.startswith("sb_"):
    headers["Authorization"] = "Bearer " + key

with gzip.open("data/india-localities.csv.gz", "rt") as f:
    rows = [{**r, "delivery": r["delivery"] in ("True", "true"), "office_type": r["office_type"] or None} for r in csv.DictReader(f)]
for i in range(0, len(rows), 5000):
    requests.post(url, headers=headers, data=json.dumps(rows[i:i + 5000]), timeout=120).raise_for_status()

counts, names = collections.defaultdict(collections.Counter), {}
for r in rows:
    counts[r["state_slug"]][r["district_slug"]] += 1
    names[(r["state_slug"], r["district_slug"])] = r["district"]
out = ["// Generated from India Post's All India Pincode Directory (data.gov.in), see data/README.md — do not edit by hand.",
       "// Postal districts per state: [slug, name, number of localities]. The localities themselves live in the india_localities table.",
       "export const INDIA_DISTRICTS: Record<string, [string, string, number][]> = {"]
for st in sorted(counts):
    ds = sorted(([d, names[(st, d)], n] for d, n in counts[st].items()), key=lambda x: x[1])
    out.append(f"  {json.dumps(st)}: {json.dumps(ds, ensure_ascii=False)},")
out.append("};")
open("src/lib/india-districts.ts", "w").write("\n".join(out) + "\n")
print(len(rows), "rows loaded")
