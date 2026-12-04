import { FORMAT_VERSION, validate, type Project } from '../model'
import { migrations } from '../migrations'
import { NewerFormatError, readFormatVersion, runMigrations, type Migration } from '../migrations/run'
import { unpackArchive, type UnpackedOriginal } from './archive'

export interface OpenedMedia {
  hash: string
  mime: string
  name: string
  bytes: Uint8Array
}

export type OpenedArchive =
  | {
      kind: 'opened'
      project: Project
      migrated: boolean
      legacy?: unknown
      media: OpenedMedia[]
      originals: UnpackedOriginal[]
    }
  | { kind: 'newer' }
  | { kind: 'rejected' }

/** Reads zip bytes. A newer format is refused before schema validation. */
export function openArchiveBytes(bytes: Uint8Array, steps: Migration[] = migrations): OpenedArchive {
  try {
    const unpacked = unpackArchive(bytes)
    if (!unpacked) return { kind: 'rejected' }
    const version = readFormatVersion(unpacked.project)
    if (version === null) return { kind: 'rejected' }
    if (version > FORMAT_VERSION) return { kind: 'newer' }
    const result = runMigrations(unpacked.project, steps)
    const project = validate(result.project)
    const media: OpenedMedia[] = []
    for (const [hash, ref] of Object.entries(project.media)) {
      const found = unpacked.media.find((item) => item.hash === hash)
      if (!found) continue
      media.push({ hash, mime: ref.mime, name: ref.name, bytes: found.bytes })
    }
    return {
      kind: 'opened',
      project,
      migrated: result.migrated,
      legacy: result.legacy,
      media,
      originals: unpacked.originals,
    }
  } catch (error) {
    if (error instanceof NewerFormatError) return { kind: 'newer' }
    return { kind: 'rejected' }
  }
}
