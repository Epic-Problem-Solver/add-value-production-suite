import { fileSave } from 'browser-fs-access'
import { copy } from '../ui/copy'

export async function saveCallSheetFile(
  bytes: Uint8Array,
  fileName: string,
  kind: 'pdf' | 'zip',
): Promise<'saved' | 'aborted'> {
  try {
    const body = new ArrayBuffer(bytes.byteLength)
    new Uint8Array(body).set(bytes)
    await fileSave(new Blob([body], { type: kind === 'pdf' ? 'application/pdf' : 'application/zip' }), {
      description: copy.fullName,
      extensions: [kind === 'pdf' ? '.pdf' : '.zip'],
      mimeTypes: [kind === 'pdf' ? 'application/pdf' : 'application/zip'],
      id: kind === 'pdf' ? 'avps-call-sheet-pdf' : 'avps-call-sheet-zip',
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
