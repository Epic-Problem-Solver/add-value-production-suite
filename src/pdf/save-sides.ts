import { fileSave } from 'browser-fs-access'
import { reportFileName } from '../files/name'
import { copy } from '../ui/copy'

export async function saveSidesFile(bytes: Uint8Array, title: string): Promise<'saved' | 'aborted'> {
  try {
    const body = new ArrayBuffer(bytes.byteLength)
    new Uint8Array(body).set(bytes)
    await fileSave(new Blob([body], { type: 'application/pdf' }), {
      description: copy.fullName,
      extensions: ['.pdf'],
      mimeTypes: ['application/pdf'],
      id: 'avps-sides-pdf',
      fileName: reportFileName(title, 'sides'),
    })
    return 'saved'
  } catch (error) {
    if (isAbort(error)) return 'aborted'
    throw error
  }
}

function isAbort(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
}
