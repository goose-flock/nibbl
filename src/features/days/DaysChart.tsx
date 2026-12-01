// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { useState } from 'react'
import { View, type LayoutChangeEvent } from 'react-native'
import Svg, { Line, Path, Rect } from 'react-native-svg'
import { Label, useTheme } from '@goose/ui-native'
import { space } from '@goose/tokens'
import { dayLetter, targetSteps, thousands, type DayInput } from './model'

const H = 168
const TOP = 28

/**
 * `09-days`: one neutral bar per day (ink 2: no colour for over or under, no bar for today), the target as a dashed
 * line that steps when a day's target differs, `TARGET 2,350` at its right end, day letters under the bars.
 */
export function DaysChart({ days, max, target }: { days: DayInput[]; max: number; target: number | null }) {
  const { palette } = useTheme()
  const [w, setW] = useState(0)
  const onLayout = (e: LayoutChangeEvent) => setW(Math.round(e.nativeEvent.layout.width))
  const n = days.length
  const slot = w / n
  const barW = Math.min(44, slot * 0.52)
  const scale = (H - TOP) / (max * 1.08)
  const y = (v: number) => H - v * scale
  const steps = targetSteps(days)
  // The line runs from the first day's left edge to the right end, stepping at day boundaries.
  const path = steps
    .map((s, i) => {
      const x0 = s.index * slot
      const x1 = (s.index + 1) * slot
      const prev = steps[i - 1]
      return `${prev && prev.index === s.index - 1 ? `L ${x0} ${y(s.target)}` : `M ${x0} ${y(s.target)}`} L ${x1} ${y(s.target)}`
    })
    .join(' ')
  const latest = steps.at(-1)?.target ?? target
  return (
    <View onLayout={onLayout} style={{ marginTop: space[16] }} accessible accessibilityLabel={`Bars for the last 7 days${target ? `, target ${thousands(target)}` : ''}`}>
      {latest != null && w > 0 ? (
        <View style={{ alignItems: 'flex-end', marginBottom: space[4] }}>
          <Label tone="ink2">{`Target ${thousands(latest)}`}</Label>
        </View>
      ) : null}
      {w > 0 ? (
        <Svg width={w} height={H}>
          <Line x1={0} y1={H} x2={w} y2={H} stroke={palette.hair} strokeWidth={1} />
          {days.map((d, i) =>
            d.kcal == null ? null : (
              <Rect key={d.date} x={i * slot + (slot - barW) / 2} y={y(d.kcal)} width={barW} height={Math.max(1, d.kcal * scale)} fill={palette.ink2} />
            ),
          )}
          {path ? <Path d={path} stroke={palette.ink} strokeWidth={1.5} strokeDasharray="4 4" fill="none" /> : null}
        </Svg>
      ) : (
        <View style={{ height: H }} />
      )}
      <View style={{ flexDirection: 'row', marginTop: space[8] }}>
        {days.map((d) => (
          <View key={d.date} style={{ width: `${100 / n}%`, alignItems: 'center' }}>
            <Label tone="ink3">{dayLetter(d.date)}</Label>
          </View>
        ))}
      </View>
    </View>
  )
}
