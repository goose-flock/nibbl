// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { useLocalSearchParams } from 'expo-router'
import { FoodScreen } from '../../features/food/FoodScreen'

// Detail with Edit; starter and generic foods make an own copy.
export default function Screen() {
  const { id } = useLocalSearchParams<'/food/[id]'>()
  return <FoodScreen id={String(id)} />
}
