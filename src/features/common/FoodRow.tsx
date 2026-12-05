// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { Pressable, View } from 'react-native'
import { Body, Figure, useTheme } from '@goose/ui-native'
import { PlusIcon } from './icons'
import { kcalFigure } from './figures'

export interface FoodRowProps {
  name: string
  /** Second line (15, ink 2): "1 medium, 118 g", "1 cup · ×2 today", "Typical home recipe". */
  line2?: string
  /** Energy of the shown amount; null shows "—". */
  kcal: number | null
  /** Show "≥" before the kcal (the food lacks macros). */
  atLeast?: boolean
  /** The round "+" is filled (just logged, for the Undo window). */
  added?: boolean
  /** "×2 today" suffix of line 2 from the second log of this food today (0 or 1: nothing). */
  todayCount?: number
  /** Tapping the row (not the "+"). */
  onPress?: () => void
  /** Tapping the "+": log the shown amount. Absent: no "+". */
  onAdd?: () => void
  /** Screen reader name of the "+", e.g. "Add Banana". */
  addLabel?: string
}

/**
 * One food: name (17, medium), amount line (15, ink 2), kcal (28, right), a 44 px round "+" (outlined; filled in inverted
 * ink when `added`, for the Undo window), a hairline under the row. Used by Today (Usual now, Common at), Add and Portion's
 * lists.
 */
export function FoodRow({ name, line2, kcal, atLeast, added, todayCount, onPress, onAdd, addLabel }: FoodRowProps) {
  const { palette } = useTheme()
  const second = [line2, todayCount && todayCount > 1 ? `×${todayCount} today` : null].filter(Boolean).join(' · ')
  return (
    <View style={{ minHeight: 62, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: palette.hair2 }}>
      <Pressable
        onPress={onPress}
        disabled={!onPress}
        accessibilityRole={onPress ? 'button' : undefined}
        accessibilityLabel={onPress ? `${name}${second ? `, ${second}` : ''}, ${kcal === null ? 'energy unknown' : `${atLeast ? 'at least ' : ''}${Math.round(kcal)} kcal`}` : undefined}
        style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', paddingVertical: 8, gap: 12 }}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <Body strong numberOfLines={1}>{name}</Body>
          {second ? <Body size="secondary" tone="ink2" numberOfLines={1}>{second}</Body> : null}
        </View>
        <Figure size="list" weight="medium" {...kcalFigure(kcal, atLeast)} />
      </Pressable>
      {onAdd ? (
        <Pressable
          onPress={onAdd}
          accessibilityRole="button"
          accessibilityLabel={addLabel ?? `Add ${name}`}
          accessibilityState={{ selected: !!added }}
          style={{
            marginLeft: 12, width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
            borderWidth: 1, borderColor: added ? 'transparent' : palette.hair, backgroundColor: added ? palette.invBg : 'transparent',
          }}
        >
          <PlusIcon color={added ? palette.invFg : palette.ink} />
        </Pressable>
      ) : null}
    </View>
  )
}
