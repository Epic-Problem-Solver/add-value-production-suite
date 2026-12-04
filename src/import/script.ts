import { newId } from '../model/ids'
import { paginate } from '../paginate/paginate'
import { letterProfile } from '../paginate/profiles'
import { parsePdf } from './pdf'
import type { ImportRejected, ImportedScript } from './result'
import { allCapsReviews, extensionOf, importTextScript } from './text'

export type { ImportRejected, ImportedScript } from './result'
export { allCapsReviews, importTitle } from './text'

/** Read a Fountain, Final Draft, text, or text-layer PDF into a script. */
export async function importScriptBytes(
  name: string,
  bytes: Uint8Array,
  ids: () => string = newId,
): Promise<ImportedScript | ImportRejected> {
  if (extensionOf(name) === 'pdf') {
    const parsed = await parsePdf(bytes, name, ids)
    if (!parsed.ok) return parsed
    return withMeasuredPages({
      ok: true,
      script: parsed.script,
      scenes: parsed.scenes,
      categories: [],
      elements: [],
      original: parsed.original,
      reviews: allCapsReviews(parsed.script.fountain),
    })
  }
  const text = new TextDecoder().decode(bytes)
  const parsed = importTextScript(name, text, ids)
  if (!parsed.ok) return parsed
  return withMeasuredPages(parsed)
}

/**
 * Letter layout. A PDF import keeps the file's page numbers and still records eighths.
 * Scene lists that do not match the layout are left unchanged.
 */
export function withMeasuredPages(result: ImportedScript): ImportedScript {
  const map = paginate(result.script.fountain, letterProfile)
  if (map.scenes.length !== result.scenes.length) return result
  const pdf = result.script.source === 'pdf'
  return {
    ...result,
    scenes: result.scenes.map((scene, index) => {
      const measured = map.scenes[index]
      if (!measured) return scene
      return {
        ...scene,
        eighths: measured.eighths,
        pageStart: pdf ? scene.pageStart : measured.pageStart,
      }
    }),
    script: pdf
      ? result.script
      : {
          ...result.script,
          importReport: { ...result.script.importReport, pageCount: map.pageCount },
        },
  }
}
