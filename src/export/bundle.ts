import type { Project } from '../model'
import { stableStringify } from '../files/json'
import { stripWindowsName } from '../files/name'

/** The project document, pretty-printed, with no extra fields. */
export function exportBundle(project: Project): string {
  return stableStringify(project)
}

export function bundleFileName(title: string): string {
  const cleaned = stripWindowsName(title).replace(/[. ]+$/g, '').trim()
  const base = cleaned.length > 0 ? cleaned : 'project'
  return base.toLowerCase().endsWith('.json') ? base : `${base}.json`
}
