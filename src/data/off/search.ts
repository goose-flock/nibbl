// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Offline-first food search and barcode lookup.
 *
 * Search merges, in one ranked list: the user's usual foods, custom foods, the starter set (seeded into the
 * `food` table), the bundled generic table (USDA foods and home dishes, searched in memory), foods adopted from OFF
 * earlier, the OFF cache, and (only when the network is allowed and the
 * local answer is thin) a live OFF search whose results are cached for next time. searchLocal() never waits on the
 * network and never needs it; topUp() is the online part, with a short timeout. searchFoods() awaits both.
 */
import type { FoodDraft, Slot } from '../../domain/types'
import { normalizeName, textMatchScore } from '../../domain/text'
import type { UsualFood } from '../../domain/usual'
import type { Repos } from '../repo'
import { searchGeneric, type GenericIndex } from '../generic'
import type { Food } from '../repo/food'
import { cleanBarcode } from './normalize'
import { offToDraft } from './draft'
import { OffError, type OffClient } from './client'

export type Origin = 'usual' | 'favorite' | 'custom' | 'import' | 'starter' | 'generic' | 'off-used' | 'off-cache' | 'off-online'

export interface SearchResult {
  /** Stable key for lists: `food:<id>` or `off:<barcode>`. */
  key: string
  origin: Origin
  /** The stored food, when this result is already in the database. */
  food: Food | null
  /** Always present: what FoodRepo.adopt takes if the user picks this result. */
  draft: FoodDraft
  score: number
  /** Times the user logged it (0 for foods never eaten). */
  uses: number
  /** Amount eaten last time, for one-tap prefill. */
  last: { quantity: number; unit: string; portionLabel: string | null; portionCount: number | null } | null
}

export interface SearchOutcome {
  results: SearchResult[]
  /** skipped = local answer was good enough or online off; used = OFF answered; failed = tried and could not. */
  online: 'skipped' | 'used' | 'failed'
  error?: { kind: string; message: string; /** For `rate_limited`: how long to wait. */ retryAfterMs?: number }
}

export interface SearchOptions {
  limit?: number
  slot?: Slot
  /** 'auto' (default) goes online unless the local answer has an exact match or `strongEnough` (3) strong hits. */
  online?: 'auto' | 'always' | 'never'
  strongEnough?: number
  signal?: AbortSignal
  /**
   * The user's usual foods, already computed (`entries.usual({ slot, near, limit: 1000, days: 180 })`). When given,
   * searchLocal uses it instead of reading 180 days of usage on every keystroke; Add computes it once per open.
   */
  usual?: UsualFood[]
  /** A time (epoch ms) that makes uses around that clock time count double, when searchLocal computes the usual list itself. */
  near?: number
}

export interface SearchDeps {
  repos: Repos
  client?: OffClient | null
  /** The bundled generic food table (`useGeneric()`), or absent until it has loaded. Searched in memory, never the network. */
  generic?: GenericIndex | null
}

const ORIGIN_BIAS: Record<Origin, number> = {
  usual: 14, favorite: 10, custom: 6, import: 4, 'off-used': 2, starter: 0, generic: -1, 'off-cache': -3, 'off-online': -4,
}

function foodOrigin(f: Food, used: boolean): Origin {
  if (f.favorite) return 'favorite'
  if (used) return 'usual'
  if (f.source === 'custom') return 'custom'
  if (f.source === 'import') return 'import'
  if (f.source === 'off') return 'off-used'
  if (f.source === 'generic') return 'generic'
  return 'starter'
}

const lastOf = (u: UsualFood | undefined): SearchResult['last'] =>
  u ? { quantity: u.quantity, unit: u.unit, portionLabel: u.portionLabel, portionCount: u.portionCount } : null

/** A stored food as the draft search results and Portion carry. */
export function foodToDraft(f: Food): FoodDraft {
  return {
    source: f.source, sourceId: f.sourceId, barcode: f.barcode, name: f.name, brand: f.brand, baseUnit: f.baseUnit,
    basisAmount: f.basisAmount, nutrients: f.nutrients, portions: f.portions, isSupplement: f.isSupplement, complete: f.complete,
    provenance: f.provenance,
  }
}

function fromFood(f: Food, score: number, usual: UsualFood | undefined): SearchResult {
  const origin = foodOrigin(f, !!usual)
  return {
    key: `food:${f.id}`, origin, food: f, draft: foodToDraft(f), uses: usual?.uses ?? 0, last: lastOf(usual),
    score: score + ORIGIN_BIAS[origin] + (usual ? Math.min(15, Math.log(1 + usual.uses) * 5) : 0),
  }
}

/** Score a name+brand against a query: best of the name alone and the name with the brand. */
export function queryScore(name: string, brand: string | null, query: string): number {
  return Math.max(textMatchScore(name, query), brand ? textMatchScore(`${name} ${brand}`, query) - 5 : -1)
}

/** A barcode hit as a draft that remembers it came from a scan and when Open Food Facts was asked ("scanned 12 Nov" on Portion). */
function scannedDraft(p: Parameters<typeof offToDraft>[0], at: number, typed = false): FoodDraft {
  const d = offToDraft(p)
  return { ...d, provenance: { ...d.provenance, via: typed ? 'typed' : 'barcode', fetchedAt: at } }
}

const dedupeKey = (r: SearchResult): string => normalizeName(`${r.draft.name} ${r.draft.brand ?? ''}`)

/** The immediate answer from the device, plus a way to ask OFF for more. Showing `results` first never waits on the network. */
export interface LocalSearch extends SearchOutcome {
  /** True when the local answer is thin and the options allow going online. */
  needsOnline: boolean
  /** Ask OFF, cache what it returns and return the merged list. Never throws; failure comes back as online: 'failed'. */
  topUp(signal?: AbortSignal): Promise<SearchOutcome>
}

/**
 * Search the device only (food table, starter set, OFF cache). Returns at once. If `needsOnline`, call `topUp()` and
 * replace the list when it resolves, so the screen shows local hits immediately instead of waiting up to ~15 s.
 */
export async function searchLocal(deps: SearchDeps, query: string, o: SearchOptions = {}): Promise<LocalSearch> {
  const { repos, client, generic } = deps
  const limit = o.limit ?? 25
  const q = query.trim()

  const usual = o.usual ?? (await repos.entries.usual({ slot: o.slot, near: o.near, limit: 1000, days: 180 }))
  const usualById = new Map(usual.filter((u) => u.foodId).map((u) => [u.foodId as string, u]))

  // ── Empty query: the Add screen's opening list. Usual first, then favorites, then the starter set in file order.
  if (!q) {
    const out: SearchResult[] = []
    const seen = new Set<string>()
    const push = (r: SearchResult) => {
      if (!seen.has(r.key)) {
        seen.add(r.key)
        out.push(r)
      }
    }
    for (const u of usual) {
      if (!u.foodId) continue
      const f = await repos.foods.get(u.foodId)
      if (f) push({ ...fromFood(f, 100, u), score: 1000 - out.length })
      if (out.length >= limit) break
    }
    for (const f of await repos.foods.list({ favoritesOnly: true, limit })) push({ ...fromFood(f, 90, usualById.get(f.id)), score: 500 - out.length })
    if (out.length < limit) {
      for (const f of await repos.foods.list({ source: 'starter', limit: 2000 })) {
        push({ ...fromFood(f, 0, undefined), score: 100 - out.length })
        if (out.length >= limit) break
      }
    }
    return { results: out.slice(0, limit), online: 'skipped', needsOnline: false, topUp: async () => ({ results: out.slice(0, limit), online: 'skipped' }) }
  }

  // ── Local: the food table (custom, starter, adopted OFF, imports).
  const merged = new Map<string, SearchResult>()
  const add = (r: SearchResult) => {
    if (r.score <= 0) return
    const k = r.draft.barcode ? `bc:${r.draft.barcode}` : `nm:${dedupeKey(r)}`
    const cur = merged.get(k)
    // A stored food beats a cache/online duplicate; otherwise the higher score wins.
    if (!cur || (r.food && !cur.food) || (!!r.food === !!cur.food && r.score > cur.score)) merged.set(k, r)
  }
  for (const f of await repos.foods.candidates(q, limit)) {
    const s = queryScore(f.name, f.brand, q)
    if (s > 0) add(fromFood(f, s, usualById.get(f.id)))
  }

  // ── Generic table: USDA foods and home dishes, in memory. A generic food already adopted is a stored food above
  // (same name, and the stored one wins), so it is never listed twice.
  if (generic) {
    const adopted = new Set([...merged.values()].map((r) => r.food?.sourceId).filter(Boolean))
    for (const d of searchGeneric(generic, q, 20)) {
      if (adopted.has(d.sourceId)) continue
      const s = queryScore(d.name, null, q)
      if (s > 0) add({ key: `generic:${d.sourceId}`, origin: 'generic', food: null, draft: d, uses: 0, last: null, score: s + ORIGIN_BIAS.generic })
    }
  }

  // ── Cache: OFF products fetched before.
  const known = new Set([...merged.values()].map((r) => r.draft.barcode).filter(Boolean))
  const addProducts = (list: Awaited<ReturnType<typeof repos.offCache.search>>, origin: Origin) => {
    for (const p of list) {
      if (known.has(p.barcode)) continue
      const s = queryScore(p.name, p.brand, q)
      if (s <= 0) continue
      add({
        key: `off:${p.barcode}`, origin, food: null, draft: offToDraft(p), uses: 0, last: null,
        score: s + ORIGIN_BIAS[origin] + Math.min(4, Math.log10(1 + p.scans)) + (p.complete ? 0 : -6),
      })
    }
  }
  addProducts(await repos.offCache.search(q, limit), 'off-cache')

  // ── Online top-up (only when asked for).
  const mode = o.online ?? 'auto'
  const scores = [...merged.values()].map((r) => r.score)
  // Good enough locally: an exact name match, or a few strong ones. Everything else gets the online top-up.
  const goodEnough = scores.some((x) => x >= 100) || scores.filter((x) => x >= 70).length >= (o.strongEnough ?? 3)
  const needsOnline = !!client && mode !== 'never' && q.length >= 3 && (mode === 'always' || !goodEnough)
  const ranked = (): SearchResult[] => {
    const byScore = (a: SearchResult, b: SearchResult) => b.score - a.score || a.draft.name.localeCompare(b.draft.name)
    const all = [...merged.values()]
    const mine = all.filter((r) => r.origin !== 'off-online').sort(byScore)
    // Online products come after everything on the phone, and a near duplicate of a row already shown is left out.
    const shown: SearchResult[] = []
    const same = (a: SearchResult, b: SearchResult) =>
      normalizeName(a.draft.name) === normalizeName(b.draft.name) && Math.abs(a.draft.nutrients.kcal - b.draft.nutrients.kcal) <= Math.max(5, 0.05 * b.draft.nutrients.kcal)
    for (const r of all.filter((x) => x.origin === 'off-online').sort(byScore)) {
      if (!mine.some((m) => same(m, r)) && !shown.some((m) => same(m, r))) shown.push(r)
    }
    const room = Math.min(shown.length, Math.max(5, Math.floor(limit / 3)))
    return [...mine.slice(0, limit - room), ...shown].slice(0, limit)
  }
  const local = ranked()

  const topUp = async (signal?: AbortSignal): Promise<SearchOutcome> => {
    if (!needsOnline || !client) return { results: local, online: 'skipped' }
    try {
      const res = await client.search(q, { pageSize: Math.min(30, limit), signal: signal ?? o.signal })
      await repos.offCache.putMany(res.products)
      addProducts(res.products, 'off-online')
      return { results: ranked(), online: 'used' }
    } catch (e) {
      const error = e instanceof OffError ? { kind: e.kind, message: e.message, retryAfterMs: e.retryAfterMs } : { kind: 'network', message: e instanceof Error ? e.message : 'failed' }
      return { results: local, online: 'failed', error }
    }
  }
  return { results: local, online: 'skipped', needsOnline, topUp }
}

/** Local search, then (when thin) the online top-up, awaited. Prefer searchLocal + topUp in a UI. */
export async function searchFoods(deps: SearchDeps, query: string, o: SearchOptions = {}): Promise<SearchOutcome> {
  const local = await searchLocal(deps, query, o)
  return local.needsOnline ? local.topUp() : { results: local.results, online: 'skipped' }
}

// ── Barcode ──────────────────────────────────────────────────────────────────

export type BarcodeOutcome =
  | { status: 'found' | 'cached'; barcode: string; draft: FoodDraft; food: Food | null; source: 'custom' | 'starter' | 'off' | 'cache' | 'import' | 'generic' }
  | { status: 'not_found'; barcode: string }
  | { status: 'offline' | 'error'; barcode: string; message: string }
  | { status: 'invalid'; barcode: string }

/**
 * Resolve a scanned barcode: own foods first (a barcode the user once typed in always wins), then the OFF
 * cache (fresh, or stale when the network is down), then OFF. Every attempt is written to scan_event so a
 * miss can be offered as "add this as a food" later.
 */
export async function lookupBarcode(deps: SearchDeps, input: string, o: { online?: boolean; signal?: AbortSignal; /** The number was typed, not read by the camera. */ typed?: boolean } = {}): Promise<BarcodeOutcome> {
  const { repos, client } = deps
  const code = cleanBarcode(input)
  if (!code) return { status: 'invalid', barcode: input }

  const own = await repos.foods.byBarcode(code)
  if (own) {
    await repos.scans.record({ kind: 'barcode', barcode: code, status: 'found', foodId: own.id, source: own.source })
    return { status: 'found', barcode: code, draft: foodToDraft(own), food: own, source: own.source }
  }

  const cached = await repos.offCache.getByBarcode(code)
  if (cached?.product && cached.fresh) {
    await repos.scans.record({ kind: 'barcode', barcode: code, status: 'cached', source: 'cache' })
    return { status: 'cached', barcode: code, draft: scannedDraft(cached.product, cached.fetchedAt, o.typed), food: null, source: 'cache' }
  }
  if (cached && !cached.product && cached.fresh) {
    await repos.scans.record({ kind: 'barcode', barcode: code, status: 'not_found', source: 'cache' })
    return { status: 'not_found', barcode: code }
  }

  if (client && o.online !== false) {
    try {
      const r = await client.getByBarcode(code, o.signal)
      if (r.found) {
        await repos.offCache.put(r.product)
        await repos.scans.record({ kind: 'barcode', barcode: code, status: 'found', source: 'off' })
        return { status: 'found', barcode: code, draft: scannedDraft(r.product, Date.now(), o.typed), food: null, source: 'off' }
      }
      if (r.reason === 'not_found') await repos.offCache.putMissing(code)
      await repos.scans.record({ kind: 'barcode', barcode: code, status: 'not_found', source: 'off', meta: { reason: r.reason } })
      return { status: 'not_found', barcode: code }
    } catch (e) {
      const message = e instanceof Error ? e.message : 'lookup failed'
      // Stale cache beats nothing when the network is down.
      if (cached?.product) {
        await repos.scans.record({ kind: 'barcode', barcode: code, status: 'cached', source: 'cache', meta: { stale: true } })
        return { status: 'cached', barcode: code, draft: scannedDraft(cached.product, cached.fetchedAt, o.typed), food: null, source: 'cache' }
      }
      const offline = e instanceof OffError && (e.kind === 'network' || e.kind === 'timeout')
      await repos.scans.record({ kind: 'barcode', barcode: code, status: offline ? 'offline' : 'error', meta: { message } })
      return { status: offline ? 'offline' : 'error', barcode: code, message }
    }
  }

  if (cached?.product) {
    await repos.scans.record({ kind: 'barcode', barcode: code, status: 'cached', source: 'cache', meta: { stale: true } })
    return { status: 'cached', barcode: code, draft: scannedDraft(cached.product, cached.fetchedAt, o.typed), food: null, source: 'cache' }
  }
  await repos.scans.record({ kind: 'barcode', barcode: code, status: 'offline' })
  return { status: 'offline', barcode: code, message: 'No network and not in the local cache' }
}

/** Turn a picked search result into a stored food (no-op for results that already are one). */
export async function adoptResult(repos: Repos, r: SearchResult): Promise<Food> {
  return r.food ?? repos.foods.adopt(r.draft)
}
