import { fileSave } from 'browser-fs-access'
import { reportFileName } from '../files/name'
import type { Project } from '../model'
import { doodChart } from '../schedule/dood'
import {
  oneLinerRows,
  scheduleFileLabel,
  shootingRows,
  type ScheduleReportKind,
  type ShootingRow,
} from '../schedule/reports'

const oneLinerHeader = ['Scene', 'Heading', 'INT/EXT', 'Set', 'Day/Night', 'Eighths', 'Cast', 'Day', 'Synopsis']

const shootingHeader = [
  'Day',
  'Date',
  'Scene',
  'Heading',
  'INT/EXT',
  'Set',
  'Day/Night',
  'Eighths',
  'Cast',
  'Shoot location',
  'Story day',
  'Synopsis',
  'Scene notes',
  'Banner',
]

export function scheduleCsv(project: Project, kind: ScheduleReportKind): string {
  if (kind === 'one-liner') return oneLinerCsv(project)
  if (kind === 'shooting-schedule') return shootingScheduleCsv(project)
  return doodCsv(project)
}

export function oneLinerCsv(project: Project): string {
  const lines = [oneLinerHeader.join(',')]
  for (const row of oneLinerRows(project)) {
    lines.push(
      [row.scene, row.heading, row.intExt, row.set, row.timeOfDay, row.eighths, row.cast, row.day, row.synopsis]
        .map(cell)
        .join(','),
    )
  }
  return `${lines.join('\n')}\n`
}

export function shootingScheduleCsv(project: Project): string {
  const lines = [shootingHeader.join(',')]
  for (const row of shootingRows(project)) lines.push(shootingCells(row).map(cell).join(','))
  return `${lines.join('\n')}\n`
}

export function doodCsv(project: Project): string {
  const chart = doodChart(project)
  const lines = [['Cast ID', 'Name', ...chart.days.map((day) => day.label)].map(cell).join(',')]
  for (const row of chart.rows) lines.push([String(row.castId), row.name, ...row.codes].map(cell).join(','))
  return `${lines.join('\n')}\n`
}

export async function saveScheduleCsv(project: Project, kind: ScheduleReportKind): Promise<'saved' | 'aborted'> {
  try {
    await fileSave(new Blob([scheduleCsv(project, kind)], { type: 'text/csv' }), {
      description: 'CSV',
      extensions: ['.csv'],
      mimeTypes: ['text/csv'],
      id: 'avps-schedule-csv',
      fileName: reportFileName(project.title, scheduleFileLabel[kind], 'csv'),
    })
    return 'saved'
  } catch (error) {
    if (isAbort(error)) return 'aborted'
    throw error
  }
}

function shootingCells(row: ShootingRow): string[] {
  return [
    row.day,
    row.date,
    row.scene,
    row.heading,
    row.intExt,
    row.set,
    row.timeOfDay,
    row.eighths,
    row.cast,
    row.location,
    row.storyDay,
    row.synopsis,
    row.notes,
    row.banner,
  ]
}

function cell(value: string): string {
  if (/[",\r\n]/.test(value) || value.startsWith(' ') || value.endsWith(' ')) {
    return `"${value.replace(/"/g, '""')}"`
  }
  return value
}

function isAbort(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
}
