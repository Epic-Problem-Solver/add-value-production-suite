import { describe, expect, it } from 'vitest'
import { callSheetPatch, dayFill, nextCalls, nextLocationIds } from '../../src/callsheet/fill'
import { createProject, type CallSheet, type Element, type Project, type Scene } from '../../src/model'

function barn(): Project {
  const base = createProject({ title: 'Barn', id: 'p1', timeZone: 'UTC', scheduleId: 'sch1' })
  const schedule = base.schedules[0]
  if (!schedule) throw new Error('missing schedule')
  return {
    ...base,
    scenes: [
      scene('s1', { number: '1', heading: 'INT. BARN - DAY', elementIds: ['mae'], locationId: 'north' }),
      scene('s2', {
        number: '2',
        heading: 'EXT. ROAD - NIGHT',
        intExt: 'EXT',
        timeOfDay: 'NIGHT',
        elementIds: ['mae'],
        locationId: 'south',
      }),
      scene('s3', { number: '3', heading: 'INT. YARD - DAY', elementIds: ['mae', 'jo'], locationId: 'north' }),
      scene('s4', { number: '4', heading: 'INT. GATE - DAY', locationId: 'gate' }),
      scene('s5', { number: '5', heading: 'INT. CUT - DAY', omitted: true, elementIds: ['extra'], locationId: 'gate' }),
    ],
    elements: [
      element('mae', 'MAE', 1),
      element('jo', 'JO', 2),
      element('extra', 'EXTRA', 9),
      element('umbrella', 'Red umbrella'),
    ],
    departments: [{ id: 'cam', name: 'Camera', roles: ['1st AC'] }],
    contacts: [
      { contactId: 'crew', departmentId: 'cam', role: '1st AC' },
      { contactId: 'ada', departmentId: 'cam', role: 'Lead', castElementId: 'mae' },
      { contactId: 'ada', departmentId: 'cam', role: 'Also', castElementId: 'mae' },
      { contactId: 'jo-person', departmentId: 'cam', role: 'Day player', castElementId: 'jo' },
    ],
    locations: [
      {
        id: 'north',
        name: 'North road',
        address: '1 Road',
        parking: 'Lot',
        scoutingNotes: '',
        hospital: { name: 'County', address: '2 Road', phone: '555', source: 'manual' },
      },
      { id: 'south', name: 'South gate', address: '', parking: '', scoutingNotes: '' },
      { id: 'gate', name: 'Gate', address: '', parking: '', scoutingNotes: '' },
    ],
    schedules: [
      {
        ...schedule,
        strips: [
          { kind: 'day', id: 'day1', label: 'Day 1' },
          { kind: 'scene', id: 'strip1', sceneId: 's1', dayId: 'day1' },
          { kind: 'banner', id: 'ban1', text: 'Lunch', type: 'meal' },
          { kind: 'scene', id: 'strip2', sceneId: 's2', dayId: 'day1' },
          { kind: 'scene', id: 'strip5', sceneId: 's5', dayId: 'day1' },
          { kind: 'manual', id: 'man1', title: 'Pickups', eighths: 1, dayId: 'day1', castIds: ['jo'] },
          { kind: 'day', id: 'day2', label: 'Day 2' },
          { kind: 'day', id: 'day3', label: 'Day 3' },
          { kind: 'scene', id: 'strip3', sceneId: 's3', dayId: 'day3' },
          { kind: 'scene', id: 'strip4', sceneId: 's4', dayId: null },
        ],
      },
    ],
  }
}

function scene(id: string, overrides: Partial<Scene>): Scene {
  return {
    id,
    number: id,
    omitted: false,
    intExt: 'INT',
    set: '',
    timeOfDay: 'DAY',
    heading: '',
    lineStart: 1,
    lineEnd: 4,
    pageStart: 1,
    eighths: 8,
    synopsis: '',
    notes: '',
    elementIds: [],
    highlights: [],
    ...overrides,
  }
}

function element(id: string, name: string, castId?: number): Element {
  return {
    id,
    name,
    categoryIds: castId === undefined ? ['builtin-props'] : ['builtin-cast'],
    castId,
    notes: '',
    source: 'manual',
    status: 'accepted',
  }
}

function sheetFrom(fill: NonNullable<ReturnType<typeof dayFill>>, calls = nextCalls([], fill.contactIds)): CallSheet {
  return {
    id: 'cs1',
    dayId: 'day1',
    scheduleId: 'sch1',
    generalCall: '06:30',
    calls,
    locationIds: nextLocationIds(fill.locationIds),
    notes: [],
    links: [],
    forCast: false,
  }
}

describe('call sheet fill', () => {
  it('fills scenes, cast ids, locations, and the agenda, and skips omitted and boneyard scenes', () => {
    const filled = dayFill(barn(), 'day1')
    if (!filled) throw new Error('missing day')
    expect(filled.scenes.map((line) => line.text)).toEqual(['1 INT. BARN - DAY', '2 EXT. ROAD - NIGHT', 'Pickups'])
    expect(filled.cast.map((member) => `${member.castId} ${member.name}`)).toEqual(['1 MAE', '2 JO'])
    expect(filled.locationIds).toEqual(['north', 'south'])
    expect(nextLocationIds(filled.locationIds)).toEqual(['north', 'south'])
    expect(filled.agenda.map((line) => line.text)).toEqual(['Lunch'])
    expect(filled.contactIds).toEqual(['ada', 'jo-person', 'crew'])
  })

  it('keeps every project contact on an empty day, in ref order', () => {
    const filled = dayFill(barn(), 'day2')
    if (!filled) throw new Error('missing day')
    expect(filled.scenes).toEqual([])
    expect(filled.cast).toEqual([])
    expect(filled.locationIds).toEqual([])
    expect(filled.contactIds).toEqual(['crew', 'ada', 'jo-person'])
  })

  it('orders day cast before the rest of the crew and repeats a location once', () => {
    const filled = dayFill(barn(), 'day3')
    if (!filled) throw new Error('missing day')
    expect(filled.scenes.map((line) => line.text)).toEqual(['3 INT. YARD - DAY'])
    expect(filled.cast.map((member) => member.name)).toEqual(['MAE', 'JO'])
    expect(filled.locationIds).toEqual(['north'])
    expect(filled.contactIds).toEqual(['ada', 'jo-person', 'crew'])
    expect(dayFill(barn(), 'missing')).toBeNull()
  })

  it('preserves call times and patches only the rows or locations that changed', () => {
    const project = barn()
    const filled = dayFill(project, 'day1')
    if (!filled) throw new Error('missing day')
    const saved = { contactId: 'ada', time: '07:00', privateNote: 'quiet' }
    const next = nextCalls([saved, { contactId: 'gone', time: '09:00' }], filled.contactIds)
    expect(next[0]).toBe(saved)
    expect(next.map((call) => call.contactId)).toEqual(['ada', 'jo-person', 'crew'])
    expect(next[1]).toEqual({ contactId: 'jo-person', time: '' })
    const current = sheetFrom(filled, next)
    expect(callSheetPatch(current, filled)).toBeNull()
    expect(callSheetPatch({ ...current, locationIds: [] }, filled)).toEqual({ locationIds: ['north', 'south'] })
    const first = next[0]
    const patched = callSheetPatch({ ...current, calls: first ? [first] : [] }, filled)
    expect(patched?.locationIds).toBeUndefined()
    expect(patched?.calls?.[0]).toBe(saved)
    expect(patched?.calls).toHaveLength(3)
  })
})
