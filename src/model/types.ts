export const moduleKeys = [
  'script',
  'ideas',
  'episodes',
  'mood-boards',
  'storyboards',
  'shot-lists',
  'floor-plans',
  'location-scout',
  'previs',
  'breakdown',
  'elements',
  'casting',
  'pipeline',
  'stripboard',
  'dood',
  'calendar',
  'tasks',
  'budget',
  'contacts',
  'locations',
  'call-sheets',
  'set-log',
  'sides',
  'reports',
] as const

/** Settings stays in the shell. */
export type ModuleKey = (typeof moduleKeys)[number]

export const productionFormats = ['film', 'episodic'] as const
export type ProductionFormat = (typeof productionFormats)[number]

export const projectPresetIds = [
  'short-starter',
  'indie-film',
  'studio-feature',
  'tv-series',
  'animation',
  'stop-motion',
  'custom',
] as const
export type ProjectPresetId = (typeof projectPresetIds)[number]

export const episodeStatuses = ['outline', 'draft', 'prep', 'shooting', 'post', 'locked'] as const
export type EpisodeStatus = (typeof episodeStatuses)[number]

export const castTiers = [
  'series-regular',
  'recurring',
  'guest-star',
  'co-star',
  'day-player',
] as const
export type CastTier = (typeof castTiers)[number]

export interface ProductionBlock {
  id: Id
  name: string
  directorContactId?: Id
  notes: string
}

export interface ProductionBlockPatch {
  name?: string
  directorContactId?: Id | null
  notes?: string
}

export interface Episode {
  id: Id
  code: string
  title: string
  seasonNumber?: number
  episodeNumber?: number
  blockId?: Id
  directorContactId?: Id
  writer?: string
  status?: EpisodeStatus
  script: Script | null
  notes: string
}

export interface EpisodePatch {
  code?: string
  title?: string
  seasonNumber?: number | null
  episodeNumber?: number | null
  blockId?: Id | null
  directorContactId?: Id | null
  writer?: string | null
  status?: EpisodeStatus | null
  notes?: string
}

export interface ProjectWorkspace {
  preset: ProjectPresetId
  format: ProductionFormat
  show?: ModuleKey[]
  hide?: ModuleKey[]
}

export type Id = string
export type Eighths = number

export const scriptSources = ['fountain', 'fdx', 'txt', 'pdf'] as const
export type ScriptSource = (typeof scriptSources)[number]

export const revisionColors = [
  'white',
  'blue',
  'pink',
  'yellow',
  'green',
  'goldenrod',
  'buff',
  'salmon',
  'cherry',
  'tan',
  'ivory',
  'gray',
  'lavender',
] as const
export type RevisionColor = (typeof revisionColors)[number]

export const storyTagColors = [
  'amber',
  'crimson',
  'cobalt',
  'emerald',
  'violet',
  'coral',
  'teal',
  'slate',
] as const
export type StoryTagColor = (typeof storyTagColors)[number]

export interface StoryTag {
  id: Id
  name: string
  color: StoryTagColor
}

export const intExts = ['INT', 'EXT', 'INT/EXT'] as const
export type IntExt = (typeof intExts)[number]

export const elementSources = ['manual', 'script', 'estimator', 'fdx-tag', 'studiobinder'] as const
export type ElementSource = (typeof elementSources)[number]

export const elementStatuses = ['accepted', 'suggested'] as const
export type ElementStatus = (typeof elementStatuses)[number]

export const prepStatuses = ['needed', 'sourced', 'rented', 'ready'] as const
export type PrepStatus = (typeof prepStatuses)[number]

export const bannerTypes = ['meal', 'move', 'note'] as const
export type BannerType = (typeof bannerTypes)[number]

export const nonShootDayKinds = ['off', 'holiday', 'prep', 'travel', 'rehearsal'] as const
export type NonShootDayKind = (typeof nonShootDayKinds)[number]

export const doodCodes = ['SW', 'W', 'WF', 'SWF', 'H', 'I', 'T', 'R', 'WD', 'PW'] as const
export type DoodCode = (typeof doodCodes)[number]

export interface DoodOverride {
  elementId: Id
  dayId: string
  code: DoodCode | ''
}

export interface DoodConfig {
  autoDropThreshold?: number
  overrides?: DoodOverride[]
}

export interface NonShootDay {
  date: string
  kind: NonShootDayKind
  label?: string
}

export const geoNodeKinds = ['hub', 'location'] as const
export type GeoNodeKind = (typeof geoNodeKinds)[number]

export const geoBubbleColors = ['amber', 'sage', 'sky', 'rose', 'lavender', 'paper'] as const
export type GeoBubbleColor = (typeof geoBubbleColors)[number]

export const geoBorderColors = ['default', 'amber', 'red', 'ink', 'blue'] as const
export type GeoBorderColor = (typeof geoBorderColors)[number]

export const geoNodeSizes = ['sm', 'md', 'lg'] as const
export type GeoNodeSize = (typeof geoNodeSizes)[number]

export interface GeoNode {
  id: Id
  kind: GeoNodeKind
  label: string
  x: number
  y: number
  locationId?: Id
  sceneIds?: Id[]
  sceneLabel?: string
  note?: string
  color: GeoBubbleColor
  borderColor?: GeoBorderColor
  size?: GeoNodeSize
}

export interface GeoLink {
  id: Id
  fromId: Id
  toId: Id
  travelMinutes?: number
  label?: string
}

export interface GeoTeam {
  id: Id
  name: string
  locationGroup?: string
  width: number
  height: number
  nodes: GeoNode[]
  links: GeoLink[]
}

export interface GeoBoard {
  width: number
  height: number
  nodes: GeoNode[]
  links: GeoLink[]
  teams?: GeoTeam[]
  activeTeamId?: Id
}

export const calendarEventKinds = [
  'prep',
  'casting',
  'rehearsal',
  'scout',
  'gear',
  'wrap',
  'milestone',
] as const
export type CalendarEventKind = (typeof calendarEventKinds)[number]

export interface CalendarEvent {
  id: Id
  date: string
  endDate?: string
  kind: CalendarEventKind
  title: string
  notes: string
  locationId?: Id
}

export interface CalendarEventPatch {
  date?: string
  endDate?: string | null
  kind?: CalendarEventKind
  title?: string
  notes?: string
  locationId?: Id | null
}

export const taskStatuses = ['todo', 'in-progress', 'blocked', 'done'] as const
export type TaskStatus = (typeof taskStatuses)[number]

export interface PrepTaskSubtask {
  id: Id
  title: string
  done: boolean
}

export interface PrepTask {
  id: Id
  title: string
  department: string
  dueDate?: string
  done: boolean
  status?: TaskStatus
  assigneeContactId?: Id
  assigneeName?: string
  subtasks?: PrepTaskSubtask[]
  notes: string
}

export interface PrepTaskPatch {
  title?: string
  department?: string
  dueDate?: string | null
  done?: boolean
  status?: TaskStatus
  assigneeContactId?: Id | null
  assigneeName?: string | null
  subtasks?: PrepTaskSubtask[]
  notes?: string
}

export const budgetCategories = [
  'above-the-line',
  'crew',
  'cast',
  'locations',
  'gear',
  'post',
  'other',
] as const
export type BudgetCategory = (typeof budgetCategories)[number]

export const budgetUnits = ['flat', 'day', 'week'] as const
export type BudgetUnit = (typeof budgetUnits)[number]

export const budgetLinkKinds = [
  'manual',
  'shoot-days',
  'cast-work-days',
  'cast-hold-days',
  'location-days',
] as const
export type BudgetLinkKind = (typeof budgetLinkKinds)[number]

export const budgetCurrencies = ['USD', 'EUR', 'GBP', 'CAD', 'AUD'] as const
export type BudgetCurrency = (typeof budgetCurrencies)[number]

export interface BudgetLine {
  id: Id
  category: BudgetCategory
  description: string
  rate: number
  quantity: number
  unit: BudgetUnit
  linkedKind?: BudgetLinkKind
  linkedId?: Id
  actual?: number
  notes: string
}

export interface BudgetLinePatch {
  category?: BudgetCategory
  description?: string
  rate?: number
  quantity?: number
  unit?: BudgetUnit
  linkedKind?: BudgetLinkKind | null
  linkedId?: Id | null
  actual?: number | null
  notes?: string
}

export const gearOwnerships = ['owned', 'rented', 'borrowed'] as const
export type GearOwnership = (typeof gearOwnerships)[number]

export interface DailyProductionReport {
  id: Id
  dayId: Id
  scheduleId: Id
  date?: string
  crewCall?: string
  firstShot?: string
  mealIn?: string
  mealOut?: string
  secondMealIn?: string
  secondMealOut?: string
  cameraWrap?: string
  completedSceneIds: Id[]
  completedShotIds: Id[]
  delays: string
  notes: string
}

export interface DailyProductionReportPatch {
  dayId?: Id
  scheduleId?: Id
  date?: string | null
  crewCall?: string | null
  firstShot?: string | null
  mealIn?: string | null
  mealOut?: string | null
  secondMealIn?: string | null
  secondMealOut?: string | null
  cameraWrap?: string | null
  completedSceneIds?: Id[]
  completedShotIds?: Id[]
  delays?: string
  notes?: string
}

export interface TakeLog {
  id: Id
  sceneId?: Id
  sceneNumber: string
  shotNumber: string
  takeNumber: string
  circled: boolean
  lens: string
  cameraRoll: string
  soundRoll: string
  durationSec?: number
  continuityNotes: string
  photo?: string
}

export interface TakeLogPatch {
  sceneId?: Id | null
  sceneNumber?: string
  shotNumber?: string
  takeNumber?: string
  circled?: boolean
  lens?: string
  cameraRoll?: string
  soundRoll?: string
  durationSec?: number | null
  continuityNotes?: string
  photo?: string | null
}

export interface GearItem {
  id: Id
  name: string
  department: string
  ownership: GearOwnership
  vendor?: string
  quantity: number
  dayIds: Id[]
  packed: boolean
  returned: boolean
  notes: string
}

export interface GearItemPatch {
  name?: string
  department?: string
  ownership?: GearOwnership
  vendor?: string | null
  quantity?: number
  dayIds?: Id[]
  packed?: boolean
  returned?: boolean
  notes?: string
}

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
  'set-workspace',
  'set-settings',
  'set-script',
  'set-script-locked',
  'set-script-revision',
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
  'add-snapshot',
  'remove-snapshot',
  'add-media',
  'add-shot-list',
  'update-shot-list',
  'remove-shot-list',
  'add-storyboard',
  'update-storyboard',
  'remove-storyboard',
  'add-mood-board',
  'update-mood-board',
  'remove-mood-board',
  'add-floor-plan',
  'update-floor-plan',
  'remove-floor-plan',
  'add-continuity',
  'update-continuity',
  'remove-continuity',
  'add-calendar-event',
  'update-calendar-event',
  'remove-calendar-event',
  'add-prep-task',
  'update-prep-task',
  'remove-prep-task',
  'add-budget-line',
  'update-budget-line',
  'remove-budget-line',
  'set-budget-currency',
  'add-dpr',
  'update-dpr',
  'remove-dpr',
  'add-take-log',
  'update-take-log',
  'remove-take-log',
  'add-gear-item',
  'update-gear-item',
  'remove-gear-item',
  'add-idea',
  'update-idea',
  'remove-idea',
  'add-previs-sequence',
  'update-previs-sequence',
  'remove-previs-sequence',
  'upsert-casting-role',
  'add-casting-candidate',
  'update-casting-candidate',
  'remove-casting-candidate',
  'add-casting-consideration',
  'update-casting-consideration',
  'remove-casting-consideration',
  'set-casting-rank',
  'add-episode',
  'update-episode',
  'remove-episode',
  'set-active-episode',
  'add-block',
  'update-block',
  'remove-block',
  'set-pipeline-config',
  'upsert-pipeline-asset',
  'remove-pipeline-asset',
  'add-pipeline-shot',
  'update-pipeline-shot',
  'remove-pipeline-shot',
  'upsert-story-tag',
  'remove-story-tag',
  'batch',
] as const

export interface ProjectSettings {
  paper: 'letter' | 'a4'
  timeZone: string
  linesPerPage: number
  dayLengthHours: number
  eighthsPerDay: number
  /** Industry dialogue split pagination: (MORE) / CHARACTER (CONT'D). Format stays 1. */
  moresAndContinueds?: boolean
  /** Scene page-break continuation markers: (CONTINUED) / CONTINUED:. Format stays 1. */
  sceneContinueds?: boolean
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
  revisionColor?: RevisionColor
  revisionRound?: number
  revisionDate?: string
  revisionBaseSnapshotId?: Id | null
}

export interface Highlight {
  elementId: Id
  quote: string
  occurrence: number
  lost?: boolean
}

export interface Scene {
  id: Id
  episodeId?: Id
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
  /** Non-printing story/subplot tag ids shown in editor margin, Scene Navigator, and Scene Board. */
  storyTagIds?: Id[]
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
  castTier?: CastTier
  episodeGuarantee?: number
  notes: string
  photo?: string
  prepStatus?: PrepStatus
  vendor?: string
  vendorContactId?: Id
  blackoutDates?: string[]
  source: ElementSource
  status: ElementStatus
}

export interface ContinuityEntry {
  id: Id
  elementId: Id
  episodeId?: Id
  storyDay: string
  lookLabel: string
  wardrobe: string
  hairMakeup: string
  notes: string
  photos: string[]
}

export interface ContinuityEntryPatch {
  elementId?: Id
  episodeId?: Id | null
  storyDay?: string
  lookLabel?: string
  wardrobe?: string
  hairMakeup?: string
  notes?: string
  photos?: string[]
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
  unit?: string
  nonShootDays?: NonShootDay[]
  geoBoard?: GeoBoard
  dood?: DoodConfig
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
  photos?: Id[]
  group?: string
  hospital?: Hospital
  blackoutDates?: string[]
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

export const shotSizes = [
  'Wide',
  'Medium',
  'Close-up',
  'Extreme close-up',
  'Over the shoulder',
  'Two-shot',
  'Insert',
  'Establishing',
] as const

export const shotAngles = ['Eye level', 'High', 'Low', 'Dutch', 'Overhead', 'Point of view'] as const

export const shotMovements = [
  'Static',
  'Pan',
  'Tilt',
  'Dolly',
  'Tracking',
  'Handheld',
  'Steadicam',
  'Crane',
  'Drone',
] as const

export const shotLenses = ['18mm', '24mm', '35mm', '50mm', '85mm', '135mm'] as const

export const shotColors = [
  'chip-cast',
  'chip-props',
  'chip-vehicles',
  'chip-stunts',
  'chip-effects',
  'chip-wardrobe',
  'chip-sound',
  'chip-notes',
] as const

export interface Shot {
  id: Id
  number: string
  sceneId?: Id
  description: string
  size: string
  angle: string
  movement: string
  lens: string
  equipment: string
  group?: string
  color?: string
  notes: string
  image?: string
  quote?: string
}

export interface ShotList {
  id: Id
  name: string
  group?: string
  shots: Shot[]
}

export interface ShotListPatch {
  name?: string
  group?: string | null
  shots?: Shot[]
}

export const aspectRatios = ['16:9', '2.39:1', '1.85:1', '4:3'] as const
export type AspectRatio = (typeof aspectRatios)[number]

export const animaticAudioKinds = ['dialogue', 'music', 'sfx'] as const
export type AnimaticAudioKind = (typeof animaticAudioKinds)[number]

export interface AnimaticAudioTrack {
  id: Id
  name: string
  kind: AnimaticAudioKind
  mediaHash: Id
  startSec: number
  volume: number
  muted: boolean
}

export const cameraMoveEasings = ['linear', 'ease-in-out'] as const
export type CameraMoveEasing = (typeof cameraMoveEasings)[number]

export interface CameraRect {
  x: number
  y: number
  w: number
  h: number
}

export interface StoryboardCameraMove {
  start: CameraRect
  end: CameraRect
  easing?: CameraMoveEasing
}

export interface StoryboardFrame {
  id: Id
  number: string
  sceneId?: Id
  title: string
  notes: string
  shotSize?: string
  image?: string
  quote?: string
  durationSec?: number
  cameraMove?: StoryboardCameraMove
}

export interface Storyboard {
  id: Id
  name: string
  frames: StoryboardFrame[]
  aspectRatio?: AspectRatio
  fps?: PrevisFramerate
  audioTracks?: AnimaticAudioTrack[]
}

export interface StoryboardPatch {
  name?: string
  frames?: StoryboardFrame[]
  aspectRatio?: AspectRatio | null
  fps?: PrevisFramerate | null
  audioTracks?: AnimaticAudioTrack[] | null
}

export const moodBoardScopes = ['overall', 'scene', 'character', 'location'] as const
export type MoodBoardScope = (typeof moodBoardScopes)[number]

export const moodBoardItemKinds = ['image', 'note', 'heading', 'swatch', 'frame'] as const
export type MoodBoardItemKind = (typeof moodBoardItemKinds)[number]

export const moodBoardNoteColors = ['slate', 'amber', 'blue', 'sage', 'rose'] as const
export type MoodBoardNoteColor = (typeof moodBoardNoteColors)[number]

export interface PaletteSwatch {
  r: number
  g: number
  b: number
}

export interface MoodBoardItem {
  id: Id
  kind?: MoodBoardItemKind
  image: string
  caption: string
  notes: string
  palette?: PaletteSwatch[]
  x?: number
  y?: number
  width?: number
  height?: number
  color?: MoodBoardNoteColor
  swatch?: PaletteSwatch
}

export interface MoodBoard {
  id: Id
  name: string
  scope: MoodBoardScope
  targetId?: Id
  notes: string
  items: MoodBoardItem[]
}

export interface MoodBoardPatch {
  name?: string
  scope?: MoodBoardScope
  targetId?: Id | null
  notes?: string
  items?: MoodBoardItem[]
}

export const floorPlanItemKinds = [
  'wall',
  'door',
  'window',
  'actor',
  'camera',
  'light',
  'prop',
  'arrow',
  'note',
] as const
export type FloorPlanItemKind = (typeof floorPlanItemKinds)[number]

export const shotDesignerColors = ['blue', 'green', 'amber', 'red', 'purple', 'teal', 'slate'] as const
export type ShotDesignerColor = (typeof shotDesignerColors)[number]

export const cameraRigKinds = ['tripod', 'dolly', 'steadicam', 'handheld', 'crane', 'drone', 'overhead'] as const
export type CameraRigKind = (typeof cameraRigKinds)[number]

export const lightFixtureKinds = [
  'fresnel',
  'led-panel',
  'softbox',
  'tube',
  'practical',
  'sun',
  'bounce',
  'flag',
  'silk',
] as const
export type LightFixtureKind = (typeof lightFixtureKinds)[number]

export const lightColorTemps = ['daylight', 'tungsten', 'neutral', 'warm', 'cool', 'negative'] as const
export type LightColorTemp = (typeof lightColorTemps)[number]

export const propShapeKinds = ['box', 'table', 'chair', 'couch', 'bed', 'vehicle', 'tree'] as const
export type PropShapeKind = (typeof propShapeKinds)[number]

export const actorStances = ['standing', 'seated'] as const
export type ActorStance = (typeof actorStances)[number]

export const floorPlanUnits = ['ft', 'm'] as const
export type FloorPlanUnit = (typeof floorPlanUnits)[number]

export interface MotionWaypoint {
  id: Id
  x: number
  y: number
  /** Normalized progress along the diagram duration (0..1). */
  t: number
  /** Optional explicit facing/aim angle in degrees at this mark. */
  rotation?: number
  /** Optional mark label (e.g. "M1", "Window"). */
  label?: string
}

export interface FloorPlanLayers {
  grid?: boolean
  background?: boolean
  set?: boolean
  props?: boolean
  actors?: boolean
  cameras?: boolean
  fov?: boolean
  lighting?: boolean
  paths?: boolean
  axis180?: boolean
  labels?: boolean
}

export interface FloorPlanItem {
  id: Id
  kind: FloorPlanItemKind
  label: string
  x: number
  y: number
  rotation: number
  lens?: string
  fovDeg?: number
  fovRange?: number
  length?: number
  width?: number
  height?: number
  color?: ShotDesignerColor
  shotId?: Id
  shotNumber?: string
  shotSize?: string
  cameraRig?: CameraRigKind
  trackTargetId?: Id
  /** Optional actor id this camera moves with (maintains relative offset when actor is dragged). */
  followTargetId?: Id
  elementId?: Id
  stance?: ActorStance
  lightKind?: LightFixtureKind
  beamDeg?: number
  beamRange?: number
  colorTemp?: LightColorTemp
  propShape?: PropShapeKind
  swingDir?: 1 | -1
  notes?: string
  path?: MotionWaypoint[]
  locked?: boolean
}

export interface FloorPlanSnapshot {
  id: Id
  name: string
  createdAt: string
  items: FloorPlanItem[]
}

export interface FloorPlan {
  id: Id
  name: string
  sceneId?: Id
  notes: string
  width: number
  height: number
  items: FloorPlanItem[]
  shotListId?: Id
  backgroundImage?: Id
  backgroundOpacity?: number
  unit?: FloorPlanUnit
  gridUnitSize?: number
  durationSec?: number
  axisActorIds?: [Id, Id]
  layers?: FloorPlanLayers
  snapshots?: FloorPlanSnapshot[]
}

export interface FloorPlanPatch {
  name?: string
  sceneId?: Id | null
  notes?: string
  width?: number
  height?: number
  items?: FloorPlanItem[]
  shotListId?: Id | null
  backgroundImage?: Id | null
  backgroundOpacity?: number | null
  unit?: FloorPlanUnit | null
  gridUnitSize?: number | null
  durationSec?: number | null
  axisActorIds?: [Id, Id] | null
  layers?: FloorPlanLayers | null
  snapshots?: FloorPlanSnapshot[] | null
}

/** Stage 8. Script text plus the scene ids it was saved with. */
export interface Snapshot {
  id: Id
  episodeId?: Id
  fountain: string
  sceneIds: Id[]
  label?: string
  createdAt?: string
  auto?: boolean
  revisionColor?: RevisionColor
  revisionRound?: number
  revisionDate?: string
}

export const fieldIdeaKinds = ['note', 'voice', 'photo', 'previs'] as const
export type FieldIdeaKind = (typeof fieldIdeaKinds)[number]

export interface FieldVoiceMemo {
  id: Id
  mediaHash: Id
  label?: string
  durationSec?: number
  createdAt: string
}

export interface FieldIdea {
  id: Id
  kind: FieldIdeaKind
  title: string
  text: string
  sceneId?: Id
  locationId?: Id
  mediaHash?: Id
  voiceMemos?: FieldVoiceMemo[]
  tags: string[]
  createdAt: string
  updatedAt?: string
}

export interface FieldIdeaPatch {
  kind?: FieldIdeaKind
  title?: string
  text?: string
  sceneId?: Id | null
  locationId?: Id | null
  mediaHash?: Id | null
  voiceMemos?: FieldVoiceMemo[] | null
  tags?: string[]
  updatedAt?: string
}

export const previsFramerates = [12, 23.976, 24, 25, 29.97, 30] as const
export type PrevisFramerate = (typeof previsFramerates)[number]

export const pipelineDisciplines = ['2d', '3d', 'stop-motion'] as const
export type PipelineDiscipline = (typeof pipelineDisciplines)[number]

export const pipelineStatuses = ['todo', 'wip', 'review', 'retake', 'approved', 'na'] as const
export type PipelineStatus = (typeof pipelineStatuses)[number]

export const pipelineAssetTypes = ['character', 'prop', 'environment', 'fx', 'other'] as const
export type PipelineAssetType = (typeof pipelineAssetTypes)[number]

export const shotComplexities = ['simple', 'medium', 'complex', 'hero'] as const
export type ShotComplexity = (typeof shotComplexities)[number]

export interface PipelineStageDef {
  id: Id
  name: string
  shortLabel: string
}

export interface PipelineTask {
  stageId: Id
  status: PipelineStatus
  assigneeContactId?: Id
  notes?: string
  updatedAt?: string
}

export interface AssetPipelineEntry {
  elementId: Id
  assetType: PipelineAssetType
  complexity?: ShotComplexity
  tasks: PipelineTask[]
  notes: string
}

export interface PipelineShot {
  id: Id
  code: string
  sequence: string
  sceneId?: Id
  shotId?: Id
  storyboardFrameId?: Id
  title: string
  frames: number
  complexity: ShotComplexity
  assetElementIds: Id[]
  tasks: PipelineTask[]
  notes: string
}

export interface PipelineShotPatch {
  code?: string
  sequence?: string
  sceneId?: Id | null
  shotId?: Id | null
  storyboardFrameId?: Id | null
  title?: string
  frames?: number
  complexity?: ShotComplexity
  assetElementIds?: Id[]
  tasks?: PipelineTask[]
  notes?: string
}

export interface AnimationPipeline {
  discipline: PipelineDiscipline
  fps: PrevisFramerate
  weeklyQuotaSecPerArtist: number
  artistCount: number
  startDate?: string
  assetStages: PipelineStageDef[]
  shotStages: PipelineStageDef[]
  assets: AssetPipelineEntry[]
  shots: PipelineShot[]
}

export interface AnimationPipelineConfigPatch {
  discipline?: PipelineDiscipline
  fps?: PrevisFramerate
  weeklyQuotaSecPerArtist?: number
  artistCount?: number
  startDate?: string | null
  assetStages?: PipelineStageDef[]
  shotStages?: PipelineStageDef[]
}

export const previsResolutions = ['1280x720', '1920x1080', '3840x2160'] as const
export type PrevisResolution = (typeof previsResolutions)[number]

export const previsTrackKinds = ['video', 'audio'] as const
export type PrevisTrackKind = (typeof previsTrackKinds)[number]

export const previsClipKinds = ['video', 'image', 'audio', 'slate'] as const
export type PrevisClipKind = (typeof previsClipKinds)[number]

export const previsTransitionTypes = ['cut', 'dissolve', 'fade'] as const
export type PrevisTransitionType = (typeof previsTransitionTypes)[number]

export const previsClipFits = ['contain', 'cover'] as const
export type PrevisClipFit = (typeof previsClipFits)[number]

export const previsClipRotations = [0, 90, 180, 270] as const
export type PrevisClipRotation = (typeof previsClipRotations)[number]

export interface PrevisTransition {
  type: PrevisTransitionType
  durationSec: number
}

export interface PrevisClipVersion {
  id: Id
  name: string
  kind: PrevisClipKind
  mediaHash?: Id
  sourceDurationSec?: number
  sourceInSec: number
  hasAudio?: boolean
  slateText?: string
  storyboardFrameId?: Id
  ideaId?: Id
  camera?: string
  lens?: string
  take?: string
  sourceFps?: number
  notes?: string
  createdAt?: string
}

export interface PrevisTrack {
  id: Id
  name: string
  kind: PrevisTrackKind
  muted: boolean
  solo: boolean
  locked: boolean
  syncLock?: boolean
  volume: number
  opacity: number
}

export interface PrevisClip {
  id: Id
  trackId: Id
  name: string
  kind: PrevisClipKind
  mediaHash?: Id
  sourceDurationSec?: number
  sourceInSec: number
  startSec: number
  durationSec: number
  sceneId?: Id
  shotNumber?: string
  shotSize?: string
  notes: string
  slateText?: string
  transitionIn?: PrevisTransition
  transitionOut?: PrevisTransition
  volume?: number
  muted?: boolean
  hasAudio?: boolean
  opacity?: number
  scale?: number
  panX?: number
  panY?: number
  fit?: PrevisClipFit
  rotation?: PrevisClipRotation
  flipH?: boolean
  speed?: number
  freezeFrame?: boolean
  camera?: string
  lens?: string
  take?: string
  sourceFps?: number
  linkedClipId?: Id
  versions?: PrevisClipVersion[]
  activeVersionId?: Id
  color?: string
  storyboardFrameId?: Id
  ideaId?: Id
}

export interface PrevisMarker {
  id: Id
  timeSec: number
  label: string
  notes: string
  color?: string
}

export interface PrevisSequence {
  id: Id
  name: string
  fps: PrevisFramerate
  resolution: PrevisResolution
  aspectRatio: AspectRatio
  startTimecodeSec: number
  inSec?: number
  outSec?: number
  tracks: PrevisTrack[]
  clips: PrevisClip[]
  markers: PrevisMarker[]
  notes?: string
}

export interface PrevisSequencePatch {
  name?: string
  fps?: PrevisFramerate
  resolution?: PrevisResolution
  aspectRatio?: AspectRatio
  startTimecodeSec?: number
  inSec?: number | null
  outSec?: number | null
  tracks?: PrevisTrack[]
  clips?: PrevisClip[]
  markers?: PrevisMarker[]
  notes?: string | null
}

export const castingStages = [
  'idea',
  'submitted',
  'self-tape',
  'callback',
  'chemistry',
  'pinned',
  'offer',
  'booked',
  'passed',
] as const
export type CastingStage = (typeof castingStages)[number]

export const castingRanks = [1, 2, 3] as const
export type CastingRank = (typeof castingRanks)[number]

export const castingUnionStatuses = [
  'non-union',
  'sag-aftra',
  'fi-core',
  'actra',
  'equity',
  'other',
] as const
export type CastingUnionStatus = (typeof castingUnionStatuses)[number]

export const castingRoleTypes = [
  'lead',
  'supporting',
  'series-regular',
  'recurring',
  'guest-star',
  'co-star',
  'day-player',
  'cameo',
  'voice',
  'background',
] as const
export type CastingRoleType = (typeof castingRoleTypes)[number]

export const castingNoteAuthors = ['director', 'casting', 'producer'] as const
export type CastingNoteAuthor = (typeof castingNoteAuthors)[number]

export interface CastingTapeNote {
  id: Id
  timecode: string
  author: CastingNoteAuthor
  text: string
}

export interface CastingAuditionTape {
  id: Id
  label: string
  round?: string
  recordedAt?: string
  mediaHash?: Id
  url?: string
  rating?: number
  directorNotes: string
  castingNotes: string
  timecodeNotes?: CastingTapeNote[]
}

export interface CastingCandidate {
  id: Id
  name: string
  headshot?: Id
  gallery?: Id[]
  bio: string
  demoReelUrl?: string
  demoReelMediaHash?: Id
  imdbUrl?: string
  profileUrl?: string
  email?: string
  phone?: string
  location?: string
  localHire?: boolean
  unionStatus?: CastingUnionStatus
  ageRange?: string
  representation?: string
  dayRate?: number
  skills?: string
  sizes?: string
  blackoutDates?: string[]
  directorNotes: string
  castingNotes: string
  contactId?: Id
  tags?: string[]
  createdAt?: string
}

export interface CastingCandidatePatch {
  name?: string
  headshot?: Id | null
  gallery?: Id[] | null
  bio?: string
  demoReelUrl?: string | null
  demoReelMediaHash?: Id | null
  imdbUrl?: string | null
  profileUrl?: string | null
  email?: string | null
  phone?: string | null
  location?: string | null
  localHire?: boolean | null
  unionStatus?: CastingUnionStatus | null
  ageRange?: string | null
  representation?: string | null
  dayRate?: number | null
  skills?: string | null
  sizes?: string | null
  blackoutDates?: string[] | null
  directorNotes?: string
  castingNotes?: string
  contactId?: Id | null
  tags?: string[] | null
}

export interface CastingConsideration {
  id: Id
  elementId: Id
  candidateId: Id
  stage: CastingStage
  rank?: CastingRank
  auditionTapes: CastingAuditionTape[]
  directorNotes: string
  castingNotes: string
  chemistryWithIds?: Id[]
  updatedAt?: string
}

export interface CastingConsiderationPatch {
  stage?: CastingStage
  rank?: CastingRank | null
  auditionTapes?: CastingAuditionTape[]
  directorNotes?: string
  castingNotes?: string
  chemistryWithIds?: Id[] | null
  updatedAt?: string
}

export interface CastingRoleBrief {
  elementId: Id
  roleType?: CastingRoleType
  ageRange?: string
  description: string
  auditionSceneIds?: Id[]
  targetDayRate?: number
  bookedCandidateId?: Id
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
  /** Optional per-project tailored workflow preset & overrides. Format stays 1. */
  workspace?: ProjectWorkspace
  /** Episodic TV episodes and production blocks. Absent on single-film files. Format stays 1. */
  episodes?: Episode[]
  activeEpisodeId?: Id
  blocks?: ProductionBlock[]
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
  /** Absent on files saved before Stage V1. Format stays 1. */
  moodBoards?: MoodBoard[]
  /** Absent on files saved before Stage V1. Format stays 1. */
  floorPlans?: FloorPlan[]
  /** Absent on files saved before Stage B1. Format stays 1. */
  continuity?: ContinuityEntry[]
  /** Absent on files saved before Stage P2. Format stays 1. */
  calendarEvents?: CalendarEvent[]
  /** Absent on files saved before Stage P2. Format stays 1. */
  prepTasks?: PrepTask[]
  /** Absent on files saved before Stage P2. Format stays 1. */
  budget?: BudgetLine[]
  /** Absent on files saved before Stage P2. Format stays 1. Defaults to 'USD'. */
  budgetCurrency?: string
  /** Absent on files saved before Stage S1. Format stays 1. */
  productionReports?: DailyProductionReport[]
  /** Absent on files saved before Stage S1. Format stays 1. */
  takeLogs?: TakeLog[]
  /** Absent on files saved before Stage S1. Format stays 1. */
  gearItems?: GearItem[]
  /** Captured field notes, voice beats, scout snaps, and pre-vis clips. */
  ideas?: FieldIdea[]
  /** Multi-track nonlinear pre-vis sequences. Format stays 1. */
  previsSequences?: PrevisSequence[]
  /** Casting character role briefs, candidate profiles, and per-role considerations. Format stays 1. */
  castingRoles?: CastingRoleBrief[]
  castingCandidates?: CastingCandidate[]
  castingConsiderations?: CastingConsideration[]
  /** Animation asset & shot production pipeline tracker. Format stays 1. */
  pipeline?: AnimationPipeline
  /** Non-printing scene/subplot story tags. Format stays 1. */
  storyTags?: StoryTag[]
  snapshots: Snapshot[]
  media: Record<string, MediaRef>
}

export interface ScenePatch {
  episodeId?: Id | null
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
  storyTagIds?: Id[]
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
  castTier?: CastTier | null
  episodeGuarantee?: number | null
  notes?: string
  photo?: string | null
  prepStatus?: PrepStatus | null
  vendor?: string | null
  vendorContactId?: Id | null
  blackoutDates?: string[] | null
  source?: ElementSource
  status?: ElementStatus
}

export interface SchedulePatch {
  name?: string
  startDate?: string | null
  unit?: string | null
  nonShootDays?: NonShootDay[] | null
  geoBoard?: GeoBoard | null
  dood?: DoodConfig | null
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
  photos?: Id[] | null
  group?: string | null
  hospital?: Hospital | null
  blackoutDates?: string[] | null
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

export type AtomicCommand =
  | { type: 'rename-project'; title: string }
  | { type: 'set-project-meta'; company?: string | null; group?: string | null }
  | { type: 'set-archived'; archived: boolean }
  | { type: 'set-hidden-modules'; hiddenModules: ModuleKey[] }
  | { type: 'set-workspace'; workspace: ProjectWorkspace }
  | { type: 'set-settings'; settings: Partial<ProjectSettings> }
  | { type: 'set-script'; script: Script | null; scenes?: Scene[] }
  | { type: 'set-script-locked'; locked: boolean }
  | {
      type: 'set-script-revision'
      revisionColor?: RevisionColor | null
      revisionRound?: number | null
      revisionDate?: string | null
      revisionBaseSnapshotId?: Id | null
    }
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
  | { type: 'add-snapshot'; snapshot: Snapshot }
  | { type: 'remove-snapshot'; snapshotId: Id }
  | { type: 'add-media'; hash: Id; media: MediaRef }
  | { type: 'add-shot-list'; shotList: ShotList }
  | { type: 'update-shot-list'; shotListId: Id; patch: ShotListPatch }
  | { type: 'remove-shot-list'; shotListId: Id }
  | { type: 'add-storyboard'; storyboard: Storyboard }
  | { type: 'update-storyboard'; storyboardId: Id; patch: StoryboardPatch }
  | { type: 'remove-storyboard'; storyboardId: Id }
  | { type: 'add-mood-board'; moodBoard: MoodBoard }
  | { type: 'update-mood-board'; moodBoardId: Id; patch: MoodBoardPatch }
  | { type: 'remove-mood-board'; moodBoardId: Id }
  | { type: 'add-floor-plan'; floorPlan: FloorPlan }
  | { type: 'update-floor-plan'; floorPlanId: Id; patch: FloorPlanPatch }
  | { type: 'remove-floor-plan'; floorPlanId: Id }
  | { type: 'add-continuity'; entry: ContinuityEntry }
  | { type: 'update-continuity'; entryId: Id; patch: ContinuityEntryPatch }
  | { type: 'remove-continuity'; entryId: Id }
  | { type: 'add-calendar-event'; event: CalendarEvent }
  | { type: 'update-calendar-event'; eventId: Id; patch: CalendarEventPatch }
  | { type: 'remove-calendar-event'; eventId: Id }
  | { type: 'add-prep-task'; task: PrepTask }
  | { type: 'update-prep-task'; taskId: Id; patch: PrepTaskPatch }
  | { type: 'remove-prep-task'; taskId: Id }
  | { type: 'add-budget-line'; line: BudgetLine }
  | { type: 'update-budget-line'; lineId: Id; patch: BudgetLinePatch }
  | { type: 'remove-budget-line'; lineId: Id }
  | { type: 'set-budget-currency'; currency: string }
  | { type: 'add-dpr'; report: DailyProductionReport }
  | { type: 'update-dpr'; reportId: Id; patch: DailyProductionReportPatch }
  | { type: 'remove-dpr'; reportId: Id }
  | { type: 'add-take-log'; take: TakeLog }
  | { type: 'update-take-log'; takeId: Id; patch: TakeLogPatch }
  | { type: 'remove-take-log'; takeId: Id }
  | { type: 'add-gear-item'; item: GearItem }
  | { type: 'update-gear-item'; itemId: Id; patch: GearItemPatch }
  | { type: 'remove-gear-item'; itemId: Id }
  | { type: 'add-idea'; idea: FieldIdea }
  | { type: 'update-idea'; ideaId: Id; patch: FieldIdeaPatch }
  | { type: 'remove-idea'; ideaId: Id }
  | { type: 'add-previs-sequence'; sequence: PrevisSequence }
  | { type: 'update-previs-sequence'; sequenceId: Id; patch: PrevisSequencePatch }
  | { type: 'remove-previs-sequence'; sequenceId: Id }
  | { type: 'upsert-casting-role'; role: CastingRoleBrief }
  | { type: 'add-casting-candidate'; candidate: CastingCandidate }
  | { type: 'update-casting-candidate'; candidateId: Id; patch: CastingCandidatePatch }
  | { type: 'remove-casting-candidate'; candidateId: Id }
  | { type: 'add-casting-consideration'; consideration: CastingConsideration }
  | { type: 'update-casting-consideration'; considerationId: Id; patch: CastingConsiderationPatch }
  | { type: 'remove-casting-consideration'; considerationId: Id }
  | { type: 'set-casting-rank'; elementId: Id; candidateId: Id; rank: CastingRank | null }
  | { type: 'add-episode'; episode: Episode }
  | { type: 'update-episode'; episodeId: Id; patch: EpisodePatch }
  | { type: 'remove-episode'; episodeId: Id }
  | { type: 'set-active-episode'; episodeId: Id }
  | { type: 'add-block'; block: ProductionBlock }
  | { type: 'update-block'; blockId: Id; patch: ProductionBlockPatch }
  | { type: 'remove-block'; blockId: Id }
  | { type: 'set-pipeline-config'; patch: AnimationPipelineConfigPatch }
  | { type: 'upsert-pipeline-asset'; asset: AssetPipelineEntry }
  | { type: 'remove-pipeline-asset'; elementId: Id }
  | { type: 'add-pipeline-shot'; shot: PipelineShot }
  | { type: 'update-pipeline-shot'; shotId: Id; patch: PipelineShotPatch }
  | { type: 'remove-pipeline-shot'; shotId: Id }
  | { type: 'upsert-story-tag'; tag: StoryTag }
  | { type: 'remove-story-tag'; tagId: Id }

export type Command = AtomicCommand | { type: 'batch'; commands: AtomicCommand[] }

export function assertCommandListed(type: (typeof commandTypes)[number]): Command['type'] {
  return type
}

export function assertCommandKnown(type: Command['type']): (typeof commandTypes)[number] {
  return type
}
