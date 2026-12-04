import { describe, expect, it } from 'vitest'
import { bundleFileName, exportBundle } from '../../src/export/bundle'
import { stableStringify } from '../../src/files/json'
import { validate } from '../../src/model'
import { harvestMoon } from '../../src/sample/harvest-moon'

const keyLike = /api[_-]?key|licen[cs]e[_-]?key|secret|password|token|polar|sk-/i

function collectKeys(value: unknown, keys: string[]) {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, keys)
    return
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      keys.push(key)
      collectKeys(item, keys)
    }
  }
}

describe('JSON bundle', () => {
  it('validates against the schema and has no key-like strings', () => {
    const project = harvestMoon()
    const json = exportBundle(project)
    const parsed: unknown = JSON.parse(json)
    expect(validate(parsed)).toEqual(project)
    expect(json).toBe(stableStringify(project))
    expect(json).not.toMatch(keyLike)
    const keys: string[] = []
    collectKeys(parsed, keys)
    for (const key of keys) expect(key).not.toMatch(keyLike)
  })

  it('names the download from the project title', () => {
    expect(bundleFileName('Harvest Moon')).toBe('Harvest Moon.json')
    expect(bundleFileName('a/b:c')).toBe('abc.json')
    expect(bundleFileName('   ')).toBe('project.json')
    expect(bundleFileName('Already.json')).toBe('Already.json')
  })
})
