import type { Project } from '../model'
import {
  backupLegacyProject,
  getMedia,
  getProjectHandle,
  listOriginals,
  putStoredProject,
  saveMedia,
  saveOriginal,
  saveProjectHandle,
  type StoredProject,
} from '../store/db'
import { packArchive } from './archive'
import { openArchiveBytes } from './open'
import { saveProjectFile } from './save'

interface PermissionableHandle extends FileSystemFileHandle {
  queryPermission?: (descriptor: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>
  requestPermission?: (descriptor: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>
}

export type ReloadProjectOutcome =
  | { kind: 'reloaded'; saved: StoredProject; migrated: boolean }
  | { kind: 'no-handle' }
  | { kind: 'newer' }
  | { kind: 'unreadable' }

export async function hasProjectHandle(projectId: string): Promise<boolean> {
  const handle = await getProjectHandle(projectId)
  return handle !== null
}

export async function writeOpenProject(project: Project): Promise<'saved' | 'aborted'> {
  const media = []
  for (const [hash, ref] of Object.entries(project.media)) {
    const stored = await getMedia(hash)
    if (!stored) continue
    media.push({ hash, name: ref.name, bytes: new Uint8Array(stored.data) })
  }
  const originals = (await listOriginals(project.id)).map((item) => ({
    name: item.name,
    bytes: new Uint8Array(item.data),
  }))
  const bytes = packArchive({ project, media, originals })
  const handle = await getProjectHandle(project.id)
  const next = await saveProjectFile(bytes, project.title, handle)
  if (next === undefined) return 'aborted'
  if (next) {
    try {
      await saveProjectHandle(project.id, next)
    } catch {
      // The file is already written. The next save can ask for a location again.
    }
  }
  return 'saved'
}

export async function readOpenProjectFromHandle(projectId: string): Promise<ReloadProjectOutcome> {
  const handle = (await getProjectHandle(projectId)) as PermissionableHandle | null
  if (!handle) return { kind: 'no-handle' }

  try {
    if (typeof handle.queryPermission === 'function') {
      const state = await handle.queryPermission({ mode: 'read' })
      if (state !== 'granted') {
        if (typeof handle.requestPermission !== 'function') return { kind: 'unreadable' }
        const requested = await handle.requestPermission({ mode: 'read' })
        if (requested !== 'granted') return { kind: 'unreadable' }
      }
    }
    const file = await handle.getFile()
    const bytes = new Uint8Array(await file.arrayBuffer())
    const opened = openArchiveBytes(bytes)
    if (opened.kind === 'newer') return { kind: 'newer' }
    if (opened.kind === 'rejected') return { kind: 'unreadable' }

    if (opened.migrated && opened.legacy !== undefined) {
      await backupLegacyProject(opened.project.id, opened.legacy, opened.project)
    }
    for (const item of opened.media) {
      await saveMedia(item.hash, {
        mime: item.mime,
        name: item.name,
        data: bytesToArrayBuffer(item.bytes),
      })
    }
    for (const item of opened.originals) {
      await saveOriginal(opened.project.id, item.name, bytesToArrayBuffer(item.bytes))
    }

    const saved = await putStoredProject(opened.project)
    if (opened.project.id !== projectId) {
      try {
        await saveProjectHandle(opened.project.id, handle)
      } catch {
        // Reloaded successfully; keeping the project on device even if handle copy fails.
      }
    }
    return { kind: 'reloaded', saved, migrated: opened.migrated }
  } catch {
    return { kind: 'unreadable' }
  }
}

function bytesToArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(copy).set(bytes)
  return copy
}
