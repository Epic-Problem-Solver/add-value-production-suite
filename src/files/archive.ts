import { strFromU8, strToU8, unzipSync, zipSync, type Unzipped, type Zippable } from 'fflate'
import type { Project } from '../model'
import { stableStringify } from './json'
import { stripWindowsName } from './name'

export interface ArchiveMedia {
  hash: string
  name: string
  bytes: Uint8Array
}

export interface ArchiveOriginal {
  name: string
  bytes: Uint8Array
}

export interface UnpackedMedia {
  hash: string
  ext: string
  bytes: Uint8Array
}

export interface UnpackedOriginal {
  name: string
  bytes: Uint8Array
}

export interface UnpackedArchive {
  projectJson: string
  project: unknown
  fountain: string | null
  media: UnpackedMedia[]
  originals: UnpackedOriginal[]
}

export function mediaExtension(name: string): string {
  const dot = name.lastIndexOf('.')
  const ext = dot >= 0 ? name.slice(dot + 1).toLowerCase() : ''
  return /^[a-z0-9]+$/.test(ext) ? ext : 'bin'
}

export function packArchive(input: {
  project: Project
  media?: ArchiveMedia[]
  originals?: ArchiveOriginal[]
}): Uint8Array {
  const files: Zippable = {
    'project.json': strToU8(stableStringify(input.project)),
  }
  if (input.project.script) files['script.fountain'] = strToU8(input.project.script.fountain)
  const byHash = new Map((input.media ?? []).map((item) => [item.hash, item]))
  for (const [hash, ref] of Object.entries(input.project.media)) {
    const item = byHash.get(hash)
    if (!item || hash.includes('/') || hash.includes('\\')) continue
    files[`media/${hash}.${mediaExtension(ref.name)}`] = item.bytes
  }
  for (const item of input.originals ?? []) {
    const name = fileBaseName(item.name)
    if (!name) continue
    files[`original/${name}`] = item.bytes
  }
  return zipSync(files)
}

export function unpackArchive(bytes: Uint8Array): UnpackedArchive | null {
  let entries: Unzipped
  try {
    entries = unzipSync(bytes)
  } catch {
    return null
  }
  const projectBytes = entries['project.json']
  if (!projectBytes) return null
  const projectJson = strFromU8(projectBytes)
  let project: unknown
  try {
    project = JSON.parse(projectJson) as unknown
  } catch {
    return null
  }
  const fountainBytes = entries['script.fountain']
  const media: UnpackedMedia[] = []
  const originals: UnpackedOriginal[] = []
  for (const [path, data] of Object.entries(entries)) {
    if (path.startsWith('media/')) {
      const file = path.slice('media/'.length)
      if (!file || file.includes('/')) continue
      const dot = file.lastIndexOf('.')
      media.push({
        hash: dot > 0 ? file.slice(0, dot) : file,
        ext: dot > 0 ? file.slice(dot + 1) : '',
        bytes: data,
      })
    } else if (path.startsWith('original/')) {
      const name = path.slice('original/'.length)
      if (!name || name.includes('/')) continue
      originals.push({ name, bytes: data })
    }
  }
  return {
    projectJson,
    project,
    fountain: fountainBytes ? strFromU8(fountainBytes) : null,
    media,
    originals,
  }
}

function fileBaseName(name: string): string | null {
  const base = stripWindowsName(name.split(/[/\\]/).pop() ?? '')
  if (!base || base === '.' || base === '..') return null
  return base
}
