// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * You, Import, Export and Dev, pure logic: the rows' words, the sent list's times, the import preview and
 * summary sentences, the restore counts, the file names. No React Native, so vitest runs it.
 */
import type { ImportFormat, ImportResult, ImportSummary } from '../../data/import'
import type { Target } from '../../domain/types'
import type { Goal } from '../../domain/estimate'
import { defaultTrainingAdjust } from '../../events'
import type { SentItem } from '../data/sentLog'
import { dayLabel } from '../days/model'

export const thousands = (n: number): string => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')

/** "2,350 kcal" and "150 g", or "Not set" with no target. */
export function targetValues(base: Target | null): { target: string; protein: string } {
  return base ? { target: `${thousands(base.kcal)} kcal`, protein: `${thousands(base.protein_g)} g` } : { target: 'Not set', protein: 'Not set' }
}

/**
 * "Training adds to target": what the person chose, else the default (on, except off for the fat-loss goal).
 */
export function trainingOn(stored: { enabled?: boolean } | null | undefined, goal: Goal | null): boolean {
  return typeof stored?.enabled === 'boolean' ? stored.enabled : defaultTrainingAdjust(goal).enabled
}

const pad2 = (n: number): string => String(n).padStart(2, '0')
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const dateOf = (ms: number): string => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

/** "Today 15:08", "Wed 19:47" (within the last six days), "12 Nov 19:47" (older). */
export function sentTime(at: number, now: number): string {
  const d = new Date(at)
  const clock = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
  const days = Math.round((new Date(dateOf(now)).getTime() - new Date(dateOf(at)).getTime()) / 86_400_000)
  if (days <= 0) return `Today ${clock}`
  if (days < 7) return `${dayLabel(dateOf(at)).split(' ')[0]} ${clock}`
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${clock}`
}

export interface SentRow { key: string; time: string; kind: 'SEARCH' | 'BARCODE'; value: string }

/** The list under "Sent from this phone": newest first, as `listSent` gives it. */
export function sentRows(items: SentItem[], now: number): SentRow[] {
  return items.map((i, n) => ({ key: `${i.at}-${n}`, time: sentTime(i.at, now), kind: i.kind === 'barcode' ? 'BARCODE' : 'SEARCH', value: i.value }))
}

export const SENT_INTRO = 'Your meals and target stay on this phone. Nibbl sends only what is listed here.'
export const SENT_FOOTER = 'Last 100 requests, kept on this phone only.'
export const SENT_EMPTY = 'Nothing sent yet.'

// ── Import ─────────────────────────────────────────────────────────────────

const FORMAT_NAME: Record<ImportFormat, string> = { myfitnesspal: 'MyFitnessPal', cronometer: 'Cronometer', nibbl: 'Nibbl', unknown: 'Not recognised' }
const plural = (n: number, one: string, many: string): string => `${thousands(n)} ${n === 1 ? one : many}`
const shortDate = (date: string): string => {
  const [, m, d] = date.split('-').map(Number)
  return `${d} ${MONTHS[m - 1]}`
}

export interface ImportPreview {
  /** "MyFitnessPal · 412 entries · 18 Jun to 19 Nov · 3 warnings" */
  line: string
  /** The slab figure, "Import 412 entries"; null when there is nothing to import. */
  slab: string | null
  warnings: string[]
}

export function importPreview(r: ImportResult): ImportPreview {
  const n = r.entries.length
  if (r.format === 'unknown' || n === 0) {
    const line = r.format === 'unknown' ? 'Not a file Nibbl can read' : `${FORMAT_NAME[r.format]} · no entries found`
    return { line, slab: null, warnings: r.warnings.slice(0, 5) }
  }
  const dates = r.entries.map((e) => e.date).sort()
  const range = dates[0] === dates[dates.length - 1] ? shortDate(dates[0]) : `${shortDate(dates[0])} to ${shortDate(dates[dates.length - 1])}`
  const parts = [FORMAT_NAME[r.format], plural(n, 'entry', 'entries'), range]
  if (r.warnings.length) parts.push(plural(r.warnings.length, 'warning', 'warnings'))
  return { line: parts.join(' · '), slab: `Import ${plural(n, 'entry', 'entries')}`, warnings: r.warnings.slice(0, 5) }
}

/** "Added 409. 3 were already here." Re-importing adds nothing. */
export function importSummary(s: ImportSummary): string {
  const parts = [`Added ${thousands(s.created)}.`]
  if (s.duplicates) parts.push(`${thousands(s.duplicates)} ${s.duplicates === 1 ? 'was' : 'were'} already here.`)
  if (s.updated) parts.push(`${thousands(s.updated)} updated.`)
  if (s.failed) parts.push(`${thousands(s.failed)} could not be imported.`)
  return parts.join(' ')
}

// ── Restore ────────────────────────────────────────────────────────────────

export const RESTORE_CONFIRM = 'Restoring adds and updates. It never deletes.'

const TABLE_NAMES: Record<string, string> = {
  food: 'Foods', meal_entry: 'Diary entries', water_entry: 'Water', target: 'Targets', target_adjustment: 'Training adjustments',
  saved_meal: 'Saved meals', saved_meal_item: 'Saved meal items', scan_event: 'Scans', setting: 'Settings',
}

/** True when the text is a Nibbl JSON backup (so the picker's file goes to Restore, not to the CSV import). */
export function isBackupText(text: string): boolean {
  const head = text.trimStart().slice(0, 400)
  return head.startsWith('{') && /"format"\s*:\s*"nibbl-export"/.test(head)
}

/** A per-table count: "Diary entries 412". Tables that wrote nothing are left out. */
export function restoreLines(counts: Record<string, number>): { label: string; count: number }[] {
  return Object.entries(counts)
    .filter(([, n]) => n > 0)
    .map(([t, count]) => ({ label: TABLE_NAMES[t] ?? t, count }))
}

// ── Export ─────────────────────────────────────────────────────────────────

export type ExportKind = 'diary' | 'water' | 'backup'
export const EXPORT_OPTIONS: readonly { kind: ExportKind; label: string; sub: string }[] = [
  { kind: 'diary', label: 'Diary (CSV)', sub: 'Every entry, to open in a spreadsheet or bring back into Nibbl.' },
  { kind: 'water', label: 'Water (CSV)', sub: 'Every glass.' },
  { kind: 'backup', label: 'Full backup (JSON)', sub: 'Everything on this phone, to restore later.' },
]

export function exportFile(kind: ExportKind, date: string): { name: string; mime: string } {
  switch (kind) {
    case 'diary': return { name: `nibbl-diary-${date}.csv`, mime: 'text/csv' }
    case 'water': return { name: `nibbl-water-${date}.csv`, mime: 'text/csv' }
    case 'backup': return { name: `nibbl-backup-${date}.json`, mime: 'application/json' }
  }
}

// ── Delete everything ─────────────────────────────────────────────────────

export const DELETE_PHRASE = 'DELETE'
export const confirmMatches = (typed: string): boolean => typed.trim().toUpperCase() === DELETE_PHRASE

// ── Sources ────────────────────────────────────────────────────────────────
// The About block itself (name, version, the flock, legal links) is FlockAbout from @goose/ui-native; these lines are
// Nibbl's own: the data attribution the ODbL requires (Open Food Facts), the USDA credit, and what leaves the phone.

export const SOURCE_LINES: readonly string[] = [
  'Contains information from Open Food Facts, made available under the ODbL (https://opendatacommons.org/licenses/odbl/1-0/). Contents under the DbCL (https://opendatacommons.org/licenses/dbcl/1-0/).',
  'Starter and generic foods from USDA FoodData Central (public domain). U.S. Department of Agriculture, Agricultural Research Service. FoodData Central, 2026 (Foundation Foods) and 2018 (SR Legacy). fdc.nal.usda.gov.',
  'Nibbl sends a barcode or a search word to Open Food Facts and nothing else. Everything you log stays on this phone.',
  'The code is public (AGPL): github.com/goose-flock/nibbl',
]
