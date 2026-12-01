// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/** Local calendar dates as YYYY-MM-DD strings (a food diary day is a local day, never a UTC day). */

export const pad2 = (n: number): string => String(n).padStart(2, '0')

export function dateToString(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

export function dayOf(ms: number): string {
  return dateToString(new Date(ms))
}

export function isDateString(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const [y, m, d] = s.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d
}

/** Local midnight of a YYYY-MM-DD date. */
export function startOfDay(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d).getTime()
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number)
  return dateToString(new Date(y, m - 1, d + n))
}

/** Inclusive list of dates from..to. */
export function dateRange(from: string, to: string): string[] {
  const out: string[] = []
  for (let d = from; d <= to && out.length < 4000; d = addDays(d, 1)) out.push(d)
  return out
}
