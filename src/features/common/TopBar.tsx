// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { BackIcon, Label, useTheme } from '@goose/ui-native'
import { CrossIcon } from './icons'

export interface TopAction {
  label: string
  onPress: () => void
  /** `← BACK` uses 'back', `× CANCEL` and `× CLOSE` use 'close'; a plain action (`MORE`, `SCAN`) has none. */
  icon?: 'back' | 'close'
  accessibilityLabel?: string
}

function Action({ a }: { a: TopAction }) {
  const { palette } = useTheme()
  return (
    <Pressable
      onPress={a.onPress}
      accessibilityRole="button"
      accessibilityLabel={a.accessibilityLabel ?? a.label}
      hitSlop={{ top: 4, bottom: 4, left: 8, right: 8 }}
      style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 }}
    >
      {a.icon === 'back' ? <BackIcon size={14} color={palette.ink} /> : a.icon === 'close' ? <CrossIcon color={palette.ink} /> : null}
      <Label tone="ink">{a.label}</Label>
    </Pressable>
  )
}

/**
 * The top row of a sub-screen: an action on the left (`← BACK`, `× CANCEL`, `× CLOSE`) and, optionally, one on the
 * right (`MORE`, `SCAN`). 44 px high, so it never looks like a title.
 */
export function TopBar({ left, right, children }: { left: TopAction; right?: TopAction; children?: ReactNode }) {
  return (
    <View style={{ height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <Action a={left} />
      {children}
      {right ? <Action a={right} /> : null}
    </View>
  )
}
