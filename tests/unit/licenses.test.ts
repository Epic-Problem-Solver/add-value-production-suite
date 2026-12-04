import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { licenseOk } from '../../scripts/check-licenses.mjs'

describe('licence allowlist', () => {
  it('allows the spec licences and rejects GPL-2.0-only', () => {
    expect(licenseOk('MIT')).toBe(true)
    expect(licenseOk('ISC')).toBe(true)
    expect(licenseOk('BSD-3-Clause')).toBe(true)
    expect(licenseOk('Apache-2.0')).toBe(true)
    expect(licenseOk('OFL-1.1')).toBe(true)
    expect(licenseOk('AGPL-3.0-or-later')).toBe(true)
    expect(licenseOk('(MIT OR Apache-2.0)')).toBe(true)
    expect(licenseOk('GPL-2.0-only')).toBe(false)
    expect(licenseOk('GPL-2.0')).toBe(false)
  })

  it('fails the checker when a test dependency is GPL-2.0-only', () => {
    const script = path.join(process.cwd(), 'scripts', 'check-licenses.mjs')
    const fixture = path.join(process.cwd(), 'tests', 'fixtures', 'gpl-2.0-only.json')
    expect(() =>
      execFileSync(process.execPath, [script, fixture], { encoding: 'utf8', stdio: 'pipe' }),
    ).toThrow()
  })
})
