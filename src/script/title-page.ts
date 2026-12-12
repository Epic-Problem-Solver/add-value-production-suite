import { fountainRegex, splitLines } from '../import/fountain'

export interface TitlePageFields {
  title: string
  credit: string
  author: string
  source: string
  draftDate: string
  contact: string
  notes: string
}

export interface ParsedTitleHeader {
  fields: TitlePageFields
  extra: Array<{ key: string; value: string }>
  body: string
  /** 1-based line number in the original Fountain string where `body` starts. */
  bodyLineStart: number
}

const keyMap: Record<string, keyof TitlePageFields> = {
  title: 'title',
  credit: 'credit',
  author: 'author',
  authors: 'author',
  source: 'source',
  'draft date': 'draftDate',
  date: 'draftDate',
  contact: 'contact',
  'contact info': 'contact',
  notes: 'notes',
}

const orderedLabels: Array<[keyof TitlePageFields, string]> = [
  ['title', 'Title'],
  ['credit', 'Credit'],
  ['author', 'Author'],
  ['source', 'Source'],
  ['draftDate', 'Draft date'],
  ['contact', 'Contact'],
  ['notes', 'Notes'],
]

export function emptyTitlePage(): TitlePageFields {
  return {
    title: '',
    credit: '',
    author: '',
    source: '',
    draftDate: '',
    contact: '',
    notes: '',
  }
}

/** Read the leading Fountain title page block without altering the script body below it. */
export function readTitlePage(fountain: string): ParsedTitleHeader {
  const lines = splitLines(fountain)
  const fields = emptyTitlePage()
  const extra: Array<{ key: string; value: string }> = []
  let index = 0

  while (index < lines.length && (lines[index] ?? '').trim().length === 0) index += 1
  if (index >= lines.length || !fountainRegex.titleKey.test(lines[index] ?? '')) {
    return { fields, extra, body: fountain, bodyLineStart: 1 }
  }

  let currentField: keyof TitlePageFields | null = null
  let currentExtraIndex = -1

  while (index < lines.length) {
    const line = lines[index] ?? ''
    if (line.trim().length === 0) {
      index += 1
      break
    }
    const keyMatch = fountainRegex.titleKey.exec(line)
    if (keyMatch) {
      const rawKey = (keyMatch[1] ?? '').trim()
      const lower = rawKey.toLowerCase()
      const value = (keyMatch[2] ?? '').trim()
      const mapped = keyMap[lower]
      if (mapped) {
        fields[mapped] = value
        currentField = mapped
        currentExtraIndex = -1
      } else {
        currentField = null
        currentExtraIndex = extra.length
        extra.push({ key: rawKey, value })
      }
      index += 1
      continue
    }
    if (/^(?: {3,}|\t)/.test(line) && (currentField !== null || currentExtraIndex >= 0)) {
      const cont = line.trim()
      if (currentField !== null) {
        fields[currentField] = fields[currentField] ? `${fields[currentField]}\n${cont}` : cont
      } else if (currentExtraIndex >= 0) {
        const item = extra[currentExtraIndex]!
        item.value = item.value ? `${item.value}\n${cont}` : cont
      }
      index += 1
      continue
    }
    break
  }

  while (index < lines.length && (lines[index] ?? '').trim().length === 0) index += 1
  const trailingNewline = /\r\n|\r|\n$/.test(fountain)
  const bodyLines = lines.slice(index)
  const body = bodyLines.length > 0 ? bodyLines.join('\n') + (trailingNewline ? '\n' : '') : ''
  return { fields, extra, body, bodyLineStart: index + 1 }
}

/** Write structured title page fields back to the top of a Fountain script, preserving the body verbatim. */
export function writeTitlePage(fountain: string, fields: TitlePageFields): string {
  const { extra, body } = readTitlePage(fountain)
  const headerLines: string[] = []

  const appendEntry = (label: string, rawValue: string) => {
    const valueLines = rawValue
      .split(/\r\n|\r|\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
    if (valueLines.length === 0) return
    if (valueLines.length === 1) {
      headerLines.push(`${label}: ${valueLines[0]}`)
      return
    }
    headerLines.push(`${label}:`)
    for (const line of valueLines) headerLines.push(`    ${line}`)
  }

  for (const [key, label] of orderedLabels) appendEntry(label, fields[key])
  for (const item of extra) appendEntry(item.key, item.value)

  if (headerLines.length === 0) return body
  if (body.length === 0) return `${headerLines.join('\n')}\n`
  return `${headerLines.join('\n')}\n\n${body}`
}
