// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/** A drain applied something: screens that show targets and meals (Today) reload. Plain pub/sub, no React. */
const listeners = new Set<() => void>()

export function onFlockApplied(cb: () => void): () => void {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}

export function notifyFlockApplied(): void {
  for (const cb of [...listeners]) {
    try { cb() } catch { /* one screen failing must not stop the others */ }
  }
}
