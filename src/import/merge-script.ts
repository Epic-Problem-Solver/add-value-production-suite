import { adoptImported } from '../model/categories'
import { newId } from '../model/ids'
import { retargetHighlights, sceneBody } from '../model/tag'
import type {
  AtomicCommand,
  Category,
  Command,
  Element,
  Id,
  Project,
  RevisionColor,
  Scene,
  Script,
  Snapshot,
} from '../model/types'
import { paginate } from '../paginate/paginate'
import { profileForPaper } from '../paginate/profiles'
import { fountainRegex } from './fountain'
import type { ImportedScript } from './result'

export interface ScriptMergeOptions {
  ids?: () => Id
  now?: string
  snapshotLabel?: string
  revisionColor?: RevisionColor
  revisionDate?: string
}

export interface ScriptMergeSummary {
  matchedScenes: number
  addedScenes: number
  omittedScenes: number
  preservedTags: number
  lostTags: number
  addedCategories: number
  addedElements: number
}

export interface ScriptMergeResult {
  command: Command
  snapshot: Snapshot
  script: Script
  scenes: Scene[]
  addedCategories: Category[]
  addedElements: Element[]
  summary: ScriptMergeSummary
}

/**
 * Non-destructively merge an incoming screenplay draft into an existing project.
 * Saves a pre-merge baseline snapshot, matches scenes by number and heading similarity,
 * preserves scene IDs / notes / scheduling / breakdown tags, re-anchors highlights,
 * omits removed scenes instead of deleting them, and merges new FDX categories/elements
 * in a single atomic batch command (undoable with one Ctrl+Z).
 */
export function mergeScriptRevision(
  project: Project,
  incoming: ImportedScript,
  options: ScriptMergeOptions = {},
): ScriptMergeResult {
  if (!project.script) {
    throw new Error('There is no existing script to merge into.')
  }

  const ids = options.ids ?? newId
  const now = options.now ?? new Date().toISOString()
  const datePart = now.slice(0, 10)
  const snapshotLabel = options.snapshotLabel?.trim() || `Before merge — ${datePart}`

  const snapshot: Snapshot = {
    id: ids(),
    fountain: project.script.fountain,
    sceneIds: project.scenes.map((scene) => scene.id),
    label: snapshotLabel,
    createdAt: now,
  }
  if (project.script.revisionColor) snapshot.revisionColor = project.script.revisionColor
  if (project.script.revisionDate) snapshot.revisionDate = project.script.revisionDate

  const measured = measureForProjectPaper(incoming, project.settings.paper)
  const hasExplicitNumbers = hasExplicitSceneNumbers(measured.script.fountain)
  const matchedByIncoming = matchIncomingScenes(
    project.scenes,
    measured.scenes,
    project.script.locked || hasExplicitNumbers,
  )

  const matchedExistingIds = new Set<Id>()
  for (const existing of matchedByIncoming.values()) matchedExistingIds.add(existing.id)

  let matchedScenes = 0
  let addedScenes = 0
  let preservedTags = 0
  let lostTags = 0

  const mergedIncoming: Scene[] = measured.scenes.map((fresh, index) => {
    const existing = matchedByIncoming.get(index)
    if (!existing) {
      addedScenes += 1
      return {
        ...fresh,
        id: ids(),
      }
    }
    matchedScenes += 1
    const body = sceneBody(measured.script.fountain, fresh)
    const highlights = retargetHighlights(existing.highlights, body)
    for (const highlight of highlights) {
      if (highlight.lost) lostTags += 1
      else preservedTags += 1
    }
    const merged: Scene = {
      ...fresh,
      id: existing.id,
      number: project.script?.locked ? existing.number : fresh.number,
      omitted: false,
      synopsis: fresh.synopsis.trim().length > 0 ? fresh.synopsis : existing.synopsis,
      notes: existing.notes,
      elementIds: [...existing.elementIds],
      highlights,
    }
    if (existing.locationId) merged.locationId = existing.locationId
    if (existing.storyDay) merged.storyDay = existing.storyDay
    if (existing.estPrepMin !== undefined) merged.estPrepMin = existing.estPrepMin
    if (existing.estShootMin !== undefined) merged.estShootMin = existing.estShootMin
    return merged
  })

  // Retain unmatched existing scenes as omitted (protecting stripboard, shot list, storyboard, floor plan IDs).
  let omittedScenes = 0
  const omittedBuckets = new Map<Id | null, Scene[]>()
  let lastMatchedId: Id | null = null
  for (const existing of project.scenes) {
    if (matchedExistingIds.has(existing.id)) {
      lastMatchedId = existing.id
      continue
    }
    if (!existing.omitted) omittedScenes += 1
    const omittedScene: Scene = {
      ...existing,
      omitted: true,
      lineStart: 0,
      lineEnd: 0,
    }
    const bucket = omittedBuckets.get(lastMatchedId) ?? []
    bucket.push(omittedScene)
    omittedBuckets.set(lastMatchedId, bucket)
  }

  const mergedScenes: Scene[] = []
  const leadingOmitted = omittedBuckets.get(null)
  if (leadingOmitted) mergedScenes.push(...leadingOmitted)
  for (const scene of mergedIncoming) {
    mergedScenes.push(scene)
    const trailing = omittedBuckets.get(scene.id)
    if (trailing) mergedScenes.push(...trailing)
  }

  // Merge FDX TagData categories and elements without duplicating existing ones.
  const adopted = adoptImported(project.categories, incoming.categories, incoming.elements)
  const existingElementNames = new Set(project.elements.map((element) => normalizeKey(element.name)))
  const addedElements: Element[] = []
  for (const element of adopted.elements) {
    const key = normalizeKey(element.name)
    if (!key || existingElementNames.has(key)) continue
    existingElementNames.add(key)
    addedElements.push({
      ...element,
      id: ids(),
    })
  }

  const mergedScript: Script = {
    ...measured.script,
    locked: project.script.locked,
    revisionBaseSnapshotId: snapshot.id,
  }
  const nextColor = options.revisionColor ?? project.script.revisionColor
  const nextDate = options.revisionDate ?? project.script.revisionDate
  if (nextColor) mergedScript.revisionColor = nextColor
  if (nextDate) mergedScript.revisionDate = nextDate

  const commands: AtomicCommand[] = [
    { type: 'add-snapshot', snapshot },
    { type: 'set-script', script: mergedScript, scenes: mergedScenes },
    ...adopted.categories.map((category): AtomicCommand => ({ type: 'add-category', category })),
    ...addedElements.map((element): AtomicCommand => ({ type: 'add-element', element })),
  ]

  return {
    command: { type: 'batch', commands },
    snapshot,
    script: mergedScript,
    scenes: mergedScenes,
    addedCategories: adopted.categories,
    addedElements,
    summary: {
      matchedScenes,
      addedScenes,
      omittedScenes,
      preservedTags,
      lostTags,
      addedCategories: adopted.categories.length,
      addedElements: addedElements.length,
    },
  }
}

/** Compute a side-effect-free merge preview summary for the Import Check Report. */
export function previewScriptRevisionMerge(project: Project, incoming: ImportedScript): ScriptMergeSummary {
  let seq = 0
  return mergeScriptRevision(project, incoming, {
    ids: () => {
      seq += 1
      return `preview-${seq}`
    },
    now: '2026-01-01T00:00:00.000Z',
  }).summary
}

function measureForProjectPaper(incoming: ImportedScript, paper: 'letter' | 'a4'): ImportedScript {
  if (incoming.script.source === 'pdf') return incoming
  const map = paginate(incoming.script.fountain, profileForPaper(paper))
  if (map.scenes.length !== incoming.scenes.length) return incoming
  return {
    ...incoming,
    scenes: incoming.scenes.map((scene, index) => {
      const measured = map.scenes[index]
      if (!measured) return scene
      return {
        ...scene,
        eighths: measured.eighths,
        pageStart: measured.pageStart,
      }
    }),
    script: {
      ...incoming.script,
      importReport: { ...incoming.script.importReport, pageCount: map.pageCount },
    },
  }
}

function hasExplicitSceneNumbers(fountain: string): boolean {
  const lines = fountain.split(/\r\n|\r|\n/)
  return lines.some((line) => fountainRegex.sceneHeading.test(line) && fountainRegex.sceneNumber.test(line))
}

function normalizeNumber(value: string): string {
  return value.trim().toUpperCase()
}

function normalizeKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

function normalizeSet(value: string): string {
  return value
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeTime(value: string): string {
  return value.toUpperCase().replace(/\s+/g, ' ').trim()
}

function timeBucket(value: string): 'day' | 'night' | 'other' {
  const upper = normalizeTime(value)
  if (!upper) return 'other'
  if (/NIGHT|EVENING|DUSK|MIDNIGHT/.test(upper)) return 'night'
  if (/DAY|MORNING|AFTERNOON|DAWN|SUNRISE|SUNSET|NOON|CONTINUOUS|LATER|SAME/.test(upper)) return 'day'
  return 'other'
}

function headingExactKey(scene: Scene): string {
  return `${scene.intExt}|${normalizeSet(scene.set)}|${normalizeTime(scene.timeOfDay)}`
}

function setTokens(scene: Scene): Set<string> {
  const tokens = normalizeSet(scene.set).split(' ').filter((token) => token.length > 0)
  return new Set(tokens)
}

function setSimilarity(left: Scene, right: Scene): number {
  const a = normalizeSet(left.set)
  const b = normalizeSet(right.set)
  if (a.length === 0 || b.length === 0) return 0
  if (a === b) return 1
  const leftSet = setTokens(left)
  const rightSet = setTokens(right)
  let shared = 0
  for (const token of leftSet) {
    if (rightSet.has(token)) shared += 1
  }
  const union = leftSet.size + rightSet.size - shared
  return union > 0 ? shared / union : 0
}

function headingSimilarityScore(existing: Scene, incoming: Scene): number {
  const setSim = setSimilarity(existing, incoming)
  if (setSim === 0) return 0
  let score = setSim === 1 ? 60 : Math.round(setSim * 50)
  if (existing.intExt === incoming.intExt) score += 20
  const leftTime = normalizeTime(existing.timeOfDay)
  const rightTime = normalizeTime(incoming.timeOfDay)
  if (leftTime && rightTime) {
    if (leftTime === rightTime) score += 15
    else if (timeBucket(leftTime) === timeBucket(rightTime)) score += 8
  }
  return score
}

function matchIncomingScenes(
  existingScenes: readonly Scene[],
  incomingScenes: readonly Scene[],
  authoritativeNumbers: boolean,
): Map<number, Scene> {
  const activeExisting = existingScenes.filter((scene) => !scene.omitted)
  const usedExisting = new Set<Id>()
  const matched = new Map<number, Scene>()

  const existingHeadingCounts = new Map<string, number>()
  for (const scene of activeExisting) {
    const key = headingExactKey(scene)
    existingHeadingCounts.set(key, (existingHeadingCounts.get(key) ?? 0) + 1)
  }
  const incomingHeadingCounts = new Map<string, number>()
  for (const scene of incomingScenes) {
    const key = headingExactKey(scene)
    incomingHeadingCounts.set(key, (incomingHeadingCounts.get(key) ?? 0) + 1)
  }

  // Pass 1: exact normalized scene number (for non-omitted existing scenes).
  incomingScenes.forEach((fresh, incomingIdx) => {
    const num = normalizeNumber(fresh.number)
    if (!num) return
    const candidate = activeExisting.find(
      (old) => !usedExisting.has(old.id) && normalizeNumber(old.number) === num,
    )
    if (!candidate) return
    if (!authoritativeNumbers && headingSimilarityScore(candidate, fresh) === 0) {
      const freshMatchesElsewhere = (existingHeadingCounts.get(headingExactKey(fresh)) ?? 0) > 0
      const oldMatchesElsewhere = (incomingHeadingCounts.get(headingExactKey(candidate)) ?? 0) > 0
      if (freshMatchesElsewhere || oldMatchesElsewhere) return
    }
    usedExisting.add(candidate.id)
    matched.set(incomingIdx, candidate)
  })

  // Pass 2a: exact normalized heading (intExt + set + timeOfDay) via LCS to preserve order.
  const oldLeft = activeExisting.filter((scene) => !usedExisting.has(scene.id))
  const newLeft = incomingScenes
    .map((scene, index) => ({ scene, index }))
    .filter((item) => !matched.has(item.index))

  for (const [oldPos, newPos] of exactHeadingLcs(
    oldLeft,
    newLeft.map((item) => item.scene),
  )) {
    const prev = oldLeft[oldPos]
    const fresh = newLeft[newPos]
    if (!prev || !fresh) continue
    usedExisting.add(prev.id)
    matched.set(fresh.index, prev)
  }

  // Pass 2b: closest heading similarity among remaining unmatched scenes.
  const stillOld = activeExisting
    .map((scene, index) => ({ scene, index }))
    .filter((item) => !usedExisting.has(item.scene.id))
  const stillNew = incomingScenes
    .map((scene, index) => ({ scene, index }))
    .filter((item) => !matched.has(item.index))

  interface CandidatePair {
    existing: Scene
    incomingIndex: number
    score: number
    distance: number
  }

  const pairs: CandidatePair[] = []
  for (const oldItem of stillOld) {
    for (const newItem of stillNew) {
      const score = headingSimilarityScore(oldItem.scene, newItem.scene)
      if (score < 45) continue
      pairs.push({
        existing: oldItem.scene,
        incomingIndex: newItem.index,
        score,
        distance: Math.abs(oldItem.index - newItem.index),
      })
    }
  }

  pairs.sort((a, b) => b.score - a.score || a.distance - b.distance || a.incomingIndex - b.incomingIndex)
  for (const pair of pairs) {
    if (usedExisting.has(pair.existing.id) || matched.has(pair.incomingIndex)) continue
    usedExisting.add(pair.existing.id)
    matched.set(pair.incomingIndex, pair.existing)
  }

  return matched
}

function exactHeadingLcs(oldScenes: readonly Scene[], newScenes: readonly Scene[]): Array<[number, number]> {
  const n = oldScenes.length
  const m = newScenes.length
  const oldKeys = oldScenes.map(headingExactKey)
  const newKeys = newScenes.map(headingExactKey)
  const dp: number[][] = Array.from({ length: n + 1 }, () => Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      const row = dp[i]!
      if (oldKeys[i] === newKeys[j]) row[j] = (dp[i + 1]?.[j + 1] ?? 0) + 1
      else row[j] = Math.max(dp[i + 1]?.[j] ?? 0, row[j + 1] ?? 0)
    }
  }
  const result: Array<[number, number]> = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (oldKeys[i] === newKeys[j]) {
      result.push([i, j])
      i += 1
      j += 1
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
      i += 1
    } else {
      j += 1
    }
  }
  return result
}
