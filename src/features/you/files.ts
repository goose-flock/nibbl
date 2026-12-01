// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Native file glue, one seam file (`files.web.ts` is its twin): the picker in, a cache file and the
 * share sheet out. Kept thin; the work is in model.ts and src/data/.
 */
import * as DocumentPicker from 'expo-document-picker'
import { File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'

/** Let the person pick a CSV or JSON file and read it as text. null = cancelled. */
export async function pickText(): Promise<{ name: string; text: string } | null> {
  const res = await DocumentPicker.getDocumentAsync({
    type: ['text/csv', 'text/comma-separated-values', 'application/json', 'text/plain', '*/*'],
    copyToCacheDirectory: true,
    multiple: false,
  })
  if (res.canceled || !res.assets?.[0]) return null
  const asset = res.assets[0]
  return { name: asset.name, text: await new File(asset.uri).text() }
}

/** Write text to the cache and open the share sheet. Returns false when sharing is not available on this device. */
export async function shareText(name: string, text: string, mime: string): Promise<boolean> {
  const file = new File(Paths.cache, name)
  file.create({ overwrite: true })
  file.write(text)
  if (!(await Sharing.isAvailableAsync())) return false
  await Sharing.shareAsync(file.uri, { mimeType: mime, dialogTitle: 'Export from Nibbl' })
  return true
}
