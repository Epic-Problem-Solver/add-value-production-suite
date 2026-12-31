import { newId } from '../model'
import { DEFAULT_LOCAL_RELAY_URL, normalizeRelayUrl } from './protocol'

const CLIENT_ID_KEY = 'avps:sync:clientId'
const DISPLAY_NAME_KEY = 'avps:sync:displayName'
const RELAY_URL_KEY = 'avps:sync:relayUrl'
const AUTH_KEY_STORAGE = 'avps:sync:authKey'

export function readSyncClientId(): string {
  try {
    const existing = window.localStorage.getItem(CLIENT_ID_KEY)
    if (existing && existing.trim()) return existing.trim()
    const created = `dev-${newId()}`
    window.localStorage.setItem(CLIENT_ID_KEY, created)
    return created
  } catch {
    return `dev-${newId()}`
  }
}

export function readSyncDisplayName(): string {
  try {
    const value = window.localStorage.getItem(DISPLAY_NAME_KEY)?.trim()
    return value || 'This device'
  } catch {
    return 'This device'
  }
}

export function writeSyncDisplayName(name: string): string {
  const cleaned = name.trim().slice(0, 48) || 'This device'
  try {
    window.localStorage.setItem(DISPLAY_NAME_KEY, cleaned)
  } catch {
    // ignore storage errors in private browsing
  }
  return cleaned
}

export function readSyncRelayUrl(): string {
  try {
    const stored = window.localStorage.getItem(RELAY_URL_KEY)?.trim()
    if (stored) return normalizeRelayUrl(stored)
  } catch {
    // ignore
  }
  const configured = typeof __SYNC_RELAY_URL__ === 'string' ? __SYNC_RELAY_URL__.trim() : ''
  return configured ? normalizeRelayUrl(configured) : DEFAULT_LOCAL_RELAY_URL
}

export function writeSyncRelayUrl(url: string): string {
  const normalized = normalizeRelayUrl(url)
  try {
    window.localStorage.setItem(RELAY_URL_KEY, normalized)
  } catch {
    // ignore
  }
  return normalized
}

export function readSyncAuthKey(): string {
  try {
    return window.localStorage.getItem(AUTH_KEY_STORAGE)?.trim() ?? ''
  } catch {
    return ''
  }
}

export function writeSyncAuthKey(key: string): string {
  const cleaned = key.trim().slice(0, 256)
  try {
    if (cleaned) window.localStorage.setItem(AUTH_KEY_STORAGE, cleaned)
    else window.localStorage.removeItem(AUTH_KEY_STORAGE)
  } catch {
    // ignore
  }
  return cleaned
}
