import { fountainRegex, parseFountain, splitLines, type FountainParse } from '../import/fountain'
import { activeEpisodeScenes, type Project, type Scene } from '../model'
import type { IntExt } from '../model/types'
import { extractSceneOutline, formatEighths, type SceneOutlineItem } from './outline'
import { readTitlePage } from './title-page'

export const PARKING_LOT_SECTION_ID = '__parking__'
export const PARKING_LOT_TITLE = 'Parking Lot'

export type BoardTemplateId = '3-act' | '5-act-tv' | '8-sequence' | 'save-the-cat' | 'custom'

export interface BoardTemplateSection {
  depth: 1 | 2
  title: string
}

export interface BoardTemplate {
  id: BoardTemplateId
  label: string
  description: string
  sections: readonly BoardTemplateSection[]
}

export const BOARD_TEMPLATES: readonly BoardTemplate[] = [
  {
    id: '3-act',
    label: '3-Act Feature',
    description: 'Classic three-act screenplay structure.',
    sections: [
      { depth: 1, title: 'Act I — Setup' },
      { depth: 1, title: 'Act II — Confrontation' },
      { depth: 1, title: 'Act III — Resolution' },
    ],
  },
  {
    id: '5-act-tv',
    label: '5-Act TV',
    description: 'Hour-long television structure with Teaser and Acts I–V.',
    sections: [
      { depth: 1, title: 'Teaser' },
      { depth: 1, title: 'Act I' },
      { depth: 1, title: 'Act II' },
      { depth: 1, title: 'Act III' },
      { depth: 1, title: 'Act IV' },
      { depth: 1, title: 'Act V' },
    ],
  },
  {
    id: '8-sequence',
    label: '8-Sequence',
    description: 'Eight feature sequences (~12–15 pages each).',
    sections: [
      { depth: 2, title: 'Seq 1: Status Quo' },
      { depth: 2, title: 'Seq 2: Predicament' },
      { depth: 2, title: 'Seq 3: First Obstacle' },
      { depth: 2, title: 'Seq 4: Midpoint' },
      { depth: 2, title: 'Seq 5: Rising Action' },
      { depth: 2, title: 'Seq 6: Low Point' },
      { depth: 2, title: 'Seq 7: New Tension' },
      { depth: 2, title: 'Seq 8: Resolution' },
    ],
  },
  {
    id: 'save-the-cat',
    label: 'Save the Cat',
    description: 'Four-part beat board (Setup, Fun & Games, Bad Guys, Finale).',
    sections: [
      { depth: 1, title: 'Act I — Setup' },
      { depth: 1, title: 'Act II-A — Fun & Games' },
      { depth: 1, title: 'Act II-B — Bad Guys Close In' },
      { depth: 1, title: 'Act III — Finale' },
    ],
  },
  {
    id: 'custom',
    label: 'Custom',
    description: 'Syncs with your own Fountain # Act / ## Sequence headers.',
    sections: [],
  },
]

export interface BoardCard {
  outline: SceneOutlineItem
  sectionId: string
  sectionTitle: string
  characters: string[]
  sceneId?: string
  storyTagIds: string[]
  omitted: boolean
}

export interface BoardColumn {
  id: string
  title: string
  depth: 1 | 2
  isParkingLot: boolean
  sectionIndex: number | null
  lineStart: number | null
  cards: BoardCard[]
  sceneCount: number
  eighths: number
  formattedPages: string
  percent: number
}

export interface BoardPacingSummary {
  totalActiveScenes: number
  totalActiveEighths: number
  totalActivePagesFormatted: string
  parkingScenes: number
  parkingEighths: number
  segments: Array<{
    columnId: string
    title: string
    sceneCount: number
    eighths: number
    formattedPages: string
    percent: number
  }>
}

export interface BoardModel {
  columns: BoardColumn[]
  parkingColumn: BoardColumn
  allCards: BoardCard[]
  allCharacters: string[]
  allLocations: string[]
  hasSections: boolean
  detectedTemplateId: BoardTemplateId
  pacing: BoardPacingSummary
}

interface RawSectionMarker {
  kind: 'section'
  sectionIndex: number
  id: string
  title: string
  depth: 1 | 2
  isParkingLot: boolean
  lineIndex: number
  lines: string[]
}

interface RawSceneMarker {
  kind: 'scene'
  sceneIndex: number
  lineIndex: number
  lines: string[]
}

type RawMarker = RawSectionMarker | RawSceneMarker

interface FountainSegments {
  preamble: string[]
  markers: RawMarker[]
  trailingNewline: boolean
}

export function isParkingLotTitle(title: string): boolean {
  return /^(parking\s*lot|cut\s*scenes?|unassigned)$/i.test(title.trim())
}

function stripBlockCommentsMask(lines: readonly string[]): boolean[] {
  let depth = 0
  return lines.map((line) => {
    let outsideHasContent = false
    let index = 0
    while (index < line.length) {
      if (line.startsWith('/*', index)) {
        depth += 1
        index += 2
        continue
      }
      if (depth > 0 && line.startsWith('*/', index)) {
        depth -= 1
        index += 2
        continue
      }
      if (depth === 0 && line[index] !== ' ' && line[index] !== '\t') {
        outsideHasContent = true
      }
      index += 1
    }
    return depth === 0 && outsideHasContent
  })
}

function segmentFountain(fountain: string, preParsed?: FountainParse): FountainSegments {
  const parsed = preParsed ?? parseFountain(fountain)
  const lines = splitLines(fountain)
  const trailingNewline = /\r\n|\r|\n$/.test(fountain)
  const { bodyLineStart } = readTitlePage(fountain)
  const minLineIndex = Math.max(0, bodyLineStart - 1)
  const activeMask = stripBlockCommentsMask(lines)

  const sceneLineSet = new Map<number, number>()
  parsed.scenes.forEach((scene, sceneIndex) => {
    sceneLineSet.set(Math.max(0, scene.lineStart - 1), sceneIndex)
  })

  const rawPoints: Array<
    | { kind: 'section'; lineIndex: number; depth: 1 | 2; title: string; isParkingLot: boolean; sectionIndex: number }
    | { kind: 'scene'; lineIndex: number; sceneIndex: number }
  > = []

  let sectionCounter = 0
  for (let i = minLineIndex; i < lines.length; i += 1) {
    const sceneIndex = sceneLineSet.get(i)
    if (sceneIndex !== undefined) {
      rawPoints.push({ kind: 'scene', lineIndex: i, sceneIndex })
      continue
    }
    if (!activeMask[i]) continue
    const line = (lines[i] ?? '').trim()
    const match = fountainRegex.section.exec(line)
    if (!match) continue
    const hashes = (match[1] ?? '#').length
    const title = (match[2] ?? '').trim() || `Section ${sectionCounter + 1}`
    const depth: 1 | 2 = hashes >= 2 ? 2 : 1
    rawPoints.push({
      kind: 'section',
      lineIndex: i,
      depth,
      title,
      isParkingLot: isParkingLotTitle(title),
      sectionIndex: sectionCounter,
    })
    sectionCounter += 1
  }

  if (rawPoints.length === 0) {
    return { preamble: trimTrailingBlank(lines), markers: [], trailingNewline }
  }

  const preamble = trimTrailingBlank(lines.slice(0, rawPoints[0]!.lineIndex))
  const markers: RawMarker[] = rawPoints.map((point, index) => {
    const nextStart = rawPoints[index + 1] ? rawPoints[index + 1]!.lineIndex : lines.length
    const slice = trimTrailingBlank(lines.slice(point.lineIndex, nextStart))
    if (point.kind === 'section') {
      return {
        kind: 'section',
        sectionIndex: point.sectionIndex,
        id: point.isParkingLot ? PARKING_LOT_SECTION_ID : `section-${point.sectionIndex}`,
        title: point.title,
        depth: point.depth,
        isParkingLot: point.isParkingLot,
        lineIndex: point.lineIndex,
        lines: slice,
      }
    }
    return {
      kind: 'scene',
      sceneIndex: point.sceneIndex,
      lineIndex: point.lineIndex,
      lines: slice,
    }
  })

  return { preamble, markers, trailingNewline }
}

function serializeSegments(segments: FountainSegments): string {
  const out: string[] = []
  const preamble = trimTrailingBlank(segments.preamble)
  if (preamble.length > 0) {
    out.push(...preamble)
  }
  for (const marker of segments.markers) {
    const block = trimTrailingBlank(marker.lines)
    if (block.length === 0) continue
    if (out.length > 0) out.push('')
    out.push(...block)
  }
  if (out.length === 0) return ''
  return out.join('\n') + (segments.trailingNewline ? '\n' : '\n')
}

function trimTrailingBlank(lines: readonly string[]): string[] {
  const copy = lines.slice()
  while (copy.length > 0 && (copy[copy.length - 1] ?? '').trim().length === 0) {
    copy.pop()
  }
  return copy
}

function matchProjectScenes(project: Project, outline: readonly SceneOutlineItem[]): Array<Scene | undefined> {
  const active = activeEpisodeScenes(project)
  const used = new Set<string>()
  return outline.map((item, index) => {
    const byIndex = active[index]
    if (byIndex && !used.has(byIndex.id) && byIndex.heading === item.heading) {
      used.add(byIndex.id)
      return byIndex
    }
    const byNumber = active.find((s) => !used.has(s.id) && s.number === item.number && s.heading === item.heading)
    if (byNumber) {
      used.add(byNumber.id)
      return byNumber
    }
    const byHeading = active.find((s) => !used.has(s.id) && s.heading === item.heading)
    if (byHeading) {
      used.add(byHeading.id)
      return byHeading
    }
    return undefined
  })
}

function detectTemplateId(columns: readonly BoardColumn[]): BoardTemplateId {
  if (columns.length === 0) return 'custom'
  const titles = columns.map((col) => col.title.trim().toLowerCase())
  for (const template of BOARD_TEMPLATES) {
    if (template.id === 'custom') continue
    if (template.sections.length !== titles.length) continue
    const matches = template.sections.every((sec, idx) => sec.title.toLowerCase() === titles[idx])
    if (matches) return template.id
  }
  return 'custom'
}

/** Build the complete section-aware Scene Board model with live act pacing and metadata. */
export function extractBoardModel(
  project: Project,
  fountain: string,
  preParsed?: FountainParse,
): BoardModel {
  const parsed = preParsed ?? parseFountain(fountain)
  const outline = extractSceneOutline(fountain, project.settings.paper, parsed)
  const matchedScenes = matchProjectScenes(project, outline)
  const segmented = segmentFountain(fountain, parsed)

  const columns: BoardColumn[] = []
  const columnMap = new Map<string, BoardColumn>()
  const parkingColumn: BoardColumn = {
    id: PARKING_LOT_SECTION_ID,
    title: PARKING_LOT_TITLE,
    depth: 1,
    isParkingLot: true,
    sectionIndex: null,
    lineStart: null,
    cards: [],
    sceneCount: 0,
    eighths: 0,
    formattedPages: '0/8',
    percent: 0,
  }

  for (const marker of segmented.markers) {
    if (marker.kind !== 'section') continue
    if (marker.isParkingLot) {
      if (parkingColumn.sectionIndex === null) {
        parkingColumn.sectionIndex = marker.sectionIndex
        parkingColumn.lineStart = marker.lineIndex + 1
        parkingColumn.title = marker.title
      }
      continue
    }
    const col: BoardColumn = {
      id: marker.id,
      title: marker.title,
      depth: marker.depth,
      isParkingLot: false,
      sectionIndex: marker.sectionIndex,
      lineStart: marker.lineIndex + 1,
      cards: [],
      sceneCount: 0,
      eighths: 0,
      formattedPages: '0/8',
      percent: 0,
    }
    columns.push(col)
    columnMap.set(col.id, col)
  }

  const allCards: BoardCard[] = []
  const locationSet = new Set<string>()
  let currentSectionId: string = PARKING_LOT_SECTION_ID
  let currentSectionTitle: string = parkingColumn.title

  for (const marker of segmented.markers) {
    if (marker.kind === 'section') {
      currentSectionId = marker.id
      currentSectionTitle = marker.title
      continue
    }
    const item = outline[marker.sceneIndex]
    if (!item) continue
    const matched = matchedScenes[marker.sceneIndex]
    const card: BoardCard = {
      outline: item,
      sectionId: currentSectionId,
      sectionTitle: currentSectionTitle,
      characters: parsed.sceneCharacters[marker.sceneIndex] ?? [],
      ...(matched ? { sceneId: matched.id } : {}),
      storyTagIds: matched?.storyTagIds ? [...matched.storyTagIds] : [],
      omitted: matched?.omitted ?? false,
    }
    if (item.set.trim()) locationSet.add(item.set.trim())
    allCards.push(card)
    const targetCol = columnMap.get(currentSectionId) ?? parkingColumn
    targetCol.cards.push(card)
  }

  // Compute live pacing totals. Active columns exclude omitted scenes; Parking Lot is excluded from 100% active total.
  const activeColumns = columns.length > 0 ? columns : []
  let totalActiveScenes = 0
  let totalActiveEighths = 0

  if (activeColumns.length > 0) {
    for (const col of activeColumns) {
      const activeCards = col.cards.filter((c) => !c.omitted)
      col.sceneCount = col.cards.length
      col.eighths = activeCards.reduce((sum, c) => sum + c.outline.eighths, 0)
      col.formattedPages = col.eighths > 0 ? formatEighths(col.eighths) : '0'
      totalActiveScenes += activeCards.length
      totalActiveEighths += col.eighths
    }
    for (const col of activeColumns) {
      col.percent = totalActiveEighths > 0 ? Math.round((col.eighths / totalActiveEighths) * 100) : 0
    }
  } else {
    const activeCards = parkingColumn.cards.filter((c) => !c.omitted)
    totalActiveScenes = activeCards.length
    totalActiveEighths = activeCards.reduce((sum, c) => sum + c.outline.eighths, 0)
  }

  parkingColumn.sceneCount = parkingColumn.cards.length
  parkingColumn.eighths = parkingColumn.cards.reduce((sum, c) => sum + c.outline.eighths, 0)
  parkingColumn.formattedPages = parkingColumn.eighths > 0 ? formatEighths(parkingColumn.eighths) : '0'
  parkingColumn.percent =
    activeColumns.length === 0 && totalActiveEighths > 0
      ? 100
      : 0

  const pacing: BoardPacingSummary = {
    totalActiveScenes,
    totalActiveEighths,
    totalActivePagesFormatted: totalActiveEighths > 0 ? formatEighths(totalActiveEighths) : '0',
    parkingScenes: parkingColumn.sceneCount,
    parkingEighths: parkingColumn.eighths,
    segments: activeColumns.map((col) => ({
      columnId: col.id,
      title: col.title,
      sceneCount: col.sceneCount,
      eighths: col.eighths,
      formattedPages: col.formattedPages,
      percent: col.percent,
    })),
  }

  return {
    columns,
    parkingColumn,
    allCards,
    allCharacters: [...parsed.characters],
    allLocations: Array.from(locationSet).sort((a, b) => a.localeCompare(b)),
    hasSections: columns.length > 0,
    detectedTemplateId: detectTemplateId(columns),
    pacing,
  }
}

/** Extract clean Fountain source text for a single scene (excluding any following # section header). */
export function extractSceneSourceText(fountain: string, sceneIndex: number): string {
  const segmented = segmentFountain(fountain)
  const marker = segmented.markers.find(
    (entry): entry is RawSceneMarker => entry.kind === 'scene' && entry.sceneIndex === sceneIndex,
  )
  return marker ? marker.lines.join('\n') : ''
}

/** Normalize user-entered heading into a valid Fountain scene heading. */
export function normalizeSceneHeading(
  rawHeading: string,
  defaultIntExt: IntExt = 'INT',
  defaultTimeOfDay = 'DAY',
): string {
  const trimmed = rawHeading.trim()
  if (!trimmed) return `${defaultIntExt}. NEW SCENE - ${defaultTimeOfDay}`
  if (fountainRegex.sceneHeading.test(trimmed)) return trimmed.toUpperCase()
  const cleaned = trimmed.replace(/^\.+/, '').trim().toUpperCase()
  const hasTime = /\s+-\s+[^-]+$/.test(cleaned)
  return `${defaultIntExt}. ${cleaned}${hasTime ? '' : ` - ${defaultTimeOfDay}`}`
}

function buildNewSceneLines(heading: string, synopsis: string): string[] {
  const lines: string[] = [heading]
  const synLines = synopsis
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => `= ${line}`)
  if (synLines.length > 0) {
    lines.push(...synLines)
  }
  return lines
}

/** Insert a new scene at the end of a specific section (or Unassigned / Parking Lot). */
export function insertSceneInSection(
  fountain: string,
  targetSectionId: string,
  input: { heading: string; synopsis?: string; defaultIntExt?: IntExt; defaultTimeOfDay?: string },
): string {
  const segmented = segmentFountain(fountain)
  const heading = normalizeSceneHeading(input.heading, input.defaultIntExt, input.defaultTimeOfDay)
  const newMarker: RawSceneMarker = {
    kind: 'scene',
    sceneIndex: -1,
    lineIndex: -1,
    lines: buildNewSceneLines(heading, input.synopsis ?? ''),
  }

  const nextMarkers = segmented.markers.slice()
  const hasAnySection = nextMarkers.some((m) => m.kind === 'section')

  if (targetSectionId === PARKING_LOT_SECTION_ID) {
    const parkingSectionIdx = nextMarkers.findIndex(
      (m) => m.kind === 'section' && m.isParkingLot,
    )
    if (parkingSectionIdx >= 0) {
      const insertAt = findSectionEndIndex(nextMarkers, parkingSectionIdx)
      nextMarkers.splice(insertAt, 0, newMarker)
    } else if (hasAnySection) {
      nextMarkers.push({
        kind: 'section',
        sectionIndex: -1,
        id: PARKING_LOT_SECTION_ID,
        title: PARKING_LOT_TITLE,
        depth: 1,
        isParkingLot: true,
        lineIndex: -1,
        lines: [`# ${PARKING_LOT_TITLE}`],
      })
      nextMarkers.push(newMarker)
    } else {
      nextMarkers.push(newMarker)
    }
  } else {
    const sectionIdx = nextMarkers.findIndex(
      (m) => m.kind === 'section' && m.id === targetSectionId,
    )
    if (sectionIdx >= 0) {
      const insertAt = findSectionEndIndex(nextMarkers, sectionIdx)
      nextMarkers.splice(insertAt, 0, newMarker)
    } else {
      nextMarkers.push(newMarker)
    }
  }

  return serializeSegments({ ...segmented, markers: nextMarkers })
}

/** Move a scene cleanly to a target section and position without dragging any # section headers. */
export function moveSceneOnBoard(
  fountain: string,
  fromSceneIndex: number,
  targetSectionId: string,
  targetIndexInSection?: number,
): string {
  const segmented = segmentFountain(fountain)
  const nextMarkers = segmented.markers.slice()
  const fromMarkerIdx = nextMarkers.findIndex(
    (m) => m.kind === 'scene' && m.sceneIndex === fromSceneIndex,
  )
  if (fromMarkerIdx < 0) return fountain

  const [moved] = nextMarkers.splice(fromMarkerIdx, 1)
  if (!moved) return fountain

  const hasNonParkingSection = nextMarkers.some((m) => m.kind === 'section' && !m.isParkingLot)

  if (targetSectionId === PARKING_LOT_SECTION_ID) {
    let parkingHeaderIdx = nextMarkers.findIndex((m) => m.kind === 'section' && m.isParkingLot)
    if (parkingHeaderIdx >= 0) {
      const insertAt = findInsertionIndexInSection(nextMarkers, parkingHeaderIdx, targetIndexInSection)
      nextMarkers.splice(insertAt, 0, moved)
    } else if (hasNonParkingSection) {
      // Create a # Parking Lot section at the end so cut/unassigned scenes have a dedicated home.
      nextMarkers.push({
        kind: 'section',
        sectionIndex: -1,
        id: PARKING_LOT_SECTION_ID,
        title: PARKING_LOT_TITLE,
        depth: 1,
        isParkingLot: true,
        lineIndex: -1,
        lines: [`# ${PARKING_LOT_TITLE}`],
      })
      parkingHeaderIdx = nextMarkers.length - 1
      nextMarkers.splice(parkingHeaderIdx + 1, 0, moved)
    } else {
      // No sections exist yet: reorder among all scenes.
      const sceneIndices = nextMarkers
        .map((m, idx) => (m.kind === 'scene' ? idx : -1))
        .filter((idx) => idx >= 0)
      if (targetIndexInSection === undefined || targetIndexInSection >= sceneIndices.length) {
        nextMarkers.push(moved)
      } else {
        const clamped = Math.max(0, targetIndexInSection)
        nextMarkers.splice(sceneIndices[clamped]!, 0, moved)
      }
    }
  } else {
    const headerIdx = nextMarkers.findIndex((m) => m.kind === 'section' && m.id === targetSectionId)
    if (headerIdx < 0) return fountain
    const insertAt = findInsertionIndexInSection(nextMarkers, headerIdx, targetIndexInSection)
    nextMarkers.splice(insertAt, 0, moved)
  }

  return serializeSegments({ ...segmented, markers: nextMarkers })
}

/** Apply a structural template non-destructively by inserting any missing # / ## section headers. */
export function applyBoardTemplate(fountain: string, templateId: BoardTemplateId): string {
  const template = BOARD_TEMPLATES.find((item) => item.id === templateId)
  if (!template || template.sections.length === 0) return fountain

  const segmented = segmentFountain(fountain)
  const nextMarkers = segmented.markers.slice()
  const existingTitles = new Set(
    nextMarkers
      .filter((m): m is RawSectionMarker => m.kind === 'section')
      .map((m) => m.title.trim().toLowerCase()),
  )

  const missing = template.sections.filter((sec) => !existingTitles.has(sec.title.toLowerCase()))
  if (missing.length === 0) return fountain

  const hasNonParkingSection = nextMarkers.some((m) => m.kind === 'section' && !m.isParkingLot)
  const firstSceneIdx = nextMarkers.findIndex((m) => m.kind === 'scene')

  // Find where Parking Lot starts (keep Parking Lot at the very end when adding structural acts).
  const parkingIdx = nextMarkers.findIndex((m) => m.kind === 'section' && m.isParkingLot)

  if (!hasNonParkingSection && firstSceneIdx >= 0) {
    // Place the first template section above existing scenes, and remaining sections after them (before Parking Lot).
    const firstSection = missing[0]!
    const firstHeader = makeSectionMarker(firstSection.depth, firstSection.title)
    nextMarkers.splice(firstSceneIdx, 0, firstHeader)
    const rest = missing.slice(1).map((sec) => makeSectionMarker(sec.depth, sec.title))
    const adjustedParkingIdx = nextMarkers.findIndex((m) => m.kind === 'section' && m.isParkingLot)
    if (adjustedParkingIdx >= 0) {
      nextMarkers.splice(adjustedParkingIdx, 0, ...rest)
    } else {
      nextMarkers.push(...rest)
    }
  } else {
    const toInsert = missing.map((sec) => makeSectionMarker(sec.depth, sec.title))
    if (parkingIdx >= 0) {
      nextMarkers.splice(parkingIdx, 0, ...toInsert)
    } else {
      nextMarkers.push(...toInsert)
    }
  }

  return serializeSegments({ ...segmented, markers: nextMarkers })
}

/** Append a new custom # Act or ## Sequence section header (placed before Parking Lot if present). */
export function addBoardSection(fountain: string, title: string, depth: 1 | 2 = 1): string {
  const cleanTitle = title.trim()
  if (!cleanTitle) return fountain
  const segmented = segmentFountain(fountain)
  const nextMarkers = segmented.markers.slice()
  const marker = makeSectionMarker(depth, cleanTitle)
  const parkingIdx = nextMarkers.findIndex((m) => m.kind === 'section' && m.isParkingLot)
  if (parkingIdx >= 0 && !isParkingLotTitle(cleanTitle)) {
    nextMarkers.splice(parkingIdx, 0, marker)
  } else {
    nextMarkers.push(marker)
  }
  return serializeSegments({ ...segmented, markers: nextMarkers })
}

/** Rename an existing Fountain # / ## section header in place. */
export function renameBoardSection(fountain: string, sectionId: string, nextTitle: string): string {
  const cleanTitle = nextTitle.trim()
  if (!cleanTitle) return fountain
  const segmented = segmentFountain(fountain)
  const nextMarkers = segmented.markers.map((marker) => {
    if (marker.kind !== 'section' || marker.id !== sectionId) return marker
    const prefix = '#'.repeat(marker.depth)
    const nextLines = marker.lines.slice()
    nextLines[0] = `${prefix} ${cleanTitle}`
    return { ...marker, title: cleanTitle, lines: nextLines }
  })
  return serializeSegments({ ...segmented, markers: nextMarkers })
}

/** Remove a Fountain # / ## section header (scenes inside stay intact in the previous/unassigned section). */
export function removeBoardSection(fountain: string, sectionId: string): string {
  const segmented = segmentFountain(fountain)
  const nextMarkers = segmented.markers.filter(
    (marker) => !(marker.kind === 'section' && marker.id === sectionId),
  )
  return serializeSegments({ ...segmented, markers: nextMarkers })
}

/** Section-safe flat scene reorder (preserves # / ## section headers at their positions). */
export function reorderScenesPreservingSections(
  fountain: string,
  fromIndex: number,
  toIndex: number,
): string {
  const segmented = segmentFountain(fountain)
  const sceneMarkerPositions: number[] = []
  segmented.markers.forEach((marker, idx) => {
    if (marker.kind === 'scene') sceneMarkerPositions.push(idx)
  })
  const count = sceneMarkerPositions.length
  if (
    count < 2 ||
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= count ||
    toIndex >= count
  ) {
    return fountain
  }
  const sceneMarkers = sceneMarkerPositions.map((pos) => segmented.markers[pos]!)
  const [moved] = sceneMarkers.splice(fromIndex, 1)
  if (!moved) return fountain
  sceneMarkers.splice(toIndex, 0, moved)

  const nextMarkers = segmented.markers.slice()
  sceneMarkerPositions.forEach((pos, idx) => {
    nextMarkers[pos] = sceneMarkers[idx]!
  })
  return serializeSegments({ ...segmented, markers: nextMarkers })
}

function makeSectionMarker(depth: 1 | 2, title: string): RawSectionMarker {
  const prefix = '#'.repeat(depth)
  return {
    kind: 'section',
    sectionIndex: -1,
    id: isParkingLotTitle(title) ? PARKING_LOT_SECTION_ID : `new-${title}`,
    title,
    depth,
    isParkingLot: isParkingLotTitle(title),
    lineIndex: -1,
    lines: [`${prefix} ${title}`],
  }
}

function findSectionEndIndex(markers: readonly RawMarker[], headerIdx: number): number {
  let cursor = headerIdx + 1
  while (cursor < markers.length && markers[cursor]!.kind !== 'section') {
    cursor += 1
  }
  return cursor
}

function findInsertionIndexInSection(
  markers: readonly RawMarker[],
  headerIdx: number,
  targetIndexInSection: number | undefined,
): number {
  const sectionEnd = findSectionEndIndex(markers, headerIdx)
  if (targetIndexInSection === undefined) return sectionEnd
  const scenePositions: number[] = []
  for (let i = headerIdx + 1; i < sectionEnd; i += 1) {
    if (markers[i]!.kind === 'scene') scenePositions.push(i)
  }
  if (targetIndexInSection >= scenePositions.length) return sectionEnd
  const clamped = Math.max(0, targetIndexInSection)
  return scenePositions[clamped] ?? sectionEnd
}
