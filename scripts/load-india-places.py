"""Loads data/india-mandals.csv.gz and data/india-places.csv.gz into india_mandals / india_places (skips existing rows).
Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment. Optional args: start offset for places."""
import csv, gzip, json, os, sys, requests
from concurrent.futures import ThreadPoolExecutor
key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
h = {"apikey": key, "Content-Type": "application/json", "Prefer": "return=minimal,resolution=ignore-duplicates"}
if not key.startswith("sb_"): h["Authorization"] = "Bearer " + key
base = os.environ["SUPABASE_URL"] + "/rest/v1/"
def post(table, conflict, rows):
    for attempt in range(4):
        r = requests.post(f"{base}{table}?on_conflict={conflict}", headers=h, data=json.dumps(rows), timeout=180)
        if r.status_code < 300: return
    r.raise_for_status()
def load(path):
    with gzip.open(path, "rt") as f: return list(csv.DictReader(f))
start = int(sys.argv[1]) if len(sys.argv) > 1 else 0
if start == 0:
    ms = [{**r, "villages": int(r["villages"])} for r in load("data/india-mandals.csv.gz")]
    for i in range(0, len(ms), 5000): post("india_mandals", "state_slug,district_slug,slug", ms[i:i + 5000])
    print("mandals", len(ms))
ps = [{**r, "pincode": r["pincode"] or None} for r in load("data/india-places.csv.gz")]
chunks = [ps[i:i + 5000] for i in range(start, len(ps), 5000)]
with ThreadPoolExecutor(4) as ex: list(ex.map(lambda c: post("india_places", "state_slug,district_slug,mandal_slug,slug", c), chunks))
print("places", len(ps))
