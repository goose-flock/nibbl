// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { LEGACY_LOOK_KEY, LOOK_KEY, LOOKS, parseLook, readLook, schemeOf } from '../look'

describe('Look', () => {
  it('is Black unless the person chose otherwise, and forces dark, light or nothing', () => {
    expect(parseLook(null)).toBe('black')
    expect(parseLook('nonsense')).toBe('black')
    expect(parseLook('paper')).toBe('paper')
    expect(parseLook('phone')).toBe('phone')
    expect(LOOKS.map((l) => l.label)).toEqual(['Black', 'Paper', 'Like phone'])
    expect([schemeOf('black'), schemeOf('paper'), schemeOf('phone')]).toEqual(['dark', 'light', null])
  })

  it('reads flock.look, then the earlier look row', async () => {
    const rows: Record<string, unknown> = {}
    const settings = { get: async (k: string) => rows[k] ?? null }
    expect(LOOK_KEY).toBe('flock.look')
    expect(await readLook(settings)).toBe('black')
    rows[LEGACY_LOOK_KEY] = 'paper'
    expect(await readLook(settings)).toBe('paper')
    rows[LOOK_KEY] = 'phone'
    expect(await readLook(settings)).toBe('phone')
  })
})
