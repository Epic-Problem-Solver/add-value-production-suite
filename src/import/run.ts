import type { FountainParse } from './fountain'
import { importScriptBytes, withMeasuredPages, type ImportRejected, type ImportedScript } from './script'

/** Parse Fountain off the main thread. The worker posts the same value as parseFountain. */
export function parseFountainInWorker(text: string): Promise<FountainParse> {
  const worker = new Worker(new URL('./fountain.worker.ts', import.meta.url), { type: 'module' })
  return new Promise((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<FountainParse>) => {
      worker.terminate()
      resolve(event.data)
    }
    worker.onerror = () => {
      worker.terminate()
      reject(new Error('Fountain worker failed.'))
    }
    worker.postMessage({ text })
  })
}

/**
 * Parse a Fountain, Final Draft, or text file off the main thread.
 * PDF stays on the main thread: pdf.js starts its own worker, and a second worker inside this one fails the import.
 */
export async function importScriptFile(name: string, bytes: Uint8Array): Promise<ImportedScript | ImportRejected> {
  const base = name.split(/[/\\]/).pop() ?? name
  if (base.toLowerCase().endsWith('.pdf')) return importScriptBytes(name, bytes)
  const parsed = await importScriptInWorker(name, bytes)
  if (!parsed.ok) return parsed
  return withMeasuredPages(parsed)
}

/** Parse a text script file off the main thread. */
export function importScriptInWorker(name: string, bytes: Uint8Array): Promise<ImportedScript | ImportRejected> {
  const worker = new Worker(new URL('./script.worker.ts', import.meta.url), { type: 'module' })
  const copy = new Uint8Array(bytes)
  return new Promise((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<ImportedScript | ImportRejected>) => {
      worker.terminate()
      resolve(event.data)
    }
    worker.onerror = () => {
      worker.terminate()
      reject(new Error('Import worker failed.'))
    }
    worker.postMessage({ name, bytes: copy.buffer }, [copy.buffer])
  })
}
