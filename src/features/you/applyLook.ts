// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { Appearance } from 'react-native'
import { schemeOf, type Look } from './look'

/** Forces the app's colour scheme (every screen and the ground behind them read it); `phone` hands it back to the phone. */
export function applyLook(look: Look): void {
  Appearance.setColorScheme(schemeOf(look) ?? 'unspecified')
}
