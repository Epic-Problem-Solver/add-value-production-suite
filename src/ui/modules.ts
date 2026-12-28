import { moduleKeys, type ModuleKey } from '../model'

export const moduleLabels: Record<ModuleKey, string> = {
  script: 'Script',
  ideas: 'Ideas',
  episodes: 'Episodes',
  'mood-boards': 'Mood boards',
  storyboards: 'Storyboards',
  'shot-lists': 'Shot lists',
  'floor-plans': 'Shot designer',
  'location-scout': 'Location scout',
  previs: 'Pre-vis',
  breakdown: 'Breakdown',
  elements: 'Elements',
  casting: 'Casting',
  pipeline: 'Pipeline',
  stripboard: 'Stripboard',
  dood: 'Day Out of Days',
  calendar: 'Calendar',
  tasks: 'Task board',
  budget: 'Budget',
  contacts: 'Contacts',
  locations: 'Locations',
  'call-sheets': 'Call sheets',
  'set-log': 'Set log & DPR',
  sides: 'Sides',
  reports: 'Reports',
}

export type NavItemId = ModuleKey | 'settings'

export interface NavPhase {
  id: 'write' | 'visualize' | 'breakdown' | 'plan' | 'shoot' | 'project'
  label: string
  shortLabel: string
  items: readonly NavItemId[]
}

export const navPhases: readonly NavPhase[] = [
  { id: 'write', label: 'Write', shortLabel: 'W', items: ['ideas', 'script', 'episodes'] },
  {
    id: 'visualize',
    label: 'Visualize',
    shortLabel: 'V',
    items: ['mood-boards', 'storyboards', 'shot-lists', 'floor-plans', 'location-scout', 'previs'],
  },
  { id: 'breakdown', label: 'Breakdown', shortLabel: 'B', items: ['breakdown', 'elements'] },
  { id: 'plan', label: 'Plan', shortLabel: 'P', items: ['casting', 'pipeline', 'stripboard', 'dood', 'calendar', 'tasks', 'budget', 'contacts', 'locations'] },
  { id: 'shoot', label: 'Shoot', shortLabel: 'S', items: ['call-sheets', 'set-log', 'sides', 'reports'] },
  { id: 'project', label: 'Project', shortLabel: 'Pr', items: ['settings'] },
]

export const navItems: readonly (readonly [NavItemId, string])[] = [
  ...moduleKeys.map((id) => [id, moduleLabels[id]] as const),
  ['settings', 'Settings'] as const,
]

export function navItemLabel(id: NavItemId): string {
  return id === 'settings' ? 'Settings' : moduleLabels[id]
}
