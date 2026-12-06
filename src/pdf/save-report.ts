import { fileSave } from 'browser-fs-access'
import { reportFileName } from '../files/name'
import { copy } from '../ui/copy'
import { reportFileLabel, type BreakdownKind } from './breakdown'

export async function saveReportFile(
  bytes: Uint8Array,
  title: string,
  kind: BreakdownKind,
): Promise<'saved' | 'aborted'> {
  try {
    const body = new ArrayBuffer(bytes.byteLength)
    new Uint8Array(body).set(bytes)
    await fileSave(new Blob([body], { type: 'application/pdf' }), {
      description: copy.fullName,
      extensions: ['.pdf'],
      mimeTypes: ['application/pdf'],
      id: 'avps-report-pdf',
      fileName: reportFileName(title, reportFileLabel[kind]),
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
