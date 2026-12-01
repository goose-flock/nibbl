// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { FLOCK_PACKAGES } from '@goose/flock-events'
import type { KnownCerts } from '@goose/flock-link/inbox'

/**
 * Signing certificates Nibbl trusts without asking, per sending package (SHA-256, lowercase hex). Play certificates only,
 * never the public debug certificate. Empty until the apps are on Play: until then every sender is asked about once.
 */
export const KNOWN_CERTS: KnownCerts = {
  [FLOCK_PACKAGES.repr]: [],
  [FLOCK_PACKAGES.runr]: [],
  [FLOCK_PACKAGES.recpy]: [],
}
