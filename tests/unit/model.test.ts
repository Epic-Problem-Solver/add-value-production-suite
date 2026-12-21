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
      type: 'set-workspace',
      run: () => {
        expectCommand(
          base(),
          {
            type: 'set-workspace',
            workspace: { preset: 'short-starter', format: 'film', show: ['budget'] },
          },
          (next) => {
            expect(next.workspace).toEqual({
              preset: 'short-starter',
              format: 'film',
              show: ['budget'],
            })
            expect(next.hiddenModules).not.toContain('script')
            expect(next.hiddenModules).not.toContain('previs')
            expect(next.hiddenModules).not.toContain('calendar')
            expect(next.hiddenModules).not.toContain('contacts')
            expect(next.hiddenModules).not.toContain('budget')
            expect(next.hiddenModules).toContain('stripboard')
          },
        )
        expect(() =>
          apply(base(), {
            type: 'set-workspace',
            workspace: { preset: 'short-starter', format: 'film', show: ['budget', 'budget'] },
          }),
        ).toThrow(ZodError)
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
      type: 'set-script-revision',
      run: () => {
        const withScript = apply(base(), { type: 'set-script', script: script() })
        const withSnap = apply(withScript, {
          type: 'add-snapshot',
          snapshot: {
            id: 'snap1',
            fountain: script().fountain,
            sceneIds: [],
            label: 'White Draft',
            revisionColor: 'white',
            revisionDate: '2026-12-01',
          },
        })
        expectCommand(
          withSnap,
          {
            type: 'set-script-revision',
            revisionColor: 'blue',
            revisionDate: '2026-12-11',
            revisionBaseSnapshotId: 'snap1',
          },
          (next) => {
            expect(next.script?.revisionColor).toBe('blue')
            expect(next.script?.revisionDate).toBe('2026-12-11')
            expect(next.script?.revisionBaseSnapshotId).toBe('snap1')
          },
        )
        const set = apply(withSnap, {
          type: 'set-script-revision',
          revisionColor: 'pink',
          revisionDate: '2026-12-12',
          revisionBaseSnapshotId: 'snap1',
        })
        expectCommand(
          set,
          { type: 'set-script-revision', revisionColor: null, revisionDate: null, revisionBaseSnapshotId: null },
          (next) => {
            expect(next.script?.revisionColor).toBeUndefined()
            expect(next.script?.revisionDate).toBeUndefined()
            expect(next.script?.revisionBaseSnapshotId).toBeUndefined()
          },
        )
        const removed = apply(set, { type: 'remove-snapshot', snapshotId: 'snap1' })
        expect(removed.script?.revisionBaseSnapshotId).toBeUndefined()
        expect(() => apply(base(), { type: 'set-script-revision', revisionColor: 'blue' })).toThrow(ApplyError)
        expect(() =>
          apply(withScript, { type: 'set-script-revision', revisionBaseSnapshotId: 'missing' }),
        ).toThrow(ApplyError)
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
        const added = apply(base(), {
          type: 'add-element',
          element: element('e1', {
            castId: 2,
            photo: 'hash',
            prepStatus: 'sourced',
            vendor: 'Acme Props',
            vendorContactId: 'c1',
          }),
        })
        expectCommand(
          added,
          {
            type: 'update-element',
            elementId: 'e1',
            patch: {
              name: 'Blue umbrella',
              castId: null,
              photo: null,
              prepStatus: 'ready',
              vendor: 'Prop House',
              vendorContactId: null,
              blackoutDates: ['2026-12-05', '2026-12-03'],
            },
          },
          (next) => {
            expect(next.elements[0]?.name).toBe('Blue umbrella')
            expect(next.elements[0]?.castId).toBeUndefined()
            expect(next.elements[0]?.photo).toBeUndefined()
            expect(next.elements[0]?.prepStatus).toBe('ready')
            expect(next.elements[0]?.vendor).toBe('Prop House')
            expect(next.elements[0]?.vendorContactId).toBeUndefined()
            expect(next.elements[0]?.blackoutDates).toEqual(['2026-12-03', '2026-12-05'])
          },
        )
        const cleared = apply(added, {
          type: 'update-element',
          elementId: 'e1',
          patch: { prepStatus: null, vendor: '   ' },
        })
        expect(cleared.elements[0]?.prepStatus).toBeUndefined()
        expect(cleared.elements[0]?.vendor).toBeUndefined()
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
        project = apply(project, {
          type: 'add-continuity',
          entry: {
            id: 'cont1',
            elementId: 'e1',
            storyDay: 'Day 1',
            lookLabel: 'Look 1',
            wardrobe: 'Coat',
            hairMakeup: 'Natural',
            notes: '',
            photos: [],
          },
        })
        project = apply(project, {
          type: 'add-budget-line',
          line: {
            id: 'bl1',
            category: 'cast',
            description: 'Lead hold days',
            rate: 500,
            quantity: 0,
            unit: 'day',
            linkedKind: 'cast-hold-days',
            linkedId: 'e1',
            notes: '',
          },
        })
        expectCommand(project, { type: 'remove-element', elementId: 'e1' }, (next) => {
          expect(next.elements).toEqual([])
          expect(next.scenes[0]?.elementIds).toEqual([])
          expect(next.scenes[0]?.highlights).toEqual([])
          expect(next.contacts[0]?.castElementId).toBeUndefined()
          expect(next.continuity).toEqual([])
          expect(next.budget?.[0]?.linkedId).toBeUndefined()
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
        project = apply(project, {
          type: 'add-continuity',
          entry: {
            id: 'cont-keep',
            elementId: 'e1',
            storyDay: 'Day 1',
            lookLabel: 'Look 1',
            wardrobe: 'Jacket',
            hairMakeup: '',
            notes: 'Clean',
            photos: ['p1'],
          },
        })
        project = apply(project, {
          type: 'add-continuity',
          entry: {
            id: 'cont-drop',
            elementId: 'e2',
            storyDay: 'Day 1',
            lookLabel: '',
            wardrobe: '',
            hairMakeup: 'Mud',
            notes: 'Wet hem',
            photos: ['p2'],
          },
        })
        expectCommand(project, { type: 'merge-elements', keepId: 'e1', dropIds: ['e2'] }, (next) => {
          expect(next.elements.map((item) => item.id)).toEqual(['e1'])
          expect(next.elements[0]?.categoryIds).toEqual(['cat-p', 'cat-w'])
          expect(next.elements[0]?.castId).toBe(1)
          expect(next.scenes[0]?.elementIds).toEqual(['e1'])
          expect(next.scenes[0]?.highlights[0]?.elementId).toBe('e1')
          expect(next.contacts[0]?.castElementId).toBe('e1')
          expect(next.continuity).toHaveLength(1)
          expect(next.continuity?.[0]).toMatchObject({
            elementId: 'e1',
            storyDay: 'Day 1',
            lookLabel: 'Look 1',
            wardrobe: 'Jacket',
            hairMakeup: 'Mud',
            notes: 'Clean\nWet hem',
            photos: ['p1', 'p2'],
          })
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
          {
            type: 'update-schedule',
            scheduleId: 'sch1',
            patch: {
              name: 'Main',
              startDate: '2026-12-03',
              unit: 'Main Unit',
              nonShootDays: [{ date: '2026-12-05', kind: 'off', label: 'Rest' }],
            },
          },
          (next) => {
            expect(next.schedules[0]).toMatchObject({
              name: 'Main',
              startDate: '2026-12-03',
              unit: 'Main Unit',
              nonShootDays: [{ date: '2026-12-05', kind: 'off', label: 'Rest' }],
            })
          },
        )
        const dated = apply(base(), {
          type: 'update-schedule',
          scheduleId: 'sch1',
          patch: {
            startDate: '2026-12-03',
            unit: '2nd Unit',
            nonShootDays: [{ date: '2026-12-06', kind: 'travel' }],
          },
        })
        expectCommand(
          dated,
          { type: 'update-schedule', scheduleId: 'sch1', patch: { startDate: null, unit: null, nonShootDays: null } },
          (next) => {
            expect(next.schedules[0]?.startDate).toBeUndefined()
            expect(next.schedules[0]?.unit).toBeUndefined()
            expect(next.schedules[0]?.nonShootDays).toBeUndefined()
          },
        )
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
              blackoutDates: ['2026-12-10'],
            },
          },
          (next) => {
            expect(next.locations[0]?.lat).toBe(39.7)
            expect(next.locations[0]?.hospital?.name).toBe('General')
            expect(next.locations[0]?.blackoutDates).toEqual(['2026-12-10'])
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
        project = apply(project, {
          type: 'add-calendar-event',
          event: {
            id: 'ce1',
            date: '2026-12-01',
            kind: 'scout',
            title: 'Tech scout',
            notes: '',
            locationId: 'loc1',
          },
        })
        project = apply(project, {
          type: 'add-budget-line',
          line: {
            id: 'bl1',
            category: 'locations',
            description: 'Farmhouse fee',
            rate: 1200,
            quantity: 0,
            unit: 'day',
            linkedKind: 'location-days',
            linkedId: 'loc1',
            notes: '',
          },
        })
        expectCommand(project, { type: 'remove-location', locationId: 'loc1' }, (next) => {
          expect(next.locations).toEqual([])
          expect(next.scenes[0]?.locationId).toBeUndefined()
          expect(next.callSheets[0]?.locationIds).toEqual([])
          expect(next.calendarEvents?.[0]?.locationId).toBeUndefined()
          expect(next.budget?.[0]?.linkedId).toBeUndefined()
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
    {
      type: 'add-snapshot',
      run: () => {
        expectCommand(
          base(),
          {
            type: 'add-snapshot',
            snapshot: {
              id: 'snap1',
              fountain: 'INT. BARN - DAY\n\nAction.\n',
              sceneIds: ['s1'],
              label: 'Draft 1',
              createdAt: '2026-12-08T12:00:00Z',
            },
          },
          (next) => {
            expect(next.snapshots.map((item) => item.id)).toEqual(['snap1'])
            expect(next.snapshots[0]?.label).toBe('Draft 1')
          },
        )
      },
    },
    {
      type: 'remove-snapshot',
      run: () => {
        const added = apply(base(), {
          type: 'add-snapshot',
          snapshot: { id: 'snap1', fountain: 'INT. BARN - DAY\n', sceneIds: [] },
        })
        expectCommand(added, { type: 'remove-snapshot', snapshotId: 'snap1' }, (next) => {
          expect(next.snapshots).toEqual([])
        })
      },
    },
    {
      type: 'add-media',
      run: () => {
        expectCommand(
          base(),
          { type: 'add-media', hash: 'abc123', media: { mime: 'image/png', bytes: 42, name: 'frame.png' } },
          (next) => {
            expect(next.media.abc123?.name).toBe('frame.png')
          },
        )
      },
    },
    {
      type: 'add-shot-list',
      run: () => {
        expectCommand(
          base(),
          {
            type: 'add-shot-list',
            shotList: { id: 'sl1', name: 'Day 1 Shots', shots: [] },
          },
          (next) => {
            expect(next.shotLists.map((item) => item.id)).toEqual(['sl1'])
          },
        )
      },
    },
    {
      type: 'update-shot-list',
      run: () => {
        const added = apply(base(), {
          type: 'add-shot-list',
          shotList: { id: 'sl1', name: 'Day 1', shots: [] },
        })
        expectCommand(
          added,
          {
            type: 'update-shot-list',
            shotListId: 'sl1',
            patch: {
              name: 'Main Unit',
              group: 'Act 1',
              shots: [
                {
                  id: 'sh1',
                  number: '1A',
                  description: 'Wide on barn',
                  size: 'Wide',
                  angle: 'Eye level',
                  movement: 'Static',
                  lens: '35mm',
                  equipment: 'Tripod',
                  notes: '',
                },
              ],
            },
          },
          (next) => {
            expect(next.shotLists[0]?.name).toBe('Main Unit')
            expect(next.shotLists[0]?.shots).toHaveLength(1)
          },
        )
      },
    },
    {
      type: 'remove-shot-list',
      run: () => {
        const added = apply(base(), {
          type: 'add-shot-list',
          shotList: { id: 'sl1', name: 'Day 1', shots: [] },
        })
        expectCommand(added, { type: 'remove-shot-list', shotListId: 'sl1' }, (next) => {
          expect(next.shotLists).toEqual([])
        })
      },
    },
    {
      type: 'add-storyboard',
      run: () => {
        expectCommand(
          base(),
          {
            type: 'add-storyboard',
            storyboard: { id: 'sb1', name: 'Scene 1 Boards', frames: [] },
          },
          (next) => {
            expect(next.storyboards.map((item) => item.id)).toEqual(['sb1'])
          },
        )
      },
    },
    {
      type: 'update-storyboard',
      run: () => {
        const added = apply(base(), {
          type: 'add-storyboard',
          storyboard: { id: 'sb1', name: 'Scene 1', frames: [] },
        })
        expectCommand(
          added,
          {
            type: 'update-storyboard',
            storyboardId: 'sb1',
            patch: {
              name: 'Barn Sequence',
              aspectRatio: '2.39:1',
              frames: [
                {
                  id: 'fr1',
                  number: '1',
                  title: 'Establishing',
                  notes: 'Dawn fog',
                  durationSec: 4.5,
                },
              ],
              audioTracks: [
                {
                  id: 'aud1',
                  name: 'Temp Score',
                  kind: 'music',
                  mediaHash: 'hash-audio-1',
                  startSec: 0,
                  volume: 0.8,
                  muted: false,
                },
              ],
            },
          },
          (next) => {
            expect(next.storyboards[0]?.name).toBe('Barn Sequence')
            expect(next.storyboards[0]?.aspectRatio).toBe('2.39:1')
            expect(next.storyboards[0]?.frames).toHaveLength(1)
            expect(next.storyboards[0]?.frames[0]?.durationSec).toBe(4.5)
            expect(next.storyboards[0]?.audioTracks).toHaveLength(1)
          },
        )
      },
    },
    {
      type: 'remove-storyboard',
      run: () => {
        const added = apply(base(), {
          type: 'add-storyboard',
          storyboard: { id: 'sb1', name: 'Scene 1', frames: [] },
        })
        expectCommand(added, { type: 'remove-storyboard', storyboardId: 'sb1' }, (next) => {
          expect(next.storyboards).toEqual([])
        })
      },
    },
    {
      type: 'add-mood-board',
      run: () => {
        expectCommand(
          base(),
          {
            type: 'add-mood-board',
            moodBoard: {
              id: 'mb1',
              name: 'Act 1 Palette',
              scope: 'overall',
              notes: 'Warm twilight',
              items: [],
            },
          },
          (next) => {
            expect(next.moodBoards?.map((item) => item.id)).toEqual(['mb1'])
          },
        )
      },
    },
    {
      type: 'update-mood-board',
      run: () => {
        const added = apply(base(), {
          type: 'add-mood-board',
          moodBoard: {
            id: 'mb1',
            name: 'Lookbook',
            scope: 'overall',
            notes: '',
            items: [],
          },
        })
        expectCommand(
          added,
          {
            type: 'update-mood-board',
            moodBoardId: 'mb1',
            patch: {
              name: 'Barn Look',
              scope: 'location',
              targetId: 'loc1',
              notes: 'Dusty sunbeams',
              items: [
                {
                  id: 'mbi1',
                  image: 'hash-img-1',
                  caption: 'Golden hour',
                  notes: 'Backlight',
                  palette: [{ r: 210, g: 140, b: 60 }],
                },
              ],
            },
          },
          (next) => {
            expect(next.moodBoards?.[0]?.name).toBe('Barn Look')
            expect(next.moodBoards?.[0]?.scope).toBe('location')
            expect(next.moodBoards?.[0]?.targetId).toBe('loc1')
            expect(next.moodBoards?.[0]?.items).toHaveLength(1)
          },
        )
      },
    },
    {
      type: 'remove-mood-board',
      run: () => {
        const added = apply(base(), {
          type: 'add-mood-board',
          moodBoard: { id: 'mb1', name: 'Lookbook', scope: 'overall', notes: '', items: [] },
        })
        expectCommand(added, { type: 'remove-mood-board', moodBoardId: 'mb1' }, (next) => {
          expect(next.moodBoards).toEqual([])
        })
      },
    },
    {
      type: 'add-floor-plan',
      run: () => {
        expectCommand(
          base(),
          {
            type: 'add-floor-plan',
            floorPlan: {
              id: 'fp1',
              name: 'Barn Blocking',
              notes: '',
              width: 800,
              height: 500,
              items: [],
            },
          },
          (next) => {
            expect(next.floorPlans?.map((item) => item.id)).toEqual(['fp1'])
          },
        )
      },
    },
    {
      type: 'update-floor-plan',
      run: () => {
        const added = apply(base(), {
          type: 'add-floor-plan',
          floorPlan: {
            id: 'fp1',
            name: 'Barn Blocking',
            notes: '',
            width: 800,
            height: 500,
            items: [],
          },
        })
        expectCommand(
          added,
          {
            type: 'update-floor-plan',
            floorPlanId: 'fp1',
            patch: {
              name: 'Barn Setup A',
              sceneId: 's1',
              notes: 'Wide master',
              items: [
                {
                  id: 'fpi1',
                  kind: 'camera',
                  label: 'Cam A',
                  x: 200,
                  y: 250,
                  rotation: 15,
                  lens: '35mm',
                  fovDeg: 54,
                },
              ],
            },
          },
          (next) => {
            expect(next.floorPlans?.[0]?.name).toBe('Barn Setup A')
            expect(next.floorPlans?.[0]?.sceneId).toBe('s1')
            expect(next.floorPlans?.[0]?.items).toHaveLength(1)
          },
        )
      },
    },
    {
      type: 'remove-floor-plan',
      run: () => {
        const added = apply(base(), {
          type: 'add-floor-plan',
          floorPlan: { id: 'fp1', name: 'Barn', notes: '', width: 800, height: 500, items: [] },
        })
        expectCommand(added, { type: 'remove-floor-plan', floorPlanId: 'fp1' }, (next) => {
          expect(next.floorPlans).toEqual([])
        })
      },
    },
    {
      type: 'add-continuity',
      run: () => {
        const ready = apply(base(), { type: 'add-element', element: element('e1', { name: 'MAYA', castId: 1 }) })
        expectCommand(
          ready,
          {
            type: 'add-continuity',
            entry: {
              id: 'cont1',
              elementId: 'e1',
              storyDay: 'Day 1',
              lookLabel: 'Look 1 — Barn Coat',
              wardrobe: 'Canvas jacket',
              hairMakeup: 'Braided hair',
              notes: 'Light dust on sleeves',
              photos: ['hash-1'],
            },
          },
          (next) => {
            expect(next.continuity).toHaveLength(1)
            expect(next.continuity?.[0]?.lookLabel).toBe('Look 1 — Barn Coat')
          },
        )
        expect(() =>
          apply(base(), {
            type: 'add-continuity',
            entry: {
              id: 'cont1',
              elementId: 'missing',
              storyDay: 'Day 1',
              lookLabel: '',
              wardrobe: '',
              hairMakeup: '',
              notes: '',
              photos: [],
            },
          }),
        ).toThrow(ApplyError)
      },
    },
    {
      type: 'update-continuity',
      run: () => {
        let ready = apply(base(), { type: 'add-element', element: element('e1', { name: 'MAYA', castId: 1 }) })
        ready = apply(ready, {
          type: 'add-continuity',
          entry: {
            id: 'cont1',
            elementId: 'e1',
            storyDay: 'Day 1',
            lookLabel: 'Look 1',
            wardrobe: 'Coat',
            hairMakeup: 'Clean',
            notes: '',
            photos: [],
          },
        })
        expectCommand(
          ready,
          {
            type: 'update-continuity',
            entryId: 'cont1',
            patch: {
              storyDay: 'Day 2',
              lookLabel: 'Look 2 — Rain',
              wardrobe: 'Wet raincoat',
              hairMakeup: 'Damp hair',
              notes: 'Keep spray bottle handy',
              photos: ['hash-2', 'hash-2'],
            },
          },
          (next) => {
            expect(next.continuity?.[0]).toMatchObject({
              storyDay: 'Day 2',
              lookLabel: 'Look 2 — Rain',
              wardrobe: 'Wet raincoat',
              hairMakeup: 'Damp hair',
              notes: 'Keep spray bottle handy',
              photos: ['hash-2'],
            })
          },
        )
      },
    },
    {
      type: 'remove-continuity',
      run: () => {
        let ready = apply(base(), { type: 'add-element', element: element('e1', { name: 'MAYA', castId: 1 }) })
        ready = apply(ready, {
          type: 'add-continuity',
          entry: {
            id: 'cont1',
            elementId: 'e1',
            storyDay: 'Day 1',
            lookLabel: 'Look 1',
            wardrobe: '',
            hairMakeup: '',
            notes: '',
            photos: [],
          },
        })
        expectCommand(ready, { type: 'remove-continuity', entryId: 'cont1' }, (next) => {
          expect(next.continuity).toEqual([])
        })
      },
    },
    {
      type: 'add-calendar-event',
      run: () => {
        const ready = apply(base(), { type: 'add-location', location: location('loc1') })
        expectCommand(
          ready,
          {
            type: 'add-calendar-event',
            event: {
              id: 'ev1',
              date: '2026-12-01',
              endDate: '2026-12-02',
              kind: 'scout',
              title: 'Tech scout',
              notes: 'Meet at 09:00',
              locationId: 'loc1',
            },
          },
          (next) => {
            expect(next.calendarEvents).toHaveLength(1)
            expect(next.calendarEvents?.[0]?.locationId).toBe('loc1')
          },
        )
        expect(() =>
          apply(base(), {
            type: 'add-calendar-event',
            event: {
              id: 'ev2',
              date: '2026-12-05',
              kind: 'prep',
              title: 'Bad loc',
              notes: '',
              locationId: 'missing',
            },
          }),
        ).toThrow(ApplyError)
      },
    },
    {
      type: 'update-calendar-event',
      run: () => {
        let ready = apply(base(), { type: 'add-location', location: location('loc1') })
        ready = apply(ready, {
          type: 'add-calendar-event',
          event: {
            id: 'ev1',
            date: '2026-12-01',
            endDate: '2026-12-02',
            kind: 'prep',
            title: 'Prep meeting',
            notes: '',
            locationId: 'loc1',
          },
        })
        expectCommand(
          ready,
          {
            type: 'update-calendar-event',
            eventId: 'ev1',
            patch: {
              title: 'Camera prep',
              kind: 'gear',
              date: '2026-12-03',
              endDate: null,
              locationId: null,
              notes: 'Check lenses',
            },
          },
          (next) => {
            expect(next.calendarEvents?.[0]).toEqual({
              id: 'ev1',
              date: '2026-12-03',
              kind: 'gear',
              title: 'Camera prep',
              notes: 'Check lenses',
            })
          },
        )
      },
    },
    {
      type: 'remove-calendar-event',
      run: () => {
        const added = apply(base(), {
          type: 'add-calendar-event',
          event: { id: 'ev1', date: '2026-12-01', kind: 'wrap', title: 'Wrap party', notes: '' },
        })
        expectCommand(added, { type: 'remove-calendar-event', eventId: 'ev1' }, (next) => {
          expect(next.calendarEvents).toEqual([])
        })
      },
    },
    {
      type: 'add-prep-task',
      run: () => {
        expectCommand(
          base(),
          {
            type: 'add-prep-task',
            task: {
              id: 'task1',
              title: 'Book camera package',
              department: 'Camera',
              dueDate: '2026-11-28',
              done: false,
              notes: 'Confirm matte box',
            },
          },
          (next) => {
            expect(next.prepTasks).toHaveLength(1)
            expect(next.prepTasks?.[0]?.title).toBe('Book camera package')
          },
        )
      },
    },
    {
      type: 'update-prep-task',
      run: () => {
        const added = apply(base(), {
          type: 'add-prep-task',
          task: {
            id: 'task1',
            title: 'Book camera package',
            department: 'Camera',
            dueDate: '2026-11-28',
            done: false,
            assigneeContactId: 'c1',
            notes: '',
          },
        })
        expectCommand(
          added,
          {
            type: 'update-prep-task',
            taskId: 'task1',
            patch: {
              title: 'Confirm camera rental',
              department: 'Production',
              dueDate: null,
              done: true,
              assigneeContactId: null,
              notes: 'Signed PO',
            },
          },
          (next) => {
            expect(next.prepTasks?.[0]).toEqual({
              id: 'task1',
              title: 'Confirm camera rental',
              department: 'Production',
              done: true,
              notes: 'Signed PO',
            })
          },
        )
      },
    },
    {
      type: 'remove-prep-task',
      run: () => {
        const added = apply(base(), {
          type: 'add-prep-task',
          task: { id: 'task1', title: 'Call sheets', department: 'Production', done: false, notes: '' },
        })
        expectCommand(added, { type: 'remove-prep-task', taskId: 'task1' }, (next) => {
          expect(next.prepTasks).toEqual([])
        })
      },
    },
    {
      type: 'add-budget-line',
      run: () => {
        const ready = apply(base(), { type: 'add-element', element: element('e1', { name: 'MAYA', castId: 1 }) })
        expectCommand(
          ready,
          {
            type: 'add-budget-line',
            line: {
              id: 'bl1',
              category: 'cast',
              description: 'Maya hold rate',
              rate: 400,
              quantity: 0,
              unit: 'day',
              linkedKind: 'cast-hold-days',
              linkedId: 'e1',
              actual: 200,
              notes: 'SAG scale',
            },
          },
          (next) => {
            expect(next.budget).toHaveLength(1)
            expect(next.budget?.[0]?.linkedId).toBe('e1')
          },
        )
      },
    },
    {
      type: 'update-budget-line',
      run: () => {
        let ready = apply(base(), { type: 'add-element', element: element('e1', { name: 'MAYA', castId: 1 }) })
        ready = apply(ready, {
          type: 'add-budget-line',
          line: {
            id: 'bl1',
            category: 'cast',
            description: 'Maya hold rate',
            rate: 400,
            quantity: 0,
            unit: 'day',
            linkedKind: 'cast-hold-days',
            linkedId: 'e1',
            actual: 200,
            notes: '',
          },
        })
        expectCommand(
          ready,
          {
            type: 'update-budget-line',
            lineId: 'bl1',
            patch: {
              category: 'crew',
              description: 'Gaffer package',
              rate: 750,
              quantity: 3,
              unit: 'flat',
              linkedKind: 'manual',
              actual: null,
              notes: 'Includes van',
            },
          },
          (next) => {
            expect(next.budget?.[0]).toEqual({
              id: 'bl1',
              category: 'crew',
              description: 'Gaffer package',
              rate: 750,
              quantity: 3,
              unit: 'flat',
              linkedKind: 'manual',
              notes: 'Includes van',
            })
          },
        )
      },
    },
    {
      type: 'remove-budget-line',
      run: () => {
        const added = apply(base(), {
          type: 'add-budget-line',
          line: {
            id: 'bl1',
            category: 'gear',
            description: 'Camera rental',
            rate: 1500,
            quantity: 1,
            unit: 'week',
            notes: '',
          },
        })
        expectCommand(added, { type: 'remove-budget-line', lineId: 'bl1' }, (next) => {
          expect(next.budget).toEqual([])
        })
      },
    },
    {
      type: 'set-budget-currency',
      run: () => {
        expectCommand(base(), { type: 'set-budget-currency', currency: 'eur' }, (next) => {
          expect(next.budgetCurrency).toBe('EUR')
        })
      },
    },
    {
      type: 'add-dpr',
      run: () => {
        expectCommand(
          base(),
          {
            type: 'add-dpr',
            report: {
              id: 'dpr1',
              dayId: 'day1',
              scheduleId: 'sch1',
              date: '2026-12-01',
              crewCall: '07:00',
              firstShot: '07:45',
              completedSceneIds: ['s1', 's1'],
              completedShotIds: ['sh1'],
              delays: 'Rain 15m',
              notes: 'Smooth wrap',
            },
          },
          (next) => {
            expect(next.productionReports).toHaveLength(1)
            expect(next.productionReports?.[0]?.completedSceneIds).toEqual(['s1'])
            expect(next.productionReports?.[0]?.crewCall).toBe('07:00')
          },
        )
      },
    },
    {
      type: 'update-dpr',
      run: () => {
        const added = apply(base(), {
          type: 'add-dpr',
          report: {
            id: 'dpr1',
            dayId: 'day1',
            scheduleId: 'sch1',
            date: '2026-12-01',
            crewCall: '07:00',
            firstShot: '07:45',
            completedSceneIds: ['s1'],
            completedShotIds: [],
            delays: '',
            notes: '',
          },
        })
        expectCommand(
          added,
          {
            type: 'update-dpr',
            reportId: 'dpr1',
            patch: {
              crewCall: '06:30',
              firstShot: null,
              mealIn: '13:00',
              mealOut: '13:30',
              secondMealIn: '19:00',
              secondMealOut: '19:30',
              cameraWrap: '20:15',
              completedSceneIds: ['s1', 's2'],
              completedShotIds: ['sh1', 'sh2'],
              delays: 'Generator swap',
              notes: 'All coverage complete',
            },
          },
          (next) => {
            expect(next.productionReports?.[0]).toEqual({
              id: 'dpr1',
              dayId: 'day1',
              scheduleId: 'sch1',
              date: '2026-12-01',
              crewCall: '06:30',
              mealIn: '13:00',
              mealOut: '13:30',
              secondMealIn: '19:00',
              secondMealOut: '19:30',
              cameraWrap: '20:15',
              completedSceneIds: ['s1', 's2'],
              completedShotIds: ['sh1', 'sh2'],
              delays: 'Generator swap',
              notes: 'All coverage complete',
            })
          },
        )
      },
    },
    {
      type: 'remove-dpr',
      run: () => {
        const added = apply(base(), {
          type: 'add-dpr',
          report: {
            id: 'dpr1',
            dayId: 'day1',
            scheduleId: 'sch1',
            completedSceneIds: [],
            completedShotIds: [],
            delays: '',
            notes: '',
          },
        })
        expectCommand(added, { type: 'remove-dpr', reportId: 'dpr1' }, (next) => {
          expect(next.productionReports).toEqual([])
        })
      },
    },
    {
      type: 'add-take-log',
      run: () => {
        expectCommand(
          base(),
          {
            type: 'add-take-log',
            take: {
              id: 'tk1',
              sceneId: 's1',
              sceneNumber: '1',
              shotNumber: '1A',
              takeNumber: '1',
              circled: true,
              lens: '35mm',
              cameraRoll: 'A001',
              soundRoll: 'S001',
              durationSec: 42,
              continuityNotes: 'Cup in left hand',
              photo: 'hash1',
            },
          },
          (next) => {
            expect(next.takeLogs).toHaveLength(1)
            expect(next.takeLogs?.[0]?.circled).toBe(true)
            expect(next.takeLogs?.[0]?.photo).toBe('hash1')
          },
        )
      },
    },
    {
      type: 'update-take-log',
      run: () => {
        const added = apply(base(), {
          type: 'add-take-log',
          take: {
            id: 'tk1',
            sceneId: 's1',
            sceneNumber: '1',
            shotNumber: '1A',
            takeNumber: '1',
            circled: false,
            lens: '35mm',
            cameraRoll: 'A001',
            soundRoll: 'S001',
            durationSec: 30,
            continuityNotes: '',
            photo: 'hash1',
          },
        })
        expectCommand(
          added,
          {
            type: 'update-take-log',
            takeId: 'tk1',
            patch: {
              sceneId: null,
              shotNumber: '1B',
              takeNumber: '2',
              circled: true,
              lens: '50mm',
              cameraRoll: 'A002',
              soundRoll: 'S002',
              durationSec: null,
              continuityNotes: 'Print take',
              photo: null,
            },
          },
          (next) => {
            expect(next.takeLogs?.[0]).toEqual({
              id: 'tk1',
              sceneNumber: '1',
              shotNumber: '1B',
              takeNumber: '2',
              circled: true,
              lens: '50mm',
              cameraRoll: 'A002',
              soundRoll: 'S002',
              continuityNotes: 'Print take',
            })
          },
        )
      },
    },
    {
      type: 'remove-take-log',
      run: () => {
        const added = apply(base(), {
          type: 'add-take-log',
          take: {
            id: 'tk1',
            sceneNumber: '1',
            shotNumber: '1A',
            takeNumber: '1',
            circled: false,
            lens: '',
            cameraRoll: '',
            soundRoll: '',
            continuityNotes: '',
          },
        })
        expectCommand(added, { type: 'remove-take-log', takeId: 'tk1' }, (next) => {
          expect(next.takeLogs).toEqual([])
        })
      },
    },
    {
      type: 'add-gear-item',
      run: () => {
        expectCommand(
          base(),
          {
            type: 'add-gear-item',
            item: {
              id: 'g1',
              name: 'FX6 Camera Body',
              department: 'Camera',
              ownership: 'rented',
              vendor: 'LensRentals',
              quantity: 2,
              dayIds: ['day1', 'day1'],
              packed: true,
              returned: false,
              notes: 'Includes 2x V-mount batteries',
            },
          },
          (next) => {
            expect(next.gearItems).toHaveLength(1)
            expect(next.gearItems?.[0]?.dayIds).toEqual(['day1'])
            expect(next.gearItems?.[0]?.vendor).toBe('LensRentals')
          },
        )
      },
    },
    {
      type: 'update-gear-item',
      run: () => {
        const added = apply(base(), {
          type: 'add-gear-item',
          item: {
            id: 'g1',
            name: 'FX6 Camera Body',
            department: 'Camera',
            ownership: 'rented',
            vendor: 'LensRentals',
            quantity: 1,
            dayIds: ['day1'],
            packed: false,
            returned: false,
            notes: '',
          },
        })
        expectCommand(
          added,
          {
            type: 'update-gear-item',
            itemId: 'g1',
            patch: {
              name: 'FX6 Kit',
              department: 'G&E',
              ownership: 'owned',
              vendor: null,
              quantity: 3,
              dayIds: ['day1', 'day2'],
              packed: true,
              returned: true,
              notes: 'Checked in clean',
            },
          },
          (next) => {
            expect(next.gearItems?.[0]).toEqual({
              id: 'g1',
              name: 'FX6 Kit',
              department: 'G&E',
              ownership: 'owned',
              quantity: 3,
              dayIds: ['day1', 'day2'],
              packed: true,
              returned: true,
              notes: 'Checked in clean',
            })
          },
        )
      },
    },
    {
      type: 'remove-gear-item',
      run: () => {
        const added = apply(base(), {
          type: 'add-gear-item',
          item: {
            id: 'g1',
            name: 'C-Stand',
            department: 'Grip & Electric',
            ownership: 'owned',
            quantity: 4,
            dayIds: [],
            packed: false,
            returned: false,
            notes: '',
          },
        })
        expectCommand(added, { type: 'remove-gear-item', itemId: 'g1' }, (next) => {
          expect(next.gearItems).toEqual([])
        })
      },
    },
    {
      type: 'add-idea',
      run: () => {
        expectCommand(
          base(),
          {
            type: 'add-idea',
            idea: {
              id: 'idea1',
              kind: 'note',
              title: 'Barn rain beat',
              text: 'Lantern flickers on entry.',
              tags: ['lighting'],
              createdAt: '2026-12-12T00:00:00.000Z',
            },
          },
          (next) => {
            expect(next.ideas?.map((item) => item.id)).toEqual(['idea1'])
          },
        )
      },
    },
    {
      type: 'update-idea',
      run: () => {
        const added = apply(base(), {
          type: 'add-idea',
          idea: {
            id: 'idea1',
            kind: 'note',
            title: 'Old title',
            text: '',
            tags: [],
            createdAt: '2026-12-12T00:00:00.000Z',
          },
        })
        expectCommand(
          added,
          {
            type: 'update-idea',
            ideaId: 'idea1',
            patch: { title: 'Updated beat', text: 'Refined note', tags: ['sound'] },
          },
          (next) => {
            expect(next.ideas?.[0]?.title).toBe('Updated beat')
            expect(next.ideas?.[0]?.tags).toEqual(['sound'])
          },
        )
      },
    },
    {
      type: 'remove-idea',
      run: () => {
        const added = apply(base(), {
          type: 'add-idea',
          idea: {
            id: 'idea1',
            kind: 'note',
            title: 'Temp',
            text: '',
            tags: [],
            createdAt: '2026-12-12T00:00:00.000Z',
          },
        })
        expectCommand(added, { type: 'remove-idea', ideaId: 'idea1' }, (next) => {
          expect(next.ideas).toEqual([])
        })
      },
    },
    {
      type: 'add-previs-sequence',
      run: () => {
        expectCommand(
          base(),
          {
            type: 'add-previs-sequence',
            sequence: {
              id: 'seq1',
              name: 'Act 1 Pre-Vis',
              fps: 24,
              resolution: '1920x1080',
              aspectRatio: '16:9',
              startTimecodeSec: 3600,
              tracks: [
                { id: 'v1', name: 'V1', kind: 'video', muted: false, solo: false, locked: false, volume: 1, opacity: 1 },
              ],
              clips: [],
              markers: [],
            },
          },
          (next) => {
            expect(next.previsSequences?.map((item) => item.id)).toEqual(['seq1'])
          },
        )
      },
    },
    {
      type: 'update-previs-sequence',
      run: () => {
        const added = apply(base(), {
          type: 'add-previs-sequence',
          sequence: {
            id: 'seq1',
            name: 'Act 1',
            fps: 24,
            resolution: '1920x1080',
            aspectRatio: '16:9',
            startTimecodeSec: 3600,
            tracks: [
              { id: 'v1', name: 'V1', kind: 'video', muted: false, solo: false, locked: false, volume: 1, opacity: 1 },
            ],
            clips: [],
            markers: [],
          },
        })
        expectCommand(
          added,
          {
            type: 'update-previs-sequence',
            sequenceId: 'seq1',
            patch: { name: 'Act 1 Locked', fps: 23.976, aspectRatio: '2.39:1' },
          },
          (next) => {
            expect(next.previsSequences?.[0]?.name).toBe('Act 1 Locked')
            expect(next.previsSequences?.[0]?.fps).toBe(23.976)
            expect(next.previsSequences?.[0]?.aspectRatio).toBe('2.39:1')
          },
        )
      },
    },
    {
      type: 'remove-previs-sequence',
      run: () => {
        const added = apply(base(), {
          type: 'add-previs-sequence',
          sequence: {
            id: 'seq1',
            name: 'Temp',
            fps: 24,
            resolution: '1920x1080',
            aspectRatio: '16:9',
            startTimecodeSec: 3600,
            tracks: [
              { id: 'v1', name: 'V1', kind: 'video', muted: false, solo: false, locked: false, volume: 1, opacity: 1 },
            ],
            clips: [],
            markers: [],
          },
        })
        expectCommand(added, { type: 'remove-previs-sequence', sequenceId: 'seq1' }, (next) => {
          expect(next.previsSequences).toEqual([])
        })
      },
    },
    {
      type: 'upsert-casting-role',
      run: () => {
        const withCast = apply(base(), { type: 'add-element', element: element('el-role', { name: 'MAYA' }) })
        expectCommand(
          withCast,
          {
            type: 'upsert-casting-role',
            role: {
              elementId: 'el-role',
              roleType: 'lead',
              ageRange: '28-35',
              description: 'Lead detective.',
              targetDayRate: 600,
            },
          },
          (next) => {
            expect(next.castingRoles?.[0]?.elementId).toBe('el-role')
            expect(next.castingRoles?.[0]?.roleType).toBe('lead')
          },
        )
      },
    },
    {
      type: 'add-casting-candidate',
      run: () => {
        expectCommand(
          base(),
          {
            type: 'add-casting-candidate',
            candidate: {
              id: 'cand1',
              name: 'Elena Vance',
              bio: 'Indie drama lead.',
              directorNotes: '',
              castingNotes: '',
            },
          },
          (next) => {
            expect(next.castingCandidates?.map((cand) => cand.id)).toEqual(['cand1'])
          },
        )
      },
    },
    {
      type: 'update-casting-candidate',
      run: () => {
        const added = apply(base(), {
          type: 'add-casting-candidate',
          candidate: {
            id: 'cand1',
            name: 'Elena Vance',
            bio: '',
            directorNotes: '',
            castingNotes: '',
          },
        })
        expectCommand(
          added,
          {
            type: 'update-casting-candidate',
            candidateId: 'cand1',
            patch: { bio: 'Updated bio', unionStatus: 'sag-aftra', dayRate: 700 },
          },
          (next) => {
            expect(next.castingCandidates?.[0]?.bio).toBe('Updated bio')
            expect(next.castingCandidates?.[0]?.unionStatus).toBe('sag-aftra')
            expect(next.castingCandidates?.[0]?.dayRate).toBe(700)
          },
        )
      },
    },
    {
      type: 'remove-casting-candidate',
      run: () => {
        const added = apply(base(), {
          type: 'add-casting-candidate',
          candidate: {
            id: 'cand1',
            name: 'Elena Vance',
            bio: '',
            directorNotes: '',
            castingNotes: '',
          },
        })
        expectCommand(added, { type: 'remove-casting-candidate', candidateId: 'cand1' }, (next) => {
          expect(next.castingCandidates).toEqual([])
        })
      },
    },
    {
      type: 'add-casting-consideration',
      run: () => {
        const setup = apply(base(), {
          type: 'batch',
          commands: [
            { type: 'add-element', element: element('el-role', { name: 'MAYA' }) },
            {
              type: 'add-casting-candidate',
              candidate: { id: 'cand1', name: 'Elena Vance', bio: '', directorNotes: '', castingNotes: '' },
            },
          ],
        })
        expectCommand(
          setup,
          {
            type: 'add-casting-consideration',
            consideration: {
              id: 'cons1',
              elementId: 'el-role',
              candidateId: 'cand1',
              stage: 'self-tape',
              auditionTapes: [],
              directorNotes: '',
              castingNotes: '',
            },
          },
          (next) => {
            expect(next.castingConsiderations?.map((item) => item.id)).toEqual(['cons1'])
          },
        )
      },
    },
    {
      type: 'update-casting-consideration',
      run: () => {
        const setup = apply(base(), {
          type: 'batch',
          commands: [
            { type: 'add-element', element: element('el-role', { name: 'MAYA' }) },
            {
              type: 'add-casting-candidate',
              candidate: { id: 'cand1', name: 'Elena Vance', bio: '', directorNotes: '', castingNotes: '' },
            },
            {
              type: 'add-casting-consideration',
              consideration: {
                id: 'cons1',
                elementId: 'el-role',
                candidateId: 'cand1',
                stage: 'self-tape',
                auditionTapes: [],
                directorNotes: '',
                castingNotes: '',
              },
            },
          ],
        })
        expectCommand(
          setup,
          {
            type: 'update-casting-consideration',
            considerationId: 'cons1',
            patch: { stage: 'callback', directorNotes: 'Strong read' },
          },
          (next) => {
            expect(next.castingConsiderations?.[0]?.stage).toBe('callback')
            expect(next.castingConsiderations?.[0]?.directorNotes).toBe('Strong read')
          },
        )
      },
    },
    {
      type: 'remove-casting-consideration',
      run: () => {
        const setup = apply(base(), {
          type: 'batch',
          commands: [
            { type: 'add-element', element: element('el-role', { name: 'MAYA' }) },
            {
              type: 'add-casting-candidate',
              candidate: { id: 'cand1', name: 'Elena Vance', bio: '', directorNotes: '', castingNotes: '' },
            },
            {
              type: 'add-casting-consideration',
              consideration: {
                id: 'cons1',
                elementId: 'el-role',
                candidateId: 'cand1',
                stage: 'self-tape',
                auditionTapes: [],
                directorNotes: '',
                castingNotes: '',
              },
            },
          ],
        })
        expectCommand(setup, { type: 'remove-casting-consideration', considerationId: 'cons1' }, (next) => {
          expect(next.castingConsiderations).toEqual([])
        })
      },
    },
    {
      type: 'set-casting-rank',
      run: () => {
        const setup = apply(base(), {
          type: 'batch',
          commands: [
            { type: 'add-element', element: element('el-role', { name: 'MAYA' }) },
            {
              type: 'add-casting-candidate',
              candidate: { id: 'cand1', name: 'Elena Vance', bio: '', directorNotes: '', castingNotes: '' },
            },
            {
              type: 'add-casting-consideration',
              consideration: {
                id: 'cons1',
                elementId: 'el-role',
                candidateId: 'cand1',
                stage: 'callback',
                auditionTapes: [],
                directorNotes: '',
                castingNotes: '',
              },
            },
          ],
        })
        expectCommand(
          setup,
          { type: 'set-casting-rank', elementId: 'el-role', candidateId: 'cand1', rank: 1 },
          (next) => {
            expect(next.castingConsiderations?.[0]?.rank).toBe(1)
          },
        )
      },
    },
    {
      type: 'add-episode',
      run: () => {
        expectCommand(
          base(),
          {
            type: 'add-episode',
            episode: {
              id: 'ep1',
              code: '101',
              title: 'Pilot',
              seasonNumber: 1,
              episodeNumber: 1,
              status: 'draft',
              script: null,
              notes: '',
            },
          },
          (next) => {
            expect(next.episodes).toHaveLength(1)
            expect(next.activeEpisodeId).toBe('ep1')
          },
        )
      },
    },
    {
      type: 'update-episode',
      run: () => {
        const start = apply(base(), {
          type: 'add-episode',
          episode: { id: 'ep1', code: '101', title: 'Pilot', script: null, notes: '' },
        })
        expectCommand(
          start,
          { type: 'update-episode', episodeId: 'ep1', patch: { title: 'Cold Open', status: 'prep', writer: 'Ada' } },
          (next) => {
            expect(next.episodes?.[0]?.title).toBe('Cold Open')
            expect(next.episodes?.[0]?.status).toBe('prep')
            expect(next.episodes?.[0]?.writer).toBe('Ada')
          },
        )
      },
    },
    {
      type: 'remove-episode',
      run: () => {
        let start = apply(base(), {
          type: 'add-episode',
          episode: { id: 'ep1', code: '101', title: 'Pilot', script: null, notes: '' },
        })
        start = apply(start, {
          type: 'add-episode',
          episode: { id: 'ep2', code: '102', title: 'Episode 2', script: null, notes: '' },
        })
        expectCommand(start, { type: 'remove-episode', episodeId: 'ep1' }, (next) => {
          expect(next.episodes?.map((ep) => ep.id)).toEqual(['ep2'])
          expect(next.activeEpisodeId).toBe('ep2')
        })
      },
    },
    {
      type: 'set-active-episode',
      run: () => {
        let start = apply(base(), {
          type: 'add-episode',
          episode: { id: 'ep1', code: '101', title: 'Pilot', script: script(), notes: '' },
        })
        start = apply(start, {
          type: 'add-episode',
          episode: { id: 'ep2', code: '102', title: 'Episode 2', script: null, notes: '' },
        })
        expectCommand(start, { type: 'set-active-episode', episodeId: 'ep2' }, (next) => {
          expect(next.activeEpisodeId).toBe('ep2')
          expect(next.script).toBeNull()
        })
      },
    },
    {
      type: 'add-block',
      run: () => {
        expectCommand(
          base(),
          { type: 'add-block', block: { id: 'blk1', name: 'Block 1', notes: '' } },
          (next) => {
            expect(next.blocks?.map((b) => b.name)).toEqual(['Block 1'])
          },
        )
      },
    },
    {
      type: 'update-block',
      run: () => {
        const start = apply(base(), {
          type: 'add-block',
          block: { id: 'blk1', name: 'Block 1', notes: '' },
        })
        expectCommand(
          start,
          { type: 'update-block', blockId: 'blk1', patch: { name: 'Block A', notes: 'Main stage' } },
          (next) => {
            expect(next.blocks?.[0]?.name).toBe('Block A')
            expect(next.blocks?.[0]?.notes).toBe('Main stage')
          },
        )
      },
    },
    {
      type: 'remove-block',
      run: () => {
        let start = apply(base(), {
          type: 'add-block',
          block: { id: 'blk1', name: 'Block 1', notes: '' },
        })
        start = apply(start, {
          type: 'add-episode',
          episode: { id: 'ep1', code: '101', title: 'Pilot', blockId: 'blk1', script: null, notes: '' },
        })
        expectCommand(start, { type: 'remove-block', blockId: 'blk1' }, (next) => {
          expect(next.blocks).toEqual([])
          expect(next.episodes?.[0]?.blockId).toBeUndefined()
        })
      },
    },
    {
      type: 'set-pipeline-config',
      run: () => {
        expectCommand(
          base(),
          {
            type: 'set-pipeline-config',
            patch: { discipline: '2d', fps: 12, weeklyQuotaSecPerArtist: 8, artistCount: 3, startDate: '2026-06-01' },
          },
          (next) => {
            expect(next.pipeline?.discipline).toBe('2d')
            expect(next.pipeline?.fps).toBe(12)
            expect(next.pipeline?.artistCount).toBe(3)
          },
        )
      },
    },
    {
      type: 'upsert-pipeline-asset',
      run: () => {
        const start = apply(base(), { type: 'add-element', element: element('e1', { name: 'Hero Rig' }) })
        expectCommand(
          start,
          {
            type: 'upsert-pipeline-asset',
            asset: {
              elementId: 'e1',
              assetType: 'character',
              tasks: [{ stageId: 'asset-model', status: 'wip' }],
              notes: 'Needs facial blendshapes',
            },
          },
          (next) => {
            expect(next.pipeline?.assets).toHaveLength(1)
            expect(next.pipeline?.assets[0]?.assetType).toBe('character')
          },
        )
      },
    },
    {
      type: 'remove-pipeline-asset',
      run: () => {
        let start = apply(base(), { type: 'add-element', element: element('e1', { name: 'Hero Rig' }) })
        start = apply(start, {
          type: 'upsert-pipeline-asset',
          asset: { elementId: 'e1', assetType: 'character', tasks: [], notes: '' },
        })
        expectCommand(start, { type: 'remove-pipeline-asset', elementId: 'e1' }, (next) => {
          expect(next.pipeline?.assets).toEqual([])
        })
      },
    },
    {
      type: 'add-pipeline-shot',
      run: () => {
        expectCommand(
          base(),
          {
            type: 'add-pipeline-shot',
            shot: {
              id: 'ps1',
              code: 'SQ01_SH010',
              sequence: 'SQ01',
              title: 'Opening flyover',
              frames: 72,
              complexity: 'medium',
              assetElementIds: [],
              tasks: [],
              notes: '',
            },
          },
          (next) => {
            expect(next.pipeline?.shots.map((s) => s.code)).toEqual(['SQ01_SH010'])
          },
        )
      },
    },
    {
      type: 'update-pipeline-shot',
      run: () => {
        const start = apply(base(), {
          type: 'add-pipeline-shot',
          shot: {
            id: 'ps1',
            code: 'SQ01_SH010',
            sequence: 'SQ01',
            title: 'Opening flyover',
            frames: 72,
            complexity: 'medium',
            assetElementIds: [],
            tasks: [],
            notes: '',
          },
        })
        expectCommand(
          start,
          {
            type: 'update-pipeline-shot',
            shotId: 'ps1',
            patch: { frames: 96, complexity: 'hero', tasks: [{ stageId: 'shot-anim', status: 'approved' }] },
          },
          (next) => {
            expect(next.pipeline?.shots[0]?.frames).toBe(96)
            expect(next.pipeline?.shots[0]?.complexity).toBe('hero')
          },
        )
      },
    },
    {
      type: 'remove-pipeline-shot',
      run: () => {
        const start = apply(base(), {
          type: 'add-pipeline-shot',
          shot: {
            id: 'ps1',
            code: 'SQ01_SH010',
            sequence: 'SQ01',
            title: 'Opening flyover',
            frames: 72,
            complexity: 'medium',
            assetElementIds: [],
            tasks: [],
            notes: '',
          },
        })
        expectCommand(start, { type: 'remove-pipeline-shot', shotId: 'ps1' }, (next) => {
          expect(next.pipeline?.shots).toEqual([])
        })
      },
    },
    {
      type: 'upsert-story-tag',
      run: () => {
        expectCommand(
          base(),
          { type: 'upsert-story-tag', tag: { id: 'st1', name: 'A-Plot', color: 'cobalt' } },
          (next) => {
            expect(next.storyTags).toEqual([{ id: 'st1', name: 'A-Plot', color: 'cobalt' }])
          },
        )
      },
    },
    {
      type: 'remove-story-tag',
      run: () => {
        const start = apply(base(), {
          type: 'upsert-story-tag',
          tag: { id: 'st1', name: 'A-Plot', color: 'cobalt' },
        })
        expectCommand(start, { type: 'remove-story-tag', tagId: 'st1' }, (next) => {
          expect(next.storyTags).toEqual([])
        })
      },
    },
    {
      type: 'batch',
      run: () => {
        expectCommand(
          base(),
          {
            type: 'batch',
            commands: [
              { type: 'rename-project', title: 'Night Shoot' },
              { type: 'add-location', location: location('loc1') },
            ],
          },
          (next) => {
            expect(next.title).toBe('Night Shoot')
            expect(next.locations.map((item) => item.id)).toEqual(['loc1'])
          },
        )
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
