import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { newId, type CastingCandidate, type Contact, type Department, type Project } from '../model'
import { deepEqual } from '../model/equal'
import type { StudioWorkspace } from '../studio/types'
import type { QueuedSyncOp, SyncRoomConfig } from '../sync/protocol'
import { expiredBackupIds } from './backups'

export interface StoredProject {
  project: Project
  savedAt: string
}

export interface StoredBackup {
  id: string
  projectId: string
  savedAt: string
  project?: Project
  legacy?: unknown
}

export interface StoredMedia {
  mime: string
  name: string
  data: ArrayBuffer
}

export interface StoredStudioBackup {
  id: string
  savedAt: string
  workspace: StudioWorkspace
}

interface AvpsDb extends DBSchema {
  projects: { key: string; value: StoredProject }
  contacts: { key: string; value: Contact }
  companyDepartments: { key: string; value: Department }
  talent: { key: string; value: CastingCandidate }
  media: { key: string; value: StoredMedia }
  backups: { key: string; value: StoredBackup; indexes: { 'by-project': string } }
  handles: { key: string; value: FileSystemFileHandle }
  studio: { key: string; value: StudioWorkspace }
  studioBackups: { key: string; value: StoredStudioBackup }
  syncRooms: { key: string; value: SyncRoomConfig }
  syncOutbox: { key: string; value: QueuedSyncOp; indexes: { 'by-project': string } }
}

const DATABASE = 'avps'
const DATABASE_VERSION = 6
const ORIGINAL_PREFIX = 'original:'
const STUDIO_KEY = 'default'
const MAX_STUDIO_BACKUPS = 15

let opening: Promise<IDBPDatabase<AvpsDb>> | null = null

function open(): Promise<IDBPDatabase<AvpsDb>> {
  if (!opening) {
    opening = openDB<AvpsDb>(DATABASE, DATABASE_VERSION, {
      upgrade(database, oldVersion) {
        if (oldVersion < 1) {
          database.createObjectStore('projects', { keyPath: 'project.id' })
          database.createObjectStore('contacts', { keyPath: 'id' })
          database.createObjectStore('media')
          const backups = database.createObjectStore('backups', { keyPath: 'id' })
          backups.createIndex('by-project', 'projectId')
        }
        if (oldVersion < 2) database.createObjectStore('handles')
        if (oldVersion < 3) database.createObjectStore('companyDepartments', { keyPath: 'id' })
        if (oldVersion < 4) database.createObjectStore('talent', { keyPath: 'id' })
        if (oldVersion < 5) {
          database.createObjectStore('studio')
          database.createObjectStore('studioBackups', { keyPath: 'id' })
        }
        if (oldVersion < 6) {
          database.createObjectStore('syncRooms', { keyPath: 'projectId' })
          const outbox = database.createObjectStore('syncOutbox', { keyPath: 'opId' })
          outbox.createIndex('by-project', 'projectId')
        }
      },
    })
  }
  return opening
}

export function sortStoredProjects(rows: readonly StoredProject[]): StoredProject[] {
  return [...rows].sort((a, b) => b.savedAt.localeCompare(a.savedAt) || a.project.id.localeCompare(b.project.id))
}

export async function listStoredProjects(): Promise<StoredProject[]> {
  const database = await open()
  const rows = await database.getAll('projects')
  return sortStoredProjects(rows)
}

export async function putStoredProject(project: Project): Promise<StoredProject> {
  const database = await open()
  const tx = database.transaction(['projects', 'backups'], 'readwrite')
  const projects = tx.objectStore('projects')
  const backups = tx.objectStore('backups')
  const existing = await projects.get(project.id)
  let saved: StoredProject
  if (!existing || !deepEqual(existing.project, project)) {
    if (existing) {
      const backup: StoredBackup = {
        id: newId(),
        projectId: project.id,
        savedAt: existing.savedAt,
        project: existing.project,
      }
      await backups.add(backup)
      const all = await backups.index('by-project').getAll(project.id)
      for (const id of expiredBackupIds(all)) await backups.delete(id)
    }
    saved = { project, savedAt: new Date().toISOString() }
    await projects.put(saved)
  } else {
    saved = existing
  }
  await tx.done
  return saved
}

export async function saveStoredProject(project: Project): Promise<void> {
  await putStoredProject(project)
}

export async function deleteStoredProject(id: string): Promise<void> {
  const database = await open()
  const tx = database.transaction(['projects', 'backups', 'handles', 'media'], 'readwrite')
  const backups = await tx.objectStore('backups').index('by-project').getAll(id)
  for (const backup of backups) await tx.objectStore('backups').delete(backup.id)
  await tx.objectStore('projects').delete(id)
  await tx.objectStore('handles').delete(id)
  const media = tx.objectStore('media')
  const prefix = `${ORIGINAL_PREFIX}${id}:`
  for (const key of await media.getAllKeys()) {
    if (typeof key === 'string' && key.startsWith(prefix)) await media.delete(key)
  }
  await tx.done
}

export async function backupLegacyProject(projectId: string, legacy: unknown, project: Project): Promise<void> {
  const database = await open()
  const tx = database.transaction('backups', 'readwrite')
  const backups = tx.objectStore('backups')
  const backup: StoredBackup = {
    id: newId(),
    projectId,
    savedAt: new Date().toISOString(),
    legacy,
    project,
  }
  await backups.add(backup)
  const all = await backups.index('by-project').getAll(projectId)
  for (const expired of expiredBackupIds(all)) await backups.delete(expired)
  await tx.done
}

export async function getProjectHandle(projectId: string): Promise<FileSystemFileHandle | null> {
  const database = await open()
  return (await database.get('handles', projectId)) ?? null
}

export async function saveProjectHandle(projectId: string, handle: FileSystemFileHandle): Promise<void> {
  const database = await open()
  await database.put('handles', handle, projectId)
}

export async function saveOriginal(projectId: string, name: string, data: ArrayBuffer): Promise<void> {
  const database = await open()
  await database.put('media', { mime: 'application/pdf', name, data }, `${ORIGINAL_PREFIX}${projectId}:${name}`)
}

export async function listOriginals(projectId: string): Promise<{ name: string; data: ArrayBuffer }[]> {
  const database = await open()
  const prefix = `${ORIGINAL_PREFIX}${projectId}:`
  const found: { name: string; data: ArrayBuffer }[] = []
  for (const key of await database.getAllKeys('media')) {
    if (typeof key !== 'string' || !key.startsWith(prefix)) continue
    const row = await database.get('media', key)
    if (row) found.push({ name: key.slice(prefix.length), data: row.data })
  }
  return found
}

export async function replaceProjects(next: Project[]): Promise<StoredProject[]> {
  const current = await listStoredProjects()
  const nextIds = new Set(next.map((project) => project.id))
  for (const row of current) {
    if (!nextIds.has(row.project.id)) await deleteStoredProject(row.project.id)
  }
  for (const project of next) await saveStoredProject(project)
  return listStoredProjects()
}

export async function listContacts(): Promise<Contact[]> {
  const database = await open()
  return database.getAll('contacts')
}

export async function saveContact(contact: Contact): Promise<void> {
  const database = await open()
  await database.put('contacts', contact)
}

export async function deleteContact(id: string): Promise<void> {
  const database = await open()
  await database.delete('contacts', id)
}

export async function listCompanyDepartments(): Promise<Department[]> {
  const database = await open()
  const rows = await database.getAll('companyDepartments')
  return rows.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}

export async function saveCompanyDepartment(department: Department): Promise<void> {
  const database = await open()
  await database.put('companyDepartments', department)
}

export async function deleteCompanyDepartment(id: string): Promise<void> {
  const database = await open()
  await database.delete('companyDepartments', id)
}

export async function listTalent(): Promise<CastingCandidate[]> {
  const database = await open()
  const rows = await database.getAll('talent')
  return rows.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}

export async function saveTalent(candidate: CastingCandidate): Promise<void> {
  const database = await open()
  await database.put('talent', candidate)
}

export async function deleteTalent(id: string): Promise<void> {
  const database = await open()
  await database.delete('talent', id)
}

export async function saveMedia(hash: string, media: StoredMedia): Promise<void> {
  const database = await open()
  await database.put('media', media, hash)
}

export async function getMedia(hash: string): Promise<StoredMedia | undefined> {
  const database = await open()
  return database.get('media', hash)
}

export async function loadStudioWorkspace(): Promise<StudioWorkspace | null> {
  const database = await open()
  return (await database.get('studio', STUDIO_KEY)) ?? null
}

export async function saveStudioWorkspace(workspace: StudioWorkspace): Promise<StudioWorkspace> {
  const database = await open()
  const tx = database.transaction(['studio', 'studioBackups'], 'readwrite')
  const store = tx.objectStore('studio')
  const backups = tx.objectStore('studioBackups')
  const existing = await store.get(STUDIO_KEY)
  if (!existing || !deepEqual(existing, workspace)) {
    if (existing) {
      await backups.add({
        id: newId(),
        savedAt: existing.updatedAt,
        workspace: existing,
      })
      const all = await backups.getAll()
      if (all.length > MAX_STUDIO_BACKUPS) {
        const sorted = [...all].sort((a, b) => b.savedAt.localeCompare(a.savedAt))
        for (const stale of sorted.slice(MAX_STUDIO_BACKUPS)) {
          await backups.delete(stale.id)
        }
      }
    }
    await store.put(workspace, STUDIO_KEY)
  }
  await tx.done
  return workspace
}

export async function clearStudioWorkspace(): Promise<void> {
  const database = await open()
  await database.delete('studio', STUDIO_KEY)
}

export async function getSyncRoom(projectId: string): Promise<SyncRoomConfig | null> {
  const database = await open()
  return (await database.get('syncRooms', projectId)) ?? null
}

export async function listSyncRooms(): Promise<SyncRoomConfig[]> {
  const database = await open()
  return database.getAll('syncRooms')
}

export async function saveSyncRoom(config: SyncRoomConfig): Promise<void> {
  const database = await open()
  await database.put('syncRooms', config)
}

export async function deleteSyncRoom(projectId: string): Promise<void> {
  const database = await open()
  const tx = database.transaction(['syncRooms', 'syncOutbox'], 'readwrite')
  await tx.objectStore('syncRooms').delete(projectId)
  const queued = await tx.objectStore('syncOutbox').index('by-project').getAll(projectId)
  for (const item of queued) {
    await tx.objectStore('syncOutbox').delete(item.opId)
  }
  await tx.done
}

export async function enqueueSyncOp(op: QueuedSyncOp): Promise<void> {
  const database = await open()
  await database.put('syncOutbox', op)
}

export async function listQueuedSyncOps(projectId: string): Promise<QueuedSyncOp[]> {
  const database = await open()
  const rows = await database.getAllFromIndex('syncOutbox', 'by-project', projectId)
  return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.opId.localeCompare(b.opId))
}

export async function deleteQueuedSyncOps(opIds: readonly string[]): Promise<void> {
  if (opIds.length === 0) return
  const database = await open()
  const tx = database.transaction('syncOutbox', 'readwrite')
  for (const id of opIds) {
    await tx.objectStore('syncOutbox').delete(id)
  }
  await tx.done
}

let persistOnce: Promise<boolean | null> | null = null

export function persistDeviceStorage(): Promise<boolean | null> {
  if (!persistOnce) persistOnce = askToPersist()
  return persistOnce
}

async function askToPersist(): Promise<boolean | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return null
  try {
    return await navigator.storage.persist()
  } catch {
    return false
  }
}
