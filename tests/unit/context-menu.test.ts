import { describe, expect, it } from 'vitest'
import {
  computeMenuPosition,
  computeSubmenuPosition,
  consumeContextMenuContributions,
  contributeContextMenu,
  mergeContextMenuGroups,
  truncateLabel,
} from '../../src/ui/context-menu'

describe('context menu positioning and helpers', () => {
  it('places menu at cursor when there is ample space', () => {
    const pos = computeMenuPosition(200, 150, 240, 300, 1280, 800)
    expect(pos).toEqual({ left: 200, top: 150 })
  })

  it('flips menu left and up near viewport edges without overflowing', () => {
    const pos = computeMenuPosition(1200, 740, 240, 300, 1280, 800, 10)
    expect(pos.left).toBe(960)
    expect(pos.top).toBe(440)
    expect(pos.left + 240).toBeLessThanOrEqual(1270)
    expect(pos.top + 300).toBeLessThanOrEqual(790)
  })

  it('clamps menu inside very small viewports', () => {
    const pos = computeMenuPosition(50, 50, 260, 400, 300, 440, 10)
    expect(pos.left).toBeGreaterThanOrEqual(10)
    expect(pos.top).toBeGreaterThanOrEqual(10)
    expect(pos.left + 260).toBeLessThanOrEqual(290)
    expect(pos.top + 400).toBeLessThanOrEqual(430)
  })

  it('opens submenu to the right by default and flips left near the right edge', () => {
    const right = computeSubmenuPosition(
      { left: 200, right: 440, top: 180, bottom: 212 },
      210,
      200,
      1280,
      800,
    )
    expect(right.side).toBe('right')
    expect(right.left).toBe(436)

    const left = computeSubmenuPosition(
      { left: 1020, right: 1260, top: 650, bottom: 682 },
      210,
      220,
      1280,
      800,
    )
    expect(left.side).toBe('left')
    expect(left.left).toBe(814)
    expect(left.top + 220).toBeLessThanOrEqual(790)
  })

  it('prunes empty groups and preserves contribution order with unique group IDs', () => {
    const merged = mergeContextMenuGroups([
      [
        { id: 'empty', items: [] },
        { id: 'primary', label: 'Item', items: [{ id: 'a', label: 'Open' }] },
      ],
      [
        { id: 'primary', label: 'Section', items: [{ id: 'b', label: 'Jump' }] },
      ],
    ])
    expect(merged).toHaveLength(2)
    expect(merged[0]?.id).toBe('primary')
    expect(merged[1]?.id).not.toBe('primary')
  })

  it('collects bubbling contributions in innermost-to-outermost order and clears after consume', () => {
    const fakeEvent = {} as MouseEvent
    contributeContextMenu(fakeEvent, {
      contextLabel: 'Sticky Note',
      groups: [{ id: 'item', items: [{ id: 'dup', label: 'Duplicate' }] }],
    })
    contributeContextMenu(fakeEvent, {
      contextLabel: 'Mood Board Canvas',
      groups: [{ id: 'canvas', items: [{ id: 'add', label: 'Add note' }] }],
    })
    const consumed = consumeContextMenuContributions(fakeEvent)
    expect(consumed.map((entry) => entry.contextLabel)).toEqual(['Sticky Note', 'Mood Board Canvas'])
    expect(consumeContextMenuContributions(fakeEvent)).toEqual([])
  })

  it('truncates long labels cleanly', () => {
    expect(truncateLabel('  Short   text  ', 20)).toBe('Short text')
    expect(truncateLabel('INT. ABANDONED WAREHOUSE - NIGHT', 16)).toBe('INT. ABANDONED …')
  })
})
