// Adapted from wildwinter/screenplay-tools/javascript/src/fdx/parser.js at e3659406de7ab293b17125e065ed8b4f9af74203. MIT. (c) 2024 Ian Thomas.
// Paragraph types follow FDXParser. TagData (TagCategories, TagDefinitions, Tag Number and DefId) is original.

import { newId } from '../model/ids'
import type { Category, Element, Scene, Script } from '../model/types'
import { parseFountain } from './fountain'
import { parseXml, XmlInvalid, type XmlElement } from './xml'
import { copy } from '../ui/copy'

export interface FdxScript {
  ok: true
  script: Script
  scenes: Scene[]
  categories: Category[]
  elements: Element[]
}

export interface FdxRejected {
  ok: false
  message: string
}

/** Import Final Draft XML. Invalid XML and unreadable files create nothing. */
export function parseFdx(source: string, ids: () => string = newId): FdxScript | FdxRejected {
  let root: XmlElement
  try {
    root = parseXml(source)
  } catch (error) {
    if (error instanceof XmlInvalid) return rejected()
    throw error
  }
  if (root.name !== 'FinalDraft') return rejected()

  const titlePage = titleLines(directChild(root, 'TitlePage'))
  const paragraphs = collectParagraphs(directChild(root, 'Content'))
  const fountain = toFountain(titlePage, paragraphs)
  const parsed = parseFountain(fountain, ids)
  const tagged = readTags(directChild(root, 'TagData'), ids)
  return {
    ok: true,
    script: { ...parsed.script, source: 'fdx' },
    scenes: parsed.scenes,
    categories: tagged.categories,
    elements: tagged.elements,
  }
}

function rejected(): FdxRejected {
  return { ok: false, message: copy.fdxUnreadable }
}

interface Paragraph {
  type: string
  text: string
  dual: boolean
  number?: string
}

function titleLines(titlePage: XmlElement | undefined): string[] {
  if (!titlePage) return []
  const content = directChild(titlePage, 'Content') ?? titlePage
  const lines: string[] = []
  for (const paragraph of collectParagraphs(content)) {
    if (!paragraph.text) continue
    lines.push(`${paragraph.type}: ${paragraph.text}`)
  }
  return lines
}

function collectParagraphs(node: XmlElement | undefined): Paragraph[] {
  if (!node) return []
  const paragraphs: Paragraph[] = []
  walk(node, paragraphs, false)
  return paragraphs
}

function walk(node: XmlElement, into: Paragraph[], dualColumn: boolean) {
  let dualCount = 0
  for (const child of elements(node)) {
    if (child.name === 'DualDialogue') {
      dualCount += 1
      walk(child, into, dualCount >= 2)
      continue
    }
    if (child.name !== 'Paragraph') continue
    const nested = elements(child).some((item) => item.name === 'Paragraph' || item.name === 'DualDialogue')
    if (nested) {
      walk(child, into, dualColumn)
      continue
    }
    const type = child.attrs.Type ?? 'Action'
    into.push({
      type,
      text: paragraphText(child),
      dual: dualColumn || isDual(child),
      number: child.attrs.Number,
    })
  }
}

function paragraphText(paragraph: XmlElement): string {
  return elements(paragraph)
    .filter((child) => child.name === 'Text')
    .map((child) => child.children.filter((node): node is string => typeof node === 'string').join(''))
    .join('')
    .trim()
}

function isDual(paragraph: XmlElement): boolean {
  const value = paragraph.attrs.DualDialogue ?? paragraph.attrs.DualDialog ?? ''
  return value === 'Yes' || value === 'yes' || value === '1' || value === 'true'
}

function toFountain(title: string[], paragraphs: Paragraph[]): string {
  const lines = [...title]
  if (lines.length > 0) lines.push('')
  let previous = ''
  for (const paragraph of paragraphs) {
    const formatted = formatParagraph(paragraph)
    if (!formatted) continue
    if (previous && blankBefore(previous, paragraph.type)) lines.push('')
    lines.push(formatted)
    previous = paragraph.type
  }
  return `${lines.join('\n')}\n`
}

function formatParagraph(paragraph: Paragraph): string | undefined {
  const type = paragraph.type.toLowerCase()
  const text = paragraph.text
  if (!text && type !== 'action') return undefined
  if (type === 'page break' || type === 'pagebreak') return undefined
  if (type === 'scene heading' || type === 'scene heading (top of page)' || type === 'shot') {
    const heading = text.toUpperCase()
    return paragraph.number ? `${heading} #${paragraph.number}#` : heading
  }
  if (type === 'character') {
    const cue = text.toUpperCase().replace(/\s*\^$/, '')
    return paragraph.dual ? `${cue} ^` : cue
  }
  if (type === 'parenthetical') {
    const inner = text.replace(/^\(+/, '').replace(/\)+$/, '').trim()
    return `(${inner})`
  }
  if (type === 'transition') return text.toUpperCase()
  return text
}

function blankBefore(previous: string, type: string): boolean {
  const current = type.toLowerCase()
  const prior = previous.toLowerCase()
  if (current === 'dialogue' || current === 'parenthetical') {
    return prior !== 'character' && prior !== 'parenthetical' && prior !== 'dialogue'
  }
  return true
}

function readTags(tagData: XmlElement | undefined, ids: () => string): { categories: Category[]; elements: Element[] } {
  if (!tagData) return { categories: [], elements: [] }
  const categories: Category[] = []
  const categoryIds = new Map<string, string>()
  for (const category of nested(tagData, 'TagCategories', 'TagCategory')) {
    const key = category.attrs.Id
    const name = category.attrs.Name?.trim()
    if (!key || !name || categoryIds.has(key)) continue
    const id = ids()
    categoryIds.set(key, id)
    categories.push({ id, name, color: 'color-surface-2', letter: letterOf(name), builtin: false })
  }

  const definitions = new Map<string, { name: string; catId?: string }>()
  for (const definition of nested(tagData, 'TagDefinitions', 'TagDefinition')) {
    const key = definition.attrs.Id
    const name = definition.attrs.Name?.trim()
    if (!key || !name || definitions.has(key)) continue
    definitions.set(key, { name, catId: definition.attrs.CatId })
  }

  const elements: Element[] = []
  const seen = new Set<string>()
  for (const tag of nested(tagData, 'Tags', 'Tag')) {
    const defId = tag.attrs.DefId
    if (!defId || seen.has(defId)) continue
    const definition = definitions.get(defId)
    if (!definition) continue
    seen.add(defId)
    const categoryId = definition.catId ? categoryIds.get(definition.catId) : undefined
    elements.push({
      id: ids(),
      name: definition.name,
      categoryIds: categoryId ? [categoryId] : [],
      notes: '',
      source: 'fdx-tag',
      status: 'accepted',
    })
  }
  return { categories, elements }
}

function nested(root: XmlElement, group: string, item: string): XmlElement[] {
  return elements(root)
    .filter((child) => child.name === group)
    .flatMap((child) => elements(child).filter((entry) => entry.name === item))
}

function directChild(node: XmlElement, name: string): XmlElement | undefined {
  return elements(node).find((child) => child.name === name)
}

function elements(node: XmlElement): XmlElement[] {
  return node.children.filter((child): child is XmlElement => typeof child !== 'string')
}

function letterOf(name: string): string {
  const match = /\p{L}/u.exec(name)
  return (match?.[0] ?? 'X').toUpperCase()
}
