import { newId } from '../model/ids'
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
    return {
      ok: true,
      script: parsed.script,
      scenes: parsed.scenes,
      categories: [],
      elements: [],
      original: parsed.original,
      reviews: allCapsReviews(parsed.script.fountain),
    }
  }
  const text = new TextDecoder().decode(bytes)
  return importTextScript(name, text, ids)
}
