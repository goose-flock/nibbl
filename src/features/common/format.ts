// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/** Small, pure formatters shared by Today, Add and Portion. No React, no repositories. */
import { SLOTS, type Slot } from '../../domain/types'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** 1248 -> "1,248", 1282.4 -> "1,282". Whole numbers; the sign is the caller's business. */
export function thousands(n: number): string {
  return String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** Grams or any figure with at most one decimal and no trailing ".0". */
export function oneDecimal(n: number): string {
  const r = Math.round(n * 10) / 10
  return Number.isInteger(r) ? String(r) : r.toFixed(1)
}

/** "FRI 20 NOV" style date (the Label component upper-cases it). `date` is a local `YYYY-MM-DD`. */
export function dayLabel(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  return `${WEEKDAYS[dt.getDay()]} ${dt.getDate()} ${MONTHS[dt.getMonth()]}`
}

/** "08:05" from epoch ms, local time. */
export function clockText(ms: number): string {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export const slotName = (s: Slot): string => s.charAt(0).toUpperCase() + s.slice(1)

/** A route param as one of the four slots, or the fallback. */
export function slotOr(v: string | undefined, fallback: Slot): Slot {
  return SLOTS.find((s) => s === v) ?? fallback
}

/** "A", "A and B", "A, B and C". */
export function joinWords(list: string[]): string {
  if (list.length <= 1) return list.join('')
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`
}

/** "Easy run" -> "Easy run"; first letter upper-case, the rest untouched. */
export const capitalise = (s: string): string => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)

/** "12 Nov" from epoch ms, local time. */
export function shortDate(ms: number): string {
  const d = new Date(ms)
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`
}

/** "A", "A or B", "A, B or C". */
export function joinOr(list: string[]): string {
  if (list.length <= 1) return list.join('')
  return `${list.slice(0, -1).join(', ')} or ${list[list.length - 1]}`
}
