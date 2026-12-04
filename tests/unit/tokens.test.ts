import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { findViolations } from '../../scripts/check-tokens.mjs'

describe('token rules', () => {
  it('flags a raw colour, a px size, and a font name', () => {
    const hits = findViolations('color: #fff; width: 12px; font-family: Roboto;')
    expect(hits.map((hit) => hit.kind).sort()).toEqual(['font', 'hex', 'px'])
  })

  it('ignores custom properties', async () => {
    const css = await readFile(new URL('../../src/ui/app.css', import.meta.url), 'utf8')
    expect(findViolations(css)).toEqual([])
  })
})
