// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { View } from 'react-native'
import { Figure, Label, useTheme } from '@goose/ui-native'
import { thousands } from './format'

export interface MacroCellsProps {
  /** Null shows "—" (unknown is never zero). */
  kcal: number | null
  protein: number | null
  carbs: number | null
  fat: number | null
  /** kcal was computed from incomplete macros: "≥ 184". */
  kcalAtLeast?: boolean
}

const grams = (v: number | null): string => (v === null ? '—' : String(Math.round(v * 10) / 10))

/** Portion: four readout cells (a label never wraps: it shrinks to fit its cell), kcal, protein, carbs, fat (28 figures, G units), between two hairlines. */
export function MacroCells({ kcal, protein, carbs, fat, kcalAtLeast }: MacroCellsProps) {
  const { palette } = useTheme()
  const cells: [string, string, string | undefined][] = [
    ['kcal', kcal === null ? '—' : `${kcalAtLeast ? '≥ ' : ''}${thousands(kcal)}`, undefined],
    ['Protein', grams(protein), protein === null ? undefined : 'G'],
    ['Carbs', grams(carbs), carbs === null ? undefined : 'G'],
    ['Fat', grams(fat), fat === null ? undefined : 'G'],
  ]
  return (
    <View style={{ flexDirection: 'row', borderTopWidth: 1, borderBottomWidth: 1, borderColor: palette.hair }}>
      {cells.map(([label, v, unit], i) => (
        <View
          key={label}
          accessible
          accessibilityLabel={`${label} ${v}${unit ? ' grams' : ''}`}
          style={{ flex: 1, minWidth: 0, paddingVertical: 12, paddingLeft: i ? 10 : 0, borderLeftWidth: i ? 1 : 0, borderLeftColor: palette.hair }}
        >
          <Figure size="list" weight="medium" value={v} unit={unit} />
          <Label tone="ink2" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ marginTop: 6 }}>{label}</Label>
        </View>
      ))}
    </View>
  )
}
