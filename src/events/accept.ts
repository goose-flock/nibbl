// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { appOfPackage, type FlockApp } from '@goose/flock-events'

const NAME: Partial<Record<FlockApp, string>> = { repr: 'Repr', runr: 'Runr', recpy: 'Recpy' }
const NOUN: Partial<Record<FlockApp, string>> = { repr: 'sessions', runr: 'runs', recpy: 'meals' }

/** The words of the accept sheet for the app that sent. Repr and Runr send training; Recpy sends meals. */
export function acceptWords(packageName: string): { app: string; title: string; body: string } {
  const key = appOfPackage(packageName)
  const app = (key && NAME[key]) ?? 'app'
  const noun = (key && NOUN[key]) ?? 'events'
  return {
    app,
    title: key === 'recpy' ? `Accept meals from this ${app}?` : `Accept training from this ${app}?`,
    body: `This ${app} was not installed from the Play Store, so Nibbl cannot tell it from another app signed the same way. Accept it once and its ${noun} reach Nibbl on this phone. Nothing leaves your phone.`,
  }
}
