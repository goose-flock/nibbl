// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { ChevronRight, Label, useTheme } from '@goose/ui-native'

/** A section header row: the label on the left, an optional action on the right (`TODAY'S FOOD ›`). */
export function SectionHeader({ title, action, onAction, right }: { title: string; action?: string; onAction?: () => void; right?: ReactNode }) {
  const { palette } = useTheme()
  return (
    <View style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <Label tone="ink2" accessibilityRole="header">{title}</Label>
      {action ? (
        <Pressable onPress={onAction} accessibilityRole="button" accessibilityLabel={action} hitSlop={6} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Label tone="ink2">{action}</Label>
          <ChevronRight size={10} color={palette.ink2} />
        </Pressable>
      ) : (
        right ?? null
      )}
    </View>
  )
}

/** A quiet 1 px rule in the second hairline colour. */
export function Hairline({ strong }: { strong?: boolean }) {
  const { palette } = useTheme()
  return <View style={{ height: 1, backgroundColor: strong ? palette.hair : palette.hair2 }} />
}
