import { describe, expect, it } from 'vitest'
import {
  applyStudio,
  buildLegalTemplate,
  buildSampleStudioData,
  buildStarterIndieGearKit,
  createStudioWorkspace,
  parseClientQuickInput,
  parseCrewQuickInput,
  parseGearCsv,
  parseGearQuickInput,
} from '../../src/studio'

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
  })
})
