import type { MediaRef } from '../model'
import { saveMedia } from '../store/db'

export interface StoredImageResult {
  hash: string
  media: MediaRef
}

/** Hash and persist an uploaded binary file (image or audio) in IndexedDB media store. */
export async function storeMediaFile(file: File, fallbackName = 'media.bin'): Promise<StoredImageResult> {
  const data = await file.arrayBuffer()
  const copy = new Uint8Array(data).slice()
  const digest = await crypto.subtle.digest('SHA-256', copy)
  const hash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  const mime = file.type || 'application/octet-stream'
  const name = file.name || fallbackName
  await saveMedia(hash, { mime, name, data })
  return { hash, media: { mime, bytes: data.byteLength, name } }
}

/** Hash and persist an uploaded image file in IndexedDB media store. */
export async function storeImageFile(file: File): Promise<StoredImageResult> {
  return storeMediaFile(file, 'image.png')
}
