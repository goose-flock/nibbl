// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Versioned SQLite migrations for Nibbl v2.
 *
 * Rules:
 *  - Never edit a shipped migration; append a new one.
 *  - Every table carries id (TEXT pk), updated_at (epoch ms) and deleted (0/1)
 *    so a blob sync can push/pull any row and soft-delete it.
 *  - Real units everywhere: kcal, grams, milligrams, millilitres. Display units are a setting.
 *  - Dates are local calendar days, YYYY-MM-DD strings.
 */

import { SYNC_COLUMNS, type Migration } from '@goose/data-core'

export type { Migration }

const SYNC = SYNC_COLUMNS

/** Nutrient columns shared by food (per basis_amount) and meal_entry (the computed amount eaten). */
const NUTRIENT_COLS = (prefix: string) => `
  ${prefix}kcal REAL NOT NULL DEFAULT 0,
  ${prefix}protein_g REAL NOT NULL DEFAULT 0,
  ${prefix}carbs_g REAL NOT NULL DEFAULT 0,
  ${prefix}fat_g REAL NOT NULL DEFAULT 0,
  ${prefix}fiber_g REAL,
  ${prefix}sugar_g REAL,
  ${prefix}sat_fat_g REAL,
  ${prefix}sodium_mg REAL,`

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial',
    sql: `
-- ── Foods: everything the user can log. custom + starter (seeded on first launch) + OFF foods the user has used + imports.
CREATE TABLE food (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,                    -- custom | starter | off | import
  source_id TEXT,                          -- barcode (off), slug (starter); unique per source when set
  barcode TEXT,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  brand TEXT,
  base_unit TEXT NOT NULL DEFAULT 'g',     -- g | ml | serving
  basis_amount REAL NOT NULL DEFAULT 100,  -- nutrients below describe this much of base_unit
  ${NUTRIENT_COLS('')}
  portions TEXT NOT NULL DEFAULT '[]',     -- JSON [{label, amount}], first = default
  is_supplement INTEGER NOT NULL DEFAULT 0,
  complete INTEGER NOT NULL DEFAULT 1,
  favorite INTEGER NOT NULL DEFAULT 0,
  provenance TEXT NOT NULL DEFAULT '{}',   -- JSON: where the numbers came from
  ${SYNC}
);
CREATE UNIQUE INDEX food_source_uq ON food(source, source_id) WHERE source_id IS NOT NULL AND deleted = 0;
CREATE INDEX food_norm ON food(normalized_name);
CREATE INDEX food_barcode ON food(barcode) WHERE barcode IS NOT NULL;
CREATE INDEX food_updated ON food(updated_at);

-- ── Open Food Facts cache: products fetched online, searchable offline. Local only, never synced.
CREATE TABLE off_product (
  id TEXT PRIMARY KEY,                     -- the barcode
  barcode TEXT NOT NULL,
  found INTEGER NOT NULL DEFAULT 1,        -- 0 = OFF said "no such product" (negative cache)
  name TEXT,
  normalized_name TEXT,
  brand TEXT,
  data TEXT,                               -- JSON OffProduct
  scans INTEGER NOT NULL DEFAULT 0,
  fetched_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL,
  ${SYNC}
);
CREATE INDEX off_product_norm ON off_product(normalized_name);
CREATE INDEX off_product_used ON off_product(last_used_at);

-- ── Diary
CREATE TABLE meal_entry (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,                      -- local YYYY-MM-DD
  slot TEXT NOT NULL,                      -- breakfast | lunch | dinner | snack
  food_id TEXT REFERENCES food(id),
  name TEXT NOT NULL,                      -- snapshot, survives edits/deletes of the food
  brand TEXT,
  quantity REAL NOT NULL,                  -- in unit
  unit TEXT NOT NULL DEFAULT 'g',          -- g | ml | serving
  portion_label TEXT,                      -- "1 slice" when logged by portion
  portion_count REAL,                      -- how many of the portion
  ${NUTRIENT_COLS('')}
  is_supplement INTEGER NOT NULL DEFAULT 0,
  logged_at INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual',   -- manual | recent | barcode | search | saved_meal | copy | import | suggestion | event
  external_id TEXT,                        -- import idempotency
  saved_meal_id TEXT,
  note TEXT,
  ${SYNC}
);
CREATE INDEX meal_entry_date ON meal_entry(date, slot);
CREATE INDEX meal_entry_food ON meal_entry(food_id, logged_at);
CREATE UNIQUE INDEX meal_entry_external ON meal_entry(source, external_id) WHERE external_id IS NOT NULL AND deleted = 0;
CREATE INDEX meal_entry_updated ON meal_entry(updated_at);

CREATE TABLE water_entry (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  ml REAL NOT NULL,
  logged_at INTEGER NOT NULL,
  ${SYNC}
);
CREATE INDEX water_entry_date ON water_entry(date);

-- ── Targets: a base target that holds from a date on, plus per-day adjustments (e.g. from a Repr training day).
CREATE TABLE target (
  id TEXT PRIMARY KEY,
  effective_from TEXT NOT NULL,            -- YYYY-MM-DD, holds until the next row
  kcal REAL NOT NULL,
  protein_g REAL NOT NULL DEFAULT 0,
  carbs_g REAL NOT NULL DEFAULT 0,
  fat_g REAL NOT NULL DEFAULT 0,
  water_ml REAL NOT NULL DEFAULT 2000,
  source TEXT NOT NULL DEFAULT 'manual',   -- manual | estimate | coach
  ${SYNC}
);
CREATE INDEX target_from ON target(effective_from);

CREATE TABLE target_adjustment (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  source TEXT NOT NULL,                    -- repr | manual
  source_ref TEXT,                         -- e.g. the Repr session id: (source, source_ref) is unique
  kcal REAL NOT NULL DEFAULT 0,
  protein_g REAL NOT NULL DEFAULT 0,
  carbs_g REAL NOT NULL DEFAULT 0,
  fat_g REAL NOT NULL DEFAULT 0,
  water_ml REAL NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT '',
  context TEXT NOT NULL DEFAULT '{}',      -- JSON: what the rule saw (kind, minutes, ...)
  ${SYNC}
);
CREATE INDEX target_adjustment_date ON target_adjustment(date);
CREATE UNIQUE INDEX target_adjustment_ref ON target_adjustment(source, source_ref) WHERE source_ref IS NOT NULL AND deleted = 0;

-- ── Saved meals (templates of several foods)
CREATE TABLE saved_meal (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  default_slot TEXT,
  favorite INTEGER NOT NULL DEFAULT 0,
  ${SYNC}
);
CREATE TABLE saved_meal_item (
  id TEXT PRIMARY KEY,
  saved_meal_id TEXT NOT NULL REFERENCES saved_meal(id),
  position INTEGER NOT NULL,
  food_id TEXT REFERENCES food(id),
  name TEXT NOT NULL,
  brand TEXT,
  quantity REAL NOT NULL,
  unit TEXT NOT NULL DEFAULT 'g',
  portion_label TEXT,
  portion_count REAL,
  ${NUTRIENT_COLS('')}
  is_supplement INTEGER NOT NULL DEFAULT 0,
  ${SYNC}
);
CREATE INDEX saved_meal_item_meal ON saved_meal_item(saved_meal_id, position);

-- ── Scan events: every barcode / label / photo attempt, so a miss can turn into a custom food next time.
CREATE TABLE scan_event (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,                      -- barcode | label | photo
  barcode TEXT,
  status TEXT NOT NULL,                    -- found | cached | not_found | offline | error | confirmed | discarded
  food_id TEXT REFERENCES food(id),
  source TEXT,                             -- cache | off | custom | starter
  meta TEXT NOT NULL DEFAULT '{}',
  scanned_at INTEGER NOT NULL,
  ${SYNC}
);
CREATE INDEX scan_event_barcode ON scan_event(barcode, scanned_at);

-- ── Flock events received (idempotency log). Per device, never synced.
CREATE TABLE event_inbox (
  id TEXT PRIMARY KEY,                     -- the event id
  type TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL,                    -- applied | ignored | rejected
  result TEXT NOT NULL DEFAULT '{}',
  received_at INTEGER NOT NULL,
  ${SYNC}
);

-- ── Settings: key/value JSON (profile, units, starter-set version, reminders...)
CREATE TABLE setting (
  id TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  ${SYNC}
);
`,
  },
  {
    version: 2,
    name: 'local_kv',
    sql: `
-- ── Local key/value state: never synced, never exported (the flock inbox: accepted senders, held events).
CREATE TABLE local_kv (
  id TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0
);
`,
  },
]

export const LATEST_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version

/** Tables in the schema, in creation order (tests and docs read this). */
export const TABLES = [
  'food', 'off_product', 'meal_entry', 'water_entry', 'target', 'target_adjustment',
  'saved_meal', 'saved_meal_item', 'scan_event', 'event_inbox', 'setting', 'local_kv',
] as const
