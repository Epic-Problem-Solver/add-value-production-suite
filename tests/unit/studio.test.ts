import { describe, expect, it } from 'vitest'
import {
  applyStudio,
  buildLegalTemplate,
  buildSampleStudioData,
  buildStarterCostumeRack,
  buildStarterIndieGearKit,
  buildStarterPropBin,
  buildStarterStopMotionKit,
  createStudioWorkspace,
  normalizeStudioWorkspace,
  parseClientQuickInput,
  parseCrewQuickInput,
  parseGearCsv,
  parseGearQuickInput,
} from '../../src/studio'
import type { StudioWorkspace } from '../../src/studio'

describe('Studio domain & quick-capture parsers', () => {
  it('parses natural 1-line gear shorthand', () => {
    const parsed = parseGearQuickInput('Sony FX6 #SN042 $6000 $250/d x2 @A-Cam')
    expect(parsed).toEqual({
      name: 'Sony FX6',
      serialNumber: 'SN042',
      replacementValue: 6000,
      dayRate: 250,
      quantity: 2,
      kitName: 'A-Cam',
      category: 'camera',
    })
    expect(parseGearQuickInput('Aputure 1200d #AP1200 $3390 $195/d @Heavy G&E')?.kitName).toBe('Heavy G&E')
  })

  it('parses natural 1-line crew shorthand', () => {
    const parsed = parseCrewQuickInput('Maya Lin - Gaffer $750/d +3ton grip truck maya@lin.co')
    expect(parsed).toEqual({
      name: 'Maya Lin',
      role: 'Gaffer',
      dayRate: 750,
      gearOwned: '3ton grip truck',
      email: 'maya@lin.co',
    })
  })

  it('parses natural 1-line client shorthand', () => {
    const parsed = parseClientQuickInput('Sarah Chen @Apex Running sarah@apex.co')
    expect(parsed).toEqual({
      name: 'Sarah Chen',
      company: 'Apex Running',
      email: 'sarah@apex.co',
    })
  })

  it('imports forgiving gear CSV and auto-creates missing kits', () => {
    const csv = [
      'Item,Kit,Serial,Replacement Value,Day Rate,Qty,Notes',
      'Aputure 600d Pro,Lighting Kit,AP-600,$1890,$120,2,Includes Light Dome',
      'Sachtler Flowtech 75,,SAC-75,$3650,$110,1,Carbon legs',
    ].join('\n')
    const result = parseGearCsv(csv, [])
    expect(result.skipped).toBe(0)
    expect(result.newKits).toHaveLength(1)
    expect(result.newKits[0]?.name).toBe('Lighting Kit')
    expect(result.items).toHaveLength(2)
    expect(result.items[0]?.kitId).toBe(result.newKits[0]?.id)
    expect(result.items[0]?.replacementValue).toBe(1890)
    expect(result.items[0]?.quantity).toBe(2)
    expect(result.items[1]?.category).toBe('support')
  })

  it('applies studio commands immutably and ungroups items when removing a kit', () => {
    const base = createStudioWorkspace('2026-12-17T00:00:00.000Z')
    const nextId = (() => {
      let i = 0
      return () => `id-${++i}`
    })()
    const starter = buildStarterIndieGearKit(nextId)
    const withKit = applyStudio(
      base,
      { type: 'add-gear-items', items: starter.items, kits: [starter.kit] },
      '2026-12-17T01:00:00.000Z',
    )
    expect(withKit.gearKits).toHaveLength(1)
    expect(withKit.gearItems).toHaveLength(4)

    const ungrouped = applyStudio(
      withKit,
      { type: 'remove-gear-kit', kitId: starter.kit.id },
      '2026-12-17T02:00:00.000Z',
    )
    expect(ungrouped.gearKits).toHaveLength(0)
    expect(ungrouped.gearItems).toHaveLength(4)
    expect(ungrouped.gearItems.every((i) => i.kitId === undefined)).toBe(true)
  })

  it('builds pre-filled legal templates and realistic sample studio data', () => {
    const sample = buildSampleStudioData()
    expect(sample.contacts.length).toBeGreaterThanOrEqual(4)
    expect(sample.workspace.gearKits.length).toBeGreaterThanOrEqual(2)
    expect(sample.workspace.legalDocs.length).toBeGreaterThanOrEqual(2)

    const nda = buildLegalTemplate('nda', sample.workspace.profile, {
      partyName: 'Jordan Kim',
      projectTitle: 'Winter Anthem',
    })
    expect(nda.title).toContain('Jordan Kim')
    expect(nda.clauses.length).toBeGreaterThanOrEqual(3)
    expect(sample.workspace.propItems.length).toBeGreaterThanOrEqual(2)
    expect(sample.workspace.costumeItems.length).toBeGreaterThanOrEqual(2)
    expect(sample.workspace.stopMotionItems.length).toBeGreaterThanOrEqual(3)
  })

  it('fills missing prop and costume inventories on older studio saves', () => {
    const base = createStudioWorkspace('2026-12-17T00:00:00.000Z')
    const legacy = {
      ...base,
      propGroups: undefined,
      propItems: undefined,
      costumeGroups: undefined,
      costumeItems: undefined,
      stopMotionGroups: undefined,
      stopMotionItems: undefined,
    } as unknown as StudioWorkspace
    const normalized = normalizeStudioWorkspace(legacy)
    expect(normalized.propGroups).toEqual([])
    expect(normalized.propItems).toEqual([])
    expect(normalized.costumeGroups).toEqual([])
    expect(normalized.costumeItems).toEqual([])
    expect(normalized.stopMotionGroups).toEqual([])
    expect(normalized.stopMotionItems).toEqual([])
  })

  it('applies prop and costume inventory commands and ungroups items', () => {
    const nextId = (() => {
      let i = 0
      return () => `inv-${++i}`
    })()
    const props = buildStarterPropBin(nextId)
    const costumes = buildStarterCostumeRack(nextId)
    const withProps = applyStudio(
      createStudioWorkspace('2026-12-17T00:00:00.000Z'),
      { type: 'add-prop-items', items: props.items, groups: [props.group] },
      '2026-12-17T01:00:00.000Z',
    )
    expect(withProps.propGroups).toHaveLength(1)
    expect(withProps.propItems).toHaveLength(3)

    const pictured = applyStudio(
      withProps,
      { type: 'update-prop-item', itemId: props.items[0]!.id, patch: { photoMediaId: 'photo-hash' } },
      '2026-12-17T01:30:00.000Z',
    )
    expect(pictured.propItems.find((item) => item.id === props.items[0]!.id)?.photoMediaId).toBe('photo-hash')

    const ungroupedProps = applyStudio(
      pictured,
      { type: 'remove-prop-group', groupId: props.group.id },
      '2026-12-17T02:00:00.000Z',
    )
    expect(ungroupedProps.propGroups).toHaveLength(0)
    expect(ungroupedProps.propItems.every((item) => item.groupId === undefined)).toBe(true)

    const withCostumes = applyStudio(
      ungroupedProps,
      { type: 'add-costume-items', items: costumes.items, groups: [costumes.group] },
      '2026-12-17T03:00:00.000Z',
    )
    expect(withCostumes.costumeGroups).toHaveLength(1)
    expect(withCostumes.costumeItems).toHaveLength(3)

    const removed = applyStudio(
      withCostumes,
      { type: 'remove-costume-item', itemId: costumes.items[0]!.id },
      '2026-12-17T04:00:00.000Z',
    )
    expect(removed.costumeItems).toHaveLength(2)

    const stopMotion = buildStarterStopMotionKit(nextId)
    const withStopMotion = applyStudio(
      removed,
      { type: 'add-stop-motion-items', items: stopMotion.items, groups: [stopMotion.group] },
      '2026-12-17T05:00:00.000Z',
    )
    expect(withStopMotion.stopMotionGroups).toHaveLength(1)
    expect(withStopMotion.stopMotionItems.some((item) => item.category === 'mouth-preset')).toBe(true)
    expect(withStopMotion.stopMotionItems.some((item) => item.category === 'set-piece')).toBe(true)

    const picturedStopMotion = applyStudio(
      withStopMotion,
      {
        type: 'update-stop-motion-item',
        itemId: stopMotion.items[0]!.id,
        patch: { photoMediaId: 'sm-photo' },
      },
      '2026-12-17T05:30:00.000Z',
    )
    expect(
      picturedStopMotion.stopMotionItems.find((item) => item.id === stopMotion.items[0]!.id)?.photoMediaId,
    ).toBe('sm-photo')
  })
})
