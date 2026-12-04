// Adapted from piersdeseilligny/betterfountain/src/scenenumbering.ts at 4f109ec1575c6ceb508a82310969f256cb41a0f7. MIT. (c) 2018 Piers Deseilligny.
// The letter series is the same idea. The display is the spec's A-scene ("12A"), and the diff package is not used.

import type { Scene } from '../model/types'

/** Next free integer. An explicit number such as "12A" still advances the counter by one. */
export function autoNumber(used: readonly string[]): string {
  let next = 1
  for (const value of used) {
    const numeric = /^(\d+)/.exec(value.trim())
    if (numeric?.[1]) next = Math.max(next, Number(numeric[1]) + 1)
  }
  const taken = new Set(used.map((value) => value.trim()))
  while (taken.has(String(next))) next += 1
  return String(next)
}

/**
 * Number for a scene inserted after `previous`.
 * Unlocked scripts take the next integer. A locked script keeps every existing number and uses an A-scene.
 */
export function insertNumber(previous: string | undefined, used: readonly string[], locked: boolean): string {
  if (!locked || !previous?.trim()) return autoNumber(used)
  return lockedANumber(previous.trim(), used)
}

function lockedANumber(previous: string, used: readonly string[]): string {
  const taken = new Set(used.map((value) => value.trim().toUpperCase()))
  const parsed = /^(\d+)([A-Z]*)$/i.exec(previous)
  const base = parsed?.[1] ?? previous
  let suffix = nextSuffix(parsed ? (parsed[2] ?? '').toUpperCase() : '')
  for (let guard = 0; guard < 200; guard += 1) {
    const candidate = `${base}${suffix}`.toUpperCase()
    if (!taken.has(candidate)) return candidate
    suffix = nextSuffix(suffix)
  }
  return autoNumber(used)
}

function nextSuffix(suffix: string): string {
  if (!suffix) return 'A'
  const chars = [...suffix]
  let index = chars.length - 1
  while (index >= 0) {
    const code = chars[index]?.charCodeAt(0) ?? 65
    if (code < 90) {
      chars[index] = String.fromCharCode(code + 1)
      return chars.join('')
    }
    chars[index] = 'A'
    index -= 1
  }
  return `A${chars.join('')}`
}

/** A hand-added scene. Pagination fills pages and eighths later. */
export function insertedScene(id: string, number: string): Scene {
  return {
    id,
    number,
    omitted: false,
    intExt: 'INT',
    set: 'NEW SCENE',
    timeOfDay: 'DAY',
    heading: 'INT. NEW SCENE - DAY',
    lineStart: 1,
    lineEnd: 1,
    pageStart: 0,
    eighths: 0,
    synopsis: '',
    notes: '',
    elementIds: [],
    highlights: [],
  }
}
