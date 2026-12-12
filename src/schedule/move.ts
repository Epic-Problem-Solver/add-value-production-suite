import type { Strip } from '../model/types'

export type MoveResult = {
  strips: Strip[]
  rejected: boolean
  changed: boolean
}

type Zone = 'board' | 'boneyard'

export const boneyardDropId = 'boneyard-zone'
export const boardDropId = 'board-zone'

/** Pointer and keyboard drops both call this. Dropping onto a day break puts the strip in that day. */
export function moveStrip(strips: readonly Strip[], activeId: string, overId: string): MoveResult {
  if (activeId === overId) return { strips: [...strips], rejected: false, changed: false }
  const zones = split(strips)
  const active = locate(zones, activeId)
  if (!active) return { strips: [...strips], rejected: false, changed: false }
  const overZone: Zone | null =
    overId === boneyardDropId
      ? 'boneyard'
      : overId === boardDropId
        ? 'board'
        : (locate(zones, overId)?.zone ?? null)
  if (!overZone) return { strips: [...strips], rejected: false, changed: false }
  if (active.strip.kind === 'day' && overZone === 'boneyard') {
    return { strips: [...strips], rejected: true, changed: false }
  }
  if (active.strip.kind === 'banner' && overZone === 'boneyard') {
    return { strips: [...strips], rejected: false, changed: false }
  }

  let nextZones: { board: Strip[]; boneyard: Strip[] }
  if (active.zone === overZone) {
    const list = zones[active.zone]
    const over = list.findIndex((strip) => strip.id === overId)
    if (over < 0) return { strips: [...strips], rejected: false, changed: false }
    let to = over
    if ((active.strip.kind === 'scene' || active.strip.kind === 'manual') && list[over]?.kind === 'day') {
      to = active.index < over ? over : over + 1
    }
    nextZones = { ...zones, [active.zone]: arrayMove(list, active.index, to) }
  } else {
    const source = zones[active.zone].filter((strip) => strip.id !== activeId)
    const target = zones[overZone].slice()
    const over = target.findIndex((strip) => strip.id === overId)
    let index = over < 0 ? target.length : over
    if ((active.strip.kind === 'scene' || active.strip.kind === 'manual') && target[over]?.kind === 'day') {
      index = over + 1
    }
    target.splice(Math.min(index, target.length), 0, withZone(active.strip, overZone))
    nextZones = {
      board: overZone === 'board' ? target : source,
      boneyard: overZone === 'boneyard' ? target : source,
    }
  }
  const joined = join(nextZones)
  if (samePlan(strips, joined)) return { strips: [...strips], rejected: false, changed: false }
  return { strips: joined, rejected: false, changed: true }
}

export function placeOnBoard(strips: readonly Strip[], strip: Strip, afterId: string | null): Strip[] {
  const zones = split(strips)
  const after = afterId ? zones.board.findIndex((item) => item.id === afterId) : -1
  const board = zones.board.slice()
  board.splice(after < 0 ? board.length : after + 1, 0, strip)
  return join({ board, boneyard: zones.boneyard })
}

export type DismissKind = 'boneyard' | 'deleted' | 'removed'

export function dismissStrip(strips: readonly Strip[], stripId: string): { strips: Strip[]; kind: DismissKind } | null {
  const zones = split(strips)
  const found = locate(zones, stripId)
  if (!found) return null
  if (found.strip.kind === 'scene' || found.strip.kind === 'manual') {
    if (found.zone === 'boneyard') {
      return {
        strips: join({
          board: zones.board,
          boneyard: zones.boneyard.filter((strip) => strip.id !== stripId),
        }),
        kind: 'deleted',
      }
    }
    return {
      strips: join({
        board: zones.board.filter((strip) => strip.id !== stripId),
        boneyard: [...zones.boneyard, { ...found.strip, dayId: null }],
      }),
      kind: 'boneyard',
    }
  }
  return {
    strips: join({
      board: zones.board.filter((strip) => strip.id !== stripId),
      boneyard: zones.boneyard,
    }),
    kind: 'removed',
  }
}

export function sceneMove(
  strips: readonly Strip[],
  stripId: string,
  scenes: readonly { id: string; number: string }[],
): { scene: string; day: string; position: string } | null {
  const strip = strips.find((item) => item.id === stripId)
  if (!strip || strip.kind !== 'scene' || !strip.dayId) return null
  const scene = scenes.find((item) => item.id === strip.sceneId)
  if (!scene) return null
  let dayNumber = 0
  let position = 0
  let counting = false
  for (const item of strips) {
    if (item.kind === 'day') {
      dayNumber += 1
      counting = item.id === strip.dayId
      if (counting) position = 0
      continue
    }
    if (!counting) continue
    position += 1
    if (item.id === stripId) return { scene: scene.number, day: String(dayNumber), position: String(position) }
  }
  return null
}

export type CrossScheduleTransferResult = {
  sourceStrips: Strip[]
  targetStrips: Strip[]
  transferredId: string | null
  changed: boolean
}

/**
 * Transfer a scene or manual strip from one schedule (e.g. Main Unit / Version A)
 * to another schedule (e.g. 2nd Unit / Version B) in a single atomic operation.
 */
export function transferStripBetweenSchedules(
  sourceStrips: readonly Strip[],
  targetStrips: readonly Strip[],
  stripId: string,
  targetOverId: string | null,
  makeId: () => string,
): CrossScheduleTransferResult {
  const sourceZones = split(sourceStrips)
  const found = locate(sourceZones, stripId)
  if (!found || (found.strip.kind !== 'scene' && found.strip.kind !== 'manual')) {
    return {
      sourceStrips: [...sourceStrips],
      targetStrips: [...targetStrips],
      transferredId: null,
      changed: false,
    }
  }

  const nextSource = join({
    board: sourceZones.board.filter((strip) => strip.id !== stripId),
    boneyard: sourceZones.boneyard.filter((strip) => strip.id !== stripId),
  })

  // Avoid duplicate scene strips if target schedule already contains a strip for the same sceneId.
  const moving = found.strip
  const filteredTarget =
    moving.kind === 'scene'
      ? targetStrips.filter((strip) => !(strip.kind === 'scene' && strip.sceneId === moving.sceneId))
      : targetStrips

  const existingIds = new Set(filteredTarget.map((strip) => strip.id))
  const nextId = existingIds.has(moving.id) ? makeId() : moving.id
  const fresh: Strip =
    moving.kind === 'scene'
      ? { kind: 'scene', id: nextId, sceneId: moving.sceneId, dayId: null }
      : { kind: 'manual', id: nextId, title: moving.title, eighths: moving.eighths, dayId: null, castIds: moving.castIds.slice() }

  const targetZones = split(filteredTarget)
  const hasTargetDay = targetZones.board.some((strip) => strip.kind === 'day')

  let targetZone: Zone
  if (targetOverId === boneyardDropId) {
    targetZone = 'boneyard'
  } else if (targetOverId === boardDropId) {
    targetZone = hasTargetDay ? 'board' : 'boneyard'
  } else if (targetOverId) {
    const located = locate(targetZones, targetOverId)
    targetZone = located ? located.zone : hasTargetDay ? 'board' : 'boneyard'
  } else {
    targetZone = hasTargetDay ? 'board' : 'boneyard'
  }

  const board = targetZones.board.slice()
  const boneyard = targetZones.boneyard.slice()
  const dest = targetZone === 'board' ? board : boneyard

  if (targetOverId && targetOverId !== boardDropId && targetOverId !== boneyardDropId) {
    const overIndex = dest.findIndex((strip) => strip.id === targetOverId)
    if (overIndex >= 0) {
      const insertAt = dest[overIndex]?.kind === 'day' ? overIndex + 1 : overIndex
      dest.splice(insertAt, 0, fresh)
    } else {
      dest.push(fresh)
    }
  } else {
    dest.push(fresh)
  }

  return {
    sourceStrips: nextSource,
    targetStrips: join({ board, boneyard }),
    transferredId: nextId,
    changed: true,
  }
}

function split(strips: readonly Strip[]): { board: Strip[]; boneyard: Strip[] } {
  const board: Strip[] = []
  const boneyard: Strip[] = []
  for (const strip of strips) {
    if ((strip.kind === 'scene' || strip.kind === 'manual') && strip.dayId === null) boneyard.push(strip)
    else board.push(strip)
  }
  return { board, boneyard }
}

function locate(
  zones: { board: Strip[]; boneyard: Strip[] },
  id: string,
): { zone: Zone; index: number; strip: Strip } | null {
  const boardIndex = zones.board.findIndex((strip) => strip.id === id)
  const boardStrip = zones.board[boardIndex]
  if (boardStrip && boardIndex >= 0) return { zone: 'board', index: boardIndex, strip: boardStrip }
  const boneIndex = zones.boneyard.findIndex((strip) => strip.id === id)
  const boneStrip = zones.boneyard[boneIndex]
  if (boneStrip && boneIndex >= 0) return { zone: 'boneyard', index: boneIndex, strip: boneStrip }
  return null
}

function withZone(strip: Strip, zone: Zone): Strip {
  if (strip.kind !== 'scene' && strip.kind !== 'manual') return strip
  if (zone === 'boneyard') return { ...strip, dayId: null }
  return strip
}

function arrayMove(list: readonly Strip[], from: number, to: number): Strip[] {
  const next = list.slice()
  const [item] = next.splice(from, 1)
  if (!item) return next
  next.splice(Math.max(0, Math.min(to, next.length)), 0, item)
  return next
}

function join(zones: { board: Strip[]; boneyard: Strip[] }): Strip[] {
  let dayId: string | null = null
  const board: Strip[] = []
  const fallen: Strip[] = []
  for (const strip of zones.board) {
    if (strip.kind === 'day') {
      dayId = strip.id
      board.push(strip)
      continue
    }
    if (strip.kind === 'banner') {
      board.push(strip)
      continue
    }
    if (!dayId) {
      fallen.push({ ...strip, dayId: null })
      continue
    }
    board.push({ ...strip, dayId })
  }
  const boneyard = zones.boneyard.map((strip) =>
    strip.kind === 'scene' || strip.kind === 'manual' ? { ...strip, dayId: null } : strip,
  )
  return [...board, ...fallen, ...boneyard]
}

function samePlan(before: readonly Strip[], after: readonly Strip[]): boolean {
  if (before.length !== after.length) return false
  return before.every((strip, index) => {
    const next = after[index]
    if (!next || next.id !== strip.id) return false
    if (strip.kind === 'scene' || strip.kind === 'manual') {
      return (next.kind === 'scene' || next.kind === 'manual') && next.dayId === strip.dayId
    }
    return true
  })
}
