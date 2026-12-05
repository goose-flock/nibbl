// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { LOOKS, lookOf, schemeOf } from '../look'

describe('Look', () => {
  it('is Black unless the person chose otherwise, and forces dark, light or nothing', () => {
    expect(lookOf(null)).toBe('black')
    expect(lookOf('nonsense')).toBe('black')
    expect(lookOf('paper')).toBe('paper')
    expect(lookOf('phone')).toBe('phone')
    expect(LOOKS.map((l) => l.label)).toEqual(['Black', 'Paper', 'Like phone'])
    expect([schemeOf('black'), schemeOf('paper'), schemeOf('phone')]).toEqual(['dark', 'light', null])
  })
})
