import {
  moduleKeys,
  type ModuleKey,
  type ProductionFormat,
  type Project,
  type ProjectPresetId,
  type ProjectWorkspace,
} from './types'

export interface ProjectPresetDefinition {
  id: ProjectPresetId
  name: string
  shortLabel: string
  tagline: string
  format: ProductionFormat
  modules: readonly ModuleKey[]
  /** Selectable directly as a starting card in New Project & Toolkit switcher. */
  selectable: boolean
}

export interface ModuleToolMeta {
  key: ModuleKey
  summary: string
  hasData: (project: Project) => boolean
}

export const DEFAULT_PRESET_ID: ProjectPresetId = 'studio-feature'

export const FILM_MODULE_KEYS: readonly ModuleKey[] = moduleKeys.filter(
  (key) => key !== 'episodes' && key !== 'pipeline',
)

const SHORT_STARTER_MODULES: readonly ModuleKey[] = ['ideas', 'script', 'previs', 'calendar', 'contacts']

const ANIMATION_MODULES: readonly ModuleKey[] = [
  'ideas',
  'script',
  'mood-boards',
  'storyboards',
  'shot-lists',
  'previs',
  'breakdown',
  'elements',
  'casting',
  'pipeline',
  'calendar',
  'tasks',
  'budget',
  'contacts',
  'sides',
  'reports',
]

const STOP_MOTION_MODULES: readonly ModuleKey[] = [
  'ideas',
  'script',
  'mood-boards',
  'storyboards',
  'shot-lists',
  'floor-plans',
  'previs',
  'breakdown',
  'elements',
  'casting',
  'pipeline',
  'calendar',
  'tasks',
  'budget',
  'contacts',
  'set-log',
  'sides',
  'reports',
]

export function isAnimationPreset(presetId: ProjectPresetId): boolean {
  return presetId === 'animation' || presetId === 'stop-motion'
}

const INDIE_FILM_MODULES: readonly ModuleKey[] = [
  'ideas',
  'script',
  'mood-boards',
  'storyboards',
  'shot-lists',
  'location-scout',
  'breakdown',
  'elements',
  'casting',
  'stripboard',
  'calendar',
  'tasks',
  'budget',
  'contacts',
  'locations',
  'call-sheets',
  'sides',
]

export const PROJECT_PRESETS: readonly ProjectPresetDefinition[] = [
  {
    id: 'studio-feature',
    name: 'Feature Film (Full Suite)',
    shortLabel: 'Feature Film',
    tagline: 'Every single-film tool across Write, Visualize, Breakdown, Plan, and Shoot.',
    format: 'film',
    modules: FILM_MODULE_KEYS,
    selectable: true,
  },
  {
    id: 'short-starter',
    name: 'Short Film Starter',
    shortLabel: 'Short Starter',
    tagline: 'Lean setup for quick shorts: Ideas, Script, Pre-vis, Calendar, and Contacts.',
    format: 'film',
    modules: SHORT_STARTER_MODULES,
    selectable: true,
  },
  {
    id: 'indie-film',
    name: 'Indie Film',
    shortLabel: 'Indie Film',
    tagline: 'Core indie toolkit from script and breakdown to stripboard, budget, and call sheets.',
    format: 'film',
    modules: INDIE_FILM_MODULES,
    selectable: true,
  },
  {
    id: 'tv-series',
    name: 'TV / Episodic Series',
    shortLabel: 'TV Series',
    tagline: 'Episodic series mode with full production tools, ready for multi-episode TV workflows.',
    format: 'episodic',
    modules: moduleKeys.filter((key) => key !== 'pipeline'),
    selectable: true,
  },
  {
    id: 'animation',
    name: 'Animation (2D / 3D)',
    shortLabel: 'Animation',
    tagline: 'Storyboards, timed animatics, asset & shot pipeline tracker, voice casting, and quota burndown.',
    format: 'film',
    modules: ANIMATION_MODULES,
    selectable: true,
  },
  {
    id: 'stop-motion',
    name: 'Stop-Motion',
    shortLabel: 'Stop-Motion',
    tagline: 'Puppet & set asset pipeline, shot tracker, stage floor plans, timed animatics, and daily capture logs.',
    format: 'film',
    modules: STOP_MOTION_MODULES,
    selectable: true,
  },
  {
    id: 'custom',
    name: 'Custom Toolkit',
    shortLabel: 'Custom',
    tagline: 'Hand-picked combination of tools tailored to this project.',
    format: 'film',
    modules: ['ideas', 'script'],
    selectable: false,
  },
] as const

export const SELECTABLE_PRESETS: readonly ProjectPresetDefinition[] = PROJECT_PRESETS.filter(
  (preset) => preset.selectable,
)

export const MODULE_TOOL_META: Record<ModuleKey, ModuleToolMeta> = {
  ideas: {
    key: 'ideas',
    summary: 'Capture notes, voice beats, and early story sparks.',
    hasData: (project) => (project.ideas?.length ?? 0) > 0,
  },
  script: {
    key: 'script',
    summary: 'Write, format, import, and track revisions on your screenplay.',
    hasData: (project) =>
      Boolean(project.script?.fountain.trim()) ||
      (project.episodes ?? []).some((ep) => Boolean(ep.script?.fountain.trim())) ||
      project.scenes.length > 0,
  },
  episodes: {
    key: 'episodes',
    summary: 'Manage TV episodes, production blocks, episode scripts, and series cast tiers.',
    hasData: (project) => (project.episodes?.length ?? 0) > 0 || (project.blocks?.length ?? 0) > 0,
  },
  'mood-boards': {
    key: 'mood-boards',
    summary: 'Collect visual references, palettes, and tone boards.',
    hasData: (project) => (project.moodBoards?.length ?? 0) > 0,
  },
  storyboards: {
    key: 'storyboards',
    summary: 'Sketch frame-by-frame boards and play timed animatics.',
    hasData: (project) => project.storyboards.length > 0,
  },
  'shot-lists': {
    key: 'shot-lists',
    summary: 'Plan camera setups, lenses, angles, and movement per scene.',
    hasData: (project) => project.shotLists.length > 0,
  },
  'floor-plans': {
    key: 'floor-plans',
    summary: 'Design animated camera blocking, lighting plots, set diagrams, and synced shot lists.',
    hasData: (project) => (project.floorPlans?.length ?? 0) > 0,
  },
  'location-scout': {
    key: 'location-scout',
    summary: 'Log scout photos, power, parking, and site notes.',
    hasData: (project) =>
      project.locations.some((loc) => (loc.photos?.length ?? 0) > 0 || Boolean(loc.scoutingNotes.trim())) ||
      (project.ideas ?? []).some((idea) => idea.kind === 'photo'),
  },
  previs: {
    key: 'previs',
    summary: 'Assemble multi-track pre-vis timelines and NLE exports.',
    hasData: (project) =>
      (project.previsSequences?.length ?? 0) > 0 || (project.ideas ?? []).some((idea) => idea.kind === 'previs'),
  },
  breakdown: {
    key: 'breakdown',
    summary: 'Tag cast, props, wardrobe, and effects scene by scene.',
    hasData: (project) => project.scenes.some((scene) => scene.elementIds.length > 0 || scene.highlights.length > 0),
  },
  elements: {
    key: 'elements',
    summary: 'Manage production elements, prep status, vendors, and continuity.',
    hasData: (project) => project.elements.length > 0 || (project.continuity?.length ?? 0) > 0,
  },
  casting: {
    key: 'casting',
    summary: 'Track character briefs, auditions, rankings, and bookings.',
    hasData: (project) =>
      (project.castingCandidates?.length ?? 0) > 0 ||
      (project.castingRoles?.length ?? 0) > 0 ||
      (project.castingConsiderations?.length ?? 0) > 0,
  },
  pipeline: {
    key: 'pipeline',
    summary: 'Track animation assets, shot department stages, reuse counts, and weekly quota burndown.',
    hasData: (project) =>
      (project.pipeline?.shots.length ?? 0) > 0 || (project.pipeline?.assets.length ?? 0) > 0,
  },
  stripboard: {
    key: 'stripboard',
    summary: 'Arrange scenes into shoot days, units, and geo-clustered blocks.',
    hasData: (project) => project.schedules.some((schedule) => schedule.strips.length > 0),
  },
  dood: {
    key: 'dood',
    summary: 'Track cast work, hold, travel, and drop/pickup days across the shoot.',
    hasData: (project) =>
      project.schedules.some((schedule) => (schedule.dood?.overrides?.length ?? 0) > 0) ||
      project.elements.some((el) => el.castId !== undefined),
  },
  calendar: {
    key: 'calendar',
    summary: 'View shoot days, prep milestones, scouts, and export .ics calendars.',
    hasData: (project) =>
      (project.calendarEvents?.length ?? 0) > 0 ||
      project.schedules.some((schedule) => Boolean(schedule.startDate) || (schedule.nonShootDays?.length ?? 0) > 0),
  },
  tasks: {
    key: 'tasks',
    summary: 'Assign tasks to crew and track progress across Kanban, swimlanes, and list views.',
    hasData: (project) => (project.prepTasks?.length ?? 0) > 0,
  },
  budget: {
    key: 'budget',
    summary: 'Estimate and track production costs linked to shoot and cast days.',
    hasData: (project) => (project.budget?.length ?? 0) > 0,
  },
  contacts: {
    key: 'contacts',
    summary: 'Organize crew departments, cast contacts, and call sheet rosters.',
    hasData: (project) => project.contacts.length > 0,
  },
  locations: {
    key: 'locations',
    summary: 'Store addresses, parking, nearest hospitals, and blackout dates.',
    hasData: (project) => project.locations.length > 0,
  },
  'call-sheets': {
    key: 'call-sheets',
    summary: 'Build daily call sheets with weather, call times, and offline HTML.',
    hasData: (project) => project.callSheets.length > 0,
  },
  'set-log': {
    key: 'set-log',
    summary: 'Log camera takes, Daily Production Reports, and gear packs.',
    hasData: (project) =>
      (project.productionReports?.length ?? 0) > 0 ||
      (project.takeLogs?.length ?? 0) > 0 ||
      (project.gearItems?.length ?? 0) > 0,
  },
  sides: {
    key: 'sides',
    summary: 'Print daily script sides and rehearse on-set in reader mode.',
    hasData: (project) => Boolean(project.script?.fountain.trim()),
  },
  reports: {
    key: 'reports',
    summary: 'Export one-liners, shooting schedules, breakdown sheets, and releases.',
    hasData: (project) => (project.prepTasks?.length ?? 0) > 0,
  },
}

export function presetById(id: ProjectPresetId): ProjectPresetDefinition {
  return PROJECT_PRESETS.find((preset) => preset.id === id) ?? PROJECT_PRESETS[0]!
}

export function normalizeWorkspace(workspace: ProjectWorkspace): ProjectWorkspace {
  const preset = presetById(workspace.preset)
  const base = new Set<ModuleKey>(preset.modules)
  const hideSet = new Set<ModuleKey>()
  const showSet = new Set<ModuleKey>()

  for (const key of workspace.show ?? []) {
    if (!base.has(key)) showSet.add(key)
  }
  for (const key of workspace.hide ?? []) {
    if (base.has(key)) hideSet.add(key)
    showSet.delete(key)
  }

  const show = moduleKeys.filter((key) => showSet.has(key))
  const hide = moduleKeys.filter((key) => hideSet.has(key))

  const normalized: ProjectWorkspace = {
    preset: preset.id,
    format: workspace.format,
  }
  if (show.length > 0) normalized.show = show
  if (hide.length > 0) normalized.hide = hide
  return normalized
}

export function buildWorkspaceForPreset(
  presetId: ProjectPresetId,
  options: { format?: ProductionFormat; visibleModules?: readonly ModuleKey[] } = {},
): ProjectWorkspace {
  const preset = presetById(presetId)
  const format = options.format ?? preset.format
  if (!options.visibleModules) {
    return { preset: preset.id, format }
  }
  const wanted = new Set<ModuleKey>(options.visibleModules)
  const base = new Set<ModuleKey>(preset.modules)
  const show = moduleKeys.filter((key) => wanted.has(key) && !base.has(key))
  const hide = moduleKeys.filter((key) => !wanted.has(key) && base.has(key))
  return normalizeWorkspace({ preset: preset.id, format, show, hide })
}

export function resolveVisibleModulesFromWorkspace(workspace: ProjectWorkspace): Set<ModuleKey> {
  const preset = presetById(workspace.preset)
  const visible = new Set<ModuleKey>(preset.modules)
  for (const key of workspace.show ?? []) visible.add(key)
  for (const key of workspace.hide ?? []) visible.delete(key)
  return visible
}

export function resolveHiddenModulesFromWorkspace(workspace: ProjectWorkspace): ModuleKey[] {
  const visible = resolveVisibleModulesFromWorkspace(workspace)
  return moduleKeys.filter((key) => !visible.has(key))
}

export function effectiveProjectWorkspace(project: Project): ProjectWorkspace {
  if (project.workspace) return normalizeWorkspace(project.workspace)
  const hide = moduleKeys.filter((key) => project.hiddenModules.includes(key))
  return normalizeWorkspace({
    preset: DEFAULT_PRESET_ID,
    format: 'film',
    hide,
  })
}

export function getProjectPreset(project: Project): ProjectPresetDefinition {
  return presetById(effectiveProjectWorkspace(project).preset)
}

export function getProjectFormat(project: Project): ProductionFormat {
  return effectiveProjectWorkspace(project).format
}

export function resolveVisibleModuleSet(project: Project | undefined): Set<ModuleKey> {
  if (!project) return new Set<ModuleKey>(FILM_MODULE_KEYS)
  if (project.workspace) return resolveVisibleModulesFromWorkspace(project.workspace)
  const hidden = new Set<ModuleKey>(project.hiddenModules)
  return new Set<ModuleKey>(FILM_MODULE_KEYS.filter((key) => !hidden.has(key)))
}

export function resolveHiddenModules(project: Project | undefined): ModuleKey[] {
  if (!project) return []
  const visible = resolveVisibleModuleSet(project)
  return moduleKeys.filter((key) => !visible.has(key))
}

export function isModuleVisible(project: Project | undefined, key: ModuleKey): boolean {
  return resolveVisibleModuleSet(project).has(key)
}

export function toggleWorkspaceModule(
  project: Project,
  key: ModuleKey,
  visible: boolean,
): ProjectWorkspace {
  const current = effectiveProjectWorkspace(project)
  const nextVisible = resolveVisibleModulesFromWorkspace(current)
  if (visible) nextVisible.add(key)
  else nextVisible.delete(key)
  const nextFormat: ProductionFormat = key === 'episodes' && visible ? 'episodic' : current.format
  return buildWorkspaceForPreset(current.preset, {
    format: nextFormat,
    visibleModules: [...nextVisible],
  })
}

export function workspaceFromHiddenModules(
  project: Project,
  hiddenModules: readonly ModuleKey[],
): ProjectWorkspace {
  const current = effectiveProjectWorkspace(project)
  const hidden = new Set<ModuleKey>(hiddenModules)
  const visibleModules = moduleKeys.filter((key) => !hidden.has(key))
  return buildWorkspaceForPreset(current.preset, {
    format: current.format,
    visibleModules,
  })
}

export function isWorkspaceCustomized(project: Project): boolean {
  const ws = effectiveProjectWorkspace(project)
  return (ws.show?.length ?? 0) > 0 || (ws.hide?.length ?? 0) > 0
}
