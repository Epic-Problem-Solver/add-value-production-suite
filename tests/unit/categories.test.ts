import { describe, expect, it } from 'vitest'
import { adoptImported, builtinCategories, unusedColor, unusedLetter } from '../../src/model/categories'
import { createProject, type Category, type Element } from '../../src/model'

function element(categoryIds: string[]): Element {
  return {
    id: 'e1',
    name: 'Red umbrella',
    categoryIds,
    notes: '',
    source: 'manual',
    status: 'accepted',
  }
}

function category(id: string, name: string): Category {
  return { id, name, color: 'color-surface-2', letter: 'Z', builtin: false }
}

describe('breakdown categories', () => {
  it('gives every new project the built-in colours and letters', () => {
    const project = createProject({ title: 'Harvest Moon', id: 'p1', timeZone: 'UTC', scheduleId: 'sch1' })
    const categories = builtinCategories()
    expect(project.categories).toEqual(categories)
    expect(new Set(categories.map((item) => item.letter)).size).toBe(categories.length)
    expect(categories.find((item) => item.name === 'Cast')).toMatchObject({
      letter: 'C',
      color: 'color-cat-cast',
      builtin: true,
    })
    expect(categories.find((item) => item.name === 'Props')).toMatchObject({
      letter: 'P',
      color: 'color-cat-props',
    })
    expect(categories.every((item) => !/[#\s]/.test(item.color))).toBe(true)
  })

  it('picks a free letter and pastel for a custom category', () => {
    const used = builtinCategories()
    expect(unusedLetter('Greenery', used.map((item) => item.letter))).toBe('G')
    expect(unusedLetter('Cast stand-in', used.map((item) => item.letter))).toBe('F')
    expect(unusedColor(used.map((item) => item.color))).toBe('color-cat-notes')
  })

  it('keeps an element in several categories and folds a matching import', () => {
    const existing = builtinCategories()
    const incoming = [category('fdx-cast', 'Cast'), category('fdx-green', 'Greenery')]
    const adopted = adoptImported(existing, incoming, [element(['fdx-cast', 'fdx-green'])])
    expect(adopted.categories.map((item) => item.name)).toEqual(['Greenery'])
    expect(adopted.elements[0]?.categoryIds).toEqual(['builtin-cast', 'fdx-green'])
  })
})
