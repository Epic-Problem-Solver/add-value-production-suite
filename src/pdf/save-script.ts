import { fileSave } from 'browser-fs-access'
import { reportFileName, scriptFileName } from '../files/name'
import { copy } from '../ui/copy'

export async function saveScriptFile(
  bytes: Uint8Array,
  title: string,
  suffix?: string,
): Promise<'saved' | 'aborted'> {
  try {
    const body = new ArrayBuffer(bytes.byteLength)
    new Uint8Array(body).set(bytes)
    const fileName = suffix?.trim() ? reportFileName(title, suffix, 'pdf') : scriptFileName(title)
    await fileSave(new Blob([body], { type: 'application/pdf' }), {
      description: copy.fullName,
      extensions: ['.pdf'],
      mimeTypes: ['application/pdf'],
      id: 'avps-script-pdf',
      fileName,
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
