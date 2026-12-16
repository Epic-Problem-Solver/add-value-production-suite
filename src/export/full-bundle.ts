import { fileSave } from 'browser-fs-access'
import { strToU8, zip } from 'fflate'
import { stripWindowsName } from '../files/name'
import type { Contact, Project } from '../model'
import { copy } from '../ui/copy'
import { exportBundle } from './bundle'
import { contactsToCsv } from './contacts-csv'
import { elementsCsv } from './elements-csv'
import { pipelineAssetsCsv, pipelineShotsCsv } from './pipeline-csv'
import { doodCsv, oneLinerCsv, shootingScheduleCsv } from './schedule-csv'
import { exportFdx, exportFountain } from './script'
import { shotListCsv, storyboardCsv } from './visual-csv'
import { exportFcpxml, exportOtio } from '../visual/previs-nle-export'

/**
 * Build a full-project portable archive (.zip) with project JSON, Fountain, Final Draft (.fdx),
 * breakdown elements CSV, schedule CSVs, contacts CSV, shot list CSVs, and storyboard CSVs.
 */
export async function exportFullBundleZip(
  project: Project,
  contacts: readonly Contact[] = [],
): Promise<Uint8Array> {
  const files: Record<string, Uint8Array> = {
    'project.json': strToU8(exportBundle(project)),
    'elements.csv': strToU8(elementsCsv(project)),
    'one-liner.csv': strToU8(oneLinerCsv(project)),
    'shooting-schedule.csv': strToU8(shootingScheduleCsv(project)),
    'dood.csv': strToU8(doodCsv(project)),
    'contacts.csv': strToU8(contactsToCsv(contacts, project)),
  }

  if (project.script && project.script.fountain.trim().length > 0) {
    files['script.fountain'] = strToU8(exportFountain(project))
    files['script.fdx'] = strToU8(exportFdx(project))
  }

  const usedNames = new Set<string>()
  for (const list of project.shotLists) {
    const stem = uniqueStem(`shot-lists/${safeStem(list.name, 'shot-list')}`, usedNames)
    files[`${stem}.csv`] = strToU8(shotListCsv(project, list))
  }
  for (const board of project.storyboards) {
    const stem = uniqueStem(`storyboards/${safeStem(board.name, 'storyboard')}`, usedNames)
    files[`${stem}.csv`] = strToU8(storyboardCsv(project, board))
  }
  for (const seq of project.previsSequences ?? []) {
    const stem = uniqueStem(`previs/${safeStem(seq.name, 'previs-sequence')}`, usedNames)
    files[`${stem}.otio`] = strToU8(exportOtio(project, seq))
    files[`${stem}.fcpxml`] = strToU8(exportFcpxml(project, seq))
  }
  if (project.pipeline) {
    if (project.pipeline.shots.length > 0) {
      files['pipeline/shots.csv'] = strToU8(pipelineShotsCsv(project, project.pipeline, contacts))
    }
    if (project.pipeline.assets.length > 0) {
      files['pipeline/assets.csv'] = strToU8(pipelineAssetsCsv(project, project.pipeline))
    }
  }

  return new Promise<Uint8Array>((resolve, reject) => {
    zip(files, { level: 6 }, (error, data) => {
      if (error) reject(error)
      else resolve(data)
    })
  })
}

export function fullBundleFileName(title: string): string {
  const cleaned = stripWindowsName(title).replace(/[. ]+$/g, '').trim()
  const base = cleaned.length > 0 ? cleaned : 'project'
  return `${base} export.zip`
}

export async function saveFullBundleZip(
  project: Project,
  contacts: readonly Contact[] = [],
): Promise<'saved' | 'aborted'> {
  try {
    const bytes = await exportFullBundleZip(project, contacts)
    const body = new ArrayBuffer(bytes.byteLength)
    new Uint8Array(body).set(bytes)
    await fileSave(new Blob([body], { type: 'application/zip' }), {
      description: copy.fullName,
      extensions: ['.zip'],
      mimeTypes: ['application/zip'],
      id: 'avps-full-archive',
      fileName: fullBundleFileName(project.title),
    })
    return 'saved'
  } catch (error) {
    if (isAbort(error)) return 'aborted'
    throw error
  }
}

function safeStem(raw: string, fallback: string): string {
  const cleaned = stripWindowsName(raw).replace(/[. /\\]+$/g, '').replace(/[\\/]+/g, '-').trim()
  return cleaned.length > 0 ? cleaned : fallback
}

function uniqueStem(base: string, seen: Set<string>): string {
  let candidate = base
  let index = 2
  while (seen.has(candidate.toLowerCase())) {
    candidate = `${base}-${index}`
    index += 1
  }
  seen.add(candidate.toLowerCase())
  return candidate
}

function isAbort(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
}
