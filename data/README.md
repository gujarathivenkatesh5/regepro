# India places

The India location pages use a merged list:

- `sources/india-locations-2026.zip` — the owner's file: state > district > mandal/tehsil > village (36 states, 669 districts).
  Andhra Pradesh and Telangana use current districts; other states use census-era boundaries with modern district names.
- `india-localities.csv.gz` — India Post, *All India Pincode Directory* (data.gov.in, Government Open Data Licence – India), 1.55 lakh localities.

`scripts/build-india-places.py` keeps every place from the owner's file, adds PIN codes from India Post where names match, and adds every
India Post locality (and the 8 districts such as Mumbai, Kolkata, Chennai, Almora) the file was missing — old district names are mapped to
current ones (Gulbarga → Kalaburagi, …). Output: `india-places.csv.gz` (7.07 lakh places), `india-mandals.csv.gz` (9,396 mandals) and
`src/lib/india-districts.ts`. Load into `india_places` / `india_mandals` with `python3 scripts/load-india-places.py`.
