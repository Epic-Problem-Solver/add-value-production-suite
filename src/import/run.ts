import type { FountainParse } from './fountain'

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
