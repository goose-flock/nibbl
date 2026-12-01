// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Keyboard avoidance for Nibbl's screens. With Android edge-to-edge the window does not resize for the keyboard
 * (`adjustResize` does nothing), so a field or a slab near the bottom ends up under it. Two small pieces:
 *
 * - `KeyboardAware` wraps a whole `<Screen>`: it lifts the screen (content and footer slab) by however much the
 *   keyboard actually overlaps it, measured against the screen's own bottom edge, so it never double-counts when a
 *   platform does resize the window.
 * - `KeyboardPad` goes at the end of a `<Sheet>`'s content (a Modal, outside the screen): it grows by the keyboard's
 *   height so the sheet's fields stay above it.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Keyboard, Platform, View, type KeyboardEvent } from 'react-native'
import { keyboardOverlap } from './keyboard'

const SHOW = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow'
const HIDE = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide'

/** The soft keyboard's current height in px (0 while hidden). */
export function useKeyboardHeight(): number {
  const [h, setH] = useState(0)
  useEffect(() => {
    const a = Keyboard.addListener(SHOW, (e: KeyboardEvent) => setH(e.endCoordinates.height))
    const b = Keyboard.addListener(HIDE, () => setH(0))
    return () => {
      a.remove()
      b.remove()
    }
  }, [])
  return h
}

export function KeyboardAware({ children }: { children: ReactNode }) {
  const ref = useRef<{ measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void } | null>(null)
  const [lift, setLift] = useState(0)
  useEffect(() => {
    const show = Keyboard.addListener(SHOW, (e: KeyboardEvent) => {
      const keyboardTop = e.endCoordinates.screenY
      ref.current?.measureInWindow((_x, y, _w, height) => setLift(keyboardOverlap(y + height - lift, keyboardTop)))
    })
    const hide = Keyboard.addListener(HIDE, () => setLift(0))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [lift])
  return (
    <View ref={ref as never} style={{ flex: 1, paddingBottom: lift }}>
      {children}
    </View>
  )
}

export function KeyboardPad() {
  return <View style={{ height: useKeyboardHeight() }} />
}
