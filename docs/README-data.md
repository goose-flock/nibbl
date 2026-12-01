# Nibbl v2: data foundation

Plain TypeScript, no React, no Expo. Everything under `src/domain` and `src/data` runs headless under `npm test` (Node
22.18+; the tests use the built-in `node:sqlite` through `@goose/data-core/node`). The Expo app imports it
as is: `src/app/_db.ts` opens the on-device database through `src/data/db.ts` and hands the repositories to every screen.

```
npm run typecheck   # tsc --noEmit
npm test            # vitest run
npm run lint        # expo lint (src); scripts/ is covered by tsc
npm run build:starter -- --cache <dir>   # rebuild assets/foods/starter-off.json from Open Food Facts (network, ~7 min); then run scripts/build-generic.ts to move the USDA-mapped foods to starter-usda.json
```

The situation Nibbl v2 serves is "I just ate / what can I still eat". The v1 failure it fixes: a fresh install
searched an empty personal library. In v2 the main search path queries a populated database from the first
launch (300+ starter foods seeded into the `food` table), then your usual foods, then the OFF cache, and only
then, if the answer is thin, Open Food Facts.

## Layout

```
src/
  domain/            pure functions, no I/O
    types.ts           Nutrients, FoodDraft, Target, Slot...
    nutrients.ts       scale, sum (with "unknown" tally), per-100 sanity checks
    targets.ts         base + adjustments -> effective target; remaining(); 
    estimate.ts        Mifflin-St Jeor starting targets (ported from v1)
    fit.ts             "what can I still eat": scale candidates to the energy left (ported from v1)
    usual.ts           rank usual foods (frequency, recency, slot) and carry the last amount as prefill
    text.ts date.ts units.ts
  data/
    db.ts schema.ts    db.ts binds @goose/data-core (expo-sqlite driver, migration runner) to schema.ts: 2 migrations, 12 tables
    testDb.ts          in-memory node:sqlite database for tests (data-core's node driver + the migrations)
    reset.ts           wipeAll(db): "Delete everything"
    generic/           the bundled USDA generic food table: index, search
    repo/              FoodRepo, EntryRepo (+water), TargetRepo, SavedMealRepo, ScanRepo, OffCacheRepo,
                       InboxRepo, SettingRepo; base.ts (re-exports @goose/data-core's repo helpers + SYNC_TABLES)
    off/               Open Food Facts: client, normalize, draft, search (offline-first), starter (seed)
    import/            MyFitnessPal, Cronometer, Nibbl CSV; adapter into the repositories
    export.ts          CSV (entries, water), JSON backup/restore
  events/              flock event envelope, the Repr training-day rule, the handler
assets/foods/starter-off.json    137 Open Food Facts-derived foods (ODbL 1.0, contents DbCL), provenance per food
assets/foods/starter-usda.json   171 USDA FoodData Central foods (public domain, CC0-1.0), provenance per food
src/data/starterSet.ts           joins the two into the one starter set the app seeds (same ids, order and count as before the split)
fixtures/                   CSV fixtures written from the documented formats; trimmed real OFF answers
scripts/                    build-starter.ts + starter-list.txt (the only code that talks to the network by itself)
```

## Tables (11)

| Table | Holds | Synced |
| --- | --- | --- |
| `food` | everything loggable: custom, starter (seeded), OFF foods the user has used, imports. Nutrients per `basis_amount` of `base_unit` (100 g, 100 ml or 1 serving), portions JSON, provenance JSON | yes (starter rows are re-seeded, not exported) |
| `meal_entry` | one diary line: date, slot, quantity+unit, computed nutrients (snapshot), name snapshot, source, `external_id` for import idempotency | yes |
| `water_entry` | one glass (ml) | yes |
| `target` | base daily target from `effective_from` on (history is kept) | yes |
| `target_adjustment` | per-day change to the base (Repr training day, manual); unique per (`source`, `source_ref`) | yes |
| `saved_meal`, `saved_meal_item` | reusable meals | yes |
| `scan_event` | every barcode/label/photo attempt and its outcome | yes |
| `setting` | key/value JSON (profile, units, training-adjust, starter version) | yes |
| `off_product` | local cache of OFF products, including "not found" answers; searchable offline | no |
| `event_inbox` | flock events already handled (event id is the primary key) | no |
| `local_kv` | this phone's flock inbox: accepted senders and held events | no (not exported either) |

Every table has `id`, `updated_at`, `deleted` so a blob sync can push, pull and soft-delete any row.
Units: kcal, grams, milligrams, millilitres. Dates are local `YYYY-MM-DD`.

## Decisions worth knowing

- **Entries are snapshots.** A diary line stores the computed nutrients and the food name at log time. Editing or
  deleting a food never changes history; changing an entry's amount rescales from the entry itself.
- **Unknown is not zero.** Fibre, sugar, saturated fat and sodium are `NULL` when the source did not say; day totals
  report how many entries lacked each (`Totals.unknown`) so the UI can say "at least".
- **Search is local first, three layers.** `searchFoods()` merges the `food` table (usual foods, favourites, custom,
  starter, previously adopted OFF foods), then the OFF cache, then a live OFF search only when the local answer has
  no exact match and fewer than 3 strong hits. Live results are cached, so the second search for them is offline.
  An empty query returns usual foods, favourites, then the starter set: never an empty list.
- **Barcode scan.** `lookupBarcode()`: the user's own food with that barcode wins (so a miss that was typed in once
  is a hit forever), then a fresh cache entry, then OFF (negative answers are remembered for 7 days), then a stale
  cache when offline. Every attempt lands in `scan_event`; `scans.unresolved()` lists barcodes that never resolved.
- **Open Food Facts.** Read-only GETs, user agent `Nibbl/2 (gooseapps.eu)`, one request per second, 6 s timeout,
  one retry on 5xx, 429 surfaced with Retry-After. Text search uses search-a-licious and falls back to the legacy
  `cgi/search.pl`. No keys, no writes. See `docs/off.md`.
- **Deterministic ids.** Foods that come from a source with its own ids get the id `<source>:<sourceId>` (`starter:banana`,
  `off:3017620422003`, `import:...`), custom foods a random `f_...`. The same product has the same id on every device, so a
  restore or a sync merges instead of duplicating. Database foods are only blocked when physically impossible
  (negative, over 950 kcal, macros over 100 g per 100 g); energy that does not match the macros is kept with
  `provenance.warnings`, because it is what the label says.
- **Backups.** `exportJson` writes every synced row (soft-deleted included), leaves out starter foods nothing refers to
  and the per-device `starterVersion` marker; `restoreJson` is last-writer-wins and idempotent. Seeding re-checks the actual starter row count, not just the version marker.
- **Idempotent imports.** Every imported line has an `external_id`; importing the same file twice adds nothing.
  Each distinct food in an import becomes a `food` row (source `import`) so imported history feeds "your usual".
- **Repr events.** `handleFlockEvent()` applies at most one target adjustment per Repr session. Rule and caps in
  `docs/events.md`.

## Shared code

`@goose/data-core` (vendored tarball, `vendor/goose/`) holds the `Db` contract, the expo-sqlite and node:sqlite drivers,
`withTransactions`, the migration runner (`migrate`, `openMigrated`) and the repository helpers (`makeCtx`, `newId`,
`upsert`, `softDelete`, `changedSince`, `applyRemote`, ...). Here, `src/data/db.ts` is two lines of binding,
`src/data/testDb.ts` the test database, and `src/data/repo/base.ts` re-exports the helpers and owns only `SYNC_TABLES`
(the package takes the table list as an argument). `applyRemote` in the package validates table and column names before
writing anything.

Still local: `src/data/import/csv-util.ts` (a papaparse wrapper with number, string and date parsing), the
settings and event-inbox repositories, the polite Open Food Facts client wrapper (pacing, timeout, retry, budget), the
text, date and unit helpers in `src/domain/`, the JSON backup and restore, and the bundled USDA generic food table in
`src/data/generic/`.

Not built yet:

- Blob sync client/queue (Repr has one) is not ported; `changedSince` / `applyRemote` are and are tested on this schema. When it is written it must skip `source = 'starter'` food rows (every device seeds them itself), the `starterVersion` setting and the local-only `sentLog` setting, which `changedSince` currently returns.
- `openDb()` (expo-sqlite) is exercised on the phone only; tests use the node:sqlite driver. The Dev screen's table counts are the first check of the adapter.

## Additions

- **OFF client budget.** `createOffClient({ searchPerMinute = 10, productPerMinute = 60 })`: a rolling-minute window per kind. Over budget it throws `OffError('rate_limited', ..., retryAfterMs)` before any network call and before `onRequest`, so a refused request is neither sent nor listed. The search-a-licious call and its legacy fallback each count as one search; the 1 request per second pacing stays.
- **`onRequest({ kind, value })`** is called once per request the person can see (a search word once, a barcode once), after the budget check and before the network. The app client (`src/features/data/offClient.ts`) passes it to `recordSent`, which keeps the newest 100 in the `sentLog` setting (no migration). Cache hits and local search never call it.
- **`searchLocal(deps, q, { usual, near })`**: `usual` (a precomputed `entries.usual(...)` list) replaces the 180-day usage read on each keystroke; `near` is passed on when it computes the list itself. `SearchDeps.generic` merges the bundled generic table as origin `generic` with bias -1 (below starter 0, above the OFF cache -3); an adopted generic food (id `generic:<sourceId>`, source `generic`) is listed once.
- **`rankUsual(..., { near })` / `entries.usual({ near })`**: a use within 90 minutes of `near`'s clock time counts double (on top of the slot weight): "usual now".
- **`entries.copyEntries(ids, { date, slot?, loggedAt? })`**: one transaction, source `copy`, nutrients and notes kept, original order; a missing id rolls the copy back.
- **Slot default times** (`SLOT_DEFAULT_TIME`: 08:00, 12:30, 15:30, 19:00): imports with no time, and any log onto a day that is not today, carry the slot's time as `logged_at`, so Today's day list groups them into meals. (Imported lines of one day therefore sort by slot time, not by file order.)
- **`wipeAll(db)`**: deletes every row of every table in one transaction (children first); the caller re-seeds. The OFF cache and the sent list go with it.
- **Missing values.** `OffProduct.missing` / `provenance.missing` names which of energy, protein, carbs and fat a product did not list (stored as 0 but unknown). A product with no energy but at least one macro is now usable: its energy is what the listed macros add up to (4/4/9), marked `missing: ['energy']`, and the app shows it as a minimum ("≥"). Barcode drafts carry `provenance.via = 'barcode'` and `fetchedAt` ("scanned 12 Nov").
- **Starter provenance** may be an Open Food Facts median (`{ method, n, barcodes }`) or, after `scripts/build-generic.ts`, a USDA row (`{ table: 'usda-sr-legacy' | 'usda-foundation', fdcId }`); `validateStarter` accepts both and runs in `starter.test.ts`, not at boot.
- `Adjustment.source` also allows `'runr'` (the runr training line).

## Notes

- Sourced rows have deterministic ids so two devices converge: Repr adjustments `ta_<source>:<sessionId>`, imported entries `e_<source>:<externalId>`.
- `searchLocal()` returns at once; `topUp()` is the network part. `searchFoods()` still awaits both.
- `repos.day.whatCanIStillEat(date)` composes effective target, eaten, water and fits.
- `Totals.incompleteMacros` counts entries whose OFF food had missing macros (protein, carbs and fat are "at least").
- Nameless MyFitnessPal meal totals make no food rows and stay out of usual/recent; MFP rows key on date+meal, a re-export with changed energy replaces the entry.
- `measuredKcal` is net of resting energy; wearables report gross, so subtract resting before sending. v1 `caloriesBurned` is ignored (it was an estimate).
- Starter data: `scripts/starter-overrides.json` holds hand-checked corrections for the Open Food Facts medians (now only the unit of orange and lemon, which are measured in grams). Foods that USDA also has take USDA values through `scripts/starter-usda.tsv`.
