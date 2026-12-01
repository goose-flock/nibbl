// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { Alert } from 'react-native'

/**
 * Something a tap did failed (a database write, a food that does not validate). Say so in one plain alert rather than
 * fail silently; the message is the repository's own ("Amount must be above zero", "That is more than 100 g ...").
 */
export function handleError(e: unknown): void {
  const message = e instanceof Error ? e.message : String(e)
  console.warn('Nibbl:', message)
  Alert.alert('That did not work', message)
}
