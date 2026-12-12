import { fileSave } from 'browser-fs-access'
import { formatCsv } from '../files/csv'
import { reportFileName } from '../files/name'
import type { Project, TakeLog } from '../model/types'

const takeLogHeader = [
  'Scene',
  'Shot',
  'Take',
  'Circle Take',
  'Lens',
  'Camera Roll',
  'Sound Roll',
  'Duration (sec)',
  'Continuity Notes',
  'Reference Still',
]

/** Build an editorial-ready CSV (DaVinci Resolve / Premiere / Avid) from the project's take logs. */
export function takeLogCsv(project: Project, takes?: readonly TakeLog[]): string {
  const list = takes ?? project.takeLogs ?? []
  const rows: string[][] = [takeLogHeader]

  for (const take of list) {
    const mediaName = take.photo ? (project.media[take.photo]?.name ?? take.photo) : ''
    rows.push([
      take.sceneNumber,
      take.shotNumber,
      take.takeNumber,
      take.circled ? 'YES' : '',
      take.lens,
      take.cameraRoll,
      take.soundRoll,
      take.durationSec !== undefined ? String(take.durationSec) : '',
      take.continuityNotes,
      mediaName,
    ])
  }

  return formatCsv(rows)
}

/** Save the Take Log CSV to disk. */
export async function saveTakeLogCsv(
  project: Project,
  takes?: readonly TakeLog[],
): Promise<'saved' | 'aborted'> {
  try {
    const csv = takeLogCsv(project, takes)
    await fileSave(new Blob([csv], { type: 'text/csv;charset=utf-8' }), {
      description: 'CSV',
      extensions: ['.csv'],
      mimeTypes: ['text/csv'],
      id: 'avps-take-log-csv',
      fileName: reportFileName(project.title, 'take-log', 'csv'),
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
