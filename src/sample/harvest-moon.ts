import { createProject, type Project } from '../model'

export const SAMPLE_PROJECT_ID = 'sample-harvest-moon'

export function harvestMoon(): Project {
  return createProject({
    title: 'Harvest Moon',
    id: SAMPLE_PROJECT_ID,
    timeZone: 'UTC',
    scheduleId: 'sample-schedule',
  })
}
