import { describe, expect, it } from 'vitest'
import { dismissStrip, moveStrip, placeOnBoard, sceneMove } from '../../src/schedule/move'
import type { Strip } from '../../src/model'

const day: Strip = { kind: 'day', id: 'day1', label: 'Day 1' }
const day2: Strip = { kind: 'day', id: 'day2', label: 'Day 2' }
const sceneA: Strip = { kind: 'scene', id: 'a', sceneId: 's1', dayId: null }
const sceneB: Strip = { kind: 'scene', id: 'b', sceneId: 's2', dayId: null }
const scenes = [
  { id: 's1', number: '1' },
  { id: 's2', number: '2' },
]

describe('moveStrip', () => {
  it('drops a boneyard scene into the day under the day break', () => {
    const start = [day, sceneA, sceneB]
    const moved = moveStrip(start, 'a', 'day1')
    expect(moved.rejected).toBe(false)
    expect(moved.changed).toBe(true)
    expect(moved.strips.map((strip) => strip.id)).toEqual(['day1', 'a', 'b'])
    expect(moved.strips[1]).toMatchObject({ dayId: 'day1' })
    expect(sceneMove(moved.strips, 'a', scenes)).toEqual({ scene: '1', day: '1', position: '1' })
    const again = moveStrip(moved.strips, 'b', 'a')
    expect(again.strips.map((strip) => strip.id)).toEqual(['day1', 'b', 'a'])
    expect(sceneMove(again.strips, 'b', scenes)).toEqual({ scene: '2', day: '1', position: '1' })
  })

  it('rejects a day break dropped in the boneyard and keeps the order', () => {
    const start = moveStrip([day, sceneA, sceneB], 'a', 'day1').strips
    const rejected = moveStrip(start, 'day1', 'b')
    expect(rejected.rejected).toBe(true)
    expect(rejected.changed).toBe(false)
    expect(rejected.strips.map((strip) => strip.id)).toEqual(start.map((strip) => strip.id))
  })

  it('moves a scene from one day to the next', () => {
    const start: Strip[] = [
      day,
      { ...sceneA, dayId: 'day1' },
      day2,
      { ...sceneB, dayId: 'day2' },
    ]
    const moved = moveStrip(start, 'b', 'day1')
    expect(moved.strips.map((strip) => strip.id)).toEqual(['day1', 'b', 'a', 'day2'])
    expect(moved.strips[1]).toMatchObject({ dayId: 'day1' })
    expect(sceneMove(moved.strips, 'b', scenes)).toEqual({ scene: '2', day: '1', position: '1' })
  })
})

describe('day breaks and dismiss', () => {
  it('places a day break on the board and a banner after the focused strip', () => {
    const withDay = placeOnBoard([sceneA], day, null)
    expect(withDay.map((strip) => strip.id)).toEqual(['day1', 'a'])
    const banner: Strip = { kind: 'banner', id: 'meal', text: 'Lunch', type: 'meal' }
    const withBanner = placeOnBoard(withDay, banner, 'day1')
    expect(withBanner.map((strip) => strip.id)).toEqual(['day1', 'meal', 'a'])
  })

  it('sends a scheduled strip to the boneyard and deletes it from there', () => {
    const scheduled = moveStrip([day, sceneA], 'a', 'day1').strips
    const parked = dismissStrip(scheduled, 'a')
    expect(parked?.kind).toBe('boneyard')
    expect(parked?.strips.map((strip) => strip.id)).toEqual(['day1', 'a'])
    expect(parked?.strips[1]).toMatchObject({ dayId: null })
    const removed = dismissStrip(parked?.strips ?? [], 'a')
    expect(removed?.kind).toBe('deleted')
    expect(removed?.strips.map((strip) => strip.id)).toEqual(['day1'])
  })
})
