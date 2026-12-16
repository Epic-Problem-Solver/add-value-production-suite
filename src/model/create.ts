import { animationCategories, builtinCategories } from './categories'
import { DEFAULT_DAY_LENGTH_HOURS, DEFAULT_EIGHTHS_PER_DAY, DEFAULT_LINES_PER_PAGE, FORMAT_VERSION, deviceTimeZone } from './defaults'
import { newId } from './ids'
import { createDefaultPipeline } from './pipeline'
import { validate } from './schema'
import type { Episode, Project, ProjectPresetId, ProjectWorkspace } from './types'
import {
  buildWorkspaceForPreset,
  isAnimationPreset,
  normalizeWorkspace,
  resolveHiddenModulesFromWorkspace,
} from './workspace'
import { APP_VERSION } from '../version'

export interface CreateProjectOptions {
  title: string
  id?: string
  timeZone?: string
  scheduleId?: string
  preset?: ProjectPresetId
  workspace?: ProjectWorkspace
  episodeId?: string
}

export function createProject(options: CreateProjectOptions): Project {
  if (options.title.trim().length === 0) throw new Error('Project title is empty.')
  if (options.id !== undefined && options.id.trim().length === 0) throw new Error('Project id is empty.')
  const scheduleId = options.scheduleId ?? newId()
  if (scheduleId.trim().length === 0) throw new Error('Schedule id is empty.')
  const workspace = options.workspace
    ? normalizeWorkspace(options.workspace)
    : options.preset
      ? buildWorkspaceForPreset(options.preset)
      : undefined
  const hiddenModules = workspace ? resolveHiddenModulesFromWorkspace(workspace) : []
  const initialEpisode: Episode | undefined =
    workspace?.format === 'episodic'
      ? {
          id: options.episodeId ?? newId(),
          code: '101',
          title: 'Pilot',
          seasonNumber: 1,
          episodeNumber: 1,
          status: 'draft',
          script: null,
          notes: '',
        }
      : undefined
  const isAnim = workspace ? isAnimationPreset(workspace.preset) : false
  const categories =
    workspace?.preset === 'stop-motion'
      ? animationCategories('stop-motion')
      : workspace?.preset === 'animation'
        ? animationCategories('animation')
        : builtinCategories()
  const initialPipeline = isAnim
    ? createDefaultPipeline(workspace?.preset === 'stop-motion' ? 'stop-motion' : '3d')
    : undefined
  return validate({
    formatVersion: FORMAT_VERSION,
    appVersion: APP_VERSION,
    id: options.id ?? newId(),
    title: options.title,
    archived: false,
    hiddenModules,
    ...(workspace ? { workspace } : {}),
    ...(initialEpisode
      ? { episodes: [initialEpisode], activeEpisodeId: initialEpisode.id, blocks: [] }
      : {}),
    settings: {
      paper: 'letter',
      timeZone: options.timeZone ?? deviceTimeZone(),
      linesPerPage: DEFAULT_LINES_PER_PAGE,
      dayLengthHours: DEFAULT_DAY_LENGTH_HOURS,
      eighthsPerDay: DEFAULT_EIGHTHS_PER_DAY,
    },
    script: null,
    scenes: [],
    categories,
    elements: [],
    schedules: [{ id: scheduleId, name: 'Schedule 1', strips: [] }],
    activeScheduleId: scheduleId,
    contacts: [],
    departments: [],
    locations: [],
    callSheets: [],
    shotLists: [],
    storyboards: [],
    ...(initialPipeline ? { pipeline: initialPipeline } : {}),
    snapshots: [],
    media: {},
  })
}
