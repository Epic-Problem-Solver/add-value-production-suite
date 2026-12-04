import type { Project } from '../model'
import { createSaver } from './autosave'

let writer: (project: Project) => Promise<void> = async () => {}

const scheduled = createSaver((project) => writer(project))

export function bindProjectWriter(save: (project: Project) => Promise<void>) {
  writer = save
}

export function scheduleProjectSave(project: Project) {
  scheduled.schedule(project)
}

export function flushScheduledProject() {
  return scheduled.flush()
}
