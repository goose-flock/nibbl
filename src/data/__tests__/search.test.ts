// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { createOffClient, OffError, type OffClient } from '../off/client'
import { normalizeOffProduct } from '../off/normalize'
import { seedStarterFoods } from '../off/starter'
import { adoptResult, lookupBarcode, queryScore, searchFoods } from '../off/search'
import type { OffProduct } from '../off/types'
import { OFF_NEGATIVE_TTL_MS, OFF_TTL_MS } from '../repo/offCache'
import { DAY, drafts, fixture, setup, starterFile } from './helpers'
import type { FoodDraft } from '../../domain/types'

const product = (o: Partial<OffProduct> & { barcode: string; name: string }): OffProduct => ({
  brand: null, unit: 'g', per100: { kcal: 100, protein_g: 5, carbs_g: 10, fat_g: 4, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null },
  complete: true, servingAmount: null, servingLabel: null, quantityText: null, nutriscore: null, scans: 0, lang: null, countries: [], ...o,
})

/** A client double that records calls and answers from a script. */
function stubClient(opts: { search?: () => OffProduct[]; barcode?: (code: string) => { found: true; product: OffProduct } | { found: false; reason: 'not_found' | 'incomplete' }; fail?: OffError }) {
  const calls = { search: 0, barcode: 0 }
  const client = {
    userAgent: 'test',
    search: async () => {
      calls.search++
      if (opts.fail) throw opts.fail
      return { products: opts.search?.() ?? [], count: 0, page: 1, skipped: 0, via: 'search' as const }
    },
    getByBarcode: async (code: string) => {
      calls.barcode++
      if (opts.fail) throw opts.fail
      return opts.barcode?.(code) ?? { found: false as const, reason: 'not_found' as const }
    },
  } as unknown as OffClient
  return { client, calls }
}

async function seeded() {
  const c = await setup()
  await seedStarterFoods(c.repos.foods, c.repos.settings, starterFile())
  return c
}

describe('searchFoods: offline-first', () => {
  it('finds common foods on a fresh install with no network and no client', async () => {
    const { repos } = await seeded()
    const out = await searchFoods({ repos }, 'banana')
    expect(out.online).toBe('skipped')
    expect(out.results[0].draft.name).toBe('Banana')
    expect(out.results[0].origin).toBe('starter')
    expect(out.results[0].food).not.toBeNull()
  })

  it('finds foods through plurals, accents, word order and typos', async () => {
    const { repos } = await seeded()
    expect((await searchFoods({ repos }, 'bananas')).results[0].draft.name).toBe('Banana')
    expect((await searchFoods({ repos }, 'bananna')).results.map((r) => r.draft.name)).toContain('Banana')
    expect((await searchFoods({ repos }, 'yoghurt greek')).results.map((r) => r.draft.name)).toContain('Greek yogurt')
    expect((await searchFoods({ repos }, 'chiken breast')).results.map((r) => r.draft.name)).toContain('Chicken breast')
  })

  it('finds nothing for nonsense without throwing', async () => {
    const { repos } = await seeded()
    expect((await searchFoods({ repos }, 'qqqzzzxx')).results).toEqual([])
  })

  it('an empty query opens on usual foods, then favourites, then the starter set, never on nothing', async () => {
    const { repos, t0 } = await seeded()
    const empty = await searchFoods({ repos }, '')
    expect(empty.results.length).toBeGreaterThan(20)
    expect(empty.results.every((r) => r.origin === 'starter')).toBe(true)

    const rice = (await repos.foods.bySource('starter', 'white-rice-cooked'))!
    const egg = (await repos.foods.bySource('starter', 'egg-whole'))!
    await repos.entries.logFood({ date: '2025-06-09', slot: 'dinner', food: rice, quantity: 180, loggedAt: t0 - DAY })
    await repos.entries.logFood({ date: '2025-06-09', slot: 'dinner', food: egg, quantity: 100, loggedAt: t0 - DAY })
    await repos.entries.logFood({ date: '2025-06-08', slot: 'dinner', food: rice, quantity: 150, loggedAt: t0 - 2 * DAY })
    await repos.foods.setFavorite((await repos.foods.bySource('starter', 'olive-oil'))!.id, true)
    const after = await searchFoods({ repos }, '', { slot: 'dinner' })
    expect(after.results.slice(0, 2).map((r) => r.draft.name)).toEqual(['White rice, cooked', 'Egg, whole'])
    expect(after.results[0].last).toMatchObject({ quantity: 180, unit: 'g' })
    expect(after.results.find((r) => r.draft.name === 'Olive oil')?.origin).toBe('favorite')
  })

  it('ranks foods you eat above equally good matches you never eat', async () => {
    const { repos, t0 } = await seeded()
    const before = (await searchFoods({ repos }, 'milk')).results.map((r) => r.draft.name)
    const target = before[before.length > 3 ? 3 : before.length - 1]
    const food = (await repos.foods.list({ limit: 2000 })).find((f) => f.name === target)!
    for (let i = 0; i < 3; i++) await repos.entries.logFood({ date: '2025-06-09', slot: 'breakfast', food, quantity: 100, loggedAt: t0 - i * DAY })
    const after = (await searchFoods({ repos }, 'milk')).results.map((r) => r.draft.name)
    expect(after.indexOf(target)).toBeLessThan(before.indexOf(target))
  })

  it("the user's custom food outranks the same-named starter food", async () => {
    const { repos } = await seeded()
    await repos.foods.create({ ...drafts.oats, name: 'Banana', nutrients: { ...drafts.oats.nutrients, kcal: 120 } } as FoodDraft)
    const r = await searchFoods({ repos }, 'banana')
    expect(r.results[0].origin).toBe('custom')
    expect(r.results[0].draft.nutrients.kcal).toBe(120)
  })
})

describe('searchFoods: cache and online', () => {
  it('searches the OFF cache offline', async () => {
    const { repos } = await seeded()
    await repos.offCache.putMany([product({ barcode: '3017620422003', name: 'Nutella hazelnut spread', brand: 'Ferrero', scans: 900 })])
    const r = await searchFoods({ repos }, 'nutella')
    expect(r.results[0]).toMatchObject({ origin: 'off-cache', food: null })
    expect(r.results[0].draft.barcode).toBe('3017620422003')
  })

  it('goes online only when the local answer is thin, caches what it gets, and works offline afterwards', async () => {
    const { repos } = await seeded()
    const s = stubClient({ search: () => [product({ barcode: '7394376616228', name: 'Oatly oat drink barista', brand: 'Oatly', unit: 'ml' })] })
    const strong = await searchFoods({ repos, client: s.client }, 'banana')
    expect(strong.online).toBe('skipped')
    expect(s.calls.search).toBe(0)

    const thin = await searchFoods({ repos, client: s.client }, 'barista')
    expect(thin.online).toBe('used')
    expect(s.calls.search).toBe(1)
    expect(thin.results[0]).toMatchObject({ origin: 'off-online' })

    const offline = await searchFoods({ repos }, 'barista')
    expect(offline.results[0]).toMatchObject({ origin: 'off-cache' })
    expect(await repos.offCache.count()).toBe(1)
  })

  it("respects online: 'never' and 'always'", async () => {
    const { repos } = await seeded()
    const s = stubClient({ search: () => [] })
    await searchFoods({ repos, client: s.client }, 'zzzzzz', { online: 'never' })
    expect(s.calls.search).toBe(0)
    await searchFoods({ repos, client: s.client }, 'banana', { online: 'always' })
    expect(s.calls.search).toBe(1)
    await searchFoods({ repos, client: s.client }, 'ba', { online: 'always' })
    expect(s.calls.search).toBe(1) // two letters: never worth a request
  })

  it('a failing network leaves the local answer intact and says so', async () => {
    const { repos } = await seeded()
    const s = stubClient({ fail: new OffError('timeout', 'slow') })
    const r = await searchFoods({ repos, client: s.client }, 'ban', { online: 'always' })
    expect(r.online).toBe('failed')
    expect(r.error).toEqual({ kind: 'timeout', message: 'slow' })
    expect(r.results.length).toBeGreaterThan(0)
  })

  it('merges duplicates: a cached product with the barcode of a known food does not appear twice', async () => {
    const { repos } = await seeded()
    await repos.foods.create({ ...drafts.bar, barcode: '4006381333931', name: 'Protein bar' } as FoodDraft)
    await repos.offCache.putMany([product({ barcode: '4006381333931', name: 'Protein bar' })])
    const r = await searchFoods({ repos }, 'protein bar')
    expect(r.results.filter((x) => x.draft.barcode === '4006381333931')).toHaveLength(1)
    expect(r.results.find((x) => x.draft.barcode === '4006381333931')?.food).not.toBeNull()
  })

  it('demotes OFF products without macros', async () => {
    const { repos } = await seeded()
    await repos.offCache.putMany([
      product({ barcode: '12345670', name: 'Pasta sauce full', complete: true }),
      product({ barcode: '00000018', name: 'Pasta sauce partial', complete: false }),
    ])
    const names = (await searchFoods({ repos }, 'pasta sauce')).results.map((r) => r.draft.name)
    expect(names.indexOf('Pasta sauce full')).toBeLessThan(names.indexOf('Pasta sauce partial'))
  })

  it('adoptResult stores a picked OFF result once', async () => {
    const { repos } = await seeded()
    await repos.offCache.putMany([product({ barcode: '3017620422003', name: 'Hazelnut spread' })])
    const r = (await searchFoods({ repos }, 'hazelnut spread')).results[0]
    const a = await adoptResult(repos, r)
    const b = await adoptResult(repos, r)
    expect(b.id).toBe(a.id)
    expect(a.source).toBe('off')
    expect((await searchFoods({ repos }, 'hazelnut spread')).results[0].food?.id).toBe(a.id)
  })

  it('works end to end with a real client over a fake fetch', async () => {
    const { repos } = await seeded()
    const body = JSON.parse(fixture('off/search-banana.json'))
    const client = createOffClient({ fetch: (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch, now: () => 1, sleep: async () => undefined })
    const r = await searchFoods({ repos, client }, 'banana chips', { online: 'always' })
    expect(r.online).toBe('used')
    expect(await repos.offCache.count()).toBe(3)
  })
})

describe('queryScore', () => {
  it('uses the brand as a weaker signal', () => {
    expect(queryScore('Oat drink', 'Oatly', 'oatly')).toBeGreaterThan(0)
    expect(queryScore('Oat drink', 'Oatly', 'oat drink')).toBe(100)
    expect(queryScore('Oat drink', null, 'oatly')).toBeLessThan(0)
  })
})

describe('lookupBarcode', () => {
  const nutella = () => normalizeOffProduct({ code: '3017620422003', ...JSON.parse(fixture('off/product-nutella.json')).product })!

  it('rejects invalid barcodes', async () => {
    const { repos } = await setup()
    expect(await lookupBarcode({ repos }, '1234')).toEqual({ status: 'invalid', barcode: '1234' })
  })

  it("a barcode the user typed in themselves always wins, and works offline", async () => {
    const { repos } = await setup()
    const mine = await repos.foods.create({ ...drafts.bar, barcode: '3017620422003', name: 'My spread' } as FoodDraft)
    const s = stubClient({ barcode: () => ({ found: true, product: nutella() }) })
    const r = await lookupBarcode({ repos, client: s.client }, '3017620422003')
    expect(r).toMatchObject({ status: 'found', source: 'custom' })
    expect(r.status === 'found' && r.food?.id).toBe(mine.id)
    expect(s.calls.barcode).toBe(0)
  })

  it('asks OFF, caches the product, and answers from cache next time without the network', async () => {
    const { repos } = await setup()
    const s = stubClient({ barcode: () => ({ found: true, product: nutella() }) })
    const first = await lookupBarcode({ repos, client: s.client }, '3017 6204 22003')
    expect(first).toMatchObject({ status: 'found', source: 'off', barcode: '3017620422003' })
    const second = await lookupBarcode({ repos, client: s.client }, '3017620422003')
    expect(second).toMatchObject({ status: 'cached', source: 'cache' })
    expect(s.calls.barcode).toBe(1)
    const offline = await lookupBarcode({ repos }, '3017620422003')
    expect(offline.status).toBe('cached')
    expect((await repos.scans.forBarcode('3017620422003')).map((x) => x.status).sort()).toEqual(['cached', 'cached', 'found'])
  })

  it('remembers "not found" for a week, then asks again', async () => {
    const { repos, setClock, t0 } = await setup()
    const s = stubClient({})
    expect((await lookupBarcode({ repos, client: s.client }, '5449000000996')).status).toBe('not_found')
    expect((await lookupBarcode({ repos, client: s.client }, '5449000000996')).status).toBe('not_found')
    expect(s.calls.barcode).toBe(1)
    setClock(t0 + OFF_NEGATIVE_TTL_MS + DAY)
    await lookupBarcode({ repos, client: s.client }, '5449000000996')
    expect(s.calls.barcode).toBe(2)
    expect((await repos.scans.unresolved()).map((u) => u.barcode)).toEqual(['5449000000996'])
  })

  it('reports offline when nothing is cached, and serves a stale cache when the network is down', async () => {
    const { repos, setClock, t0 } = await setup()
    expect((await lookupBarcode({ repos }, '3017620422003')).status).toBe('offline')
    await repos.offCache.put(nutella())
    setClock(t0 + OFF_TTL_MS + 5 * DAY) // stale now
    const down = stubClient({ fail: new OffError('network', 'down') })
    const r = await lookupBarcode({ repos, client: down.client }, '3017620422003')
    expect(r).toMatchObject({ status: 'cached', source: 'cache' })
    const none = await lookupBarcode({ repos, client: down.client }, '5449000000996')
    expect(none.status).toBe('offline')
  })

  it('reports other failures as errors', async () => {
    const { repos } = await setup()
    const s = stubClient({ fail: new OffError('rate_limited', 'slow down') })
    expect(await lookupBarcode({ repos, client: s.client }, '5449000000996')).toMatchObject({ status: 'error', message: 'slow down' })
  })

  it('a stale cached product is refreshed when the network answers', async () => {
    const { repos, setClock, t0 } = await setup()
    await repos.offCache.put(nutella())
    setClock(t0 + OFF_TTL_MS + DAY)
    const fresh = { ...nutella(), per100: { ...nutella().per100, kcal: 540 } }
    const s = stubClient({ barcode: () => ({ found: true, product: fresh }) })
    const r = await lookupBarcode({ repos, client: s.client }, '3017620422003')
    expect(r.status === 'found' && r.draft.nutrients.kcal).toBe(540)
    expect(s.calls.barcode).toBe(1)
  })
})

describe('OFF cache', () => {
  it('prunes by age and by size', async () => {
    const { repos, setClock, t0 } = await setup()
    await repos.offCache.putMany([product({ barcode: '1', name: 'old one' })])
    setClock(t0 + 200 * DAY)
    await repos.offCache.putMany([product({ barcode: '2', name: 'newer one' }), product({ barcode: '3', name: 'newest one' })])
    expect(await repos.offCache.prune({ maxAgeMs: 180 * DAY })).toBe(1)
    expect(await repos.offCache.count()).toBe(2)
    expect(await repos.offCache.prune({ maxRows: 1 })).toBe(1)
    expect(await repos.offCache.count()).toBe(1)
  })
})
