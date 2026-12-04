import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { newId, type Contact, type Project } from '../model'
import { expiredBackupIds } from './backups'

export interface StoredProject {
  project: Project
  savedAt: string
}

export interface StoredBackup {
  id: string
  projectId: string
  savedAt: string
  project: Project
}

export interface StoredMedia {
  mime: string
  name: string
  data: ArrayBuffer
}

interface AvpsDb extends DBSchema {
  projects: { key: string; value: StoredProject }
  contacts: { key: string; value: Contact }
  media: { key: string; value: StoredMedia }
  backups: { key: string; value: StoredBackup; indexes: { 'by-project': string } }
}

const DATABASE = 'avps'

let opening: Promise<IDBPDatabase<AvpsDb>> | null = null

function open(): Promise<IDBPDatabase<AvpsDb>> {
  if (!opening) {
    opening = openDB<AvpsDb>(DATABASE, 1, {
      upgrade(database) {
        database.createObjectStore('projects', { keyPath: 'project.id' })
        database.createObjectStore('contacts', { keyPath: 'id' })
        database.createObjectStore('media')
        const backups = database.createObjectStore('backups', { keyPath: 'id' })
        backups.createIndex('by-project', 'projectId')
      },
    })
  }
  return opening
}

function sameProject(a: Project, b: Project): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

export async function listStoredProjects(): Promise<StoredProject[]> {
  const database = await open()
  const rows = await database.getAll('projects')
  return rows.sort((a, b) => b.savedAt.localeCompare(a.savedAt) || a.project.id.localeCompare(b.project.id))
}

export async function saveStoredProject(project: Project): Promise<void> {
  const database = await open()
  const tx = database.transaction(['projects', 'backups'], 'readwrite')
  const projects = tx.objectStore('projects')
  const backups = tx.objectStore('backups')
  const existing = await projects.get(project.id)
  if (!existing || !sameProject(existing.project, project)) {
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
    await projects.put({ project, savedAt: new Date().toISOString() })
  }
  await tx.done
}

export async function deleteStoredProject(id: string): Promise<void> {
  const database = await open()
  const tx = database.transaction(['projects', 'backups'], 'readwrite')
  const backups = await tx.objectStore('backups').index('by-project').getAll(id)
  for (const backup of backups) await tx.objectStore('backups').delete(backup.id)
  await tx.objectStore('projects').delete(id)
  await tx.done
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

export async function saveMedia(hash: string, media: StoredMedia): Promise<void> {
  const database = await open()
  await database.put('media', media, hash)
}

export async function getMedia(hash: string): Promise<StoredMedia | undefined> {
  const database = await open()
  return database.get('media', hash)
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
