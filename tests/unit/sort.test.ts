import { describe, expect, it } from 'vitest'
import type { Strip } from '../../src/model'
import { sortScheduleStrips } from '../../src/schedule/sort'

const day: Strip = { kind: 'day', id: 'day', label: 'Day 1' }
const banner: Strip = { kind: 'banner', id: 'meal', text: 'Lunch', type: 'meal' }
const barn: Strip = { kind: 'scene', id: 'barn', sceneId: 's-barn', dayId: 'day' }
const road: Strip = { kind: 'scene', id: 'road', sceneId: 's-road', dayId: 'day' }
const scenes = [
  { id: 's-barn', set: 'BARN', intExt: 'INT', timeOfDay: 'DAY', elementIds: ['mae'] },
  { id: 's-road', set: 'ROAD', intExt: 'EXT', timeOfDay: 'NIGHT', elementIds: ['jon'] },
]
const elements = [
  { id: 'mae', name: 'MAE', castId: 2 },
  { id: 'jon', name: 'JON', castId: 1 },
]

describe('sortScheduleStrips', () => {
  it('sorts inside the day and leaves the banner where it is', () => {
    const start = [day, road, banner, barn]
    expect(sortScheduleStrips(start, scenes, elements, 'set').map((strip) => strip.id)).toEqual(['day', 'barn', 'meal', 'road'])
    expect(sortScheduleStrips(start, scenes, elements, 'int-ext').map((strip) => strip.id)).toEqual(['day', 'road', 'meal', 'barn'])
    expect(sortScheduleStrips(start, scenes, elements, 'day-night').map((strip) => strip.id)).toEqual(['day', 'barn', 'meal', 'road'])
    expect(sortScheduleStrips(start, scenes, elements, 'cast').map((strip) => strip.id)).toEqual(['day', 'road', 'meal', 'barn'])
  })
})
