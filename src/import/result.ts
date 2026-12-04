import type { Category, Element, Scene, Script } from '../model/types'

export interface ImportedScript {
  ok: true
  script: Script
  scenes: Scene[]
  categories: Category[]
  elements: Element[]
  original?: { name: string; bytes: Uint8Array }
  /** All-caps action lines listed for review. They are not import-report issues. */
  reviews: { line: number; text: string }[]
}

export interface ImportRejected {
  ok: false
  message: string
}
