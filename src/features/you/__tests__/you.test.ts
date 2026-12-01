// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { exportEntriesCsv, exportJson, restoreJson } from '../../../data/export'
import { importAuto, importEntries } from '../../../data/import'
import { drafts, fixture, setup } from '../../../data/__tests__/helpers'
import { clearSent, listSent, recordSent } from '../../data/sentLog'
import {
  SOURCE_LINES, DELETE_PHRASE, EXPORT_OPTIONS, RESTORE_CONFIRM, confirmMatches, exportFile, importPreview, importSummary, isBackupText, restoreLines,
  sentRows, sentTime, targetValues, trainingOn,
} from '../model'

describe('settings rows', () => {
  it('Target and Protein show the figures, or "Not set"', () => {
    expect(targetValues({ kcal: 2350, protein_g: 150, carbs_g: 280, fat_g: 75, water_ml: 2500 })).toEqual({ target: '2,350 kcal', protein: '150 g' })
    expect(targetValues(null)).toEqual({ target: 'Not set', protein: 'Not set' })
  })

  it('"Training adds to target" is on by default, off for the fat-loss goal, and the person\'s own choice wins', () => {
    expect(trainingOn(null, null)).toBe(true)
    expect(trainingOn(null, 'maintain')).toBe(true)
    expect(trainingOn(null, 'fat_loss')).toBe(false)
    expect(trainingOn({ enabled: true }, 'fat_loss')).toBe(true)
    expect(trainingOn({ enabled: false }, 'maintain')).toBe(false)
    expect(trainingOn({}, 'fat_loss')).toBe(false)
  })

  it('the training row is part of the release build; only the Dev row stays development-only', () => {
    const src = readFileSync(join(import.meta.dirname, '..', 'YouScreen.tsx'), 'utf8')
    const row = src.indexOf('label="Training adds to target"')
    expect(row).toBeGreaterThan(0)
    expect(src.slice(Math.max(0, row - 80), row)).not.toContain('__DEV__')
    expect(src).toMatch(/__DEV__ \? <NavRow label="Dev"/)
  })

  it('Sources has the ODbL line, the USDA line, the privacy line and the code line', () => {
    expect(SOURCE_LINES).toContain('Contains information from Open Food Facts, made available under the ODbL (https://opendatacommons.org/licenses/odbl/1-0/). Contents under the DbCL (https://opendatacommons.org/licenses/dbcl/1-0/).')
    expect(SOURCE_LINES).toContain('Starter and generic foods from USDA FoodData Central (public domain). U.S. Department of Agriculture, Agricultural Research Service. FoodData Central, 2026 (Foundation Foods) and 2018 (SR Legacy). fdc.nal.usda.gov.')
    expect(SOURCE_LINES).toContain('The code is public (AGPL): github.com/goose-flock/nibbl')
    expect(SOURCE_LINES.join(' ')).not.toMatch(/paywall|can't be/i)
  })
})

describe('Sent from this phone', () => {
  const NOW = new Date(2025, 10, 20, 15, 12).getTime()
  const at = (d: number, h: number, m: number) => new Date(2025, 10, d, h, m).getTime()

  it('times read as Today, a weekday within the week, or a date', () => {
    expect(sentTime(at(20, 15, 8), NOW)).toBe('Today 15:08')
    expect(sentTime(at(19, 19, 47), NOW)).toBe('Wed 19:47')
    expect(sentTime(at(14, 8, 2), NOW)).toBe('Fri 08:02')
    expect(sentTime(at(13, 8, 2), NOW)).toBe('13 Nov 08:02')
  })

  it('rows keep the order they are given (newest first) with the kind in caps and the value as sent', () => {
    const rows = sentRows([
      { at: at(20, 15, 8), kind: 'search', value: 'bana' },
      { at: at(20, 12, 31), kind: 'barcode', value: '7612345678901' },
      { at: at(19, 19, 47), kind: 'search', value: 'lasagne' },
    ], NOW)
    expect(rows.map((r) => [r.time, r.kind, r.value])).toEqual([
      ['Today 15:08', 'SEARCH', 'bana'], ['Today 12:31', 'BARCODE', '7612345678901'], ['Wed 19:47', 'SEARCH', 'lasagne'],
    ])
    expect(new Set(rows.map((r) => r.key)).size).toBe(3)
    expect(sentRows([], NOW)).toEqual([])
  })

  it('CLEAR empties the list and nothing else', async () => {
    const { repos } = await setup()
    await repos.settings.set('offEnabled', false)
    await recordSent(repos, { at: 1, kind: 'search', value: 'bana' })
    await recordSent(repos, { at: 2, kind: 'barcode', value: '7612345678901' })
    expect((await listSent(repos)).map((s) => s.value)).toEqual(['7612345678901', 'bana'])
    await clearSent(repos)
    expect(await listSent(repos)).toEqual([])
    expect(await repos.settings.get('offEnabled')).toBe(false)
  })
})

describe('Import', () => {
  it('previews each format with its count, date range and warnings, and names the slab', () => {
    const mfp = importPreview(importAuto(fixture('myfitnesspal.csv')))
    expect(mfp.line).toMatch(/^MyFitnessPal · \d+ entr(y|ies) · \d{1,2} [A-Z][a-z]{2}( to \d{1,2} [A-Z][a-z]{2})?/)
    expect(mfp.slab).toMatch(/^Import \d+ entr/)
    const crono = importPreview(importAuto(fixture('cronometer.csv')))
    expect(crono.line.startsWith('Cronometer · ')).toBe(true)
    const none = importPreview(importAuto('foo,bar\n1,2\n'))
    expect(none).toMatchObject({ line: 'Not a file Nibbl can read', slab: null })
    expect(none.warnings.length).toBeGreaterThan(0)
  })

  it('the preview sentence reads like: "MyFitnessPal · 412 entries · 18 Jun to 19 Nov · 3 warnings"', () => {
    const entry = (date: string) => ({ date, slot: 'lunch' as const, name: 'x', quantity: 1, unit: 'serving' as const, nutrients: drafts.bar.nutrients, externalId: date })
    const r = { format: 'myfitnesspal' as const, entries: [entry('2025-11-19'), entry('2025-06-18'), entry('2025-08-01')], warnings: ['a', 'b', 'c'], skipped: 0 }
    expect(importPreview(r)).toMatchObject({ line: 'MyFitnessPal · 3 entries · 18 Jun to 19 Nov · 3 warnings', slab: 'Import 3 entries' })
    expect(importPreview({ ...r, entries: [entry('2025-06-18')], warnings: ['a'] }).line).toBe('MyFitnessPal · 1 entry · 18 Jun · 1 warning')
  })

  it('imports once and says "Added N. M were already here."; importing again adds nothing', async () => {
    const { repos } = await setup()
    const parsed = importAuto(fixture('myfitnesspal.csv'))
    const first = await importEntries(repos, parsed)
    expect(importSummary(first)).toBe(`Added ${first.created}.` + (first.duplicates ? ` ${first.duplicates} ${first.duplicates === 1 ? 'was' : 'were'} already here.` : ''))
    const again = await importEntries(repos, parsed)
    expect(again.created).toBe(0)
    expect(importSummary(again)).toBe(`Added 0. ${again.duplicates} ${again.duplicates === 1 ? 'was' : 'were'} already here.`)
    expect(importSummary({ created: 409, duplicates: 3, foodsCreated: 0, updated: 0, failed: 0, warnings: [] })).toBe('Added 409. 3 were already here.')
    expect(importSummary({ created: 1, duplicates: 1, foodsCreated: 0, updated: 2, failed: 1, warnings: [] })).toBe('Added 1. 1 was already here. 2 updated. 1 could not be imported.')
  })
})

describe('Export and restore', () => {
  it('names the three files and their types', () => {
    expect(EXPORT_OPTIONS.map((o) => o.label)).toEqual(['Diary (CSV)', 'Water (CSV)', 'Full backup (JSON)'])
    expect(exportFile('diary', '2025-11-20')).toEqual({ name: 'nibbl-diary-2025-11-20.csv', mime: 'text/csv' })
    expect(exportFile('backup', '2025-11-20').mime).toBe('application/json')
  })

  it('a backup is recognised by its header; the confirm sentence is fixed; the counts are per table', async () => {
    const { repos, db } = await setup()
    const oats = await repos.foods.create(drafts.oats)
    await repos.entries.logFood({ date: '2025-06-10', slot: 'breakfast', food: oats, quantity: 80 })
    await repos.entries.addWater(250, '2025-06-10')
    const json = await exportJson(db)
    expect(isBackupText(json)).toBe(true)
    expect(isBackupText(exportEntriesCsv(await repos.entries.listRange('2025-06-01', '2025-06-30')))).toBe(false)
    expect(isBackupText('not a file')).toBe(false)
    expect(RESTORE_CONFIRM).toBe('Restoring adds and updates. It never deletes.')

    const other = await setup()
    const counts = await restoreJson(other.db, json)
    const lines = restoreLines(counts)
    expect(lines).toContainEqual({ label: 'Diary entries', count: 1 })
    expect(lines).toContainEqual({ label: 'Foods', count: 1 })
    expect(lines).toContainEqual({ label: 'Water', count: 1 })
    expect(lines.every((l) => l.count > 0)).toBe(true)
    expect((await other.repos.entries.listByDate('2025-06-10')).map((e) => e.name)).toEqual(['Oats'])
    // restoring twice writes no new rows' worth of change, and never deletes
    await other.repos.entries.addWater(500, '2025-06-10')
    await restoreJson(other.db, json)
    expect(await other.repos.entries.waterTotal('2025-06-10')).toBe(750)
  })

  it('Delete everything asks for the word DELETE', () => {
    expect(DELETE_PHRASE).toBe('DELETE')
    expect(confirmMatches('delete')).toBe(true)
    expect(confirmMatches(' DELETE ')).toBe(true)
    expect(confirmMatches('del')).toBe(false)
    expect(confirmMatches('')).toBe(false)
  })
})

describe('the export builder', () => {
  it('says so when there is nothing to export, and builds the files otherwise', async () => {
    const { buildExport } = await import('../exporter')
    const { repos, db } = await setup()
    expect(await buildExport(repos, db, 'diary')).toEqual({ ok: false, empty: 'Nothing to export yet. Log a food first.' })
    expect(await buildExport(repos, db, 'water')).toEqual({ ok: false, empty: 'No water logged yet.' })
    const oats = await repos.foods.create(drafts.oats)
    await repos.entries.logFood({ date: '2025-06-10', slot: 'breakfast', food: oats, quantity: 80 })
    await repos.entries.addWater(250, '2025-06-10')
    const now = new Date(2025, 5, 11, 9).getTime()
    const diary = await buildExport(repos, db, 'diary', now)
    expect(diary).toMatchObject({ ok: true, name: 'nibbl-diary-2025-06-11.csv', mime: 'text/csv' })
    if (diary.ok) expect(diary.text.split('\n')[0]).toMatch(/^date,slot,name/)
    const water = await buildExport(repos, db, 'water', now)
    expect(water).toMatchObject({ ok: true, name: 'nibbl-water-2025-06-11.csv' })
    if (water.ok) expect(water.text).toMatch(/2025-06-10,250,/)
    const backup = await buildExport(repos, db, 'backup', now)
    expect(backup).toMatchObject({ ok: true, name: 'nibbl-backup-2025-06-11.json', mime: 'application/json' })
    if (backup.ok) expect(isBackupText(backup.text)).toBe(true)
  })
})

describe('the Dev helpers', () => {
  const NOW = new Date(2025, 5, 10, 18, 30).getTime()

  it('the samples are valid package events: a Repr session and a runr run each give one adjustment, the Repr copy of the run is a duplicate', async () => {
    const { validateFlockEvent } = await import('@goose/flock-events')
    const { handleFlockEvent } = await import('../../../events')
    const { sampleReprRunViaRunr, sampleRun, sampleSession, tableCounts } = await import('../dev')
    const { repos, db } = await setup(NOW)
    await repos.targets.setBase({ kcal: 2200, protein_g: 130, carbs_g: 250, fat_g: 70, water_ml: 2500 }, '2025-06-01')
    const session = sampleSession(NOW, 1)
    const run = sampleRun(NOW, 2)
    const copy = sampleReprRunViaRunr(run, NOW, 3)
    for (const e of [session, run, copy]) expect(validateFlockEvent(e)).toMatchObject({ ok: true })
    expect(await handleFlockEvent(repos, session, { now: NOW })).toMatchObject({ status: 'applied' })
    expect(await handleFlockEvent(repos, run, { now: NOW })).toMatchObject({ status: 'applied' })
    expect(await handleFlockEvent(repos, copy, { now: NOW })).toEqual({ status: 'duplicate' })
    const adj = await repos.targets.adjustmentsFor('2025-06-10')
    expect(adj.map((a) => a.source as string).sort()).toEqual(['repr', 'runr'])
    const counts = await tableCounts(db)
    expect(counts.find((c) => c.table === 'target_adjustment')?.rows).toBe(2)
    expect(counts.find((c) => c.table === 'event_inbox')?.rows).toBe(3)
    expect(counts.map((c) => c.table)).toContain('off_product')
  })
})
