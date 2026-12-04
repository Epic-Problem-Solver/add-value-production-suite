import { moduleKeys, type ModuleKey } from '../model'

export const moduleLabels: Record<ModuleKey, string> = {
  script: 'Script',
  breakdown: 'Breakdown',
  elements: 'Elements',
  stripboard: 'Stripboard',
  reports: 'Reports',
  'call-sheets': 'Call sheets',
  sides: 'Sides',
  contacts: 'Contacts',
  locations: 'Locations',
}

export const navItems = [
  ...moduleKeys.map((id) => [id, moduleLabels[id]] as const),
  ['settings', 'Settings'] as const,
]
