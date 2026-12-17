import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { gearSchedulePdf, totalInsuredValue } from '../../src/pdf/gear-schedule'
import { studioLegalPdf } from '../../src/pdf/studio-legal'
import { buildSampleStudioData } from '../../src/studio'

const fontBytes = new Uint8Array(readFileSync('src/pdf/script-latin-400.ttf'))

describe('Studio PDF exports (Insurance Gear Schedule & Legal Agreements)', () => {
  it('renders a valid non-empty Insurance Equipment Schedule PDF', async () => {
    const { workspace } = buildSampleStudioData()
    expect(totalInsuredValue(workspace.gearItems)).toBeGreaterThan(15000)
    const pdf = await gearSchedulePdf(
      workspace.profile,
      workspace.gearKits,
      workspace.gearItems,
      fontBytes,
    )
    expect(pdf.length).toBeGreaterThan(1000)
    const header = new TextDecoder().decode(pdf.slice(0, 8))
    expect(header).toMatch(/^%PDF-1\./)
  })

  it('renders a valid non-empty Legal Agreement PDF', async () => {
    const { workspace } = buildSampleStudioData()
    const doc = workspace.legalDocs[0]!
    const pdf = await studioLegalPdf(workspace.profile, doc, fontBytes)
    expect(pdf.length).toBeGreaterThan(1000)
    const header = new TextDecoder().decode(pdf.slice(0, 8))
    expect(header).toMatch(/^%PDF-1\./)
  })
})
