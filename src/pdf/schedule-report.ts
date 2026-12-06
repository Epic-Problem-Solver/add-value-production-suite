import type { Project, Scene } from '../model'
import { castByIds, castOnScene } from '../schedule/cast'
import { shootDays, type DayItem } from '../schedule/days'
import { doodChart } from '../schedule/dood'
import { formatClock } from '../schedule/totals'
import { formatEighths } from '../schedule/paper'
import {
  bannerLine,
  oneLinerRows,
  scheduleReportTitle,
  type ScheduleReportKind,
} from '../schedule/reports'
import { renderPdf } from './engine'
import { linesSpec } from './lines'

export async function scheduleReportPdf(
  project: Project,
  kind: ScheduleReportKind,
  fontBytes: Uint8Array,
): Promise<Uint8Array> {
  return renderPdf(
    linesSpec({
      title: project.title,
      author: project.company,
      paper: project.settings.paper,
      fontBytes,
      lines: scheduleReportLines(project, kind),
    }),
    'pdfmake',
  )
}

export function scheduleReportLines(project: Project, kind: ScheduleReportKind): string[] {
  const body =
    kind === 'one-liner'
      ? oneLinerLines(project)
      : kind === 'shooting-schedule'
        ? shootingLines(project)
        : doodLines(project)
  return [scheduleReportTitle[kind], project.title, '', ...body]
}

function oneLinerLines(project: Project): string[] {
  const widths = [6, 18, 8, 8, 10, 8, 6, 8]
  const lines = [pad(['Scene', 'Heading', 'INT/EXT', 'Set', 'Day/Night', 'Eighths', 'Cast', 'Day', 'Synopsis'], widths)]
  for (const row of oneLinerRows(project)) {
    lines.push(
      pad(
        [row.scene, row.heading, row.intExt, row.set, row.timeOfDay, row.eighths, row.cast, row.day, row.synopsis],
        widths,
      ),
    )
  }
  return lines
}

function shootingLines(project: Project): string[] {
  const lines: string[] = []
  for (const day of shootDays(project)) {
    if (lines.length > 0) lines.push('')
    lines.push(day.date ? `${day.label}  ${day.date}` : day.label)
    lines.push(`${formatEighths(day.eighths)}  ${formatClock(day.minutes)}`)
    if (day.scenes === 0) lines.push('No scenes on this day')
    for (const item of day.items) {
      lines.push('')
      lines.push(...itemLines(project, item))
    }
  }
  return lines
}

function itemLines(project: Project, item: DayItem): string[] {
  if (item.kind === 'banner') return [bannerLine(item.banner, item.text)]
  if (item.kind === 'manual') {
    const lines: string[] = []
    const title = clean(item.title)
    if (title) lines.push(title)
    lines.push(joinParts([formatEighths(item.eighths), castList(castByIds(project, item.castIds))]))
    return lines
  }
  const scene = project.scenes.find((candidate) => candidate.id === item.sceneId)
  if (!scene) return []
  return sceneLines(project, scene)
}

function sceneLines(project: Project, scene: Scene): string[] {
  const lines = [`${scene.number}  ${clean(scene.heading)}`]
  if (scene.omitted) lines.push('OMITTED')
  lines.push(
    joinParts([formatEighths(scene.eighths), scene.intExt, clean(scene.timeOfDay), castList(castOnScene(project, scene))]),
  )
  const set = clean(scene.set)
  if (set) lines.push(`Set: ${set}`)
  const place = clean(locationName(project, scene))
  if (place) lines.push(`Shoot location: ${place}`)
  const story = clean(scene.storyDay)
  if (story) lines.push(`Story day: ${story}`)
  const synopsis = clean(scene.synopsis)
  if (synopsis) lines.push(`Synopsis: ${synopsis}`)
  const notes = clean(scene.notes)
  if (notes) lines.push(`Scene notes: ${notes}`)
  return lines
}

function doodLines(project: Project): string[] {
  const chart = doodChart(project)
  const widths = [10, 16, ...chart.days.map((day) => Math.max(6, day.label.length + 2))]
  const lines = [pad(['Cast ID', 'Name', ...chart.days.map((day) => day.label)], widths)]
  for (const row of chart.rows) {
    lines.push(pad([String(row.castId), row.name, ...row.codes], widths))
  }
  return lines
}

function locationName(project: Project, scene: Scene): string {
  if (!scene.locationId) return ''
  return project.locations.find((location) => location.id === scene.locationId)?.name ?? ''
}

function clean(value: string | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim()
}

function castList(people: readonly { castId: number }[]): string {
  return people.map((person) => String(person.castId)).join('; ')
}

function joinParts(parts: readonly string[]): string {
  return parts.filter((part) => part !== '').join('  ')
}

function pad(parts: readonly string[], widths: readonly number[]): string {
  let out = ''
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index] ?? ''
    const width = widths[index]
    if (index === parts.length - 1 || width === undefined) out += part
    else out += part.length >= width ? `${part} ` : part.padEnd(width, ' ')
  }
  return out.trimEnd()
}
