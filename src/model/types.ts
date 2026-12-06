export const moduleKeys = [
  'script',
  'breakdown',
  'elements',
  'stripboard',
  'reports',
  'call-sheets',
  'sides',
  'contacts',
  'locations',
] as const

/** Settings stays in the shell. Shot lists and storyboards join in stages 8 and 9. */
export type ModuleKey = (typeof moduleKeys)[number]

export type Id = string
export type Eighths = number

export const scriptSources = ['fountain', 'fdx', 'txt', 'pdf'] as const
export type ScriptSource = (typeof scriptSources)[number]

export const intExts = ['INT', 'EXT', 'INT/EXT'] as const
export type IntExt = (typeof intExts)[number]

export const elementSources = ['manual', 'script', 'estimator', 'fdx-tag', 'studiobinder'] as const
export type ElementSource = (typeof elementSources)[number]

export const elementStatuses = ['accepted', 'suggested'] as const
export type ElementStatus = (typeof elementStatuses)[number]

export const bannerTypes = ['meal', 'move', 'note'] as const
export type BannerType = (typeof bannerTypes)[number]

export const shareModes = ['name-role', 'name-role-phone', 'name-role-phone-email'] as const
export type ShareOnCallSheet = (typeof shareModes)[number]

export const importIssueKinds = [
  'unreadable-heading',
  'odd-cue',
  'cont-d',
  'empty-scene',
  'pdf-no-text',
] as const
export type ImportIssueKind = (typeof importIssueKinds)[number]

export const commandTypes = [
  'rename-project',
  'set-project-meta',
  'set-archived',
  'set-hidden-modules',
  'set-settings',
  'set-script',
  'set-script-locked',
  'add-scene',
  'update-scene',
  'omit-scene',
  'add-category',
  'update-category',
  'remove-category',
  'add-element',
  'update-element',
  'remove-element',
  'renumber-cast',
  'merge-elements',
  'tag',
  'remove-tag',
  'mark-tag-lost',
  'add-schedule',
  'update-schedule',
  'set-active-schedule',
  'duplicate-schedule',
  'set-strips',
  'add-contact-ref',
  'update-contact-ref',
  'remove-contact-ref',
  'add-department',
  'update-department',
  'remove-department',
  'add-location',
  'update-location',
  'remove-location',
  'add-call-sheet',
  'update-call-sheet',
  'remove-call-sheet',
] as const

export interface ProjectSettings {
  paper: 'letter' | 'a4'
  timeZone: string
  linesPerPage: number
  dayLengthHours: number
  eighthsPerDay: number
}

export interface ImportIssue {
  line: number
  kind: ImportIssueKind
  text: string
}

export interface ImportReport {
  sceneCount: number
  pageCount: number
  issues: ImportIssue[]
}

export interface Script {
  source: ScriptSource
  fountain: string
  titlePage: Record<string, string>
  locked: boolean
  pdfPages?: string
  importReport: ImportReport
}

export interface Highlight {
  elementId: Id
  quote: string
  occurrence: number
  lost?: boolean
}

export interface Scene {
  id: Id
  number: string
  omitted: boolean
  intExt: IntExt
  set: string
  timeOfDay: string
  heading: string
  lineStart: number
  lineEnd: number
  pageStart: number
  eighths: Eighths
  synopsis: string
  notes: string
  locationId?: Id
  storyDay?: string
  estPrepMin?: number
  estShootMin?: number
  elementIds: Id[]
  highlights: Highlight[]
}

export interface Category {
  id: Id
  name: string
  color: string
  letter: string
  builtin: boolean
}

export interface Element {
  id: Id
  name: string
  categoryIds: Id[]
  castId?: number
  notes: string
  photo?: string
  source: ElementSource
  status: ElementStatus
}

export type Strip =
  | { kind: 'scene'; id: Id; sceneId: Id; dayId: Id | null }
  | { kind: 'manual'; id: Id; title: string; eighths: Eighths; dayId: Id | null; castIds: Id[] }
  | { kind: 'day'; id: Id; date?: string; label: string }
  | { kind: 'banner'; id: Id; text: string; type: BannerType; durationMin?: number }

export interface Schedule {
  id: Id
  name: string
  strips: Strip[]
  startDate?: string
}

export interface Contact {
  id: Id
  name: string
  phone?: string
  email?: string
  photo?: string
  notes: string
  shareOnCallSheet: ShareOnCallSheet
}

export interface ContactRef {
  contactId: Id
  departmentId: Id
  role: string
  castElementId?: Id
}

export interface Department {
  id: Id
  name: string
  roles: string[]
}

export interface DepartmentPatch {
  name?: string
  roles?: string[]
}

export interface Hospital {
  name: string
  address: string
  phone: string
  source: 'manual' | 'osm'
}

export interface Location {
  id: Id
  name: string
  address: string
  lat?: number
  lon?: number
  parking: string
  contactId?: Id
  scoutingNotes: string
  group?: string
  hospital?: Hospital
}

export interface CallTime {
  contactId: Id
  time: string
  privateNote?: string
}

export interface Weather {
  summary: string
  high: string
  low: string
  sunrise?: string
  sunset?: string
  fetchedAt: string
  source: 'nws' | 'manual'
}

export interface CallSheetNote {
  departmentId?: Id
  text: string
}

export interface CallSheetLink {
  label: string
  url: string
}

export interface CallSheet {
  id: Id
  dayId: Id
  scheduleId: Id
  generalCall: string
  calls: CallTime[]
  locationIds: Id[]
  weather?: Weather
  notes: CallSheetNote[]
  links: CallSheetLink[]
  forCast: boolean
}

/** Stage 9 replaces this shape and bumps formatVersion. */
export interface ShotList {
  id: Id
}

/** Stage 9 replaces this shape and bumps formatVersion. */
export interface Storyboard {
  id: Id
}

/** Stage 8. Script text plus the scene ids it was saved with. */
export interface Snapshot {
  id: Id
  fountain: string
  sceneIds: Id[]
}

export interface MediaRef {
  mime: string
  bytes: number
  name: string
}

export interface Project {
  formatVersion: number
  appVersion: string
  id: Id
  title: string
  company?: string
  group?: string
  archived: boolean
  hiddenModules: ModuleKey[]
  settings: ProjectSettings
  script: Script | null
  scenes: Scene[]
  categories: Category[]
  elements: Element[]
  schedules: Schedule[]
  activeScheduleId: Id
  contacts: ContactRef[]
  /** Absent on files saved before departments existed. Format stays 1. */
  departments?: Department[]
  locations: Location[]
  callSheets: CallSheet[]
  shotLists: ShotList[]
  storyboards: Storyboard[]
  snapshots: Snapshot[]
  media: Record<string, MediaRef>
}

export interface ScenePatch {
  number?: string
  omitted?: boolean
  intExt?: IntExt
  set?: string
  timeOfDay?: string
  heading?: string
  lineStart?: number
  lineEnd?: number
  pageStart?: number
  eighths?: Eighths
  synopsis?: string
  notes?: string
  locationId?: Id | null
  storyDay?: string | null
  estPrepMin?: number | null
  estShootMin?: number | null
  elementIds?: Id[]
  highlights?: Highlight[]
}

export interface CategoryPatch {
  name?: string
  color?: string
  letter?: string
  builtin?: boolean
}

export interface ElementPatch {
  name?: string
  categoryIds?: Id[]
  castId?: number | null
  notes?: string
  photo?: string | null
  source?: ElementSource
  status?: ElementStatus
}

export interface SchedulePatch {
  name?: string
  startDate?: string | null
}

export interface ContactRefPatch {
  contactId?: Id
  departmentId?: Id
  role?: string
  castElementId?: Id | null
}

export interface LocationPatch {
  name?: string
  address?: string
  lat?: number | null
  lon?: number | null
  parking?: string
  contactId?: Id | null
  scoutingNotes?: string
  group?: string | null
  hospital?: Hospital | null
}

export interface CallSheetPatch {
  dayId?: Id
  scheduleId?: Id
  generalCall?: string
  calls?: CallTime[]
  locationIds?: Id[]
  weather?: Weather | null
  notes?: CallSheetNote[]
  links?: CallSheetLink[]
  forCast?: boolean
}

export type Command =
  | { type: 'rename-project'; title: string }
  | { type: 'set-project-meta'; company?: string | null; group?: string | null }
  | { type: 'set-archived'; archived: boolean }
  | { type: 'set-hidden-modules'; hiddenModules: ModuleKey[] }
  | { type: 'set-settings'; settings: Partial<ProjectSettings> }
  | { type: 'set-script'; script: Script | null; scenes?: Scene[] }
  | { type: 'set-script-locked'; locked: boolean }
  | { type: 'add-scene'; scene: Scene; afterSceneId?: Id }
  | { type: 'update-scene'; sceneId: Id; patch: ScenePatch }
  | { type: 'omit-scene'; sceneId: Id; omitted: boolean }
  | { type: 'add-category'; category: Category }
  | { type: 'update-category'; categoryId: Id; patch: CategoryPatch }
  | { type: 'remove-category'; categoryId: Id }
  | { type: 'add-element'; element: Element }
  | { type: 'update-element'; elementId: Id; patch: ElementPatch }
  | { type: 'remove-element'; elementId: Id }
  | { type: 'renumber-cast' }
  | { type: 'merge-elements'; keepId: Id; dropIds: Id[] }
  | { type: 'tag'; sceneId: Id; elementId: Id; quote: string; occurrence: number }
  | { type: 'remove-tag'; sceneId: Id; elementId: Id; quote: string; occurrence: number }
  | { type: 'mark-tag-lost'; sceneId: Id; elementId: Id; quote: string; occurrence: number }
  | { type: 'add-schedule'; schedule: Schedule }
  | { type: 'update-schedule'; scheduleId: Id; patch: SchedulePatch }
  | { type: 'set-active-schedule'; scheduleId: Id }
  | { type: 'duplicate-schedule'; scheduleId: Id; name?: string }
  | { type: 'set-strips'; scheduleId: Id; strips: Strip[] }
  | { type: 'add-contact-ref'; ref: ContactRef }
  | {
      type: 'update-contact-ref'
      contactId: Id
      departmentId: Id
      role: string
      patch: ContactRefPatch
    }
  | { type: 'remove-contact-ref'; contactId: Id; departmentId: Id; role: string }
  | { type: 'add-department'; department: Department }
  | { type: 'update-department'; departmentId: Id; patch: DepartmentPatch }
  | { type: 'remove-department'; departmentId: Id }
  | { type: 'add-location'; location: Location }
  | { type: 'update-location'; locationId: Id; patch: LocationPatch }
  | { type: 'remove-location'; locationId: Id }
  | { type: 'add-call-sheet'; callSheet: CallSheet }
  | { type: 'update-call-sheet'; callSheetId: Id; patch: CallSheetPatch }
  | { type: 'remove-call-sheet'; callSheetId: Id }

export function assertCommandListed(type: (typeof commandTypes)[number]): Command['type'] {
  return type
}

export function assertCommandKnown(type: Command['type']): (typeof commandTypes)[number] {
  return type
}
