import type { Project } from '../model'

export interface Saver {
  schedule: (project: Project) => void
  flush: () => Promise<void>
}

export function createSaver(save: (project: Project) => Promise<void>, wait = 500): Saver {
  let timer: ReturnType<typeof setTimeout> | undefined
  let pending: Project | null = null
  let writing: Promise<void> = Promise.resolve()

  const flush = () => {
    clearTimeout(timer)
    timer = undefined
    const project = pending
    pending = null
    if (!project) return writing
    writing = writing.then(() => save(project))
    return writing
  }

  return {
    schedule(project) {
      pending = project
      clearTimeout(timer)
      timer = setTimeout(() => {
        void flush()
      }, wait)
    },
    flush,
  }
}
