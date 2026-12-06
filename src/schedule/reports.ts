import type { BannerType, Project, Scene } from '../model/types'
import { castByIds, castOnScene } from './cast'
import { shootDays, type DayItem } from './days'
import { formatEighths } from './paper'

export const scheduleReportKinds = ['one-liner', 'shooting-schedule', 'dood'] as const

export type ScheduleReportKind = (typeof scheduleReportKinds)[number]

export const scheduleReportTitle: Record<ScheduleReportKind, string> = {
  'one-liner': 'One-liner',
  'shooting-schedule': 'Shooting schedule',
  dood: 'Day Out of Days',
}

export const scheduleFileLabel: Record<ScheduleReportKind, string> = {
  'one-liner': 'one-liner',
  'shooting-schedule': 'shooting schedule',
  dood: 'day out of days',
}

export interface OneLinerRow {
  scene: string
  heading: string
  intExt: string
  set: string
  timeOfDay: string
  eighths: string
  cast: string
  day: string
  synopsis: string
}

export interface ShootingRow {
  day: string
  date: string
  scene: string
  heading: string
  intExt: string
  set: string
  timeOfDay: string
  eighths: string
  cast: string
  location: string
  storyDay: string
  synopsis: string
  notes: string
  banner: string
}

const bannerWord: Record<BannerType, string> = {
  meal: 'Meal',
  move: 'Move',
  note: 'Note',
}

export function bannerLine(banner: BannerType, text: string): string {
  const word = bannerWord[banner]
  const body = clean(text)
  return body ? `${word}  ${body}` : word
}

/** Every scene still shooting, in script order. A boneyard scene has no shoot day. */
export function oneLinerRows(project: Project): OneLinerRow[] {
  const dayByScene = new Map<string, string>()
  for (const day of shootDays(project)) {
    for (const item of day.items) {
      if (item.kind === 'scene' && !dayByScene.has(item.sceneId)) dayByScene.set(item.sceneId, day.label)
    }
  }
  const rows: OneLinerRow[] = []
  for (const scene of project.scenes) {
    if (scene.omitted) continue
    rows.push({
      scene: scene.number,
      heading: clean(scene.heading),
      intExt: scene.intExt,
      set: clean(scene.set),
      timeOfDay: clean(scene.timeOfDay),
      eighths: formatEighths(scene.eighths),
      cast: castList(castOnScene(project, scene)),
      day: dayByScene.get(scene.id) ?? '',
      synopsis: clean(scene.synopsis),
    })
  }
  return rows
}

export function shootingRows(project: Project): ShootingRow[] {
  const rows: ShootingRow[] = []
  for (const day of shootDays(project)) {
    const date = day.date ?? ''
    const work = day.items.filter((item) => item.kind !== 'banner')
    if (work.length === 0) rows.push(blankRow(day.label, date, formatEighths(day.eighths)))
    for (const item of day.items) rows.push(itemRow(project, day.label, date, item))
  }
  return rows
}

function itemRow(project: Project, day: string, date: string, item: DayItem): ShootingRow {
  if (item.kind === 'banner') return { ...blankRow(day, date, ''), banner: bannerLine(item.banner, item.text) }
  if (item.kind === 'manual') {
    return {
      ...blankRow(day, date, formatEighths(item.eighths)),
      heading: clean(item.title),
      cast: castList(castByIds(project, item.castIds)),
    }
  }
  const scene = project.scenes.find((candidate) => candidate.id === item.sceneId)
  if (!scene) return blankRow(day, date, '')
  return {
    ...blankRow(day, date, formatEighths(scene.eighths)),
    scene: scene.number,
    heading: clean(scene.heading),
    intExt: scene.intExt,
    set: clean(scene.set),
    timeOfDay: clean(scene.timeOfDay),
    cast: castList(castOnScene(project, scene)),
    location: locationName(project, scene),
    storyDay: clean(scene.storyDay),
    synopsis: clean(scene.synopsis),
    notes: clean(scene.notes),
  }
}

function blankRow(day: string, date: string, eighths: string): ShootingRow {
  return {
    day,
    date,
    scene: '',
    heading: '',
    intExt: '',
    set: '',
    timeOfDay: '',
    eighths,
    cast: '',
    location: '',
    storyDay: '',
    synopsis: '',
    notes: '',
    banner: '',
  }
}

function locationName(project: Project, scene: Scene): string {
  if (!scene.locationId) return ''
  return clean(project.locations.find((location) => location.id === scene.locationId)?.name)
}

function castList(people: readonly { castId: number }[]): string {
  return people.map((person) => String(person.castId)).join('; ')
}

function clean(value: string | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim()
}
