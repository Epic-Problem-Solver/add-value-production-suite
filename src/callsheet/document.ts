import type { CallSheet, Contact, Project } from '../model/types'
import { shootDays } from '../schedule/days'
import { copy } from '../ui/copy'
import { dayFill } from './fill'

export type CallSheetBlock =
  | { kind: 'text'; role: 'heading' | 'call' | 'body'; text: string }
  | { kind: 'table'; header: string[]; rows: string[][] }

export interface CallSheetView {
  title: string
  author: string
  dayNumber: number
  dayLabel: string
  date?: string
  blocks: CallSheetBlock[]
}

/** Shared sheet, or one person's copy when `personId` is set. Null when that shoot day is gone. */
export function callSheetView(
  project: Project,
  sheet: CallSheet,
  people: readonly Contact[],
  personId?: string,
): CallSheetView | null {
  const days = shootDays(project)
  const day = days.find((item) => item.dayId === sheet.dayId)
  const fill = dayFill(project, sheet.dayId)
  if (!day || !fill) return null
  const castIds = new Set(fill.cast.map((member) => member.id))
  const castContacts = castContactIds(project, castIds)
  const own = personId ? sheet.calls.find((call) => call.contactId === personId) : undefined
  const blocks: CallSheetBlock[] = []
  pushText(blocks, 'heading', project.title.trim())
  pushText(blocks, 'heading', `Day ${day.number} of ${days.length}`)
  if (day.date) pushText(blocks, 'body', day.date)
  if (sheet.generalCall.trim()) {
    pushText(blocks, 'heading', copy.generalCall)
    pushText(blocks, 'call', sheet.generalCall.trim())
  }
  if (personId) {
    pushText(blocks, 'heading', copy.callTime)
    const time = own?.time.trim() ?? ''
    pushText(blocks, time ? 'call' : 'body', time || copy.noCallTime)
  }
  if (sheet.locationIds.length > 0) {
    pushText(blocks, 'heading', copy.locations)
    for (const id of sheet.locationIds) {
      const location = project.locations.find((item) => item.id === id)
      if (!location) continue
      pushText(blocks, 'body', location.name)
      pushText(blocks, 'body', location.address)
      if (location.parking.trim()) pushText(blocks, 'body', `${copy.parking}: ${location.parking.trim()}`)
      const hospital = location.hospital
      if (!hospital) continue
      pushText(blocks, 'body', hospital.name)
      pushText(blocks, 'body', hospital.address)
      pushText(blocks, 'body', hospital.phone)
    }
  }
  const weather = sheet.weather
  if (weather) {
    pushText(blocks, 'heading', copy.weather)
    pushText(blocks, 'body', weather.summary)
    if (weather.high.trim()) pushText(blocks, 'body', `${copy.weatherHigh}: ${weather.high.trim()}`)
    if (weather.low.trim()) pushText(blocks, 'body', `${copy.weatherLow}: ${weather.low.trim()}`)
    if (weather.sunrise?.trim()) pushText(blocks, 'body', `${copy.sunrise}: ${weather.sunrise.trim()}`)
    if (weather.sunset?.trim()) pushText(blocks, 'body', `${copy.sunset}: ${weather.sunset.trim()}`)
  }
  pushText(blocks, 'heading', copy.scenes)
  if (fill.scenes.length === 0) pushText(blocks, 'body', copy.noScenesDay)
  for (const scene of fill.scenes) pushText(blocks, 'body', scene.text)
  if (fill.cast.length > 0) {
    pushText(blocks, 'heading', copy.cast)
    for (const member of fill.cast) pushText(blocks, 'body', `${member.castId} ${member.name}`)
  }
  if (fill.agenda.length > 0) {
    pushText(blocks, 'heading', copy.agenda)
    for (const item of fill.agenda) pushText(blocks, 'body', item.text)
  }
  if (sheet.calls.length > 0) {
    pushText(blocks, 'heading', copy.callTimes)
    blocks.push({
      kind: 'table',
      header: [copy.contactName, copy.role, copy.callTime, copy.phone, copy.email],
      rows: sheet.calls.map((call) => {
        const member = people.find((item) => item.id === call.contactId)
        const time = call.time.trim()
        return [
          member?.name ?? '',
          roleText(project, call.contactId),
          time || copy.noCallTime,
          listedPhone(member, castContacts.has(call.contactId), sheet.forCast),
          listedEmail(member),
        ]
      }),
    })
  }
  const note = own?.privateNote?.trim() ?? ''
  if (personId && note) {
    pushText(blocks, 'heading', copy.privateNote)
    pushText(blocks, 'body', note)
  }
  const production = sheet.notes.filter((item) => item.departmentId === undefined && item.text.trim())
  if (production.length > 0) {
    pushText(blocks, 'heading', copy.productionNotes)
    for (const item of production) pushText(blocks, 'body', item.text.trim())
  }
  const departments = sheet.notes.filter((item) => item.departmentId !== undefined && item.text.trim())
  if (departments.length > 0) {
    pushText(blocks, 'heading', copy.departmentNotes)
    for (const item of departments) {
      const department = project.departments?.find((entry) => entry.id === item.departmentId)
      const name = department?.name.trim() ?? ''
      pushText(blocks, 'body', name ? `${name}: ${item.text.trim()}` : item.text.trim())
    }
  }
  if (sheet.links.length > 0) {
    pushText(blocks, 'heading', copy.bulletinBoard)
    for (const link of sheet.links) pushText(blocks, 'body', `${link.label} ${link.url}`.trim())
  }
  const view: CallSheetView = {
    title: project.title.trim(),
    author: project.company?.trim() ?? '',
    dayNumber: day.number,
    dayLabel: `Day ${day.number} of ${days.length}`,
    blocks,
  }
  if (day.date) view.date = day.date
  return view
}

function pushText(blocks: CallSheetBlock[], role: 'heading' | 'call' | 'body', text: string) {
  const trimmed = text.trim()
  if (!trimmed) return
  blocks.push({ kind: 'text', role, text: trimmed })
}

function castContactIds(project: Project, castElementIds: ReadonlySet<string>): Set<string> {
  const ids = new Set<string>()
  for (const ref of project.contacts) {
    if (ref.castElementId && castElementIds.has(ref.castElementId)) ids.add(ref.contactId)
  }
  return ids
}

function roleText(project: Project, contactId: string): string {
  const parts: string[] = []
  for (const ref of project.contacts) {
    if (ref.contactId !== contactId) continue
    const department = project.departments?.find((item) => item.id === ref.departmentId)
    const text = [department?.name ?? '', ref.role].filter((part) => part.trim() !== '').join(' ')
    if (text) parts.push(text)
  }
  return parts.join(', ')
}

function listedPhone(person: Contact | undefined, isCast: boolean, forCast: boolean): string {
  const phone = person?.phone?.trim() ?? ''
  if (!phone || person?.shareOnCallSheet === 'name-role') return ''
  if (forCast && !isCast) return ''
  return phone
}

function listedEmail(person: Contact | undefined): string {
  const email = person?.email?.trim() ?? ''
  if (!email || person?.shareOnCallSheet !== 'name-role-phone-email') return ''
  return email
}
