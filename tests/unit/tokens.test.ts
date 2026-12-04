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

  it('keeps the touch-laptop fixture aligned with the any-pointer media query', async () => {
    const css = await readFile(new URL('../../src/ui/tokens.css', import.meta.url), 'utf8')
    const decls = (block: string) =>
      [...block.matchAll(/--[\w-]+:\s*[^;]+;/g)].map((match) => match[0].replace(/\s/g, '')).sort()
    const fixtureAt = css.indexOf("html[data-fixture='touch-laptop']")
    const media = css.slice(css.indexOf('any-pointer: coarse'), fixtureAt)
    const fixture = css.slice(fixtureAt, css.indexOf('}', fixtureAt))
    expect(decls(media)).toEqual(decls(fixture))
  })
})
