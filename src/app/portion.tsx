// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { useLocalSearchParams } from 'expo-router'
import { PortionScreen } from '@/features/portion/PortionScreen'
import type { PortionParams } from '@/features/routes'

/** Portion: `?pick=<id>&date&slot` for a new log, `?entry=<id>` to edit one. */
export default function Screen() {
  const p = useLocalSearchParams() as PortionParams
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)
  return <PortionScreen pick={one(p.pick)} entry={one(p.entry)} date={one(p.date)} slot={one(p.slot)} />
}
