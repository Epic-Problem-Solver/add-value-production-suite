import { strFromU8, strToU8, unzipSync, zipSync, type Unzipped, type Zippable } from 'fflate'
import { packArchive, type ArchiveMedia, type ArchiveOriginal } from './archive'
import { stableStringify } from './json'
import { projectFileName } from './name'
import type { Project } from '../model'

export const LIBRARY_KIND = 'avps-library'
export const LIBRARY_VERSION = 1

export interface LibraryProjectFiles {
  project: Project
  media?: ArchiveMedia[]
  originals?: ArchiveOriginal[]
}

export interface LibraryManifestProject {
  id: string
  title: string
  file: string
}

export interface LibraryManifest {
  kind: typeof LIBRARY_KIND
  version: number
  exportedAt: string
  projects: LibraryManifestProject[]
}

export type UnpackedLibrary =
  | { kind: 'library'; archives: Uint8Array[] }
  | { kind: 'newer' }
  | { kind: 'rejected' }

export function libraryFileName(): string {
  return 'Production Suite projects.zip'
}

export function packLibraryArchive(
  items: readonly LibraryProjectFiles[],
  exportedAt = new Date().toISOString(),
): Uint8Array {
  const files: Zippable = {}
  const used = new Set<string>()
  const projects: LibraryManifestProject[] = []
  for (const item of items) {
    const file = uniqueLibraryPath(item.project.title, used)
    files[file] = packArchive({
      project: item.project,
      media: item.media,
      originals: item.originals,
    })
    projects.push({ id: item.project.id, title: item.project.title, file })
  }
  const manifest: LibraryManifest = {
    kind: LIBRARY_KIND,
    version: LIBRARY_VERSION,
    exportedAt,
    projects,
  }
  files['library.json'] = strToU8(stableStringify(manifest))
  return zipSync(files)
}

export function unpackLibraryArchive(bytes: Uint8Array): UnpackedLibrary {
  let entries: Unzipped
  try {
    entries = unzipSync(bytes)
  } catch {
    return { kind: 'rejected' }
  }

  const manifestBytes = entries['library.json']
  if (manifestBytes) {
    const manifest = readManifest(manifestBytes)
    if (!manifest) return { kind: 'rejected' }
    if (manifest.version > LIBRARY_VERSION) return { kind: 'newer' }
    const archives: Uint8Array[] = []
    for (const row of manifest.projects) {
      const path = safeZipPath(row.file)
      if (!path) continue
      const data = entries[path]
      if (data) archives.push(data)
    }
    return archives.length > 0 ? { kind: 'library', archives } : { kind: 'rejected' }
  }

  const nested = Object.entries(entries)
    .filter(([path]) => isAvpsEntry(path))
    .map(([, data]) => data)
  if (nested.length > 0) return { kind: 'library', archives: nested }

  if (entries['project.json']) return { kind: 'library', archives: [bytes] }
  return { kind: 'rejected' }
}

function readManifest(bytes: Uint8Array): LibraryManifest | null {
  try {
    const value = JSON.parse(strFromU8(bytes)) as unknown
    if (value === null || typeof value !== 'object') return null
    const record = value as Record<string, unknown>
    if (record.kind !== LIBRARY_KIND) return null
    if (typeof record.version !== 'number' || !Number.isInteger(record.version) || record.version < 1) {
      return null
    }
    if (!Array.isArray(record.projects)) return null
    const projects: LibraryManifestProject[] = []
    for (const item of record.projects) {
      if (item === null || typeof item !== 'object') return null
      const row = item as Record<string, unknown>
      if (typeof row.id !== 'string' || typeof row.title !== 'string' || typeof row.file !== 'string') {
        return null
      }
      projects.push({ id: row.id, title: row.title, file: row.file })
    }
    return {
      kind: LIBRARY_KIND,
      version: record.version,
      exportedAt: typeof record.exportedAt === 'string' ? record.exportedAt : '',
      projects,
    }
  } catch {
    return null
  }
}

function uniqueLibraryPath(title: string, used: Set<string>): string {
  const base = projectFileName(title)
  const stem = base.toLowerCase().endsWith('.avps') ? base.slice(0, -5) : base
  let name = `${stem}.avps`
  let index = 2
  while (used.has(name.toLowerCase())) {
    name = `${stem}-${index}.avps`
    index += 1
  }
  used.add(name.toLowerCase())
  return `projects/${name}`
}

function isAvpsEntry(path: string): boolean {
  const safe = safeZipPath(path)
  return Boolean(safe && safe.toLowerCase().endsWith('.avps'))
}

function safeZipPath(path: string): string | null {
  const normalized = path.replace(/\\/g, '/').replace(/^\/+/, '')
  if (!normalized || normalized.endsWith('/')) return null
  const parts = normalized.split('/')
  if (parts.some((part) => part === '' || part === '.' || part === '..')) return null
  return normalized
}
