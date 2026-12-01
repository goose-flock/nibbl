// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { OffError, type OffClient } from '../../../data/off/client'
import { normalizeOffProduct } from '../../../data/off/normalize'
import type { BarcodeOutcome } from '../../../data/off/search'
import type { OffProduct } from '../../../data/off/types'
import { drafts, fixture, setup } from '../../../data/__tests__/helpers'
import { canLookUp, groupCode, scanNext, typedCode } from '../model'
import { resolveScan } from '../resolve'

const nutella = (): OffProduct => normalizeOffProduct({ code: '3017620422003', ...JSON.parse(fixture('off/product-nutella.json')).product })!

function client(o: { product?: OffProduct; fail?: OffError }): { c: OffClient; calls: string[] } {
  const calls: string[] = []
  const c = {
    getByBarcode: async (code: string) => {
      calls.push(code)
      if (o.fail) throw o.fail
      return o.product ? { found: true as const, product: o.product } : { found: false as const, reason: 'not_found' as const }
    },
    search: async () => [],
  } as unknown as OffClient
  return { c, calls }
}

describe('scanNext: each outcome maps to the right next step', () => {
  const draft = { ...drafts.bar }
  const on = { lookupsOn: true }

  it('found and cached go to Portion with that food', () => {
    for (const status of ['found', 'cached'] as const) {
      const o: BarcodeOutcome = { status, barcode: '3017620422003', draft, food: null, source: 'off' }
      expect(scanNext(o, on)).toEqual({ kind: 'portion', draft, food: null, code: '3017620422003' })
    }
  })

  it('not found: the panel of 08-scan-not-found, with Scan another, Search by name and the slab "Type the numbers in"', () => {
    const s = scanNext({ status: 'not_found', barcode: '7612345678901' }, on)
    expect(s.kind).toBe('panel')
    if (s.kind !== 'panel') return
    expect(s.panel).toMatchObject({
      kind: 'not_found', code: '7612345678901', title: 'Not in Open Food Facts yet',
      slab: { label: 'NUTRITION LABEL', figure: 'Type the numbers in' },
    })
    expect(s.panel.body).toMatch(/It stays on this phone\.$/)
    expect(s.panel.rows).toEqual([{ label: 'Scan another product', action: 'scan_again' }, { label: 'Search by name', action: 'search' }])
    // reading the label with the camera is not built
    expect(JSON.stringify(s.panel)).not.toMatch(/Photograph/)
  })

  it('offline: "No connection, and this code isn\'t on your phone yet." with Try again and Search by name', () => {
    const s = scanNext({ status: 'offline', barcode: '5449000000996', message: 'No network' }, on)
    expect(s).toMatchObject({ kind: 'panel', panel: { kind: 'offline', title: "No connection, and this code isn't on your phone yet.", slab: { figure: 'Type the numbers in' } } })
    if (s.kind === 'panel') expect(s.panel.rows.map((r) => r.action)).toEqual(['retry', 'search'])
  })

  it('lookups off: the offline panel says so, and offers no Try again that could not work', () => {
    const s = scanNext({ status: 'offline', barcode: '5449000000996', message: 'No network' }, { lookupsOn: false })
    expect(s).toMatchObject({ kind: 'panel', panel: { kind: 'lookups_off', body: 'Online lookups are off (You).' } })
    if (s.kind === 'panel') expect(s.panel.rows.map((r) => r.action)).toEqual(['scan_again', 'search'])
  })

  it('error: one line with the message and Try again', () => {
    const s = scanNext({ status: 'error', barcode: '5449000000996', message: 'Open Food Facts asks apps to slow down.' }, on)
    expect(s).toMatchObject({ kind: 'panel', panel: { kind: 'error', title: 'Open Food Facts asks apps to slow down.' } })
    if (s.kind === 'panel') expect(s.panel.rows[0]).toEqual({ label: 'Try again', action: 'retry' })
  })

  it('invalid codes keep scanning', () => {
    expect(scanNext({ status: 'invalid', barcode: '123' }, on)).toEqual({ kind: 'keep_scanning' })
  })
})

describe('typed numbers use the same path as scanned codes', () => {
  it('cleans and groups the number, and enables the lookup from 8 digits', () => {
    expect(typedCode(' 7612345 678901x ')).toBe('7612345 678901')
    expect(groupCode('7612345678901')).toBe('7 612345 678901')
    expect(groupCode('036000291452')).toBe('0 36000 29145 2')
    expect(groupCode('96385074')).toBe('9638 5074')
    expect(canLookUp('1234567')).toBe(false)
    expect(canLookUp('7612345 678901')).toBe(true)
  })

  it('resolveScan: a typed code and a scanned code give the same answer, own foods win, the camera label is not involved', async () => {
    const { repos } = await setup()
    const mine = await repos.foods.create({ ...drafts.bar, barcode: '3017620422003', name: 'My spread' })
    await repos.entries.logFood({ date: '2025-06-10', slot: 'breakfast', food: mine, quantity: 2 })
    const fake = client({ product: nutella() })
    const scanned = await resolveScan(repos, fake.c, '3017620422003', true)
    const typed = await resolveScan(repos, fake.c, typedCode('3017 6204 22003'), true)
    expect(scanned).toMatchObject({ kind: 'portion', code: '3017620422003', food: { id: mine.id } })
    expect(typed).toMatchObject({ kind: 'portion', code: '3017620422003', food: { id: mine.id } })
    expect(scanned).toMatchObject({ last: { quantity: 2 } }) // logged before: the last amount is the prefill
    expect(fake.calls).toEqual([]) // an own food never needs the network
  })

  it('resolveScan: a new code is asked for once, then works offline from the cache', async () => {
    const { repos } = await setup()
    const online = client({ product: nutella() })
    expect(await resolveScan(repos, online.c, '3017620422003', true)).toMatchObject({ kind: 'portion', draft: { source: 'off' } })
    expect(online.calls).toEqual(['3017620422003'])
    expect(await resolveScan(repos, null, '3017620422003', true)).toMatchObject({ kind: 'portion', draft: { source: 'off' } })
  })

  it('resolveScan: not found, offline, lookups off and invalid', async () => {
    const { repos } = await setup()
    const nothing = client({})
    expect(await resolveScan(repos, nothing.c, '5449000000996', true)).toMatchObject({ kind: 'panel', panel: { kind: 'not_found' } })
    const down = client({ fail: new OffError('network', 'down') })
    expect(await resolveScan(repos, down.c, '4006381333931', true)).toMatchObject({ kind: 'panel', panel: { kind: 'offline' } })
    const never = client({ product: nutella() })
    expect(await resolveScan(repos, null, '3017620422003', false)).toMatchObject({ kind: 'panel', panel: { kind: 'lookups_off' } })
    expect(never.calls).toEqual([])
    expect(await resolveScan(repos, nothing.c, '1234', true)).toEqual({ kind: 'keep_scanning' })
  })
})
