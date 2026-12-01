// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { View } from 'react-native'
import { Figure, Label, useTheme } from '@goose/ui-native'

export interface MacroFigure {
  grams: number
  /** The day's target in grams, or null with no target (no bar). */
  target: number | null
  /** Some entries lacked this macro: "≥" before the figure. */
  atLeast?: boolean
}

export interface MacroRowProps {
  protein: MacroFigure
  carbs: MacroFigure
  fat: MacroFigure
}

/**
 * Today: three cells `91 / 150 G` (28 figure, the target as a unit-size suffix), label PROTEIN / CARBS / FAT, a thin bar
 * under each: Nibbl green up to 100 %, ink past it.
 * Over target is not wrong, so the bar goes to ink, never red.
 */
export function MacroRow({ protein, carbs, fat }: MacroRowProps) {
  const { palette, accent } = useTheme()
  const cells: [string, MacroFigure][] = [['Protein', protein], ['Carbs', carbs], ['Fat', fat]]
  return (
    <View style={{ flexDirection: 'row', borderTopWidth: 1, borderBottomWidth: 1, borderColor: palette.hair }}>
      {cells.map(([label, m], i) => {
        const ratio = m.target ? m.grams / m.target : null
        return (
          <View
            key={label}
            style={{ flex: 1, minWidth: 0, paddingVertical: 12, paddingLeft: i ? 14 : 0, paddingRight: i < 2 ? 2 : 0, borderLeftWidth: i ? 1 : 0, borderLeftColor: palette.hair }}
            accessible
            accessibilityLabel={`${label} ${m.atLeast ? 'at least ' : ''}${Math.round(m.grams)}${m.target ? ` of ${Math.round(m.target)}` : ''} grams`}
          >
            <Figure size="list" weight="medium" value={`${m.atLeast ? '≥ ' : ''}${Math.round(m.grams)}`} unit={m.target ? `/ ${Math.round(m.target)} G` : 'G'} />
            <Label tone="ink2" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ marginTop: 6 }}>{label}</Label>
            {ratio !== null ? (
              <View style={{ height: 2, backgroundColor: palette.hair, marginTop: 8 }}>
                <View style={{ height: 2, width: `${Math.round(Math.min(1, Math.max(0, ratio)) * 100)}%`, backgroundColor: ratio > 1 ? palette.ink : accent }} />
              </View>
            ) : null}
          </View>
        )
      })}
    </View>
  )
}
