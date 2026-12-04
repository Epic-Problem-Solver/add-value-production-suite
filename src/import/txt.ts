import { newId } from '../model/ids'
import { fountainRegex, parseFountain, type FountainParse } from './fountain'

const SLUGS: { pattern: RegExp; token: string }[] = [
  { pattern: /^(?:INT(?:ERIOR)?\s*[./]?\s*\/\s*EXT(?:ERIOR)?|I\s*\/\s*E)\b/i, token: 'INT/EXT.' },
  { pattern: /^(?:EXT(?:ERIOR)?\s*[./]?\s*\/\s*INT(?:ERIOR)?|E\s*\/\s*I)\b/i, token: 'INT/EXT.' },
  { pattern: /^INT(?:ERIOR)?\b/i, token: 'INT.' },
  { pattern: /^EXT(?:ERIOR)?\b/i, token: 'EXT.' },
  { pattern: /^EST(?:ABLISHING)?\b/i, token: 'EST.' },
]

/**
 * Find scene headings in plain text, then parse that text as Fountain.
 * `script.fountain` is the detected text, so report line numbers refer to it.
 */
export function parseTxt(source: string, ids: () => string = newId): FountainParse {
  const parsed = parseFountain(detectTxtHeadings(source), ids)
  return { ...parsed, script: { ...parsed.script, source: 'txt' } }
}

function detectTxtHeadings(source: string): string {
  const normalized = source.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const out: string[] = []
  for (const line of normalized.split('\n')) {
    const heading = toFountainHeading(line)
    if (heading) {
      if (out.length > 0 && out[out.length - 1] !== '') out.push('')
      out.push(heading)
      continue
    }
    out.push(line)
  }
  if (out.length === 0) return ''
  const body = out.join('\n')
  return body.endsWith('\n') ? body : `${body}\n`
}

/** Rewrite a heading line into Fountain, or leave it for the parser. */
function toFountainHeading(line: string): string | null {
  const trimmed = line.trim()
  if (!trimmed) return null
  if (fountainRegex.sceneHeading.test(trimmed) || fountainRegex.bareHeading.test(trimmed)) {
    return trimmed
  }

  let body = trimmed
  let number: string | undefined
  const lead = /^(\d+[A-Za-z]?)\s*[.)]?\s+(?=\S)/.exec(body)
  if (lead?.[1]) {
    number = lead[1].toUpperCase()
    body = body.slice(lead[0].length)
  }

  const slug = matchSlug(body)
  if (!slug) return null
  let rest = slug.rest.trim().replace(/^[-–—−]\s*/, '').trim()
  if (!number) {
    const trail = /^(.*\S)\s+(\d+[A-Za-z]?)$/.exec(rest)
    if (trail?.[1] && trail[2]) {
      number = trail[2].toUpperCase()
      rest = trail[1].trim()
    }
  }
  if (!rest) return null
  const heading = `${slug.token} ${rest}`.replace(/\s+/g, ' ').toUpperCase()
  return number ? `${heading} #${number}#` : heading
}

function matchSlug(body: string): { token: string; rest: string } | null {
  for (const slug of SLUGS) {
    const match = slug.pattern.exec(body)
    if (!match || match.index !== 0) continue
    const spelledOut = /interior|exterior|establishing/i.test(match[0])
    if (spelledOut && body !== body.toUpperCase()) return null
    const after = body.slice(match[0].length)
    const separated = /^(?:\s*[.:]\s*|\s+)(\S[\s\S]*)$/.exec(after)
    const rest = separated?.[1]
    if (!rest) continue
    return { token: slug.token, rest }
  }
  return null
}
