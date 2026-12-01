// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Undo, the 5 s bar under a log. Two parts: a pure holder (`UndoHolder`) that screens use through `useUndo`, and a
 * hand-off for a log made on another screen (Portion logs, then Today shows the bar): `handoffUndo` before leaving,
 * `takeUndo` when the next screen gains focus.
 */
import { useCallback, useRef, useState } from 'react'

export interface UndoItem {
  label: string
  /** Changes with every new item so the bar's 5 s start over. */
  token: number
  undo: () => Promise<void> | void
}

let counter = 0
let pending: UndoItem | null = null

/** Make an item to show now or to hand to the next screen. */
export function makeUndo(label: string, undo: UndoItem['undo']): UndoItem {
  return { label, undo, token: ++counter }
}

/** Leave an Undo for the screen we are about to return to. */
export function handoffUndo(item: UndoItem): void {
  pending = item
}

/** The Undo left by another screen, once. */
export function takeUndo(): UndoItem | null {
  const p = pending
  pending = null
  return p
}

export interface UndoState {
  item: UndoItem | null
  show: (item: UndoItem) => void
  clear: () => void
  /** Run the undo, then clear. */
  run: () => Promise<void>
}

/** The Undo of a screen: one item at a time (a new log replaces the bar and restarts its 5 s). */
export function useUndo(): UndoState {
  const [item, setItem] = useState<UndoItem | null>(null)
  const ref = useRef<UndoItem | null>(null)
  const show = useCallback((i: UndoItem) => {
    ref.current = i
    setItem(i)
  }, [])
  const clear = useCallback(() => {
    ref.current = null
    setItem(null)
  }, [])
  const run = useCallback(async () => {
    const i = ref.current
    ref.current = null
    setItem(null)
    if (i) await i.undo()
  }, [])
  return { item, show, clear, run }
}
