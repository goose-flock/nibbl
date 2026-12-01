/**
 * Builds the Open Food Facts starter foods (run once, commit the result). The output is the full list of OFF medians;
 * scripts/build-generic.ts then moves the foods that USDA also has into assets/foods/starter-usda.json and keeps the rest in
 * assets/foods/starter-off.json (the ODbL file), so run that script next.
 *
 *   node scripts/build-starter.ts --cache <dir> [--out assets/foods/starter-off.json] [--only "apple"]
 *
 * For every line of scripts/starter-list.txt it asks OFF (search-a-licious, public read-only GET,
 * user agent "Nibbl/2 (gooseapps.eu)", one request per 1.2 s) for the query, keeps the products that
 * (a) have energy and all three macros, (b) pass the sanity checks, (c) contain every query word in
 * their name, and (d) have kcal within +-35 % of the reference kcal in the list (a guard against
 * mismatched products, never stored). The stored values are the MEDIAN of the surviving candidates
 * (needs at least 2), and a food is dropped when that median is more than 25 % away from the reference; the barcodes used are recorded as provenance. Raw responses are cached in --cache
 * so a re-run does not hit the network again.
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeOffProduct, OFF_FIELDS } from '../src/data/off/normalize.ts'
import type { OffProduct } from '../src/data/off/types.ts'
import { STARTER_OFF_META } from '../src/data/generic/build.ts'
import { checkPer100 } from '../src/domain/nutrients.ts'
import { normalizeName, singular, tokens } from '../src/domain/text.ts'

const UA = 'Nibbl/2 (gooseapps.eu)'
const args = process.argv.slice(2)
const arg = (name: string, d?: string): string | undefined => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : d
}
const cacheDir = arg('cache')
if (!cacheDir) throw new Error('--cache <dir> is required (raw OFF responses are kept there, not in git)')
const outPath = arg('out', 'assets/foods/starter-off.json') as string
const only = arg('only')
mkdirSync(cacheDir, { recursive: true })

interface Spec { name: string; query: string; refKcal: number; portionLabel: string; portionG: number; group: string }
const specs: Spec[] = readFileSync(join(import.meta.dirname, 'starter-list.txt'), 'utf8')
  .split('\n')
  .filter((l) => l.trim() && !l.startsWith('#'))
  .map((l) => {
    const [name, query, kcal, label, grams, group] = l.split('|').map((s) => s.trim())
    return { name, query, refKcal: Number(kcal), portionLabel: label, portionG: Number(grams), group }
  })

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
let lastCall = 0
async function fetchHits(query: string): Promise<unknown[]> {
  const file = join(cacheDir as string, `${normalizeName(query).replace(/ /g, '_')}.json`)
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as unknown[]
  const wait = 1200 - (Date.now() - lastCall)
  if (wait > 0) await sleep(wait)
  lastCall = Date.now()
  const url = `https://search.openfoodfacts.org/search?q=${encodeURIComponent(query)}&page_size=60&langs=en&fields=${OFF_FIELDS.join(',')}`
  let lastErr: unknown
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(30000) })
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const hits = ((await res.json()) as { hits?: unknown[] }).hits ?? []
      writeFileSync(file, JSON.stringify(hits))
      return hits
    } catch (e) {
      lastErr = e
      await sleep(5000 * (attempt + 1))
    }
  }
  throw lastErr
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const medianOrNull = (xs: (number | null)[]): number | null => {
  const v = xs.filter((x): x is number => x != null)
  return v.length >= 2 ? median(v) : null
}

function matchesQuery(p: OffProduct, q: string): boolean {
  const have = new Set(tokens(p.name).map(singular))
  return tokens(q).every((t) => have.has(singular(t)))
}

interface Out { id: string; order: number; name: string; group: string; unit: 'g' | 'ml'; per100: Record<string, number | null>; portion: { label: string; amount: number }; provenance: { method: string; n: number; barcodes: string[] } }
const slug = (s: string) => normalizeName(s).replace(/ /g, '-')

const foods: Out[] = []
const failed: { name: string; reason: string }[] = []
for (const [specIndex, spec] of specs.entries()) {
  if (only && !spec.name.toLowerCase().includes(only.toLowerCase())) continue
  let hits: unknown[]
  try {
    hits = await fetchHits(spec.query)
  } catch (e) {
    failed.push({ name: spec.name, reason: `fetch failed: ${(e as Error).message}` })
    continue
  }
  const products = hits.map(normalizeOffProduct).filter((p): p is OffProduct => p != null)
  const ok = products.filter(
    (p) =>
      p.complete &&
      matchesQuery(p, spec.query) &&
      checkPer100(p.per100).length === 0 &&
      Math.abs(p.per100.kcal - spec.refKcal) <= Math.max(8, spec.refKcal * 0.35),
  )
  // Prefer popular products when there are many, but never fewer than the 12 most-scanned.
  ok.sort((a, b) => b.scans - a.scans)
  const used = ok.slice(0, 15)
  if (used.length < 2) {
    failed.push({ name: spec.name, reason: `only ${used.length} usable of ${products.length} hits` })
    continue
  }
  const col = (f: (p: OffProduct) => number | null) => used.map(f)
  const per100 = {
    kcal: Math.round(median(col((p) => p.per100.kcal) as number[])),
    protein_g: Math.round(median(col((p) => p.per100.protein_g) as number[]) * 10) / 10,
    carbs_g: Math.round(median(col((p) => p.per100.carbs_g) as number[]) * 10) / 10,
    fat_g: Math.round(median(col((p) => p.per100.fat_g) as number[]) * 10) / 10,
    fiber_g: round1(medianOrNull(col((p) => p.per100.fiber_g))),
    sugar_g: round1(medianOrNull(col((p) => p.per100.sugar_g))),
    sat_fat_g: round1(medianOrNull(col((p) => p.per100.sat_fat_g))),
    sodium_mg: medianOrNull(col((p) => p.per100.sodium_mg)) == null ? null : Math.round(medianOrNull(col((p) => p.per100.sodium_mg)) as number),
  }
  if (Math.abs(per100.kcal - spec.refKcal) > Math.max(10, spec.refKcal * 0.25)) {
    failed.push({ name: spec.name, reason: `median ${per100.kcal} kcal disagrees with the reference ${spec.refKcal}` })
    continue
  }
  const liquid = used.filter((p) => p.unit === 'ml').length > used.length / 2
  foods.push({
    id: slug(spec.name),
    order: specIndex,
    name: spec.name,
    group: spec.group,
    unit: liquid ? 'ml' : 'g',
    per100,
    portion: { label: spec.portionLabel, amount: spec.portionG },
    provenance: { method: 'median of Open Food Facts products', n: used.length, barcodes: used.map((p) => p.barcode) },
  })
  console.log(`${spec.name}: n=${used.length} kcal=${per100.kcal}`)
}
function round1(v: number | null): number | null {
  return v == null ? null : Math.round(v * 10) / 10
}

// Hand-checked corrections (see scripts/starter-overrides.json) win over the OFF medians.
const overrides = JSON.parse(readFileSync(join(import.meta.dirname, 'starter-overrides.json'), 'utf8')) as Record<string, Partial<(typeof foods)[number]['per100']> & { unit?: 'g' | 'ml' }>
for (const f of foods) {
  const { unit, ...per100 } = overrides[f.id] ?? {}
  if (unit) f.unit = unit
  if (Object.keys(per100).length > 0) {
    Object.assign(f.per100, per100)
    ;(f.provenance as Record<string, unknown>).handChecked = true
  }
}

// The licence text and method are the ones build-generic.ts writes into starter-off.json, so both scripts agree.
const file = {
  version: 1,
  generatedAt: new Date().toISOString().slice(0, 10),
  ...STARTER_OFF_META,
  count: foods.length,
  foods,
}
if (!only) writeFileSync(outPath, `${JSON.stringify(file, null, 1)}\n`)
writeFileSync(join(cacheDir, '_failed.json'), JSON.stringify(failed, null, 1))
console.log(`\nkept ${foods.length}, failed ${failed.length}`)
for (const f of failed) console.log(`  FAILED ${f.name}: ${f.reason}`)
