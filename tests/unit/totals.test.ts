import { describe, expect, it } from 'vitest'
import type { Strip } from '../../src/model'
import { dayTotals, formatClock } from '../../src/schedule/totals'

const settings = { dayLengthHours: 12, eighthsPerDay: 64 }

describe('dayTotals', () => {
  it('sums a day, skips the boneyard, and leaves an empty day at zero', () => {
    const day: Strip = { kind: 'day', id: 'day1', label: 'Day 1' }
    const day2: Strip = { kind: 'day', id: 'day2', label: 'Day 2' }
    const scene: Strip = { kind: 'scene', id: 'a', sceneId: 's1', dayId: 'day1' }
    const manual: Strip = { kind: 'manual', id: 'm', title: 'Pickup', eighths: 4, dayId: 'day1', castIds: [] }
    const parked: Strip = { kind: 'scene', id: 'b', sceneId: 's2', dayId: null }
    const totals = dayTotals(
      [day, scene, manual, day2, parked],
      [
        { id: 's1', eighths: 12 },
        { id: 's2', eighths: 8 },
      ],
      settings,
    )
    expect(totals).toEqual([
      { dayId: 'day1', eighths: 16, minutes: 180, scenes: 2 },
      { dayId: 'day2', eighths: 0, minutes: 0, scenes: 0 },
    ])
    expect(formatClock(180)).toBe('3:00')
    expect(formatClock(0)).toBe('0:00')
  })

  it('totals 200 strips in under 100 ms', () => {
    const strips: Strip[] = [{ kind: 'day', id: 'day', label: 'Day 1' }]
    const scenes: { id: string; eighths: number }[] = []
    for (let index = 0; index < 200; index += 1) {
      strips.push({ kind: 'scene', id: `strip-${index}`, sceneId: `scene-${index}`, dayId: 'day' })
      scenes.push({ id: `scene-${index}`, eighths: 1 })
    }
    const start = performance.now()
    const totals = dayTotals(strips, scenes, settings)
    const elapsed = performance.now() - start
    expect(totals[0]).toMatchObject({ eighths: 200, scenes: 200 })
    expect(elapsed).toBeLessThan(100)
  })
})
