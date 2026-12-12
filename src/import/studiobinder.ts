import { emailProblem, phoneProblem } from '../contacts/check'
import { parseCsv } from '../files/csv'
import {
  contactSchema,
  newId,
  type AtomicCommand,
  type Category,
  type Contact,
  type Element,
  type Location,
  type Project,
  type Scene,
  type Shot,
  type StoryboardFrame,
  type Strip,
} from '../model'
import type { BannerType, IntExt } from '../model/types'

export type StudioBinderKind = 'elements' | 'stripboard' | 'shot-list' | 'storyboard' | 'contacts'

export const studioBinderKinds: readonly StudioBinderKind[] = [
  'elements',
  'stripboard',
  'shot-list',
  'storyboard',
  'contacts',
]

export interface StudioBinderField {
  key: string
  label: string
  required?: boolean
  aliases: readonly string[]
}

export const studioBinderFields: Record<StudioBinderKind, readonly StudioBinderField[]> = {
  elements: [
    { key: 'name', label: 'Element name', required: true, aliases: ['element name', 'element', 'name', 'item'] },
    { key: 'category', label: 'Category', aliases: ['category', 'categories', 'type', 'element category'] },
    { key: 'scenes', label: 'Scenes', aliases: ['scenes', 'scene', 'scene #', 'scene numbers', 'scene number'] },
    { key: 'castId', label: 'Cast ID', aliases: ['cast id', 'id', 'character id'] },
    { key: 'notes', label: 'Notes', aliases: ['notes', 'note', 'description', 'comments'] },
  ],
  stripboard: [
    { key: 'day', label: 'Shoot day', aliases: ['shoot day', 'day', 'shooting day'] },
    { key: 'scene', label: 'Scene #', aliases: ['scene #', 'scene', 'scene number', 'sc', 'sc #'] },
    { key: 'heading', label: 'Scene heading', aliases: ['heading', 'scene heading', 'slugline', 'slug'] },
    { key: 'intExt', label: 'INT/EXT', aliases: ['int/ext', 'i/e', 'int ext', 'interior/exterior'] },
    { key: 'set', label: 'Set', aliases: ['set', 'scene set', 'setting'] },
    { key: 'timeOfDay', label: 'Day/Night', aliases: ['day/night', 'time of day', 'd/n', 'time'] },
    { key: 'pages', label: 'Pages / Eighths', aliases: ['pages', 'eighths', 'page count', 'length'] },
    { key: 'synopsis', label: 'Synopsis', aliases: ['synopsis', 'description', 'summary'] },
    { key: 'location', label: 'Shoot location', aliases: ['location', 'shoot location'] },
    { key: 'banner', label: 'Banner', aliases: ['banner', 'break', 'meal'] },
    { key: 'notes', label: 'Notes', aliases: ['notes', 'scene notes', 'comments'] },
  ],
  'shot-list': [
    { key: 'number', label: 'Shot #', aliases: ['shot #', 'shot', 'shot number', '#'] },
    { key: 'scene', label: 'Scene #', aliases: ['scene #', 'scene', 'scene number', 'sc'] },
    { key: 'size', label: 'Shot size', aliases: ['shot size', 'size', 'framing'] },
    { key: 'angle', label: 'Camera angle', aliases: ['camera angle', 'angle'] },
    { key: 'movement', label: 'Movement', aliases: ['movement', 'camera movement', 'move'] },
    { key: 'lens', label: 'Lens', aliases: ['lens', 'focal length'] },
    { key: 'equipment', label: 'Equipment', aliases: ['equipment', 'gear', 'rig', 'support'] },
    { key: 'description', label: 'Description', aliases: ['description', 'shot description', 'action', 'subject'] },
    { key: 'group', label: 'Group', aliases: ['group', 'setup', 'unit'] },
    { key: 'notes', label: 'Notes', aliases: ['notes', 'note', 'comments'] },
  ],
  storyboard: [
    { key: 'number', label: 'Frame #', aliases: ['frame #', 'frame', 'frame number', 'panel', 'panel #', '#'] },
    { key: 'scene', label: 'Scene #', aliases: ['scene #', 'scene', 'scene number', 'sc'] },
    { key: 'title', label: 'Frame title', aliases: ['title', 'frame title', 'description', 'action', 'caption'] },
    { key: 'size', label: 'Shot size', aliases: ['shot size', 'size', 'framing'] },
    { key: 'notes', label: 'Notes', aliases: ['notes', 'note', 'comments', 'audio'] },
  ],
  contacts: [
    { key: 'name', label: 'Full name', aliases: ['name', 'full name', 'contact name', 'contact'] },
    { key: 'firstName', label: 'First name', aliases: ['first name', 'first', 'given name'] },
    { key: 'lastName', label: 'Last name', aliases: ['last name', 'last', 'surname', 'family name'] },
    { key: 'department', label: 'Department', aliases: ['department', 'dept'] },
    { key: 'role', label: 'Role', aliases: ['role', 'title', 'position', 'job title', 'credit'] },
    { key: 'phone', label: 'Phone', aliases: ['phone', 'phone number', 'mobile', 'cell', 'telephone'] },
    { key: 'email', label: 'Email', aliases: ['email', 'e-mail', 'email address'] },
    { key: 'notes', label: 'Notes', aliases: ['notes', 'note', 'comments'] },
  ],
}

export interface StudioBinderParsedCsv {
  headers: string[]
  rows: string[][]
  detectedKind: StudioBinderKind
  mapping: Record<string, string>
}

export interface StudioBinderContactEntry {
  contact: Contact
  department?: string
  role?: string
}

export interface StudioBinderImportResult {
  kind: StudioBinderKind
  commands: AtomicCommand[]
  contacts: StudioBinderContactEntry[]
  importedCount: number
  skippedCount: number
}

/** Parse a StudioBinder CSV file, detect the most likely data kind, and suggest column mappings. */
export function parseStudioBinderCsv(csvText: string): StudioBinderParsedCsv {
  const table = parseCsv(csvText)
  if (table.length === 0) {
    return { headers: [], rows: [], detectedKind: 'elements', mapping: {} }
  }
  const headers = table[0]!.map((header) => header.trim())
  const rows = table.slice(1)
  const detectedKind = detectStudioBinderKind(headers)
  const mapping = suggestMapping(detectedKind, headers)
  return { headers, rows, detectedKind, mapping }
}

/** Score CSV headers against each StudioBinder export kind and return the strongest match. */
export function detectStudioBinderKind(headers: readonly string[]): StudioBinderKind {
  const normalized = headers.map((header) => header.trim().toLowerCase())
  const scores: Record<StudioBinderKind, number> = {
    elements: 0,
    stripboard: 0,
    'shot-list': 0,
    storyboard: 0,
    contacts: 0,
  }

  for (const kind of studioBinderKinds) {
    for (const field of studioBinderFields[kind]) {
      if (normalized.some((header) => field.aliases.includes(header))) {
        scores[kind] += 2
      } else if (normalized.some((header) => field.aliases.some((alias) => alias.length > 3 && header.includes(alias)))) {
        scores[kind] += 1
      }
    }
  }

  // Strong distinguishing signals so overlapping fields (like Scene # or Notes) never misclassify.
  if (normalized.some((h) => h.includes('shot') || h === 'lens' || h === 'camera angle' || h === 'movement')) {
    scores['shot-list'] += 6
  }
  if (normalized.some((h) => h.includes('frame') || h.includes('panel'))) {
    scores.storyboard += 6
  }
  if (normalized.some((h) => h.includes('shoot day') || h === 'int/ext' || h === 'day/night' || h === 'banner')) {
    scores.stripboard += 6
  }
  if (normalized.some((h) => h.includes('element') || h === 'category' || h === 'cast id')) {
    scores.elements += 5
  }
  if (normalized.some((h) => h === 'email' || h === 'phone' || h === 'first name' || h === 'department')) {
    scores.contacts += 6
  }

  let best: StudioBinderKind = 'elements'
  for (const kind of studioBinderKinds) {
    if (scores[kind] > scores[best]) best = kind
  }
  return best
}

/** Auto-map target fields for `kind` to the closest matching CSV header column. */
export function suggestMapping(kind: StudioBinderKind, headers: readonly string[]): Record<string, string> {
  const mapping: Record<string, string> = {}
  const used = new Set<string>()
  const normalized = headers.map((header) => header.trim().toLowerCase())
  const fields = studioBinderFields[kind]

  // Pass 1: exact alias matches across all fields so "First Name" binds to firstName, not name.
  for (const field of fields) {
    let matched = ''
    for (const alias of field.aliases) {
      const exactIndex = normalized.findIndex((header, index) => header === alias && !used.has(headers[index]!))
      if (exactIndex >= 0) {
        matched = headers[exactIndex]!
        break
      }
    }
    mapping[field.key] = matched
    if (matched) used.add(matched)
  }

  // Pass 2: partial alias matches for any remaining unmapped fields and unused headers.
  for (const field of fields) {
    if (mapping[field.key]) continue
    let matched = ''
    for (const alias of field.aliases) {
      if (alias.length < 3) continue
      const partialIndex = normalized.findIndex(
        (header, index) => header.includes(alias) && !used.has(headers[index]!),
      )
      if (partialIndex >= 0) {
        matched = headers[partialIndex]!
        break
      }
    }
    if (matched) {
      mapping[field.key] = matched
      used.add(matched)
    }
  }

  return mapping
}

/** Convert mapped CSV rows into project commands (or contacts) ready to apply in one step. */
export function buildStudioBinderImport(options: {
  kind: StudioBinderKind
  headers: readonly string[]
  rows: readonly (readonly string[])[]
  mapping: Readonly<Record<string, string>>
  project: Project | undefined
  fileName?: string
  ids?: () => string
}): StudioBinderImportResult {
  const { kind, headers, rows, mapping, project } = options
  const ids = options.ids ?? newId
  const indexByHeader = new Map(headers.map((header, index) => [header, index]))
  const valueOf = (row: readonly string[], fieldKey: string): string => {
    const header = mapping[fieldKey]
    if (!header) return ''
    const index = indexByHeader.get(header)
    if (index === undefined) return ''
    return (row[index] ?? '').trim()
  }

  if (kind === 'contacts') {
    return importContacts(rows, valueOf, ids)
  }
  if (!project) {
    return { kind, commands: [], contacts: [], importedCount: 0, skippedCount: rows.length }
  }
  if (kind === 'elements') return importElements(rows, valueOf, project, ids)
  if (kind === 'stripboard') return importStripboard(rows, valueOf, project, ids)
  if (kind === 'shot-list') return importShotList(rows, valueOf, project, options.fileName, ids)
  return importStoryboard(rows, valueOf, project, options.fileName, ids)
}

function importContacts(
  rows: readonly (readonly string[])[],
  valueOf: (row: readonly string[], key: string) => string,
  ids: () => string,
): StudioBinderImportResult {
  const contacts: StudioBinderContactEntry[] = []
  let skippedCount = 0

  for (const row of rows) {
    const full = valueOf(row, 'name')
    const combined = [valueOf(row, 'firstName'), valueOf(row, 'lastName')].filter(Boolean).join(' ')
    const name = (full || combined).trim()
    if (!name) {
      skippedCount += 1
      continue
    }
    const rawPhone = valueOf(row, 'phone')
    const rawEmail = valueOf(row, 'email')
    const phone = rawPhone && !phoneProblem(rawPhone) ? rawPhone : undefined
    const email = rawEmail && !emailProblem(rawEmail) ? rawEmail : undefined
    const notes = valueOf(row, 'notes')
    const department = valueOf(row, 'department')
    const role = valueOf(row, 'role')

    const contact = contactSchema.parse({
      id: ids(),
      name,
      notes,
      shareOnCallSheet: 'name-role',
      ...(phone ? { phone } : {}),
      ...(email ? { email } : {}),
    })
    contacts.push({
      contact,
      ...(department ? { department } : {}),
      ...(role ? { role } : {}),
    })
  }

  return { kind: 'contacts', commands: [], contacts, importedCount: contacts.length, skippedCount }
}

function importElements(
  rows: readonly (readonly string[])[],
  valueOf: (row: readonly string[], key: string) => string,
  project: Project,
  ids: () => string,
): StudioBinderImportResult {
  const commands: AtomicCommand[] = []
  const categoryByName = new Map<string, Category>(
    project.categories.map((cat) => [cat.name.trim().toLowerCase(), cat]),
  )
  const sceneByNumber = new Map<string, Scene>(
    project.scenes.map((scene) => [scene.number.trim().toLowerCase(), scene]),
  )
  const sceneAddedElements = new Map<string, string[]>()
  let importedCount = 0
  let skippedCount = 0

  for (const row of rows) {
    const name = valueOf(row, 'name')
    if (!name) {
      skippedCount += 1
      continue
    }

    const categoryNames = splitList(valueOf(row, 'category'))
    const categoryIds: string[] = []
    for (const rawCat of categoryNames) {
      const key = rawCat.toLowerCase()
      let category = categoryByName.get(key)
      if (!category) {
        category = {
          id: ids(),
          name: rawCat,
          color: 'color-surface-2',
          letter: letterOf(rawCat),
          builtin: false,
        }
        categoryByName.set(key, category)
        commands.push({ type: 'add-category', category })
      }
      if (!categoryIds.includes(category.id)) categoryIds.push(category.id)
    }

    const castRaw = valueOf(row, 'castId')
    const castNum = castRaw ? Number.parseInt(castRaw, 10) : Number.NaN
    const element: Element = {
      id: ids(),
      name,
      categoryIds,
      ...(Number.isInteger(castNum) && castNum > 0 ? { castId: castNum } : {}),
      notes: valueOf(row, 'notes'),
      source: 'studiobinder',
      status: 'accepted',
    }
    commands.push({ type: 'add-element', element })
    importedCount += 1

    for (const num of splitList(valueOf(row, 'scenes'))) {
      const scene = sceneByNumber.get(num.toLowerCase())
      if (!scene) continue
      const bucket = sceneAddedElements.get(scene.id) ?? [...scene.elementIds]
      if (!bucket.includes(element.id)) bucket.push(element.id)
      sceneAddedElements.set(scene.id, bucket)
    }
  }

  for (const [sceneId, elementIds] of sceneAddedElements) {
    commands.push({ type: 'update-scene', sceneId, patch: { elementIds } })
  }

  return { kind: 'elements', commands, contacts: [], importedCount, skippedCount }
}

function importStripboard(
  rows: readonly (readonly string[])[],
  valueOf: (row: readonly string[], key: string) => string,
  project: Project,
  ids: () => string,
): StudioBinderImportResult {
  const commands: AtomicCommand[] = []
  const sceneByNumber = new Map<string, Scene>(
    project.scenes.map((scene) => [scene.number.trim().toLowerCase(), scene]),
  )
  const locationByName = new Map<string, Location>(
    project.locations.map((loc) => [loc.name.trim().toLowerCase(), loc]),
  )

  const strips: Strip[] = []
  let activeDayLabel: string | null = null
  let activeDayId: string | null = null
  let importedCount = 0
  let skippedCount = 0

  const ensureDay = (dayLabel: string) => {
    const clean = dayLabel.trim()
    if (!clean) return
    if (activeDayLabel?.toLowerCase() === clean.toLowerCase()) return
    const dayId = ids()
    activeDayLabel = clean
    activeDayId = dayId
    strips.push({ kind: 'day', id: dayId, label: clean })
  }

  for (const row of rows) {
    const dayLabel = valueOf(row, 'day')
    if (dayLabel) ensureDay(dayLabel)

    const bannerText = valueOf(row, 'banner')
    const sceneNum = valueOf(row, 'scene')
    const headingText = valueOf(row, 'heading')
    const setText = valueOf(row, 'set')

    if (bannerText && !sceneNum && !headingText && !setText) {
      strips.push({
        kind: 'banner',
        id: ids(),
        text: bannerText,
        type: classifyBanner(bannerText),
      })
      importedCount += 1
      continue
    }

    if (!sceneNum && !headingText && !setText) {
      skippedCount += 1
      continue
    }

    const locationName = valueOf(row, 'location')
    let locationId: string | undefined
    if (locationName) {
      const key = locationName.toLowerCase()
      let loc = locationByName.get(key)
      if (!loc) {
        loc = {
          id: ids(),
          name: locationName,
          address: '',
          parking: '',
          scoutingNotes: '',
        }
        locationByName.set(key, loc)
        commands.push({ type: 'add-location', location: loc })
      }
      locationId = loc.id
    }

    const eighths = parsePagesToEighths(valueOf(row, 'pages'))
    const intExt = parseIntExt(valueOf(row, 'intExt') || headingText)
    const timeOfDay = valueOf(row, 'timeOfDay').toUpperCase() || 'DAY'
    const resolvedSet = setText || extractSetFromHeading(headingText) || `Scene ${sceneNum || importedCount + 1}`
    const resolvedHeading = headingText || `${intExt}. ${resolvedSet} - ${timeOfDay}`
    const synopsis = valueOf(row, 'synopsis')
    const notes = valueOf(row, 'notes')

    let scene = sceneNum ? sceneByNumber.get(sceneNum.toLowerCase()) : undefined
    if (!scene) {
      const number = sceneNum || String(sceneByNumber.size + 1)
      scene = {
        id: ids(),
        number,
        omitted: false,
        intExt,
        set: resolvedSet,
        timeOfDay,
        heading: resolvedHeading,
        lineStart: 0,
        lineEnd: 0,
        pageStart: 0,
        eighths,
        synopsis,
        notes,
        ...(locationId ? { locationId } : {}),
        elementIds: [],
        highlights: [],
      }
      sceneByNumber.set(number.toLowerCase(), scene)
      commands.push({ type: 'add-scene', scene })
    } else if (locationId || synopsis || notes) {
      commands.push({
        type: 'update-scene',
        sceneId: scene.id,
        patch: {
          ...(locationId && !scene.locationId ? { locationId } : {}),
          ...(synopsis && !scene.synopsis ? { synopsis } : {}),
          ...(notes && !scene.notes ? { notes } : {}),
        },
      })
    }

    strips.push({ kind: 'scene', id: ids(), sceneId: scene.id, dayId: activeDayId })
    importedCount += 1
  }

  if (strips.length > 0) {
    const activeSchedule =
      project.schedules.find((item) => item.id === project.activeScheduleId) ?? project.schedules[0]
    if (activeSchedule && activeSchedule.strips.length === 0) {
      commands.push({ type: 'set-strips', scheduleId: activeSchedule.id, strips })
    } else {
      const scheduleId = ids()
      commands.push({
        type: 'add-schedule',
        schedule: { id: scheduleId, name: 'StudioBinder stripboard', strips },
      })
      commands.push({ type: 'set-active-schedule', scheduleId })
    }
  }

  return { kind: 'stripboard', commands, contacts: [], importedCount, skippedCount }
}

function importShotList(
  rows: readonly (readonly string[])[],
  valueOf: (row: readonly string[], key: string) => string,
  project: Project,
  fileName: string | undefined,
  ids: () => string,
): StudioBinderImportResult {
  const sceneByNumber = new Map<string, Scene>(
    project.scenes.map((scene) => [scene.number.trim().toLowerCase(), scene]),
  )
  const shots: Shot[] = []
  let skippedCount = 0

  for (const row of rows) {
    const number = valueOf(row, 'number')
    const description = valueOf(row, 'description')
    const size = valueOf(row, 'size')
    const angle = valueOf(row, 'angle')
    const movement = valueOf(row, 'movement')
    const lens = valueOf(row, 'lens')
    const equipment = valueOf(row, 'equipment')
    const notes = valueOf(row, 'notes')
    const group = valueOf(row, 'group')

    if (!number && !description && !size && !notes) {
      skippedCount += 1
      continue
    }

    const sceneNum = valueOf(row, 'scene')
    const scene = sceneNum ? sceneByNumber.get(sceneNum.toLowerCase()) : undefined

    shots.push({
      id: ids(),
      number: number || String(shots.length + 1),
      ...(scene ? { sceneId: scene.id } : {}),
      size,
      angle,
      movement,
      lens,
      equipment,
      description,
      notes,
      ...(group ? { group } : {}),
    })
  }

  const commands: AtomicCommand[] =
    shots.length > 0
      ? [
          {
            type: 'add-shot-list',
            shotList: {
              id: ids(),
              name: listNameFromFile(fileName, 'Imported shot list'),
              shots,
            },
          },
        ]
      : []

  return { kind: 'shot-list', commands, contacts: [], importedCount: shots.length, skippedCount }
}

function importStoryboard(
  rows: readonly (readonly string[])[],
  valueOf: (row: readonly string[], key: string) => string,
  project: Project,
  fileName: string | undefined,
  ids: () => string,
): StudioBinderImportResult {
  const sceneByNumber = new Map<string, Scene>(
    project.scenes.map((scene) => [scene.number.trim().toLowerCase(), scene]),
  )
  const frames: StoryboardFrame[] = []
  let skippedCount = 0

  for (const row of rows) {
    const number = valueOf(row, 'number')
    const title = valueOf(row, 'title')
    const shotSize = valueOf(row, 'size')
    const notes = valueOf(row, 'notes')
    if (!number && !title && !notes) {
      skippedCount += 1
      continue
    }

    const sceneNum = valueOf(row, 'scene')
    const scene = sceneNum ? sceneByNumber.get(sceneNum.toLowerCase()) : undefined

    frames.push({
      id: ids(),
      number: number || String(frames.length + 1),
      ...(scene ? { sceneId: scene.id } : {}),
      title,
      ...(shotSize ? { shotSize } : {}),
      notes,
    })
  }

  const commands: AtomicCommand[] =
    frames.length > 0
      ? [
          {
            type: 'add-storyboard',
            storyboard: {
              id: ids(),
              name: listNameFromFile(fileName, 'Imported storyboard'),
              frames,
            },
          },
        ]
      : []

  return { kind: 'storyboard', commands, contacts: [], importedCount: frames.length, skippedCount }
}

/** Parse page lengths such as "1 3/8", "5/8", "2", or "1.5" into integer eighths. */
export function parsePagesToEighths(raw: string): number {
  const text = raw.trim()
  if (!text) return 0
  const mixed = /^(\d+)\s+(\d+)\s*\/\s*8$/.exec(text)
  if (mixed) return Number(mixed[1]) * 8 + Number(mixed[2])
  const frac = /^(\d+)\s*\/\s*8$/.exec(text)
  if (frac) return Number(frac[1])
  const decimal = Number(text)
  if (Number.isFinite(decimal) && decimal > 0) return Math.max(1, Math.round(decimal * 8))
  return 0
}

function parseIntExt(raw: string): IntExt {
  const upper = raw.trim().toUpperCase()
  if (upper.startsWith('INT/EXT') || upper.startsWith('I/E') || upper.includes('INT./EXT')) return 'INT/EXT'
  if (upper.startsWith('EXT') || upper.startsWith('EST')) return 'EXT'
  return 'INT'
}

function extractSetFromHeading(heading: string): string {
  if (!heading) return ''
  const stripped = heading.replace(/^(INT\.?\/EXT\.?|I\.?\/E\.?|INT\.?|EXT\.?|EST\.?)\s*/i, '').trim()
  const parts = stripped.split(/\s+-\s+/)
  return (parts[0] ?? stripped).trim()
}

function classifyBanner(text: string): BannerType {
  const lower = text.toLowerCase()
  if (lower.includes('lunch') || lower.includes('meal') || lower.includes('dinner') || lower.includes('breakfast')) {
    return 'meal'
  }
  if (lower.includes('move') || lower.includes('travel') || lower.includes('relocat')) {
    return 'move'
  }
  return 'note'
}

function splitList(raw: string): string[] {
  if (!raw) return []
  return raw
    .split(/[;,]/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

function letterOf(name: string): string {
  const match = /\p{L}/u.exec(name)
  return (match?.[0] ?? 'X').toUpperCase()
}

function listNameFromFile(fileName: string | undefined, fallback: string): string {
  if (!fileName) return fallback
  const stem = fileName.replace(/\.[^.]+$/, '').trim()
  return stem.length > 0 ? stem : fallback
}
