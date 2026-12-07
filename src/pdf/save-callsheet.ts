import { fileSave } from 'browser-fs-access'
import { copy } from '../ui/copy'

const fileKinds = {
  pdf: { mime: 'application/pdf', extension: '.pdf', id: 'avps-call-sheet-pdf' },
  zip: { mime: 'application/zip', extension: '.zip', id: 'avps-call-sheet-zip' },
  html: { mime: 'text/html', extension: '.html', id: 'avps-call-sheet-html' },
} as const

export async function saveCallSheetFile(
  bytes: Uint8Array,
  fileName: string,
  kind: keyof typeof fileKinds,
): Promise<'saved' | 'aborted'> {
  const file = fileKinds[kind]
  try {
    const body = new ArrayBuffer(bytes.byteLength)
    new Uint8Array(body).set(bytes)
    await fileSave(new Blob([body], { type: file.mime }), {
      description: copy.fullName,
      extensions: [file.extension],
      mimeTypes: [file.mime],
      id: file.id,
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
