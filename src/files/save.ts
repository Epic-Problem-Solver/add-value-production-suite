import { fileOpen, fileSave, supported, type FileWithHandle } from 'browser-fs-access'
import { copy } from '../ui/copy'
import { libraryFileName } from './library'
import { projectFileName } from './name'

export { supported }

const picker = {
  description: copy.fullName,
  extensions: ['.avps'],
  mimeTypes: ['application/zip'],
  id: 'avps',
}

const libraryPicker = {
  description: copy.fullName,
  extensions: ['.zip'],
  mimeTypes: ['application/zip'],
  id: 'avps-library',
}

export async function pickProjectFile(): Promise<FileWithHandle | null> {
  try {
    return await fileOpen(picker)
  } catch (error) {
    if (isAbort(error)) return null
    throw error
  }
}

export async function pickLibraryFile(): Promise<FileWithHandle | null> {
  try {
    return await fileOpen(libraryPicker)
  } catch (error) {
    if (isAbort(error)) return null
    throw error
  }
}

/** undefined means the person cancelled. null means the browser downloaded a copy. */
export async function saveProjectFile(
  bytes: Uint8Array,
  title: string,
  handle: FileSystemFileHandle | null,
): Promise<FileSystemFileHandle | null | undefined> {
  try {
    return await fileSave(zipBlob(bytes), { ...picker, fileName: projectFileName(title) }, handle)
  } catch (error) {
    if (isAbort(error)) return undefined
    throw error
  }
}

/** undefined means the person cancelled. */
export async function saveLibraryFile(bytes: Uint8Array): Promise<'saved' | 'aborted'> {
  try {
    await fileSave(zipBlob(bytes), { ...libraryPicker, fileName: libraryFileName() })
    return 'saved'
  } catch (error) {
    if (isAbort(error)) return 'aborted'
    throw error
  }
}

function zipBlob(bytes: Uint8Array): Blob {
  const copy = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(copy).set(bytes)
  return new Blob([copy], { type: 'application/zip' })
}

function isAbort(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
}
