// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Data additions: the OFF search budget, the sent log, `usual` with
 * a precomputed list and `near`, `copyEntries`, `wipeAll`, generic foods in search, slot default times, and the
 * one-tap and search paths running against a seeded in-memory database.
 */
import { describe, expect, it } from 'vitest'
import { createOffClient, OffError, type OffClient } from '../off/client'
import { adoptResult, searchLocal } from '../off/search'
import { seedStarterFoods } from '../off/starter'
import { wipeAll } from '../reset'
import { TABLES } from '../schema'
import { loadGenericIndex, type GenericFile } from '../generic'
import { clearSent, listSent, recordSent, SENT_LOG_MAX } from '../../features/data/sentLog'
import { rankUsual, slotDefaultMs, SLOT_DEFAULT_TIME, type UsageRow } from '../../domain/usual'
import { DAY, drafts, fixture, setup, starterFile } from './helpers'

const jsonRes = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const bananaSearch = () => JSON.parse(fixture('off/search-banana.json'))
const nutella = () => JSON.parse(fixture('off/product-nutella.json'))

/** A clock the tests move by hand; sleeping does not advance it. */
function hand(start = 1_000_000) {
  let t = start
  return { now: () => t, sleep: async () => undefined, advance: (ms: number) => void (t += ms) }
}

function countingFetch(handler: (url: string) => Response | Promise<Response>) {
  const urls: string[] = []
  const f = (async (url: string | URL) => {
    urls.push(String(url))
    return handler(String(url))
  }) as unknown as typeof fetch
  return { f, urls }
}

describe('OFF client: search budget', () => {
  it('lets 10 searches through a minute and refuses the 11th with rate_limited, without touching the network', async () => {
    const { f, urls } = countingFetch(() => jsonRes(bananaSearch()))
    const clk = hand()
    const sent: string[] = []
    const c = createOffClient({ fetch: f, minIntervalMs: 0, ...clk, onRequest: (r) => sent.push(r.value) })
    for (let i = 0; i < 10; i++) {
      await c.search(`banana ${i}`)
      clk.advance(1000)
    }
    expect(urls).toHaveLength(10)
    const e = await c.search('one too many').catch((x) => x)
    expect(e).toBeInstanceOf(OffError)
    expect(e).toMatchObject({ kind: 'rate_limited' })
    expect(e.retryAfterMs).toBeGreaterThan(0)
    expect(e.retryAfterMs).toBeLessThanOrEqual(60_000)
    expect(urls).toHaveLength(10)
    // A refused search was not sent, so it is not in the sent list either.
    expect(sent).toHaveLength(10)
    expect(sent).not.toContain('one too many')
  })

  it('counts the legacy fallback as its own search request', async () => {
    const { f, urls } = countingFetch((url) => (url.includes('search.openfoodfacts.org') ? new Response('down', { status: 502 }) : jsonRes(JSON.parse(fixture('off/legacy-oat-milk.json')))))
    const clk = hand()
    const c = createOffClient({ fetch: f, minIntervalMs: 0, ...clk })
    // Each search is a primary call (retried once on 5xx, not counted) plus a legacy call: 2 of the 10.
    for (let i = 0; i < 5; i++) await c.search(`oat milk ${i}`)
    await expect(c.search('oat milk 6')).rejects.toMatchObject({ kind: 'rate_limited' })
    expect(urls.filter((u) => u.includes('cgi/search.pl'))).toHaveLength(5)
  })

  it('the window slides: a minute later searches work again', async () => {
    const { f } = countingFetch(() => jsonRes(bananaSearch()))
    const clk = hand()
    const c = createOffClient({ fetch: f, minIntervalMs: 0, searchPerMinute: 2, ...clk })
    await c.search('banana')
    clk.advance(30_000)
    await c.search('bananas')
    await expect(c.search('bananas again')).rejects.toMatchObject({ kind: 'rate_limited', retryAfterMs: 30_000 })
    clk.advance(30_001) // the first request leaves the window
    await expect(c.search('bananas again')).resolves.toBeDefined()
    await expect(c.search('and another')).rejects.toMatchObject({ kind: 'rate_limited' })
  })

  it('product reads have their own budget', async () => {
    // A search URL gets a search-shaped body, a product URL a product body (a wrong shape would fall back to the legacy search and spend a second one).
    const { f, urls } = countingFetch((url) => jsonRes(url.includes('/api/v2/product/') ? nutella() : { hits: [] }))
    const clk = hand()
    const c = createOffClient({ fetch: f, minIntervalMs: 0, productPerMinute: 3, searchPerMinute: 1, ...clk })
    await c.search('banana') // spends the one search
    for (let i = 0; i < 3; i++) await c.getByBarcode('3017620422003')
    await expect(c.getByBarcode('3017620422003')).rejects.toMatchObject({ kind: 'rate_limited' })
    await expect(c.search('banana split')).rejects.toMatchObject({ kind: 'rate_limited' })
    expect(urls.filter((u) => u.includes('/api/v2/product/'))).toHaveLength(3)
  })

  it('a bad barcode and a tiny query spend nothing', async () => {
    const { f, urls } = countingFetch(() => jsonRes({}))
    const c = createOffClient({ fetch: f, minIntervalMs: 0, productPerMinute: 1, searchPerMinute: 1, ...hand() })
    await expect(c.getByBarcode('1234')).rejects.toMatchObject({ kind: 'bad_input' })
    await expect(c.search('a')).rejects.toMatchObject({ kind: 'bad_input' })
    expect(urls).toHaveLength(0)
  })
})

describe('search: plain foods first', () => {
  it('"rice" lists white rice before the "Rice ..." products', async () => {
    const { repos } = await setup()
    await seedStarterFoods(repos.foods, repos.settings, starterFile())
    const out = await searchLocal({ repos, client: null }, 'rice', { online: 'never' })
    expect(out.results[0].draft.name).toBe('White rice, cooked')
  })
})

describe('sent log: only requests that left the phone', () => {
  it('records nothing while the network is down, and once when the server answered or timed out', async () => {
    const events: string[] = []
    const down = createOffClient({ fetch: (async () => { throw new TypeError('Network request failed') }) as unknown as typeof fetch, minIntervalMs: 0, ...hand(), onRequest: (r) => events.push(`${r.kind}:${r.value}`) })
    await expect(down.getByBarcode('3017620422003')).rejects.toMatchObject({ kind: 'network' })
    await expect(down.search('oat milk')).rejects.toBeInstanceOf(OffError)
    expect(events).toEqual([])
    const up = createOffClient({ fetch: (async () => jsonRes(nutella())) as unknown as typeof fetch, minIntervalMs: 0, ...hand(), onRequest: (r) => events.push(`${r.kind}:${r.value}`) })
    await up.getByBarcode('3017620422003')
    expect(events).toEqual(['barcode:3017620422003'])
    const slow = createOffClient({
      fetch: ((_u: string, init?: RequestInit) => new Promise((_res, rej) => init?.signal?.addEventListener('abort', () => rej(new Error('aborted'))))) as unknown as typeof fetch,
      minIntervalMs: 0, timeoutMs: 5, ...hand(), onRequest: (r) => events.push(`${r.kind}:${r.value}`),
    })
    await expect(slow.getByBarcode('3017620422003')).rejects.toMatchObject({ kind: 'timeout' })
    expect(events).toHaveLength(2)
  })
})

describe('sent log: onRequest and sentLog', () => {
  it('fires once per search word (also when the legacy fallback runs) and once per barcode, never for cache hits or local search', async () => {
    const { repos } = await setup()
    await seedStarterFoods(repos.foods, repos.settings, starterFile())
    const { f } = countingFetch((url) => (url.includes('search.openfoodfacts.org') ? new Response('down', { status: 502 }) : url.includes('/api/v2/product/') ? jsonRes(nutella()) : jsonRes(JSON.parse(fixture('off/legacy-oat-milk.json')))))
    const events: { kind: string; value: string }[] = []
    const client: OffClient = createOffClient({ fetch: f, minIntervalMs: 0, ...hand(), onRequest: (r) => events.push(r) })
    // Local search: nothing sent.
    await searchLocal({ repos, client }, 'banana', { online: 'never' })
    expect(events).toEqual([])
    // A search that falls back to the legacy host is still one sent word.
    await client.search('oat milk')
    expect(events).toEqual([{ kind: 'search', value: 'oat milk' }])
    await client.getByBarcode('3017620422003')
    expect(events.at(-1)).toEqual({ kind: 'barcode', value: '3017620422003' })
    expect(events).toHaveLength(2)
  })

  it('listSent keeps the newest 100, newest first; clearSent empties it', async () => {
    const { repos } = await setup()
    expect(await listSent(repos)).toEqual([])
    for (let i = 0; i < SENT_LOG_MAX + 7; i++) await recordSent(repos, { at: 1000 + i, kind: 'search', value: `w${i}` })
    const list = await listSent(repos)
    expect(list).toHaveLength(SENT_LOG_MAX)
    expect(list[0].value).toBe(`w${SENT_LOG_MAX + 6}`)
    expect(list.at(-1)?.value).toBe('w7')
    await clearSent(repos)
    expect(await listSent(repos)).toEqual([])
  })

  it('two writes in the same tick both land', async () => {
    const { repos } = await setup()
    await Promise.all([recordSent(repos, { at: 1, kind: 'barcode', value: '3017620422003' }), recordSent(repos, { at: 2, kind: 'search', value: 'banana' })])
    expect((await listSent(repos)).map((s) => s.value)).toEqual(['banana', '3017620422003'])
  })
})

describe('usual: precomputed list and near', () => {
  it('searchLocal gives the same results with and without a precomputed usual list', async () => {
    const { repos, t0 } = await setup()
    await seedStarterFoods(repos.foods, repos.settings, starterFile())
    const rice = (await repos.foods.bySource('starter', 'white-rice-cooked'))!
    for (let i = 1; i <= 3; i++) await repos.entries.logFood({ date: '2025-06-09', slot: 'dinner', food: rice, quantity: 150, loggedAt: t0 - i * DAY })
    const own = await searchLocal({ repos }, 'rice', { slot: 'dinner', online: 'never' })
    const usual = await repos.entries.usual({ slot: 'dinner', limit: 1000, days: 180 })
    const given = await searchLocal({ repos }, 'rice', { slot: 'dinner', online: 'never', usual })
    // (the test clock moves a second per call, so scores agree to many digits rather than exactly)
    expect(given.results.map((r) => r.key)).toEqual(own.results.map((r) => r.key))
    given.results.forEach((r, i) => expect(r.score).toBeCloseTo(own.results[i].score, 3))
    expect(given.results[0].draft.name).toBe('White rice, cooked')
  })

  it('a food eaten at 15:00 on past days outranks one eaten at 08:00 when near is 15:10', () => {
    const at = (day: number, h: number, m = 0) => new Date(2025, 5, day, h, m).getTime()
    const nutrients = { kcal: 100, protein_g: 1, carbs_g: 1, fat_g: 1, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null }
    const row = (name: string, loggedAt: number): UsageRow => ({ foodId: name, name, brand: null, slot: 'snack', loggedAt, quantity: 1, unit: 'serving', portionLabel: null, portionCount: null, nutrients })
    const rows = [
      ...[1, 2, 3].map((d) => row('Porridge', at(d, 8))),
      ...[1, 2, 3].map((d) => row('Apple', at(d, 15))),
    ]
    const now = at(10, 15, 10)
    expect(rankUsual(rows, { now, near: now }).map((u) => u.name)).toEqual(['Apple', 'Porridge'])
    // Without near the two tie on score and the name decides; with a morning near the order flips.
    const morning = at(10, 8, 20)
    expect(rankUsual(rows, { now, near: morning }).map((u) => u.name)).toEqual(['Porridge', 'Apple'])
  })

  it('entries.usual passes near through and ranks by time of day', async () => {
    const { repos, t0 } = await setup(new Date(2025, 5, 10, 15, 10).getTime())
    await seedStarterFoods(repos.foods, repos.settings, starterFile())
    const oats = (await repos.foods.bySource('starter', 'oats-rolled'))!
    const apple = (await repos.foods.bySource('starter', 'apple'))!
    for (let d = 1; d <= 3; d++) {
      await repos.entries.logFood({ date: `2025-06-0${d}`, slot: 'snack', food: oats, quantity: 40, loggedAt: new Date(2025, 5, d, 8, 0).getTime() })
      await repos.entries.logFood({ date: `2025-06-0${d}`, slot: 'snack', food: apple, quantity: 180, loggedAt: new Date(2025, 5, d, 15, 0).getTime() })
    }
    const u = await repos.entries.usual({ near: t0, limit: 3 })
    expect(u.map((x) => x.name)).toEqual(['Apple', 'Oats, rolled'])
  })
})

describe('copyEntries', () => {
  it('copies in one transaction, keeps nutrients and notes, takes the new date, slot and time', async () => {
    const { repos, db, t0 } = await setup()
    const oats = await repos.foods.create(drafts.oats)
    const milk = await repos.foods.create(drafts.milk)
    const a = await repos.entries.logFood({ date: '2025-06-08', slot: 'breakfast', food: oats, quantity: 80, note: 'with honey', loggedAt: t0 - 2 * DAY })
    const b = await repos.entries.logFood({ date: '2025-06-08', slot: 'breakfast', food: milk, portion: { label: '1 glass', amount: 250 }, count: 2, loggedAt: t0 - 2 * DAY + 60_000 })
    const at = new Date(2025, 5, 10, 13, 5).getTime()
    const out = await repos.entries.copyEntries([b.id, a.id], { date: '2025-06-10', slot: 'lunch', loggedAt: at })
    expect(out.map((e) => e.name)).toEqual(['Oats', 'Milk']) // original order, whatever the order of the ids
    expect(out.every((e) => e.date === '2025-06-10' && e.slot === 'lunch' && e.loggedAt === at && e.source === 'copy')).toBe(true)
    expect(out[0].note).toBe('with honey')
    expect(out[0].nutrients).toEqual(a.nutrients)
    expect(out[1]).toMatchObject({ portionLabel: '1 glass', portionCount: 2 })
    expect(await repos.entries.listByDate('2025-06-08')).toHaveLength(2)
    // One transaction: a missing id rolls the whole copy back.
    await expect(repos.entries.copyEntries([a.id, 'e_nope'], { date: '2025-06-11' })).rejects.toThrow('No such entry')
    expect(await repos.entries.listByDate('2025-06-11')).toHaveLength(0)
    void db
  })

  it('keeps the slot of each entry when none is given', async () => {
    const { repos } = await setup()
    const oats = await repos.foods.create(drafts.oats)
    const e = await repos.entries.logFood({ date: '2025-06-08', slot: 'dinner', food: oats, quantity: 50 })
    const [c] = await repos.entries.copyEntries([e.id], { date: '2025-06-09' })
    expect(c.slot).toBe('dinner')
  })
})

describe('slot default times', () => {
  it('are 08:00, 12:30, 15:30 and 19:00', () => {
    expect(SLOT_DEFAULT_TIME).toEqual({ breakfast: 480, lunch: 750, snack: 930, dinner: 1140 })
    expect(new Date(slotDefaultMs('2025-06-09', 'lunch')).getHours()).toBe(12)
    expect(new Date(slotDefaultMs('2025-06-09', 'lunch')).getMinutes()).toBe(30)
  })

  it('a log onto a past day carries the slot default time; onto today, now', async () => {
    const { repos, t0 } = await setup(new Date(2025, 5, 10, 12, 0).getTime())
    const oats = await repos.foods.create(drafts.oats)
    const past = await repos.entries.logFood({ date: '2025-06-08', slot: 'dinner', food: oats, quantity: 50 })
    expect(past.loggedAt).toBe(slotDefaultMs('2025-06-08', 'dinner'))
    const today = await repos.entries.logFood({ date: '2025-06-10', slot: 'dinner', food: oats, quantity: 50 })
    expect(today.loggedAt).toBeGreaterThan(t0)
    expect(new Date(today.loggedAt).getDate()).toBe(10)
  })
})

describe('wipeAll', () => {
  it('empties every table, clears the sent list and the starter marker, and a re-seed restores the starter set', async () => {
    const { repos, db } = await setup()
    const file = starterFile()
    await seedStarterFoods(repos.foods, repos.settings, file)
    const oats = await repos.foods.create(drafts.oats)
    const e = await repos.entries.logFood({ date: '2025-06-10', slot: 'breakfast', food: oats, quantity: 50 })
    await repos.entries.addWater(250, '2025-06-10')
    await repos.targets.setBase({ kcal: 2000, protein_g: 100, carbs_g: 250, fat_g: 60, water_ml: 2000 }, '2025-06-01')
    await repos.savedMeals.createFromEntries('Oats', [e])
    await repos.offCache.putMissing('3017620422003')
    await recordSent(repos, { at: 1, kind: 'search', value: 'oats' })
    expect(await repos.foods.count()).toBeGreaterThan(300)

    await wipeAll(db)
    for (const t of TABLES) expect((await db.get<{ c: number }>(`SELECT COUNT(*) c FROM ${t}`))?.c, t).toBe(0)
    expect(await listSent(repos)).toEqual([])
    expect((await db.get<{ user_version: number }>('PRAGMA user_version'))?.user_version).toBeGreaterThan(0)

    expect(await seedStarterFoods(repos.foods, repos.settings, file)).toBe(file.foods.length)
    expect(await repos.foods.count('starter')).toBe(308)
  })
})

/** A small generic table: a banana, two potatoes and a dish. */
const GENERIC: GenericFile = {
  version: 1, generatedAt: '2026-11-20', sources: [],
  foods: [
    { id: 'usda:170000', name: 'Potato, boiled', group: 'Vegetables', basis: 100, unit: 'g', nutrients: { kcal: 87, protein_g: 1.9, carbs_g: 20, fat_g: 0.1, fiber_g: 1.8, sugar_g: 0.9, sat_fat_g: 0, sodium_mg: 4 }, portions: [{ label: '1 medium', amount: 170 }, { label: '100 g', amount: 100 }], provenance: { table: 'usda-sr-legacy', fdcId: 170000 } },
    { id: 'usda:170001', name: 'Potato, raw', group: 'Vegetables', basis: 100, unit: 'g', nutrients: { kcal: 77, protein_g: 2, carbs_g: 17, fat_g: 0.1, fiber_g: 2.2, sugar_g: 0.8, sat_fat_g: 0, sodium_mg: 6 }, portions: [{ label: '100 g', amount: 100 }], provenance: { table: 'usda-sr-legacy', fdcId: 170001 } },
    { id: 'dish:goulash', name: 'Goulash', group: 'dish', basis: 100, unit: 'g', nutrients: { kcal: 110, protein_g: 8, carbs_g: 7, fat_g: 6, fiber_g: 1, sugar_g: 2, sat_fat_g: 2, sodium_mg: 300 }, portions: [{ label: '1 bowl', amount: 350 }], provenance: { table: 'dish', ingredients: [] } },
  ],
}

describe('generic foods in search', () => {
  it('ranks generic rows below starter and above the OFF cache', async () => {
    const { repos } = await setup()
    await seedStarterFoods(repos.foods, repos.settings, starterFile())
    await repos.offCache.putMany([{
      barcode: '3017620422003', name: 'Potato crisps', brand: null, unit: 'g', per100: { kcal: 500, protein_g: 6, carbs_g: 50, fat_g: 30, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null },
      complete: true, servingAmount: null, servingLabel: null, quantityText: null, nutriscore: null, scans: 0, lang: null, countries: [],
    }])
    const generic = loadGenericIndex(GENERIC)
    const out = await searchLocal({ repos, generic }, 'potato', { online: 'never' })
    const names = out.results.map((r) => r.draft.name)
    // 'Potato wedges' is a starter food with the same kind of match (a prefix) as the generic 'Potato, boiled' and 'Potato crisps' from the OFF cache.
    expect(names).toEqual(expect.arrayContaining(['Potato wedges', 'Potato, boiled', 'Potato crisps']))
    expect(names.indexOf('Potato wedges')).toBeLessThan(names.indexOf('Potato, boiled'))
    expect(names.indexOf('Potato, boiled')).toBeLessThan(names.indexOf('Potato crisps'))
    expect(out.results.find((r) => r.draft.name === 'Potato, boiled')?.origin).toBe('generic')
  })

  it('finds a dish by search and gives its typical portion', async () => {
    const { repos } = await setup()
    const out = await searchLocal({ repos, generic: loadGenericIndex(GENERIC) }, 'goul', { online: 'never' })
    expect(out.results[0]).toMatchObject({ origin: 'generic', draft: { name: 'Goulash', source: 'generic', sourceId: 'dish:goulash' } })
    expect(out.results[0].food).toBeNull()
  })

  it('adopting gives the id generic:<sourceId> and source generic; an adopted generic food is listed once', async () => {
    const { repos } = await setup()
    const generic = loadGenericIndex(GENERIC)
    const first = await searchLocal({ repos, generic }, 'potato boiled', { online: 'never' })
    const hit = first.results.find((r) => r.draft.sourceId === 'usda:170000')!
    const food = await adoptResult(repos, hit)
    expect(food.id).toBe('generic:usda:170000')
    expect(food.source).toBe('generic')
    const again = await searchLocal({ repos, generic }, 'potato boiled', { online: 'never' })
    expect(again.results.filter((r) => r.draft.sourceId === 'usda:170000')).toHaveLength(1)
    expect(again.results.find((r) => r.draft.sourceId === 'usda:170000')?.food?.id).toBe('generic:usda:170000')
  })

  it('works without a table (the file is empty until the build script has run)', async () => {
    const { repos } = await setup()
    const out = await searchLocal({ repos, generic: loadGenericIndex({ version: 0, generatedAt: null, sources: [], foods: [] }) }, 'goulash', { online: 'never' })
    expect(out.results).toEqual([])
  })
})

describe('search path: bana', () => {
  it('ranks Banana first with a 1 medium 118 g prefill and logs 105 kcal, with no network', async () => {
    const { repos } = await setup()
    await seedStarterFoods(repos.foods, repos.settings, starterFile())
    const out = await searchLocal({ repos }, 'bana', { online: 'never' })
    expect(out.results[0].draft.name).toBe('Banana')
    const food = await adoptResult(repos, out.results[0])
    const e = await repos.entries.logFood({ date: '2025-06-10', slot: 'snack', food, portion: food.portions[0], count: 1, source: 'search' })
    expect(food.portions[0]).toEqual({ label: '1 medium', amount: 118 })
    expect(e.quantity).toBe(118)
    expect(e.nutrients.kcal).toBe(105)
  })

  it('is identical when the network is down: an OFF client that throws is never asked', async () => {
    const { repos } = await setup()
    await seedStarterFoods(repos.foods, repos.settings, starterFile())
    let asked = 0
    const offline = createOffClient({
      fetch: (async () => { asked++; throw new TypeError('network down') }) as unknown as typeof fetch, minIntervalMs: 0, ...hand(),
    })
    const withClient = await searchLocal({ repos, client: offline }, 'bana', { online: 'auto' })
    const without = await searchLocal({ repos }, 'bana', { online: 'never' })
    expect(withClient.results.map((r) => r.key)).toEqual(without.results.map((r) => r.key))
    expect(withClient.results[0].draft.name).toBe('Banana')
    expect(asked).toBe(0)
    // Only topUp() asks, and a failure there leaves the local list untouched.
    const topped = await withClient.topUp()
    expect(topped.online).toBe('failed')
    expect(topped.error?.kind).toBe('network')
    expect(topped.results.map((r) => r.key)).toEqual(without.results.map((r) => r.key))
  })
})
