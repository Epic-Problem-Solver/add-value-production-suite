import { fileSave } from 'browser-fs-access'
import { reportFileName } from '../files/name'
import type { Project, ShotList, Storyboard } from '../model'
import { copy } from '../ui/copy'

const shotHeaders = [
  'Shot',
  'Scene',
  'Group',
  'Size',
  'Angle',
  'Movement',
  'Lens',
  'Equipment',
  'Description',
  'Script Quote',
  'Color',
  'Notes',
]

const storyboardHeaders = ['Frame', 'Scene', 'Title', 'Shot Size', 'Script Quote', 'Has Image', 'Notes']

export function shotListCsv(project: Project, list: ShotList): string {
  const sceneById = new Map(project.scenes.map((scene) => [scene.id, scene]))
  const rows: string[][] = [shotHeaders]
  for (const shot of list.shots) {
    const scene = shot.sceneId ? sceneById.get(shot.sceneId) : undefined
    rows.push([
      shot.number,
      scene ? `${scene.number} ${scene.heading}`.trim() : '',
      shot.group ?? '',
      shot.size,
      shot.angle,
      shot.movement,
      shot.lens,
      shot.equipment,
      shot.description,
      shot.quote ?? '',
      shot.color ?? '',
      shot.notes,
    ])
  }
  return toCsv(rows)
}

export function storyboardCsv(project: Project, board: Storyboard): string {
  const sceneById = new Map(project.scenes.map((scene) => [scene.id, scene]))
  const rows: string[][] = [storyboardHeaders]
  for (const frame of board.frames) {
    const scene = frame.sceneId ? sceneById.get(frame.sceneId) : undefined
    rows.push([
      frame.number,
      scene ? `${scene.number} ${scene.heading}`.trim() : '',
      frame.title,
      frame.shotSize ?? '',
      frame.quote ?? '',
      frame.image ? 'Yes' : 'No',
      frame.notes,
    ])
  }
  return toCsv(rows)
}

export async function saveVisualCsv(
  csv: string,
  projectTitle: string,
  label: string,
): Promise<'saved' | 'aborted'> {
  try {
    await fileSave(new Blob([csv], { type: 'text/csv;charset=utf-8' }), {
      description: copy.fullName,
      extensions: ['.csv'],
      mimeTypes: ['text/csv'],
      id: 'avps-visual-csv',
      fileName: reportFileName(projectTitle, label, 'csv'),
    })
    return 'saved'
  } catch (error) {
    if (isAbort(error)) return 'aborted'
    throw error
  }
}

function toCsv(rows: string[][]): string {
  return `${rows.map((row) => row.map(escapeCell).join(',')).join('\r\n')}\r\n`
}

function escapeCell(value: string): string {
  if (!/[",\r\n]/.test(value)) return value
  return `"${value.replace(/"/g, '""')}"`
}

function isAbort(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
}
