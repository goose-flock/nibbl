# Open Food Facts in Nibbl v2

- **API used.** `GET https://world.openfoodfacts.org/api/v2/product/<barcode>.json?fields=...` (barcode lookup),
  `GET https://search.openfoodfacts.org/search?q=...&fields=...` (search-a-licious, text search), and as a fallback
  `GET https://world.openfoodfacts.org/cgi/search.pl?search_terms=...&json=1` (legacy search). Read-only, no key.
- **Politeness.** User agent `Nibbl/2 (gooseapps.eu)` on every request; one request per second at most; searches only
  for queries of 3+ characters and only when the local answer is thin; results cached 30 days (misses 7 days); the
  starter set means common foods never need a request at all.
- **Fields.** Only what is used (`code, product_name, product_name_en, generic_name, brands, nutriments, quantity,
  serving_size, serving_quantity, nutriscore_grade, unique_scans_n, lang, countries_tags`).
- **Normalisation.** Per-100 g (per 100 ml for liquids, detected from the quantity). Energy from `energy-kcal_100g`,
  else kJ / 4.184. Sodium from `sodium_100g` (g to mg), else salt / 2.5. Products without a name, a valid code or any
  energy value are dropped. Products missing a macro are kept but flagged `complete: false` and ranked lower.
- **Data quality.** OFF is crowd-sourced. `checkPer100` rejects impossible values when a product is adopted
  (negative, over 950 kcal, macros over 100 g, sugar above carbs, energy far from the macros). The user can always
  edit a food after adopting it; edits are marked in its provenance.
- **Licence.** The Open Database Licence (ODbL) applies to the database. `assets/foods/starter-off.json` is a derived
  database (medians over several products) and carries the licence note, the attribution line and the barcodes it
  was built from. The starter foods that come from USDA FoodData Central (public domain) live in a separate file,
  `assets/foods/starter-usda.json`, so the ODbL share-alike stays on the Open Food Facts file only. The app must show "Contains information from Open Food Facts, made available under the ODbL (https://opendatacommons.org/licenses/odbl/1-0/). Contents under the DbCL (https://opendatacommons.org/licenses/dbcl/1-0/)." in
  its About screen. Foods the user adopts from OFF keep `provenance.from = "Open Food Facts"`.
- **Starter set.** `scripts/build-starter.ts` + `scripts/starter-list.txt`. For each listed food the script asks OFF
  once, keeps products with complete macros whose name contains every query word, whose values are internally
  consistent and whose energy is within 35 % of a guard value written in the list (the guard is never stored), takes up
  to the 15 most-scanned, stores the median per nutrient, and drops the food if that median is more than 25 % from the
  guard or fewer than 2 products qualified. Portion labels and weights are hand-curated household measures, not from OFF.
  320 listed, 308 kept; dropped: Potato, Pumpkin, Fennel, Turnip, Red wine (too few usable products), Pomegranate,
  Bacon, Maple syrup, Mustard, Hot chocolate, Beef jerky (median disagrees with the guard). Re-run
  `npm run build:starter -- --cache <dir>` to refresh; bump `version` and the app re-seeds starter rows only.
