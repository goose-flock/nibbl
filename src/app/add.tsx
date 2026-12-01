// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { useLocalSearchParams } from 'expo-router'
import { AddScreen } from '@/features/add/AddScreen'
import type { AddParams } from '@/features/routes'

/** Add: search, then Portion; "+" logs at the prefill amount. */
export default function Screen() {
  const p = useLocalSearchParams() as AddParams
  return <AddScreen date={Array.isArray(p.date) ? p.date[0] : p.date} slot={p.slot} />
}
