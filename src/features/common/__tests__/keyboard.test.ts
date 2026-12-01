// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { keyboardOverlap } from '../keyboard'

describe('keyboardOverlap', () => {
  it('lifts by the part of the screen the keyboard covers, never by a negative amount', () => {
    expect(keyboardOverlap(1000, 700)).toBe(300)
    expect(keyboardOverlap(700, 700)).toBe(0)
    expect(keyboardOverlap(650, 700)).toBe(0) // the window already resized: nothing more to do
  })
})
