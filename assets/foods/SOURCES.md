# Generic foods: sources

`generic.json` is built from USDA FoodData Central (public domain, CC0 1.0) by `scripts/build-generic.ts`. The app never
contacts USDA; the table ships in the bundle and is searched in memory (`src/data/generic/`).

| Dataset | Release | Download | sha256 |
|---|---|---|---|
| USDA FoodData Central, Foundation Foods | 2026-10-29 | `FoodData_Central_csv_2026-10-29.zip (foundation_food rows of food.csv, food_nutrient.csv, food_portion.csv)` | `23747de62bb5ad1bce2365c96397a152419accbb3044b1db02954e96eea316c1` |
| USDA FoodData Central, SR Legacy | 2018-04 | `FoodData_Central_sr_legacy_food_csv_2018-04.zip` | `b80817294b8850530aaedf2e515c02593b1824f763a0ff356e5c2081643e6fd0` |

Downloads: https://fdc.nal.usda.gov/download-datasets (SR Legacy: `FoodData_Central_sr_legacy_food_csv_2018-04.zip`; Foundation
Foods: the Foundation Foods rows of `FoodData_Central_csv_2026-10-29.zip`, whose own Foundation zip carries no `food.csv`).
Licence: USDA FoodData Central data is in the public domain (CC0 1.0); no attribution is required, and the app says
"Starter and generic foods from USDA FoodData Central (public domain)." in About, with the citation "U.S. Department of
Agriculture, Agricultural Research Service. FoodData Central, 2026 (Foundation Foods) and 2018 (SR Legacy). fdc.nal.usda.gov."

## What is in it

- 2187 USDA foods and 43 typical home dishes, 765 KB of JSON (cap 800 KB, at most 2,500 foods), version 2, built 2026-12-01.
- Nutrients per 100 g (per 100 ml for beverages, taking 1 g as 1 ml): energy (1008, Foundation 2047 then 2048), protein 1003, fat 1004,
  carbohydrate 1005, fibre 1079, sugars 2000 (else 1063), saturated fat 1258, sodium 1093 (mg). A food without energy or one of the
  three macros is left out; the other values stay missing (null, never zero).
- Left out: baby foods, fast foods, restaurant foods, American Indian/Alaska Native foods, branded and quality-control rows, rows
  with a brand name; foods with implausible values; duplicates of a cleaned name (the Foundation row wins).
- Names: a mechanical clean-up (`cleanName`) and `scripts/generic-names.tsv` (fdcId to a hand name) for the most common foods.
- Portions: up to three from `food_portion`, and "100 g" is always available (added by `genericToDraft`).
- Dishes (`scripts/dishes.tsv`): European home dishes whose per-100 g values are computed from USDA ingredients (ingredient grams,
  and a cooked weight factor for water lost or taken up); source id `dish:<slug>`. They are recipe estimates, labelled "Typical home
  recipe, from USDA ingredients" in the app.
- Starter foods: `scripts/starter-usda.tsv` maps starter slugs to USDA foods that are the same food; the script rewrites those
  foods' nutrients and provenance (slug, name, portion and count are kept, `version` goes up) and does not emit them again here.
  Unmapped starter foods keep their Open Food Facts medians.
- Starter files, split by data licence: `starter-usda.json` holds the USDA-sourced starter foods (public domain, published as
  CC0-1.0); `starter-off.json` holds the Open Food Facts-derived ones (a derived database under the ODbL 1.0,
  https://opendatacommons.org/licenses/odbl/1-0/, contents under the DbCL 1.0, https://opendatacommons.org/licenses/dbcl/1-0/; credit "Contains information from Open Food Facts, made available under the ODbL (https://opendatacommons.org/licenses/odbl/1-0/)"). The app joins them into one set
  at boot (`src/data/starterSet.ts`) using each food's `order`; both files carry the same `version`.

Build report: {"candidates":8291,"excluded":1583,"incomplete":69,"implausible":13,"duplicateNames":1225,"emitted":2230,"dishes":43,"bytes":783441,"cutForSize":265}

## How to rebuild

1. Download the two datasets above into a scratch folder outside the repo and unzip them into one sub-folder each (add a
   `SOURCE.json` with name, release, file and sha256 to each). The full download is 485 MB: for Foundation Foods, unzip only
   `food.csv`, `food_nutrient.csv`, `food_portion.csv` and `foundation_food.csv`, keep the rows whose `fdc_id` belongs to a
   `foundation_food` food (the 2026-10-29 build used 498 foods), and add `food_category.csv` and `measure_unit.csv`.
2. `node scripts/build-generic.ts --src <scratch>` (Node 22.18 or newer, no dependencies). The run is deterministic for the same input.
3. Commit `generic.json`, `starter-off.json`, `starter-usda.json` and this file. `src/data/generic/__tests__/` checks the result.
