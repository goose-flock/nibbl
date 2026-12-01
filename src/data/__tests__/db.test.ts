// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { migrate } from '@goose/data-core'
import { openMemoryDb } from '../testDb'
import { LATEST_VERSION, MIGRATIONS, TABLES } from '../schema'

describe('migrations', () => {
  it('migrates a fresh db to the latest version and is idempotent', async () => {
    const db = await openMemoryDb()
    expect((await db.get<{ user_version: number }>('PRAGMA user_version'))!.user_version).toBe(LATEST_VERSION)
    expect(await migrate(db, MIGRATIONS)).toBe(LATEST_VERSION)
  })

  it('versions are contiguous', () => {
    MIGRATIONS.forEach((m, i) => expect(m.version).toBe(i + 1))
  })

  it('creates exactly the documented tables', async () => {
    const db = await openMemoryDb()
    const tables = (await db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")).map((t) => t.name)
    expect(tables.sort()).toEqual([...TABLES].sort())
    expect(TABLES).toHaveLength(12)
  })

  it('every synced table carries id, updated_at and deleted', async () => {
    const db = await openMemoryDb()
    // local_kv is device-only state (never synced), so it has no deleted column.
    for (const t of TABLES.filter((n) => n !== 'local_kv')) {
      const cols = (await db.all<{ name: string }>(`PRAGMA table_info(${t})`)).map((c) => c.name)
      expect(cols, t).toEqual(expect.arrayContaining(['id', 'updated_at', 'deleted']))
    }
  })

  it('rolls a failed transaction back and joins nested ones', async () => {
    const db = await openMemoryDb()
    await expect(
      db.transaction(async () => {
        await db.run("INSERT INTO setting (id,value,updated_at) VALUES ('a','1',1)")
        await db.transaction(async () => db.run("INSERT INTO setting (id,value,updated_at) VALUES ('b','1',1)"))
        throw new Error('boom')
      }),
    ).rejects.toThrow('boom')
    expect(await db.all('SELECT * FROM setting')).toHaveLength(0)
  })

  it('enforces foreign keys', async () => {
    const db = await openMemoryDb()
    await expect(
      db.run("INSERT INTO meal_entry (id,date,slot,food_id,name,quantity,logged_at,updated_at) VALUES ('e','2025-01-01','lunch','nope','x',1,1,1)"),
    ).rejects.toThrow()
  })
})
