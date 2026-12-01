// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/** Web twin of files.ts: a Blob download for export and the browser's file reader for import. No native module. */
import * as DocumentPicker from 'expo-document-picker'

export async function pickText(): Promise<{ name: string; text: string } | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: ['text/csv', 'application/json', 'text/plain', '*/*'], multiple: false })
  if (res.canceled || !res.assets?.[0]) return null
  const asset = res.assets[0]
  const file = (asset as { file?: Blob }).file
  const text = file ? await file.text() : await (await fetch(asset.uri)).text()
  return { name: asset.name, text }
}

export async function shareText(name: string, text: string, mime: string): Promise<boolean> {
  const url = URL.createObjectURL(new Blob([text], { type: mime }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return true
}
