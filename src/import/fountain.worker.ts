// Worker entry for Fountain import. The main thread posts { text } and receives a FountainParse.

import { parseFountain } from './fountain'

const ctx = self as unknown as {
  onmessage: ((this: unknown, event: MessageEvent<{ text: string }>) => void) | null
  postMessage: (message: unknown) => void
}

ctx.onmessage = (event) => {
  const text = event.data?.text
  if (typeof text !== 'string') return
  ctx.postMessage(parseFountain(text))
}
