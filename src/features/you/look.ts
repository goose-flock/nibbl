// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/** The "Look" setting: true black by default, paper (the light look), or whatever the phone is set to. Stored on this phone only. */
export type Look = 'black' | 'paper' | 'phone'

export const LOOKS: readonly { value: Look; label: string }[] = [
  { value: 'black', label: 'Black' },
  { value: 'paper', label: 'Paper' },
  { value: 'phone', label: 'Like phone' },
]

export const DEFAULT_LOOK: Look = 'black'

/** A stored value as a Look; anything unknown (or nothing stored yet) is Black. */
export function lookOf(v: unknown): Look {
  return v === 'paper' || v === 'phone' || v === 'black' ? v : DEFAULT_LOOK
}

/** The colour scheme the app forces for a Look; null lets the phone decide. */
export function schemeOf(look: Look): 'dark' | 'light' | null {
  return look === 'black' ? 'dark' : look === 'paper' ? 'light' : null
}
