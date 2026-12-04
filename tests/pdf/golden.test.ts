import { describe, expect, it } from 'vitest'
import { printTokens } from '../../src/pdf/print-tokens'
import { contrast } from '../../scripts/check-contrast.mjs'

describe('pdf golden', () => {
  it('prints black on white', () => {
    expect(printTokens.ink).toBe('#000000')
    expect(printTokens.paper).toBe('#ffffff')
    expect(contrast(printTokens.ink, printTokens.paper)).toBeGreaterThan(20)
  })
})
