import { describe, expect, it } from 'vitest'
import { applyAppUpdate, isExporting, registerAutosaveFlush, setExporting } from '../../src/ui/update'

describe('app update', () => {
  it('flushes autosave and then reloads', async () => {
    const order: string[] = []
    registerAutosaveFlush(async () => {
      order.push('flush')
    })
    setExporting(false)
    const applied = await applyAppUpdate(async () => {
      order.push('reload')
    })
    expect(applied).toBe(true)
    expect(order).toEqual(['flush', 'reload'])
  })

  it('does not reload during an export', async () => {
    setExporting(true)
    let reloaded = false
    const applied = await applyAppUpdate(async () => {
      reloaded = true
    })
    expect(applied).toBe(false)
    expect(reloaded).toBe(false)
    expect(isExporting()).toBe(true)
    setExporting(false)
  })
})