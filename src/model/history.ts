import { apply } from './apply'
import { newId } from './ids'
import type { Command, Project } from './types'

/** Spec section 4: undo keeps 200 previous documents per session. */
export const HISTORY_LIMIT = 200

export interface History {
  past: Project[]
  present: Project
  future: Project[]
}

export function createHistory(project: Project): History {
  return { past: [], present: project, future: [] }
}

export function commit(history: History, command: Command, ids: () => string = newId): History {
  const present = apply(history.present, command, ids)
  return {
    past: [...history.past, history.present].slice(-HISTORY_LIMIT),
    present,
    future: [],
  }
}

export function undo(history: History): History {
  const previous = history.past.at(-1)
  if (!previous) return history
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
  }
}

export function redo(history: History): History {
  const next = history.future[0]
  if (!next) return history
  return {
    past: [...history.past, history.present].slice(-HISTORY_LIMIT),
    present: next,
    future: history.future.slice(1),
  }
}
