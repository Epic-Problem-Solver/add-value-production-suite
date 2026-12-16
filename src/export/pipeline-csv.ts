import { fileSave } from 'browser-fs-access'
import { reportFileName } from '../files/name'
import {
  PIPELINE_ASSET_TYPE_LABELS,
  PIPELINE_STATUS_LABELS,
  SHOT_COMPLEXITY_LABELS,
  computeAssetReuse,
  formatFeetFrames,
  framesToSeconds,
  taskForStage,
  type AnimationPipeline,
  type Contact,
  type Project,
} from '../model'
import { copy } from '../ui/copy'

export function pipelineShotsCsv(
  project: Project,
  pipeline: AnimationPipeline,
  contacts: readonly Contact[] = [],
): string {
  const sceneById = new Map(project.scenes.map((scene) => [scene.id, scene]))
  const elementById = new Map(project.elements.map((el) => [el.id, el]))
  const contactById = new Map(contacts.map((c) => [c.id, c.name]))

  const headers = [
    'Code',
    'Sequence',
    'Scene',
    'Title',
    'Frames',
    'Seconds',
    'Feet+Frames',
    'Complexity',
    'Assets',
    ...pipeline.shotStages.map((stage) => stage.name),
    'Assignees',
    'Notes',
  ]

  const rows: string[][] = [headers]
  for (const shot of pipeline.shots) {
    const scene = shot.sceneId ? sceneById.get(shot.sceneId) : undefined
    const assetNames = shot.assetElementIds
      .map((id) => elementById.get(id)?.name)
      .filter((name): name is string => Boolean(name))
      .join('; ')
    const stageValues = pipeline.shotStages.map((stage) => {
      const task = taskForStage(shot.tasks, stage.id)
      return PIPELINE_STATUS_LABELS[task.status]
    })
    const assignees = [
      ...new Set(
        shot.tasks
          .map((task) => (task.assigneeContactId ? contactById.get(task.assigneeContactId) : undefined))
          .filter((name): name is string => Boolean(name)),
      ),
    ].join('; ')
    rows.push([
      shot.code,
      shot.sequence,
      scene ? `${scene.number} ${scene.heading}`.trim() : '',
      shot.title,
      String(shot.frames),
      framesToSeconds(shot.frames, pipeline.fps).toFixed(2),
      formatFeetFrames(shot.frames),
      SHOT_COMPLEXITY_LABELS[shot.complexity],
      assetNames,
      ...stageValues,
      assignees,
      shot.notes,
    ])
  }
  return toCsv(rows)
}

export function pipelineAssetsCsv(
  project: Project,
  pipeline: AnimationPipeline,
): string {
  const elementById = new Map(project.elements.map((el) => [el.id, el]))
  const reuse = computeAssetReuse(project, pipeline)

  const headers = [
    'Asset',
    'Type',
    'Complexity',
    'Shot Reuse',
    'Total Frames',
    'Total Seconds',
    ...pipeline.assetStages.map((stage) => stage.name),
    'Notes',
  ]

  const rows: string[][] = [headers]
  for (const entry of pipeline.assets) {
    const element = elementById.get(entry.elementId)
    const info = reuse.get(entry.elementId)
    const stageValues = pipeline.assetStages.map((stage) => {
      const task = taskForStage(entry.tasks, stage.id)
      return PIPELINE_STATUS_LABELS[task.status]
    })
    rows.push([
      element?.name ?? entry.elementId,
      PIPELINE_ASSET_TYPE_LABELS[entry.assetType],
      entry.complexity ? SHOT_COMPLEXITY_LABELS[entry.complexity] : '',
      String(info?.shotCount ?? 0),
      String(info?.totalFrames ?? 0),
      (info?.totalSec ?? 0).toFixed(2),
      ...stageValues,
      entry.notes,
    ])
  }
  return toCsv(rows)
}

export async function savePipelineCsv(
  csv: string,
  projectTitle: string,
  label: string,
): Promise<'saved' | 'aborted'> {
  try {
    await fileSave(new Blob([csv], { type: 'text/csv;charset=utf-8' }), {
      description: copy.fullName,
      extensions: ['.csv'],
      mimeTypes: ['text/csv'],
      id: 'avps-pipeline-csv',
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
