// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { DEFAULT_LOOK, LOOK_KEY, parseLook, resolveLook, type Look } from '@goose/tokens'

/** The "Look" setting: true black by default, paper (the light look), or whatever the phone is set to. Stored on this phone only. */
// The type, the storage key and the parser are the kit's, shared by every Flock app.
export { DEFAULT_LOOK, LOOK_KEY, parseLook }
export type { Look }

export const LOOKS: readonly { value: Look; label: string }[] = [
  { value: 'black', label: 'Black' },
  { value: 'paper', label: 'Paper' },
  { value: 'phone', label: 'Like phone' },
]

/** Earlier builds kept the Look in the setting row `look`; it is still read when `flock.look` has nothing yet. */
export const LEGACY_LOOK_KEY = 'look'

/** The stored Look: the shared key first, then the earlier row; anything unknown (or nothing stored yet) is Black. */
export async function readLook(settings: { get(key: string): Promise<unknown> }): Promise<Look> {
  const stored = (await settings.get(LOOK_KEY)) ?? (await settings.get(LEGACY_LOOK_KEY))
  return parseLook(stored)
}

/** The colour scheme the app forces for a Look; null lets the phone decide. */
export function schemeOf(look: Look): 'dark' | 'light' | null {
  return look === 'phone' ? null : resolveLook(look, null)
}
