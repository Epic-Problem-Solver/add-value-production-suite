import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ZodError } from 'zod'
import {
  APP_VERSION,
  ApplyError,
  HISTORY_LIMIT,
  apply,
  commandSchema,
  commandTypes,
  commit,
  createHistory,
  createProject,
  projectSchema,
  redo,
  undo,
  validate,
  type CallSheet,
  type Category,
  type Command,
  type ContactRef,
  type Element,
  type Location,
  type Project,
  type Scene,
  type Script,
  type Strip,
} from '../../src/model'

const pkg = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../package.json'), 'utf8'),
) as { version: string }

function base(): Project {
  return createProject({ title: 'Harvest Moon', id: 'p1', timeZone: 'UTC', scheduleId: 'sch1' })
}

function scene(id: string, overrides: Partial<Scene> = {}): Scene {
  return {
    id,
    number: '1',
    omitted: false,
    intExt: 'INT',
    set: 'HOUSE',
    timeOfDay: 'DAY',
    heading: 'INT. HOUSE - DAY',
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

function element(id: string, overrides: Partial<Element> = {}): Element {
  return {
    id,
    name: 'Red umbrella',
    categoryIds: [],
    notes: '',
    source: 'manual',
    status: 'accepted',
    ...overrides,
  }
}

function category(id: string, overrides: Partial<Category> = {}): Category {
  return { id, name: 'Props', color: 'chip-props', letter: 'P', builtin: true, ...overrides }
}

function location(id: string, overrides: Partial<Location> = {}): Location {
  return { id, name: 'Farmhouse', address: '1 Lane', parking: '', scoutingNotes: '', ...overrides }
}

function callSheet(id: string, overrides: Partial<CallSheet> = {}): CallSheet {
  return {
    id,
    dayId: 'day1',
    scheduleId: 'sch1',
    generalCall: '06:30',
    calls: [],
    locationIds: [],
    notes: [],
    links: [],
    forCast: false,
    ...overrides,
  }
}

function script(): Script {
  return {
    source: 'fountain',
    fountain: 'INT. HOUSE - DAY\n\nAction.\n',
    titlePage: { title: 'Harvest Moon' },
    locked: false,
    importReport: { sceneCount: 1, pageCount: 1, issues: [] },
  }
}

function ref(overrides: Partial<ContactRef> = {}): ContactRef {
  return { contactId: 'c1', departmentId: 'd1', role: 'Director', ...overrides }
}

function sequence() {
  let n = 0
  return () => {
    n += 1
    return `gen-${n}`
  }
}

function expectCommand(start: Project, command: Command, check: (next: Project) => void, ids = sequence()) {
  const before = structuredClone(start)
  const history = commit(createHistory(start), command, ids)
  expect(start).toEqual(before)
  expect(history.present).not.toBe(start)
  expect(history.future).toEqual([])
  check(history.present)
  expect(undo(history).present).toEqual(start)
  expect(redo(undo(history)).present).toEqual(history.present)
}

describe('schema', () => {
  it('accepts a new project and rejects a malformed one', () => {
    const project = base()
    expect(validate(project)).toEqual(project)
    expect(validate(JSON.parse(JSON.stringify(project)))).toEqual(project)
    expect(projectSchema.safeParse({}).success).toBe(false)
    expect(projectSchema.safeParse({ ...project, extra: true }).success).toBe(false)
    const renamed = structuredClone(project) as { formatVersion: number }
    renamed.formatVersion = 2
    expect(projectSchema.safeParse(renamed).success).toBe(false)
    const badScript = structuredClone(apply(project, { type: 'set-script', script: script() })) as {
      script: { source: string }
    }
    badScript.script.source = 'rtf'
    expect(projectSchema.safeParse(badScript).success).toBe(false)
    const missingSchedule = structuredClone(project)
    missingSchedule.activeScheduleId = 'missing'
    expect(projectSchema.safeParse(missingSchedule).success).toBe(false)
    const duplicated = apply(project, { type: 'add-scene', scene: scene('s1') })
    const evil = structuredClone(duplicated)
    const first = evil.scenes[0]
    if (!first) throw new Error('fixture')
    evil.scenes.push({ ...first })
    expect(projectSchema.safeParse(evil).success).toBe(false)
    expect(commandSchema.safeParse({ type: 'set-hidden-modules', hiddenModules: ['settings'] }).success).toBe(false)
    expect(commandSchema.safeParse({ type: 'nope' }).success).toBe(false)
  })

  it('matches the app version and the documented defaults', () => {
    expect(APP_VERSION).toBe(pkg.version)
    expect(base().settings).toEqual({
      paper: 'letter',
      timeZone: 'UTC',
      linesPerPage: 55,
      dayLengthHours: 12,
      eighthsPerDay: 64,
    })
    expect(base().schedules[0]?.name).toBe('Schedule 1')
    expect(base().shotLists).toEqual([])
    expect(base().storyboards).toEqual([])
    expect(base().snapshots).toEqual([])
    expect(createProject({ title: 'Harvest Moon' }).settings.timeZone.length).toBeGreaterThan(0)
    expect(() => createProject({ title: '   ' })).toThrow()
  })
})

describe('commands', () => {
  const cases: { type: Command['type']; run: () => void }[] = [
    {
      type: 'rename-project',
      run: () => {
        expectCommand(base(), { type: 'rename-project', title: 'Harvest' }, (next) => {
          expect(next.title).toBe('Harvest')
        })
        expect(() => apply(base(), { type: 'rename-project', title: '   ' })).toThrow(ApplyError)
      },
    },
    {
      type: 'set-project-meta',
      run: () => {
        expectCommand(base(), { type: 'set-project-meta', company: 'Add Value', group: 'Features' }, (next) => {
          expect(next.company).toBe('Add Value')
          expect(next.group).toBe('Features')
        })
        const named = apply(base(), { type: 'set-project-meta', company: 'Add Value', group: 'Features' })
        expectCommand(named, { type: 'set-project-meta', company: null }, (next) => {
          expect(next.company).toBeUndefined()
          expect(next.group).toBe('Features')
        })
      },
    },
    {
      type: 'set-archived',
      run: () => {
        expectCommand(base(), { type: 'set-archived', archived: true }, (next) => {
          expect(next.archived).toBe(true)
        })
      },
    },
    {
      type: 'set-hidden-modules',
      run: () => {
        expectCommand(base(), { type: 'set-hidden-modules', hiddenModules: ['reports', 'sides'] }, (next) => {
          expect(next.hiddenModules).toEqual(['reports', 'sides'])
        })
        expect(() => apply(base(), { type: 'set-hidden-modules', hiddenModules: ['script', 'script'] })).toThrow(ApplyError)
      },
    },
    {
      type: 'set-settings',
      run: () => {
        expectCommand(base(), { type: 'set-settings', settings: { paper: 'a4' } }, (next) => {
          expect(next.settings.paper).toBe('a4')
          expect(next.settings.linesPerPage).toBe(55)
          expect(next.settings.timeZone).toBe('UTC')
        })
      },
    },
    {
      type: 'set-script',
      run: () => {
        const scenes = [scene('s1')]
        expectCommand(base(), { type: 'set-script', script: script(), scenes }, (next) => {
          expect(next.script?.fountain).toContain('INT. HOUSE')
          expect(next.scenes.map((item) => item.id)).toEqual(['s1'])
        })
        const imported = apply(base(), { type: 'set-script', script: script(), scenes })
        expectCommand(imported, { type: 'set-script', script: null }, (next) => {
          expect(next.script).toBeNull()
          expect(next.scenes).toHaveLength(1)
        })
      },
    },
    {
      type: 'set-script-locked',
      run: () => {
        const imported = apply(base(), { type: 'set-script', script: script() })
        expectCommand(imported, { type: 'set-script-locked', locked: true }, (next) => {
          expect(next.script?.locked).toBe(true)
        })
        expect(() => apply(base(), { type: 'set-script-locked', locked: true })).toThrow(ApplyError)
      },
    },
    {
      type: 'add-scene',
      run: () => {
        expectCommand(base(), { type: 'add-scene', scene: scene('s1') }, (next) => {
          expect(next.scenes.map((item) => item.id)).toEqual(['s1'])
        })
        const added = apply(base(), { type: 'add-scene', scene: scene('s1') })
        expect(() => apply(added, { type: 'add-scene', scene: scene('s1') })).toThrow(ApplyError)
      },
    },
    {
      type: 'update-scene',
      run: () => {
        const placed = apply(apply(base(), { type: 'add-location', location: location('loc1') }), {
          type: 'add-scene',
          scene: scene('s1', { storyDay: '1', estPrepMin: 5 }),
        })
        expectCommand(
          placed,
          {
            type: 'update-scene',
            sceneId: 's1',
            patch: {
              number: '12',
              intExt: 'EXT',
              set: 'FARMHOUSE',
              timeOfDay: 'NIGHT',
              heading: 'EXT. FARMHOUSE - NIGHT',
              synopsis: 'They arrive.',
              notes: 'Mud.',
              storyDay: '2',
              estPrepMin: null,
              estShootMin: 90,
              locationId: 'loc1',
            },
          },
          (next) => {
            expect(next.scenes[0]).toMatchObject({
              number: '12',
              intExt: 'EXT',
              set: 'FARMHOUSE',
              storyDay: '2',
              estShootMin: 90,
              locationId: 'loc1',
            })
            expect(next.scenes[0]?.estPrepMin).toBeUndefined()
          },
        )
      },
    },
    {
      type: 'omit-scene',
      run: () => {
        const scheduled = apply(apply(base(), { type: 'add-scene', scene: scene('s1') }), {
          type: 'set-strips',
          scheduleId: 'sch1',
          strips: [
            { kind: 'day', id: 'day1', label: 'Day 1' },
            { kind: 'scene', id: 'strip1', sceneId: 's1', dayId: 'day1' },
          ],
        })
        expectCommand(scheduled, { type: 'omit-scene', sceneId: 's1', omitted: true }, (next) => {
          expect(next.scenes[0]?.omitted).toBe(true)
          expect(next.schedules[0]?.strips.map((strip) => strip.kind)).toEqual(['day'])
        })
        const omitted = apply(scheduled, { type: 'omit-scene', sceneId: 's1', omitted: true })
        expectCommand(omitted, { type: 'omit-scene', sceneId: 's1', omitted: false }, (next) => {
          expect(next.scenes[0]?.omitted).toBe(false)
          expect(next.schedules[0]?.strips.map((strip) => strip.kind)).toEqual(['day', 'scene'])
          expect(next.schedules[0]?.strips[1]).toMatchObject({ kind: 'scene', sceneId: 's1', dayId: null })
        })
      },
    },
    {
      type: 'add-category',
      run: () => {
        expectCommand(base(), { type: 'add-category', category: category('cat1') }, (next) => {
          expect(next.categories.find((item) => item.id === 'cat1')?.name).toBe('Props')
          expect(next.categories.some((item) => item.id === 'builtin-cast')).toBe(true)
        })
      },
    },
    {
      type: 'update-category',
      run: () => {
        const added = apply(base(), { type: 'add-category', category: category('cat1') })
        expectCommand(
          added,
          { type: 'update-category', categoryId: 'cat1', patch: { name: 'Wardrobe', letter: 'W' } },
          (next) => {
            expect(next.categories.find((item) => item.id === 'cat1')).toMatchObject({ name: 'Wardrobe', letter: 'W' })
          },
        )
      },
    },
    {
      type: 'remove-category',
      run: () => {
        let project = apply(base(), { type: 'add-category', category: category('cat-p') })
        project = apply(project, {
          type: 'add-category',
          category: category('cat-w', { name: 'Wardrobe', color: 'chip-wardrobe', letter: 'W' }),
        })
        project = apply(project, { type: 'add-element', element: element('e1', { categoryIds: ['cat-p', 'cat-w'] }) })
        expectCommand(project, { type: 'remove-category', categoryId: 'cat-p' }, (next) => {
          expect(next.categories.some((item) => item.id === 'cat-p')).toBe(false)
          expect(next.categories.some((item) => item.id === 'cat-w')).toBe(true)
          expect(next.elements[0]?.categoryIds).toEqual(['cat-w'])
        })
      },
    },
    {
      type: 'add-element',
      run: () => {
        const ready = apply(base(), { type: 'add-category', category: category('cat1') })
        expectCommand(
          ready,
          { type: 'add-element', element: element('e1', { categoryIds: ['cat1'], castId: 1 }) },
          (next) => {
            expect(next.elements[0]).toMatchObject({ id: 'e1', castId: 1, categoryIds: ['cat1'] })
          },
        )
      },
    },
    {
      type: 'update-element',
      run: () => {
        const added = apply(base(), { type: 'add-element', element: element('e1', { castId: 2, photo: 'hash' }) })
        expectCommand(
          added,
          { type: 'update-element', elementId: 'e1', patch: { name: 'Blue umbrella', castId: null, photo: null } },
          (next) => {
            expect(next.elements[0]?.name).toBe('Blue umbrella')
            expect(next.elements[0]?.castId).toBeUndefined()
            expect(next.elements[0]?.photo).toBeUndefined()
          },
        )
      },
    },
    {
      type: 'remove-element',
      run: () => {
        let project = apply(base(), { type: 'add-element', element: element('e1') })
        project = apply(project, {
          type: 'add-scene',
          scene: scene('s1', {
            elementIds: ['e1'],
            highlights: [{ elementId: 'e1', quote: 'umbrella', occurrence: 1 }],
          }),
        })
        project = apply(project, {
          type: 'add-contact-ref',
          ref: ref({ role: 'Actor', castElementId: 'e1' }),
        })
        project = apply(project, {
          type: 'set-strips',
          scheduleId: 'sch1',
          strips: [{ kind: 'manual', id: 'm1', title: 'Extra', eighths: 1, dayId: null, castIds: ['e1'] }],
        })
        expectCommand(project, { type: 'remove-element', elementId: 'e1' }, (next) => {
          expect(next.elements).toEqual([])
          expect(next.scenes[0]?.elementIds).toEqual([])
          expect(next.scenes[0]?.highlights).toEqual([])
          expect(next.contacts[0]?.castElementId).toBeUndefined()
          const strip = next.schedules[0]?.strips[0]
          expect(strip?.kind).toBe('manual')
          if (strip?.kind === 'manual') expect(strip.castIds).toEqual([])
        })
      },
    },
    {
      type: 'renumber-cast',
      run: () => {
        const withScript = apply(base(), {
          type: 'set-script',
          script: {
            source: 'fountain',
            fountain: 'INT. BARN - DAY\n\nMAYA\nHello.\n\nJON\nHi.\n',
            titlePage: {},
            locked: false,
            importReport: { sceneCount: 1, pageCount: 1, issues: [] },
          },
          scenes: [],
        })
        expectCommand(withScript, { type: 'renumber-cast' }, (next) => {
          expect(next.elements.map((item) => [item.name, item.castId])).toEqual([
            ['MAYA', 1],
            ['JON', 2],
          ])
        })
      },
    },
    {
      type: 'merge-elements',
      run: () => {
        let project = apply(base(), { type: 'add-category', category: category('cat-p') })
        project = apply(project, {
          type: 'add-category',
          category: category('cat-w', { name: 'Wardrobe', color: 'chip-wardrobe', letter: 'W' }),
        })
        project = apply(project, { type: 'add-element', element: element('e1', { categoryIds: ['cat-p'], castId: 1 }) })
        project = apply(project, {
          type: 'add-element',
          element: element('e2', { name: 'Umbrella', categoryIds: ['cat-w'] }),
        })
        project = apply(project, {
          type: 'add-scene',
          scene: scene('s1', {
            elementIds: ['e1', 'e2'],
            highlights: [{ elementId: 'e2', quote: 'umbrella', occurrence: 1 }],
          }),
        })
        project = apply(project, { type: 'add-contact-ref', ref: ref({ castElementId: 'e2' }) })
        project = apply(project, {
          type: 'set-strips',
          scheduleId: 'sch1',
          strips: [{ kind: 'manual', id: 'm1', title: 'Extra', eighths: 1, dayId: null, castIds: ['e2', 'e1'] }],
        })
        expectCommand(project, { type: 'merge-elements', keepId: 'e1', dropIds: ['e2'] }, (next) => {
          expect(next.elements.map((item) => item.id)).toEqual(['e1'])
          expect(next.elements[0]?.categoryIds).toEqual(['cat-p', 'cat-w'])
          expect(next.elements[0]?.castId).toBe(1)
          expect(next.scenes[0]?.elementIds).toEqual(['e1'])
          expect(next.scenes[0]?.highlights[0]?.elementId).toBe('e1')
          expect(next.contacts[0]?.castElementId).toBe('e1')
          const strip = next.schedules[0]?.strips[0]
          if (strip?.kind === 'manual') expect(strip.castIds).toEqual(['e1'])
        })
        const plain = apply(apply(base(), { type: 'add-element', element: element('e1') }), {
          type: 'add-element',
          element: element('e2', { castId: 4, photo: 'hash' }),
        })
        const merged = apply(plain, { type: 'merge-elements', keepId: 'e1', dropIds: ['e2'] })
        expect(merged.elements[0]).toMatchObject({ castId: 4, photo: 'hash' })
        expect(() => apply(plain, { type: 'merge-elements', keepId: 'e1', dropIds: ['e1'] })).toThrow(ApplyError)
      },
    },
    {
      type: 'tag',
      run: () => {
        const ready = apply(apply(base(), { type: 'add-scene', scene: scene('s1') }), {
          type: 'add-element',
          element: element('e1'),
        })
        expectCommand(
          ready,
          { type: 'tag', sceneId: 's1', elementId: 'e1', quote: 'red umbrella', occurrence: 1 },
          (next) => {
            expect(next.scenes[0]?.highlights).toEqual([
              { elementId: 'e1', quote: 'red umbrella', occurrence: 1 },
            ])
            expect(next.scenes[0]?.elementIds).toEqual(['e1'])
          },
        )
        const tagged = apply(ready, { type: 'tag', sceneId: 's1', elementId: 'e1', quote: 'red umbrella', occurrence: 1 })
        expect(() =>
          apply(tagged, { type: 'tag', sceneId: 's1', elementId: 'e1', quote: 'red umbrella', occurrence: 1 }),
        ).toThrow(ApplyError)
        const twice = apply(tagged, { type: 'tag', sceneId: 's1', elementId: 'e1', quote: 'red umbrella', occurrence: 2 })
        expect(twice.scenes[0]?.highlights).toHaveLength(2)
      },
    },
    {
      type: 'remove-tag',
      run: () => {
        let project = apply(base(), { type: 'add-element', element: element('e1') })
        project = apply(project, { type: 'add-scene', scene: scene('s1') })
        project = apply(project, { type: 'tag', sceneId: 's1', elementId: 'e1', quote: 'red umbrella', occurrence: 1 })
        expectCommand(
          project,
          { type: 'remove-tag', sceneId: 's1', elementId: 'e1', quote: 'red umbrella', occurrence: 1 },
          (next) => {
            expect(next.scenes[0]?.highlights).toEqual([])
            expect(next.scenes[0]?.elementIds).toEqual(['e1'])
          },
        )
      },
    },
    {
      type: 'mark-tag-lost',
      run: () => {
        let project = apply(base(), { type: 'add-element', element: element('e1') })
        project = apply(project, { type: 'add-scene', scene: scene('s1') })
        project = apply(project, { type: 'tag', sceneId: 's1', elementId: 'e1', quote: 'red umbrella', occurrence: 1 })
        expectCommand(
          project,
          { type: 'mark-tag-lost', sceneId: 's1', elementId: 'e1', quote: 'red umbrella', occurrence: 1 },
          (next) => {
            expect(next.scenes[0]?.highlights[0]?.lost).toBe(true)
          },
        )
      },
    },
    {
      type: 'add-schedule',
      run: () => {
        expectCommand(base(), { type: 'add-schedule', schedule: { id: 'sch2', name: 'Alt', strips: [] } }, (next) => {
          expect(next.schedules.map((item) => item.id)).toEqual(['sch1', 'sch2'])
          expect(next.activeScheduleId).toBe('sch1')
        })
      },
    },
    {
      type: 'update-schedule',
      run: () => {
        expectCommand(
          base(),
          { type: 'update-schedule', scheduleId: 'sch1', patch: { name: 'Main', startDate: '2026-12-03' } },
          (next) => {
            expect(next.schedules[0]).toMatchObject({ name: 'Main', startDate: '2026-12-03' })
          },
        )
        const dated = apply(base(), {
          type: 'update-schedule',
          scheduleId: 'sch1',
          patch: { startDate: '2026-12-03' },
        })
        expectCommand(dated, { type: 'update-schedule', scheduleId: 'sch1', patch: { startDate: null } }, (next) => {
          expect(next.schedules[0]?.startDate).toBeUndefined()
        })
      },
    },
    {
      type: 'set-active-schedule',
      run: () => {
        const added = apply(base(), { type: 'add-schedule', schedule: { id: 'sch2', name: 'Alt', strips: [] } })
        expectCommand(added, { type: 'set-active-schedule', scheduleId: 'sch2' }, (next) => {
          expect(next.activeScheduleId).toBe('sch2')
        })
      },
    },
    {
      type: 'duplicate-schedule',
      run: () => {
        const scheduled = apply(apply(base(), { type: 'add-scene', scene: scene('s1') }), {
          type: 'set-strips',
          scheduleId: 'sch1',
          strips: [
            { kind: 'day', id: 'day1', label: 'Day 1' },
            { kind: 'scene', id: 'strip1', sceneId: 's1', dayId: 'day1' },
          ],
        })
        expectCommand(
          scheduled,
          { type: 'duplicate-schedule', scheduleId: 'sch1' },
          (next) => {
            const copy = next.schedules[1]
            expect(copy?.name).toBe('Schedule 1 copy')
            expect(copy?.id).toBe('gen-3')
            expect(copy?.strips[0]).toMatchObject({ kind: 'day', id: 'gen-1' })
            expect(copy?.strips[1]).toMatchObject({ kind: 'scene', id: 'gen-2', sceneId: 's1', dayId: 'gen-1' })
            expect(next.activeScheduleId).toBe('sch1')
          },
          sequence(),
        )
        expectCommand(scheduled, { type: 'duplicate-schedule', scheduleId: 'sch1', name: 'Alt' }, (next) => {
          expect(next.schedules[1]?.name).toBe('Alt')
        })
      },
    },
    {
      type: 'set-strips',
      run: () => {
        const ready = apply(base(), { type: 'add-scene', scene: scene('s1') })
        const strips: Strip[] = [
          { kind: 'day', id: 'day1', label: 'Day 1', date: '2026-12-03' },
          { kind: 'scene', id: 'strip1', sceneId: 's1', dayId: 'day1' },
          { kind: 'manual', id: 'm1', title: 'Company move', eighths: 4, dayId: 'day1', castIds: [] },
          { kind: 'banner', id: 'b1', text: 'Lunch', type: 'meal', durationMin: 30 },
        ]
        expectCommand(ready, { type: 'set-strips', scheduleId: 'sch1', strips }, (next) => {
          expect(next.schedules[0]?.strips).toEqual(strips)
        })
        const ordered = apply(ready, { type: 'set-strips', scheduleId: 'sch1', strips })
        const reversed: Strip[] = [strips[3], strips[2], strips[1], strips[0]].filter((strip): strip is Strip => !!strip)
        const boneyard = reversed.map((strip) =>
          strip.kind === 'scene' || strip.kind === 'manual' ? { ...strip, dayId: null } : strip,
        )
        expectCommand(ordered, { type: 'set-strips', scheduleId: 'sch1', strips: boneyard }, (next) => {
          expect(next.schedules[0]?.strips).toEqual(boneyard)
        })
        expect(() =>
          apply(ready, {
            type: 'set-strips',
            scheduleId: 'sch1',
            strips: [{ kind: 'scene', id: 'strip1', sceneId: 'missing', dayId: null }],
          }),
        ).toThrow(ApplyError)
      },
    },
    {
      type: 'add-contact-ref',
      run: () => {
        expectCommand(base(), { type: 'add-contact-ref', ref: ref() }, (next) => {
          expect(next.contacts).toEqual([ref()])
        })
        const added = apply(base(), { type: 'add-contact-ref', ref: ref() })
        expect(() => apply(added, { type: 'add-contact-ref', ref: ref() })).toThrow(ApplyError)
      },
    },
    {
      type: 'update-contact-ref',
      run: () => {
        const added = apply(base(), { type: 'add-contact-ref', ref: ref({ castElementId: 'e1' }) })
        expectCommand(
          added,
          {
            type: 'update-contact-ref',
            contactId: 'c1',
            departmentId: 'd1',
            role: 'Director',
            patch: { role: '1st AD', castElementId: null },
          },
          (next) => {
            expect(next.contacts).toEqual([{ contactId: 'c1', departmentId: 'd1', role: '1st AD' }])
          },
        )
      },
    },
    {
      type: 'remove-contact-ref',
      run: () => {
        const added = apply(base(), { type: 'add-contact-ref', ref: ref() })
        expectCommand(
          added,
          { type: 'remove-contact-ref', contactId: 'c1', departmentId: 'd1', role: 'Director' },
          (next) => {
            expect(next.contacts).toEqual([])
          },
        )
      },
    },
    {
      type: 'add-department',
      run: () => {
        const legacy = structuredClone(base())
        delete legacy.departments
        expect(validate(legacy)).toEqual(legacy)
        expect(Object.hasOwn(validate(legacy), 'departments')).toBe(false)
        expectCommand(
          legacy,
          { type: 'add-department', department: { id: 'd1', name: 'Camera', roles: [] } },
          (next) => {
            expect(next.departments).toEqual([{ id: 'd1', name: 'Camera', roles: [] }])
          },
        )
        const added = apply(base(), { type: 'add-department', department: { id: 'd1', name: 'Camera', roles: [] } })
        expect(() => apply(added, { type: 'add-department', department: { id: 'd2', name: 'camera', roles: [] } })).toThrow(
          ApplyError,
        )
        const cloned = structuredClone(added)
        cloned.departments?.push({ id: 'd2', name: 'camera', roles: ['1st AC', '1st ac'] })
        expect(projectSchema.safeParse(cloned).success).toBe(false)
      },
    },
    {
      type: 'update-department',
      run: () => {
        const added = apply(base(), { type: 'add-department', department: { id: 'd1', name: 'Camera', roles: [] } })
        expectCommand(
          added,
          { type: 'update-department', departmentId: 'd1', patch: { roles: ['1st AC'] } },
          (next) => {
            expect(next.departments?.[0]?.roles).toEqual(['1st AC'])
          },
        )
        const withRole = apply(added, {
          type: 'update-department',
          departmentId: 'd1',
          patch: { roles: ['1st AC'] },
        })
        expect(() =>
          apply(withRole, { type: 'update-department', departmentId: 'd1', patch: { roles: ['1st AC', '1st ac'] } }),
        ).toThrow(ApplyError)
        expect(() => apply(base(), { type: 'update-department', departmentId: 'missing', patch: { name: 'Camera' } })).toThrow(
          ApplyError,
        )
      },
    },
    {
      type: 'remove-department',
      run: () => {
        let project = apply(base(), {
          type: 'add-department',
          department: { id: 'd1', name: 'Camera', roles: ['1st AC'] },
        })
        project = apply(project, { type: 'add-contact-ref', ref: ref() })
        project = apply(project, { type: 'add-contact-ref', ref: ref({ departmentId: 'd2', role: 'Gaffer' }) })
        project = apply(project, {
          type: 'add-call-sheet',
          callSheet: callSheet('cs1', {
            notes: [
              { departmentId: 'd1', text: 'Bring lenses' },
              { text: 'General' },
            ],
          }),
        })
        expectCommand(project, { type: 'remove-department', departmentId: 'd1' }, (next) => {
          expect(next.departments).toEqual([])
          expect(next.contacts).toEqual([ref({ departmentId: 'd2', role: 'Gaffer' })])
          expect(next.callSheets[0]?.notes).toEqual([{ text: 'General' }])
        })
        expect(() => apply(base(), { type: 'remove-department', departmentId: 'missing' })).toThrow(ApplyError)
      },
    },
    {
      type: 'add-location',
      run: () => {
        expectCommand(base(), { type: 'add-location', location: location('loc1') }, (next) => {
          expect(next.locations.map((item) => item.name)).toEqual(['Farmhouse'])
        })
      },
    },
    {
      type: 'update-location',
      run: () => {
        const added = apply(base(), { type: 'add-location', location: location('loc1') })
        expectCommand(
          added,
          {
            type: 'update-location',
            locationId: 'loc1',
            patch: {
              lat: 39.7,
              lon: -86.1,
              hospital: { name: 'General', address: '2 Lane', phone: '555', source: 'manual' },
            },
          },
          (next) => {
            expect(next.locations[0]?.lat).toBe(39.7)
            expect(next.locations[0]?.hospital?.name).toBe('General')
          },
        )
      },
    },
    {
      type: 'remove-location',
      run: () => {
        let project = apply(base(), { type: 'add-location', location: location('loc1') })
        project = apply(project, { type: 'add-scene', scene: scene('s1') })
        project = apply(project, { type: 'update-scene', sceneId: 's1', patch: { locationId: 'loc1' } })
        project = apply(project, { type: 'add-call-sheet', callSheet: callSheet('cs1', { locationIds: ['loc1'] }) })
        expectCommand(project, { type: 'remove-location', locationId: 'loc1' }, (next) => {
          expect(next.locations).toEqual([])
          expect(next.scenes[0]?.locationId).toBeUndefined()
          expect(next.callSheets[0]?.locationIds).toEqual([])
        })
      },
    },
    {
      type: 'add-call-sheet',
      run: () => {
        expectCommand(base(), { type: 'add-call-sheet', callSheet: callSheet('cs1') }, (next) => {
          expect(next.callSheets.map((item) => item.id)).toEqual(['cs1'])
        })
      },
    },
    {
      type: 'update-call-sheet',
      run: () => {
        const added = apply(base(), { type: 'add-call-sheet', callSheet: callSheet('cs1') })
        expectCommand(
          added,
          {
            type: 'update-call-sheet',
            callSheetId: 'cs1',
            patch: {
              forCast: true,
              weather: {
                summary: 'Clear',
                high: '70',
                low: '50',
                fetchedAt: '2026-12-03T12:00:00',
                source: 'manual',
              },
            },
          },
          (next) => {
            expect(next.callSheets[0]?.forCast).toBe(true)
            expect(next.callSheets[0]?.weather?.summary).toBe('Clear')
          },
        )
      },
    },
    {
      type: 'remove-call-sheet',
      run: () => {
        const added = apply(base(), { type: 'add-call-sheet', callSheet: callSheet('cs1') })
        expectCommand(added, { type: 'remove-call-sheet', callSheetId: 'cs1' }, (next) => {
          expect(next.callSheets).toEqual([])
        })
      },
    },
  ]

  for (const item of cases) {
    it(item.type, item.run)
  }

  it('covers every command', () => {
    expect(cases.map((item) => item.type).sort()).toEqual([...commandTypes].sort())
    expect(new Set(commandTypes).size).toBe(commandTypes.length)
  })
})

describe('history', () => {
  it('does not record a failed command', () => {
    const project = base()
    const history = createHistory(project)
    expect(() => commit(history, { type: 'omit-scene', sceneId: 'missing', omitted: true })).toThrow(ApplyError)
    expect(() => apply(project, { type: 'tag', sceneId: 's1' } as unknown as Command)).toThrow(ZodError)
    expect(history.past).toEqual([])
    expect(history.present).toBe(project)
    expect(project.title).toBe('Harvest Moon')
  })

  it('clears redo when a new command arrives', () => {
    let history = commit(createHistory(base()), { type: 'rename-project', title: 'One' })
    history = undo(history)
    history = commit(history, { type: 'rename-project', title: 'Two' })
    expect(history.present.title).toBe('Two')
    expect(history.future).toEqual([])
    expect(redo(history)).toBe(history)
  })

  it('drops documents older than 200 steps', () => {
    expect(HISTORY_LIMIT).toBe(200)
    let history = createHistory(base())
    for (let i = 1; i <= 201; i += 1) {
      history = commit(history, { type: 'rename-project', title: `Cut ${i}` })
    }
    expect(history.past).toHaveLength(200)
    expect(history.present.title).toBe('Cut 201')
    let steps = 0
    while (history.past.length > 0) {
      history = undo(history)
      steps += 1
    }
    expect(steps).toBe(200)
    expect(history.present.title).toBe('Cut 1')
    expect(undo(history)).toBe(history)
  })

  it('does not mutate the document it was given', () => {
    const project = apply(base(), { type: 'add-scene', scene: scene('s1') })
    const scenes = project.scenes
    apply(project, { type: 'rename-project', title: 'Other' })
    expect(project.scenes).toBe(scenes)
    expect(project.title).toBe('Harvest Moon')
  })
})
