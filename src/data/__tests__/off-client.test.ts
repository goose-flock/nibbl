// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { createOffClient, OFF_USER_AGENT, OffError } from '../off/client'
import { fixture } from './helpers'

type Call = { url: string; init: RequestInit }
function fakeFetch(handler: (url: string, n: number) => Response | Promise<Response>) {
  const calls: Call[] = []
  const f = (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} })
    return handler(String(url), calls.length)
  }) as unknown as typeof fetch
  return { f, calls }
}
const jsonRes = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
const nutella = () => JSON.parse(fixture('off/product-nutella.json'))

/** Clock that only moves when the client sleeps. */
function clock() {
  let t = 1_000_000
  const slept: number[] = []
  return { now: () => t, sleep: async (ms: number) => { slept.push(ms); t += ms }, slept }
}

describe('OffClient', () => {
  it('uses the Nibbl user agent and only GET', async () => {
    const { f, calls } = fakeFetch(() => jsonRes(nutella()))
    const c = createOffClient({ fetch: f, ...clock() })
    const r = await c.getByBarcode('3017620422003')
    expect(r.found).toBe(true)
    expect(calls[0].init.method).toBe('GET')
    expect((calls[0].init.headers as Record<string, string>)['User-Agent']).toBe('Nibbl/2 (gooseapps.eu)')
    expect(OFF_USER_AGENT).toBe('Nibbl/2 (gooseapps.eu)')
    expect(calls[0].url).toContain('/api/v2/product/3017620422003.json?fields=')
    expect(calls[0].init.body).toBeUndefined()
  })

  it('rejects a bad barcode without any request', async () => {
    const { f, calls } = fakeFetch(() => jsonRes({}))
    const c = createOffClient({ fetch: f, ...clock() })
    await expect(c.getByBarcode('3017620422004')).rejects.toMatchObject({ kind: 'bad_input' })
    expect(calls).toHaveLength(0)
  })

  it('reports unknown products (status 0, or 404 with a body) as not_found', async () => {
    const a = fakeFetch(() => jsonRes({ code: '5449000000996', status: 0, status_verbose: 'product not found' }))
    expect(await createOffClient({ fetch: a.f, ...clock() }).getByBarcode('5449000000996')).toEqual({ found: false, reason: 'not_found' })
    const b = fakeFetch(() => jsonRes({ status: 0 }, 404))
    expect(await createOffClient({ fetch: b.f, ...clock() }).getByBarcode('5449000000996')).toEqual({ found: false, reason: 'not_found' })
  })

  it('reports a product without energy as incomplete', async () => {
    const { f } = fakeFetch(() => jsonRes({ status: 1, product: { product_name: 'Bare', nutriments: {} } }))
    expect(await createOffClient({ fetch: f, ...clock() }).getByBarcode('5449000000996')).toEqual({ found: false, reason: 'incomplete' })
  })

  it('spaces requests at least minIntervalMs apart', async () => {
    const { f, calls } = fakeFetch(() => jsonRes(nutella()))
    const clk = clock()
    const c = createOffClient({ fetch: f, minIntervalMs: 1000, ...clk })
    await Promise.all([c.getByBarcode('3017620422003'), c.getByBarcode('3017620422003'), c.getByBarcode('3017620422003')])
    expect(calls).toHaveLength(3)
    expect(clk.slept.filter((s) => s > 0).length).toBe(2)
    expect(clk.slept.every((s) => s <= 1000)).toBe(true)
  })

  it('retries a 5xx once, then succeeds', async () => {
    const { f, calls } = fakeFetch((_u, n) => (n === 1 ? new Response('oops', { status: 503 }) : jsonRes(nutella())))
    const r = await createOffClient({ fetch: f, ...clock() }).getByBarcode('3017620422003')
    expect(r.found).toBe(true)
    expect(calls).toHaveLength(2)
  })

  it('gives up after the retry with an http error', async () => {
    const { f } = fakeFetch(() => new Response('<html>Page temporarily unavailable</html>', { status: 503 }))
    await expect(createOffClient({ fetch: f, ...clock() }).getByBarcode('3017620422003')).rejects.toMatchObject({ kind: 'http', status: 503 })
  })

  it('surfaces 429 as rate_limited with Retry-After', async () => {
    const { f } = fakeFetch(() => new Response('slow down', { status: 429, headers: { 'retry-after': '30' } }))
    const e = await createOffClient({ fetch: f, ...clock() }).getByBarcode('3017620422003').catch((x) => x)
    expect(e).toBeInstanceOf(OffError)
    expect(e).toMatchObject({ kind: 'rate_limited', retryAfterMs: 30_000 })
  })

  it('maps a thrown fetch to a network error and an abort to a timeout', async () => {
    const down = fakeFetch(() => { throw new TypeError('fetch failed') })
    await expect(createOffClient({ fetch: down.f, ...clock() }).getByBarcode('3017620422003')).rejects.toMatchObject({ kind: 'network' })
    const hang = fakeFetch((_u) => new Promise<Response>(() => undefined))
    const slow = (async (url: string, init?: RequestInit) => {
      hang.calls.push({ url, init: init ?? {} })
      return new Promise<Response>((_res, rej) => init?.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))))
    }) as unknown as typeof fetch
    await expect(createOffClient({ fetch: slow, timeoutMs: 20, ...clock() }).getByBarcode('3017620422003')).rejects.toMatchObject({ kind: 'timeout' })
  })

  it('treats an unreadable 200 body as a parse error', async () => {
    const { f } = fakeFetch(() => new Response('<html>nope</html>', { status: 200 }))
    await expect(createOffClient({ fetch: f, ...clock() }).getByBarcode('3017620422003')).rejects.toMatchObject({ kind: 'parse' })
  })

  describe('search', () => {
    it('queries search-a-licious and keeps only usable products, deduplicated', async () => {
      const { f, calls } = fakeFetch(() => jsonRes(JSON.parse(fixture('off/search-banana.json'))))
      const r = await createOffClient({ fetch: f, ...clock() }).search('banana', { pageSize: 6 })
      expect(calls[0].url).toContain('https://search.openfoodfacts.org/search?q=banana')
      expect(r.via).toBe('search')
      expect(r.products.map((p) => p.barcode)).toEqual(['01129441', '8857122695117', '00517706'])
      expect(r.skipped).toBe(3)
      expect(r.count).toBeGreaterThan(0)
    })

    it('falls back to the legacy endpoint when the search host fails', async () => {
      const { f, calls } = fakeFetch((url) => (url.includes('search.openfoodfacts.org') ? new Response('down', { status: 502 }) : jsonRes(JSON.parse(fixture('off/legacy-oat-milk.json')))))
      const r = await createOffClient({ fetch: f, ...clock() }).search('oat milk')
      expect(r.via).toBe('legacy')
      expect(r.products[0].brand).toBe('Oatly')
      expect(calls.some((c) => c.url.includes('/cgi/search.pl?search_terms=oat%20milk'))).toBe(true)
      expect(calls.every((c) => c.init.method === 'GET')).toBe(true)
    })

    it('does not fall back on rate limiting, and refuses tiny queries', async () => {
      const { f, calls } = fakeFetch(() => new Response('', { status: 429 }))
      const c = createOffClient({ fetch: f, ...clock() })
      await expect(c.search('banana')).rejects.toMatchObject({ kind: 'rate_limited' })
      expect(calls).toHaveLength(1)
      await expect(c.search('a')).rejects.toMatchObject({ kind: 'bad_input' })
    })

    it('rejects an answer that is not a search result', async () => {
      const { f } = fakeFetch(() => jsonRes({ hello: 'world' }))
      await expect(createOffClient({ fetch: f, ...clock() }).search('banana')).rejects.toMatchObject({ kind: 'parse' })
    })

    it('can be cancelled', async () => {
      const ctl = new AbortController()
      const { f } = fakeFetch(() => { ctl.abort(); throw new DOMException('aborted', 'AbortError') })
      await expect(createOffClient({ fetch: f, ...clock() }).search('banana', { signal: ctl.signal })).rejects.toBeInstanceOf(OffError)
    })
  })
})
