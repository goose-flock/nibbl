// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { SYNC_TABLES } from '../repo/base'
import { exportJson } from '../export'
import { wipeAll } from '../reset'
import { setup } from './helpers'

describe('local_kv', () => {
  it('stores, overwrites, falls back and removes values', async () => {
    const { repos } = await setup()
    expect(await repos.local.get('flock.accepted', [] as string[])).toEqual([])
    await repos.local.set('flock.accepted', ['a'])
    await repos.local.set('flock.accepted', ['a', 'b'])
    expect(await repos.local.get('flock.accepted', [] as string[])).toEqual(['a', 'b'])
    await repos.local.remove('flock.accepted')
    expect(await repos.local.get('flock.accepted', null)).toBeNull()
  })

  it('is not a synced table and not in the export, and a wipe clears it', async () => {
    const { repos, db } = await setup()
    expect(SYNC_TABLES as readonly string[]).not.toContain('local_kv')
    await repos.local.set('flock.pending', [{ x: 1 }])
    expect(JSON.stringify(await exportJson(db))).not.toContain('flock.pending')
    await wipeAll(db)
    expect(await repos.local.get('flock.pending', 'gone')).toBe('gone')
  })
})
