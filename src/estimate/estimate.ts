// The matcher follows nachobust/FilmOrganizer/src/rules.ts (`ruleSuggestions`) at
// f3e4252ad03a78aeff54aa1dc09f9ffd2d882107. MIT. (c) 2026 nachobust.
// Suggestions cover props, vehicles, animals, stunts, and special effects.
// Dialogue is skipped. Nothing here marks an element accepted.

import { fountainRegex, parseFountain, splitLines } from '../import/fountain'
import type { Element, Project, Scene } from '../model/types'
import { CATEGORY_TERMS, type DictEntry } from './dictionary'

export interface Suggestion {
  sceneId: string
  categoryId: string
  name: string
  quote: string
  occurrence: number
}

export interface ShootSummary {
  pages: number
  scenes: number
  speakingRoles: number
  locations: number
  dayLow: number
  dayHigh: number
  paceLow: number
  paceHigh: number
}

/** FilmOrganizer category key to this app's built-in category id. */
const tracked = [
  ['props', 'builtin-props'],
  ['vehicles', 'builtin-vehicles'],
  ['animals', 'builtin-animals'],
  ['stunts', 'builtin-stunts'],
  ['sfx', 'builtin-effects'],
] as const

interface Matcher {
  re: RegExp
  entryOf: Map<string, DictEntry>
}

function escapeRe(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function capitalize(value: string): string {
  if (value.length === 0) return value
  return value.charAt(0).toUpperCase() + value.slice(1)
}

function buildMatcher(entries: readonly DictEntry[]): Matcher {
  const entryOf = new Map<string, DictEntry>()
  for (const entry of entries) {
    for (const term of entry.terms) {
      const key = term.toLowerCase()
      if (!entryOf.has(key)) entryOf.set(key, entry)
    }
  }
  const terms = [...entryOf.keys()].sort((a, b) => b.length - a.length).map(escapeRe)
  return {
    re: new RegExp(`(?<![\\p{L}\\p{N}])(${terms.join('|')})(?:es|s)?(?![\\p{L}\\p{N}])`, 'giu'),
    entryOf,
  }
}

const matchers = new Map<string, Matcher>(
  tracked.map(([key]) => [key, buildMatcher(CATEGORY_TERMS[key] ?? [])]),
)

function actionLines(body: string): { heading: string; lines: string[] } {
  const lines = body.split('\n')
  const heading = lines[0] ?? ''
  const action: string[] = []
  let dialogue = false
  for (let index = 1; index < lines.length; index += 1) {
    const line = lines[index] ?? ''
    if (line.trim().length === 0) {
      dialogue = false
      continue
    }
    if (dialogue) continue
    if (
      fountainRegex.synopsis.test(line) ||
      fountainRegex.transition.test(line) ||
      fountainRegex.section.test(line) ||
      fountainRegex.parenthetical.test(line)
    ) {
      continue
    }
    const next = lines[index + 1]
    const cue =
      fountainRegex.character.test(line) &&
      next !== undefined &&
      (next.trim().length > 0 || fountainRegex.lineBreak.test(next))
    if (cue) {
      dialogue = true
      continue
    }
    action.push(line)
  }
  return { heading, lines: action }
}

function sentencesOf(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0)
}

function sceneExistingKeys(scene: Scene, elementById: Map<string, Element>): Set<string> {
  const keys = new Set<string>()
  const add = (elementId: string) => {
    const element = elementById.get(elementId)
    if (!element) return
    const nameKey = element.name.toLowerCase()
    for (const categoryId of element.categoryIds) keys.add(`${categoryId}\0${nameKey}`)
  }
  for (const id of scene.elementIds) add(id)
  for (const highlight of scene.highlights) add(highlight.elementId)
  return keys
}

function collect(
  body: string,
  sentence: string,
  base: number,
  categoryId: string,
  matcher: Matcher,
  seen: Set<string>,
  existingKeys: Set<string>,
  scene: Scene,
  out: Suggestion[],
) {
  matcher.re.lastIndex = 0
  for (const match of sentence.matchAll(matcher.re)) {
    const quote = match[0]
    const term = (match[1] ?? '').toLowerCase()
    const entry = matcher.entryOf.get(term)
    if (!entry || quote.length === 0) continue
    const name = entry.label ?? capitalize(term)
    const key = `${categoryId}\0${name.toLowerCase()}`
    if (seen.has(key) || existingKeys.has(key)) continue
    const start = base + (match.index ?? 0)
    const occurrence = occurrenceIn(body, quote, start)
    if (occurrence < 1) continue
    seen.add(key)
    out.push({ sceneId: scene.id, categoryId, name, quote, occurrence })
  }
}

function occurrenceIn(text: string, quote: string, start: number): number {
  if (quote.length === 0) return 0
  let count = 0
  let from = 0
  while (from <= text.length) {
    const at = text.indexOf(quote, from)
    if (at < 0 || at > start) break
    count += 1
    from = at + quote.length
  }
  return count
}

/** Suggested props, vehicles, animals, stunts, and effects. Accepted elements are left alone. */
export function estimate(project: Project): Suggestion[] {
  if (!project.script) return []
  const known = new Set(project.categories.map((category) => category.id))
  const scriptLines = splitLines(project.script.fountain)
  const elementById = new Map(project.elements.map((element) => [element.id, element]))
  const out: Suggestion[] = []
  for (const scene of project.scenes) {
    if (scene.omitted) continue
    const body = scriptLines.slice(scene.lineStart - 1, scene.lineEnd).join('\n')
    const { heading, lines } = actionLines(body)
    const seen = new Set<string>()
    const existingKeys = sceneExistingKeys(scene, elementById)
    let cursor = 0
    const take = (sentence: string, keys: readonly (typeof tracked)[number][]) => {
      const at = body.indexOf(sentence, cursor)
      const base = at < 0 ? cursor : at
      for (const [key, categoryId] of keys) {
        if (!known.has(categoryId)) continue
        const matcher = matchers.get(key)
        if (!matcher) continue
        collect(body, sentence, base, categoryId, matcher, seen, existingKeys, scene, out)
      }
      cursor = at < 0 ? cursor : at + sentence.length
    }
    if (heading) take(heading, [['vehicles', 'builtin-vehicles']])
    for (const line of lines) {
      for (const sentence of sentencesOf(line)) take(sentence, tracked)
    }
  }
  return out
}

let cachedFountain: string | null = null
let cachedSpeakerCount = 0

function speakingRoleCount(fountain: string): number {
  if (cachedFountain === fountain) return cachedSpeakerCount
  cachedFountain = fountain
  cachedSpeakerCount = parseFountain(fountain, () => 'estimate').characters.length
  return cachedSpeakerCount
}

/** Pages, scenes, speaking roles, locations, and a shoot-day range at the saved pace. */
export function shootSummary(project: Project): ShootSummary {
  const active = project.scenes.filter((scene) => !scene.omitted)
  const eighths = active.reduce((sum, scene) => sum + scene.eighths, 0)
  const pages = eighths / 8
  const paceHigh = project.settings.eighthsPerDay / 8
  const paceLow = Math.max(1, paceHigh - 2)
  const dayLow = pages <= 0 ? 0 : Math.max(1, Math.round(pages / paceHigh))
  const dayHigh = pages <= 0 ? 0 : Math.max(dayLow, Math.round(pages / paceLow))
  const places = new Set(
    active.map((scene) => scene.set.trim().toLowerCase()).filter((set) => set.length > 0),
  )
  const speakingRoles = project.script ? speakingRoleCount(project.script.fountain) : 0
  return {
    pages,
    scenes: active.length,
    speakingRoles,
    locations: places.size,
    dayLow,
    dayHigh,
    paceLow,
    paceHigh,
  }
}

function formatAmount(value: number): string {
  if (Number.isInteger(value)) return String(value)
  const rounded = Math.round(value * 1000) / 1000
  return String(rounded)
}

function noun(count: number, one: string, many: string): string {
  return count === 1 ? one : many
}

/** The spec summary. It always starts with "Estimate" and names the pace. */
export function estimateSentence(summary: ShootSummary): string {
  const pages = formatAmount(summary.pages)
  const paceLow = formatAmount(summary.paceLow)
  const paceHigh = formatAmount(summary.paceHigh)
  const pace =
    summary.paceLow === summary.paceHigh
      ? `${paceHigh} ${noun(summary.paceHigh, 'page', 'pages')} a day`
      : `${paceLow} to ${paceHigh} pages a day`
  const days =
    summary.dayLow === summary.dayHigh
      ? `${summary.dayLow} shoot ${noun(summary.dayLow, 'day', 'days')}`
      : `${summary.dayLow} to ${summary.dayHigh} shoot days`
  return `Estimate: ${pages} ${noun(summary.pages, 'page', 'pages')}, ${summary.scenes} ${noun(summary.scenes, 'scene', 'scenes')}, ${summary.speakingRoles} speaking ${noun(summary.speakingRoles, 'role', 'roles')}, ${summary.locations} ${noun(summary.locations, 'location', 'locations')}, about ${days} at ${pace}.`
}
