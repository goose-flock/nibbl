# HTTP contract

The network calls Nibbl makes, derived from the code in `src/`. Nibbl is local-first: everything except these calls
works offline, and none is needed to log a food. There is no Goose Flock server in this list: Nibbl has no account,
no sign-in and no sync. This file describes only what the app sends and expects.

| Service | Base URL | Used for | Code |
|---|---|---|---|
| Open Food Facts (products) | `https://world.openfoodfacts.org` | barcode lookup; fallback text search | `src/data/off/client.ts` |
| Open Food Facts (search) | `https://search.openfoodfacts.org` | text search | `src/data/off/client.ts` |

## Conventions

- Read-only `GET` requests with `Accept: application/json`. No key, no account, no cookies, nothing written to Open Food Facts.
- Every request carries the user agent `Nibbl/2 (gooseapps.eu)`.
- Politeness: one request at a time, at least one second apart; a 6 second timeout; one retry on a 5xx answer; a 429
  answer is surfaced with its `Retry-After`. A rolling budget of 10 searches and 60 product reads a minute, enforced on
  the phone before anything is sent.
- Only these fields are requested: `code, product_name, product_name_en, generic_name, brands, nutriments, quantity,
  serving_size, serving_quantity, nutriscore_grade, unique_scans_n, lang, countries_tags`. No images are requested.
- What leaves the phone: a barcode, or the search words. Local search never sends anything; an online search happens
  only when the person asks for it, and the "Online lookups" switch in You turns all of it off. You lists every request
  sent. Answers are cached on the phone (30 days; "not found" 7 days).

## Open Food Facts

| Method and path | Sent | Answer used |
|---|---|---|
| `GET /api/v2/product/<barcode>.json?fields=...` on `world.openfoodfacts.org` | the barcode (EAN-8, UPC-A, EAN-13 or GTIN-14, check digit verified on the phone) | `{ status, product }`; `status` other than 1 means not found (a 404 with a JSON body is read the same way) |
| `GET /search?q=<words>&page=<n>&page_size=<n>&fields=...` on `search.openfoodfacts.org` | the search words (2 or more characters; the app asks for 3 or more) | `{ hits, count }` |
| `GET /cgi/search.pl?search_terms=<words>&search_simple=1&action=process&json=1&page=<n>&page_size=<n>&fields=...` on `world.openfoodfacts.org` | the search words | `{ products, count }`. Tried once, only when the search call failed |

Products without a name, a valid barcode or any energy value are dropped on the phone. Normalisation and data quality
rules are in [off.md](off.md).

## Not API calls

- The About block (from the shared `@goose/ui-native` package) has rows that open pages of the Goose Flock website in the
  phone's browser when tapped. Nibbl sends nothing to those pages.
- Runr and Repr exchange training events with Nibbl on the phone, never through a server; see [events.md](events.md).
