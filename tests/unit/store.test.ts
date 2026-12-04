import { afterEach, describe, expect, it, vi } from 'vitest'
import { validate } from '../../src/model'
import { harvestMoon } from '../../src/sample/harvest-moon'
import { createSaver } from '../../src/store/autosave'
import { expiredBackupIds } from '../../src/store/backups'

describe('createSaver', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('keeps the latest project and waits 500 ms', async () => {
    vi.useFakeTimers()
    const save = vi.fn(async () => {})
    const saver = createSaver(save)
    const first = harvestMoon()
    const second = harvestMoon()
    saver.schedule(first)
    saver.schedule(second)
    await vi.advanceTimersByTimeAsync(499)
    expect(save).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith(second)
  })

  it('flush saves once and the timer does not save again', async () => {
    vi.useFakeTimers()
    const save = vi.fn(async () => {})
    const saver = createSaver(save)
    saver.schedule(harvestMoon())
    await saver.flush()
    expect(save).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(500)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('runs a flush that arrives while a write is in flight', async () => {
    vi.useFakeTimers()
    const gates: Array<() => void> = []
    const save = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          gates.push(resolve)
        }),
    )
    const saver = createSaver(save)
    const first = harvestMoon()
    const second = harvestMoon()
    saver.schedule(first)
    const firstFlush = saver.flush()
    await Promise.resolve()
    expect(save).toHaveBeenCalledTimes(1)
    saver.schedule(second)
    const secondFlush = saver.flush()
    gates[0]?.()
    await firstFlush
    expect(save).toHaveBeenCalledTimes(2)
    expect(save).toHaveBeenLastCalledWith(second)
    gates[1]?.()
    await secondFlush
  })
})

describe('expiredBackupIds', () => {
  it('keeps five and drops the oldest by time then id', () => {
    expect(expiredBackupIds([{ id: 'a', savedAt: '1' }])).toEqual([])
    expect(
      expiredBackupIds([
        { id: 'a', savedAt: '1' },
        { id: 'b', savedAt: '2' },
        { id: 'c', savedAt: '3' },
        { id: 'd', savedAt: '4' },
        { id: 'e', savedAt: '5' },
      ]),
    ).toEqual([])
    expect(
      expiredBackupIds([
        { id: 'm', savedAt: '2' },
        { id: 'a', savedAt: '2' },
        { id: 'b', savedAt: '1' },
        { id: 'c', savedAt: '3' },
        { id: 'd', savedAt: '4' },
        { id: 'e', savedAt: '5' },
        { id: 'f', savedAt: '6' },
      ]),
    ).toEqual(['b', 'a'])
  })
})

describe('harvestMoon', () => {
  it('validates as the fixed sample project', () => {
    const project = validate(harvestMoon())
    expect(project.id).toBe('sample-harvest-moon')
    expect(project.title).toBe('Harvest Moon')
    expect(project.settings.paper).toBe('letter')
    expect(project.settings.linesPerPage).toBe(55)
    expect(project.settings.dayLengthHours).toBe(12)
    expect(project.settings.eighthsPerDay).toBe(64)
    expect(project.settings.timeZone).toBe('UTC')
    expect(project.schedules).toHaveLength(1)
    expect(project.schedules[0]?.id).toBe('sample-schedule')
    expect(project.schedules[0]?.name).toBe('Schedule 1')
  })
})
