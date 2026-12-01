// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/** Web twin of CameraScanner.tsx: no camera, so the screen shows "Scanning works on Android." and the typed number. */
import { useEffect } from 'react'
import type { CameraScannerProps } from './CameraScanner'

export function CameraScanner({ onState }: CameraScannerProps) {
  useEffect(() => {
    onState('unavailable')
  }, [onState])
  return null
}
export type { CameraState, CameraScannerProps } from './CameraScanner'
