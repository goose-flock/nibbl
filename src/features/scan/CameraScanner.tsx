// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * The camera, in one seam file (`CameraScanner.web.tsx` is its twin). Full-bleed live view that
 * reads EAN-13, EAN-8, UPC-A and UPC-E and calls `onCode` once per distinct code. The permission is asked on the first
 * mount of this component, which is the first Scan tap, never at launch.
 */
import { useEffect, useRef } from 'react'
import { StyleSheet } from 'react-native'
import { CameraView, useCameraPermissions } from 'expo-camera'
import { SCAN_TYPES } from './model'

export type CameraState = 'asking' | 'ready' | 'denied' | 'unavailable'

export interface CameraScannerProps {
  /** False stops reading (after the first valid code, while a panel is up). */
  active: boolean
  /** True while a panel is up or the number is being typed: the preview is unmounted, so the camera is off (and its indicator with it). */
  paused?: boolean
  torch: boolean
  onCode: (code: string) => void
  onState: (s: CameraState) => void
}

export function CameraScanner({ active, paused = false, torch, onCode, onState }: CameraScannerProps) {
  const [permission, request] = useCameraPermissions()
  const asked = useRef(false)
  const last = useRef<string | null>(null)

  useEffect(() => {
    if (!permission) return
    if (permission.granted) onState('ready')
    else if (!permission.canAskAgain && !asked.current) onState('denied')
    else if (!asked.current) {
      asked.current = true
      onState('asking')
      request().then((r) => onState(r.granted ? 'ready' : 'denied')).catch(() => onState('unavailable'))
    } else if (!permission.granted) onState('denied')
  }, [permission, request, onState])

  useEffect(() => {
    if (active) last.current = null
  }, [active])

  if (!permission?.granted || paused) return null
  return (
    <CameraView
      style={StyleSheet.absoluteFill}
      facing="back"
      enableTorch={torch}
      barcodeScannerSettings={{ barcodeTypes: [...SCAN_TYPES] }}
      onBarcodeScanned={
        active
          ? ({ data }) => {
              if (!data || data === last.current) return
              last.current = data
              onCode(data)
            }
          : undefined
      }
    />
  )
}
