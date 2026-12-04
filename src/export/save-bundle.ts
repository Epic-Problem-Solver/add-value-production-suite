import { fileSave } from 'browser-fs-access'
import type { Project } from '../model'
import { copy } from '../ui/copy'
import { bundleFileName, exportBundle } from './bundle'

export async function saveBundleFile(project: Project): Promise<'saved' | 'aborted'> {
  try {
    await fileSave(new Blob([exportBundle(project)], { type: 'application/json' }), {
      description: copy.fullName,
      extensions: ['.json'],
      mimeTypes: ['application/json'],
      id: 'avps-bundle',
      fileName: bundleFileName(project.title),
    })
    return 'saved'
  } catch (error) {
    if (isAbort(error)) return 'aborted'
    throw error
  }
}

function isAbort(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
}
