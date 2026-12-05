// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Open Food Facts client: read-only GETs against the public API, polite by construction.
 *
 *  - User agent "Nibbl/2 (gooseapps.eu)" on every request.
 *  - Only GET, never any write endpoint, no credentials.
 *  - At most one request per `minIntervalMs` (default 1 s), searches included; OFF asks for at most
 *    10 searches/min and 100 product reads/min. A local sliding-window budget (searchPerMinute 10, productPerMinute 60)
 *    keeps Nibbl well inside that: over budget the call throws OffError('rate_limited') with `retryAfterMs` and never
 *    touches the network. The search-a-licious call and its legacy fallback each count as one search request.
 *  - Short timeouts (an unreachable network must never hold up logging), one retry on 5xx, 429 surfaces
 *    as OffError('rate_limited') with the server's Retry-After.
 *  - Text search goes to search-a-licious (search.openfoodfacts.org); if that host fails, the legacy
 *    cgi/search.pl on world.openfoodfacts.org is tried once.
 *
 * `fetch` and the clock are injected so everything here is testable without a network.
 */
import { cleanBarcode, normalizeOffProduct, OFF_FIELDS } from './normalize'
import type { OffProduct } from './types'
import { sentenceCase } from '../../domain/text'

/** Names as the app writes them: sentence case for Title Case and CAPITAL names. */
const tidy = (p: OffProduct | null): OffProduct | null => (p ? { ...p, name: sentenceCase(p.name) } : null)

export const OFF_USER_AGENT = 'Nibbl/2 (gooseapps.eu)'
export const OFF_WORLD = 'https://world.openfoodfacts.org'
export const OFF_SEARCH = 'https://search.openfoodfacts.org'

export type OffErrorKind = 'network' | 'timeout' | 'http' | 'rate_limited' | 'parse' | 'bad_input'
export class OffError extends Error {
  constructor(public kind: OffErrorKind, message: string, public status?: number, public retryAfterMs?: number) {
    super(message)
    this.name = 'OffError'
  }
}

export interface OffClientOptions {
  fetch?: typeof fetch
  worldUrl?: string
  searchUrl?: string
  timeoutMs?: number
  minIntervalMs?: number
  userAgent?: string
  /** Search requests (HTTP calls to the search hosts) allowed per rolling minute. Default 10, OFF's own limit. */
  searchPerMinute?: number
  /** Product reads (barcode lookups) allowed per rolling minute. Default 60 (OFF allows 100). */
  productPerMinute?: number
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  /**
   * Called once per request the person can see (a search word once even when the legacy fallback also runs; a barcode
   * once), and only when the request actually went out: the server answered, or the call timed out. A request that
   * failed before leaving the phone (airplane mode, no route) and one the budget refused are not listed, so the log
   * in You stays exact. The app client passes `recordSent` (the sent log in You). Cache hits and local search never call it.
   */
  onRequest?: (r: { kind: 'search' | 'barcode'; value: string }) => void
}

export interface OffSearchResult {
  products: OffProduct[]
  /** Total matches OFF reports (not just this page). */
  count: number
  page: number
  /** Hits OFF returned that could not be used (no name, no energy, bad code). */
  skipped: number
  via: 'search' | 'legacy'
}

export type BarcodeResult =
  | { found: true; product: OffProduct }
  | { found: false; reason: 'not_found' | 'incomplete' }

function once(fn: () => void): () => void {
  let done = false
  return () => {
    if (done) return
    done = true
    fn()
  }
}

export function createOffClient(o: OffClientOptions = {}) {
  const doFetch = o.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a))
  const world = (o.worldUrl ?? OFF_WORLD).replace(/\/$/, '')
  const searchHost = (o.searchUrl ?? OFF_SEARCH).replace(/\/$/, '')
  const timeoutMs = o.timeoutMs ?? 6000
  const minInterval = o.minIntervalMs ?? 1000
  const ua = o.userAgent ?? OFF_USER_AGENT
  const now = o.now ?? (() => Date.now())
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  let lastCall = -Infinity
  let chain: Promise<unknown> = Promise.resolve()

  // Sliding windows: the start times (clock ms) of the requests sent in the last minute, per kind.
  const WINDOW_MS = 60_000
  const limits = { search: o.searchPerMinute ?? 10, product: o.productPerMinute ?? 60 }
  const sent: Record<'search' | 'product', number[]> = { search: [], product: [] }

  /** Count one request against its budget, or throw rate_limited (no network, nothing recorded) when the minute is full. */
  function spend(kind: 'search' | 'product'): void {
    const t = now()
    const list = sent[kind]
    while (list.length && t - list[0] >= WINDOW_MS) list.shift()
    if (list.length >= limits[kind]) {
      throw new OffError('rate_limited', 'Open Food Facts asks apps to slow down', undefined, Math.max(1000, list[0] + WINDOW_MS - t))
    }
    list.push(t)
  }

  /** Serialise calls and keep `minInterval` between their starts. */
  function paced<T>(fn: () => Promise<T>): Promise<T> {
    const run = chain.then(async () => {
      const wait = lastCall + minInterval - now()
      if (wait > 0) await sleep(wait)
      lastCall = now()
      return fn()
    })
    chain = run.catch(() => undefined)
    return run
  }

  async function getJson(url: string, signal?: AbortSignal, onSent?: () => void): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
      const ctl = new AbortController()
      const timer = setTimeout(() => ctl.abort(), timeoutMs)
      const onAbort = () => ctl.abort()
      signal?.addEventListener('abort', onAbort)
      let res: Response
      try {
        res = await doFetch(url, { method: 'GET', headers: { 'User-Agent': ua, Accept: 'application/json' }, signal: ctl.signal })
      } catch (e) {
        if (signal?.aborted) throw new OffError('network', 'Request cancelled')
        if (ctl.signal.aborted) onSent?.() // no answer in time: it left the phone
        throw new OffError(ctl.signal.aborted ? 'timeout' : 'network', e instanceof Error ? e.message : 'network error')
      } finally {
        clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
      }
      onSent?.()
      if (res.status === 429) {
        const ra = Number(res.headers.get('retry-after'))
        throw new OffError('rate_limited', 'Open Food Facts asked us to slow down', 429, Number.isFinite(ra) && ra > 0 ? ra * 1000 : 60_000)
      }
      if (res.status >= 500 && attempt === 0) {
        await sleep(1500)
        continue
      }
      // The product endpoint answers 404 with a JSON body for unknown barcodes; let the caller read it.
      if (!res.ok && res.status !== 404) throw new OffError('http', `Open Food Facts answered ${res.status}`, res.status)
      try {
        return await res.json()
      } catch {
        throw new OffError(res.status === 404 ? 'http' : 'parse', `Unreadable answer (${res.status})`, res.status)
      }
    }
  }

  /** Look one product up by barcode. EAN-8, UPC-A, EAN-13 and GTIN-14 with a valid check digit. */
  async function getByBarcode(input: string, signal?: AbortSignal): Promise<BarcodeResult> {
    const code = cleanBarcode(input)
    if (!code) throw new OffError('bad_input', 'Not a valid barcode')
    const url = `${world}/api/v2/product/${code}.json?fields=${OFF_FIELDS.join(',')}`
    spend('product')
    const onSent = once(() => o.onRequest?.({ kind: 'barcode', value: code }))
    const body = (await paced(() => getJson(url, signal, onSent))) as { status?: number; product?: unknown }
    if (!body || body.status !== 1 || !body.product) return { found: false, reason: 'not_found' }
    const product = tidy(normalizeOffProduct({ code, ...(body.product as object) }))
    return product ? { found: true, product } : { found: false, reason: 'incomplete' }
  }

  function parseSearch(body: unknown, via: OffSearchResult['via'], page: number): OffSearchResult {
    const b = (body ?? {}) as { hits?: unknown[]; products?: unknown[]; count?: number }
    const list = Array.isArray(b.hits) ? b.hits : Array.isArray(b.products) ? b.products : null
    if (!list) throw new OffError('parse', 'Unexpected search answer')
    const products: OffProduct[] = []
    const seen = new Set<string>()
    for (const raw of list) {
      const p = tidy(normalizeOffProduct(raw))
      if (p && !seen.has(p.barcode)) {
        seen.add(p.barcode)
        products.push(p)
      }
    }
    return { products, count: typeof b.count === 'number' ? b.count : products.length, page, skipped: list.length - products.length, via }
  }

  /** Text search. Returns only products with a name and an energy value, popular first. */
  async function search(query: string, s: { page?: number; pageSize?: number; signal?: AbortSignal } = {}): Promise<OffSearchResult> {
    const q = query.trim()
    if (q.length < 2) throw new OffError('bad_input', 'Search needs at least 2 characters')
    const page = s.page ?? 1
    const size = Math.min(Math.max(s.pageSize ?? 20, 1), 50)
    const fields = OFF_FIELDS.join(',')
    spend('search')
    const onSent = once(() => o.onRequest?.({ kind: 'search', value: q }))
    const primary = `${searchHost}/search?q=${encodeURIComponent(q)}&page=${page}&page_size=${size}&fields=${fields}`
    try {
      return parseSearch(await paced(() => getJson(primary, s.signal, onSent)), 'search', page)
    } catch (e) {
      if (e instanceof OffError && (e.kind === 'rate_limited' || e.kind === 'bad_input')) throw e
      if (s.signal?.aborted) throw e
      spend('search')
      const legacy = `${world}/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page=${page}&page_size=${size}&fields=${fields}`
      return parseSearch(await paced(() => getJson(legacy, s.signal, onSent)), 'legacy', page)
    }
  }

  return { getByBarcode, search, userAgent: ua }
}
export type OffClient = ReturnType<typeof createOffClient>
