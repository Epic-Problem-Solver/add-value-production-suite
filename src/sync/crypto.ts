export interface EncryptedPayload {
  iv: string
  ct: string
}

const AES_GCM_IV_BYTES = 12
const KEY_BYTES = 32
const ROOM_ID_BYTES = 16

const encoder = new TextEncoder()
const decoder = new TextDecoder()

export function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize)
    binary += String.fromCharCode(...slice)
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

export function fromBase64Url(input: string): Uint8Array {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/')
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4))
  const binary = atob(normalized + pad)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

export function generateRoomKey(): string {
  const bytes = new Uint8Array(KEY_BYTES)
  globalThis.crypto.getRandomValues(bytes)
  return toBase64Url(bytes)
}

export function generateRoomId(): string {
  const bytes = new Uint8Array(ROOM_ID_BYTES)
  globalThis.crypto.getRandomValues(bytes)
  return toBase64Url(bytes)
}

export function isValidRoomKey(keyBase64Url: string): boolean {
  try {
    return fromBase64Url(keyBase64Url).byteLength === KEY_BYTES
  } catch {
    return false
  }
}

export async function importRoomKey(keyBase64Url: string): Promise<CryptoKey> {
  const raw = fromBase64Url(keyBase64Url)
  if (raw.byteLength !== KEY_BYTES) {
    throw new Error('Invalid sync encryption key length.')
  }
  return globalThis.crypto.subtle.importKey('raw', raw as BufferSource, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ])
}

export async function encryptJson(key: CryptoKey, value: unknown): Promise<EncryptedPayload> {
  const iv = new Uint8Array(AES_GCM_IV_BYTES)
  globalThis.crypto.getRandomValues(iv)
  const plaintext = encoder.encode(JSON.stringify(value))
  const encrypted = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    plaintext as BufferSource,
  )
  return {
    iv: toBase64Url(iv),
    ct: toBase64Url(new Uint8Array(encrypted)),
  }
}

export async function decryptJson<T>(key: CryptoKey, payload: EncryptedPayload): Promise<T> {
  const iv = fromBase64Url(payload.iv)
  const ct = fromBase64Url(payload.ct)
  const decrypted = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    ct as BufferSource,
  )
  return JSON.parse(decoder.decode(new Uint8Array(decrypted))) as T
}

export async function encryptBytes(key: CryptoKey, bytes: Uint8Array): Promise<Uint8Array> {
  const iv = new Uint8Array(AES_GCM_IV_BYTES)
  globalThis.crypto.getRandomValues(iv)
  const encrypted = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    bytes as BufferSource,
  )
  const ct = new Uint8Array(encrypted)
  const combined = new Uint8Array(AES_GCM_IV_BYTES + ct.byteLength)
  combined.set(iv, 0)
  combined.set(ct, AES_GCM_IV_BYTES)
  return combined
}

export async function decryptBytes(key: CryptoKey, combined: Uint8Array): Promise<Uint8Array> {
  if (combined.byteLength <= AES_GCM_IV_BYTES) {
    throw new Error('Encrypted media payload is truncated.')
  }
  const iv = combined.subarray(0, AES_GCM_IV_BYTES)
  const ct = combined.subarray(AES_GCM_IV_BYTES)
  const decrypted = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    ct as BufferSource,
  )
  return new Uint8Array(decrypted)
}
