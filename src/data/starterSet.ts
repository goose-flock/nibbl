// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * The bundled starter foods as one set. The two licence files are imported as JSON by Metro and joined here, so the
 * boot code and the Reset action seed the same thing. See src/data/off/starter.ts and assets/foods/SOURCES.md.
 */
import offJson from '../../assets/foods/starter-off.json'
import usdaJson from '../../assets/foods/starter-usda.json'
import { loadStarter, type StarterFile } from './off/starter'

export const starterSet: StarterFile = loadStarter(offJson as unknown as StarterFile, usdaJson as unknown as StarterFile)
