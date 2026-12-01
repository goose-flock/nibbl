// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { Redirect } from 'expo-router'
import DevScreen from '../../features/you/DevScreen'

// Development builds only: reached by the Dev row, or a long press on the version, in You. A release build has no way in
// and sends a direct link back to Today.
export default function Dev() {
  return __DEV__ ? <DevScreen /> : <Redirect href="/" />
}
