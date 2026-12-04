// Worker entry for text script import. The main thread posts { name, bytes }.
// PDF stays on the main thread so this bundle does not load pdf.js.

import { importTextScript } from './text'

const ctx = self as unknown as {
  onmessage: ((this: unknown, event: MessageEvent<{ name: string; bytes: ArrayBuffer }>) => void) | null
  postMessage: (message: unknown) => void
}

ctx.onmessage = (event) => {
  const name = event.data?.name
  const bytes = event.data?.bytes
  if (typeof name !== 'string' || !(bytes instanceof ArrayBuffer)) return
  const text = new TextDecoder().decode(bytes)
  ctx.postMessage(importTextScript(name, text))
}
